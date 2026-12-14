import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { taxasDasPlataformas, sqlFracaoTaxaEImposto } from '@/lib/taxas-plataforma';

// PROJEÇÃO — "no ritmo de hoje, você fecha o dia com R$ X de lucro e o mês com R$ Y".
//
// Mesma régua do ranking de ROI: receita que chegou com o número de uma campanha conectada
// (utm_campaign), em BRL, contra o gasto da cópia local do Google Ads. Faturamento total fica
// ao lado só como informação.
//
// Dia: a receita que ainda falta vem da curva de vendas por hora dos últimos 14 dias (de manhã
// vende-se pouco; projetar em linha reta exageraria o fim do dia). O gasto é projetado em linha
// reta e limitado pela soma dos orçamentos das campanhas vivas.
// Mês: o que já aconteceu no mês + média diária dos últimos 7 dias fechados × dias que faltam.

const brtAgora = () => new Date(Date.now() - 3 * 3600_000);
const iso = (d: Date) => d.toISOString().slice(0, 10);

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const agora = brtAgora();
  const hoje = iso(agora);
  const hora = agora.getUTCHours() + agora.getUTCMinutes() / 60; // hora local BRT, fracionada
  const inicioMes = `${hoje.slice(0, 7)}-01`;
  const d7 = iso(new Date(agora.getTime() - 7 * 86400_000));
  const d14 = iso(new Date(agora.getTime() - 14 * 86400_000));
  const ontem = iso(new Date(agora.getTime() - 86400_000));
  const cobre = `utm_campaign IN (SELECT campaign_id FROM upfiy_campaign_meta)`;
  const diaBrt = `substr(datetime(created_at, '-3 hours'), 1, 10)`;
  // Taxa da plataforma de pagamento sobre a venda aprovada (mesma régua dos cartões do Resumo): sai do lucro.
  // (inclui o imposto cadastrado na tela Dinheiro, ex.: 6% sobre a venda)
  const fracaoTaxa = (await sqlFracaoTaxaEImposto(await taxasDasPlataformas())).sql;

  try {
    const [recHoje, gastoHoje, orcamentos, curva, recDias, gastoDias] = await Promise.all([
      d1Query(
        `SELECT COALESCE(SUM(CASE WHEN event_name = 'purchase' AND ${cobre} THEN __BRL__ ELSE 0 END), 0) AS coberta,
                COALESCE(SUM(CASE WHEN event_name = 'purchase' THEN __BRL__ ELSE 0 END), 0) AS total,
                SUM(CASE WHEN event_name = 'purchase' AND ${cobre} THEN 1 ELSE 0 END) AS vendas,
                COALESCE(SUM(CASE WHEN event_name != 'purchase' AND ${cobre} THEN __BRL__ ELSE 0 END), 0) AS reembolso,
                COALESCE(SUM(CASE WHEN event_name = 'purchase' AND ${cobre} THEN __BRL__ * ${fracaoTaxa} ELSE 0 END), 0) AS taxa
         FROM purchases WHERE event_name IN ('purchase', 'refund', 'chargeback', 'chargedback') AND ${diaBrt} = ?`, [hoje]),
      d1Query('SELECT COALESCE(SUM(cost), 0) AS gasto FROM upfiy_campaign_daily WHERE date = ?', [hoje]),
      // Orçamento só de campanha viva de verdade: ativa, conta não suspensa e que gastou nos últimos 7 dias
      // (a cópia local guarda campanha de conta morta com orçamento de "R$ 1 milhão").
      d1Query(
        `SELECT COALESCE(SUM(m.budget), 0) AS orc FROM upfiy_campaign_meta m
         WHERE m.status = 'ENABLED'
           AND m.customer_id NOT IN (SELECT customer_id FROM ads_account_status WHERE account_status IN ('SUSPENDED','CANCELED','CLOSED'))
           AND EXISTS (SELECT 1 FROM upfiy_campaign_daily d WHERE d.customer_id = m.customer_id AND d.campaign_id = m.campaign_id AND d.date >= ? AND d.cost > 0)`, [d7]),
      d1Query(
        `SELECT CAST(substr(datetime(created_at, '-3 hours'), 12, 2) AS INTEGER) AS h, COALESCE(SUM(__BRL__), 0) AS v
         FROM purchases WHERE event_name = 'purchase' AND ${cobre} AND ${diaBrt} BETWEEN ? AND ? GROUP BY h`, [d14, ontem]),
      d1Query(
        // Líquido por dia: venda soma, reembolso e chargeback subtraem (a mesma régua dos cards do Resumo).
        `SELECT ${diaBrt} AS d, COALESCE(SUM(CASE WHEN event_name = 'purchase' THEN __BRL__ ELSE 0 END), 0) - COALESCE(SUM(CASE WHEN event_name != 'purchase' THEN __BRL__ ELSE 0 END), 0) AS v,
                COALESCE(SUM(CASE WHEN event_name = 'purchase' THEN __BRL__ * ${fracaoTaxa} ELSE 0 END), 0) AS t FROM purchases
         WHERE event_name IN ('purchase', 'refund', 'chargeback', 'chargedback') AND ${cobre} AND ${diaBrt} BETWEEN ? AND ? GROUP BY d`, [d7 < inicioMes ? d7 : inicioMes, hoje]),
      d1Query(
        `SELECT date AS d, COALESCE(SUM(cost), 0) AS g FROM upfiy_campaign_daily WHERE date BETWEEN ? AND ? GROUP BY date`,
        [d7 < inicioMes ? d7 : inicioMes, hoje]),
    ]);

    // ---- dia ----
    const receitaBrutaHoje = Number(recHoje[0]?.coberta) || 0;
    const reembolsoHoje = Number(recHoje[0]?.reembolso) || 0;
    const receitaHoje = Math.max(0, receitaBrutaHoje - reembolsoHoje); // já sem o reembolso das campanhas conhecidas
    const taxaHoje = Number(recHoje[0]?.taxa) || 0;
    const gasto = Number(gastoHoje[0]?.gasto) || 0;
    const tetoGasto = Number(orcamentos[0]?.orc) || 0;
    const porHora = new Array(24).fill(0);
    for (const r of curva) porHora[Number(r.h)] = Number(r.v) || 0;
    const totalCurva = porHora.reduce((a, b) => a + b, 0);
    const hInt = Math.floor(hora);
    const feitoAteAgora = totalCurva > 0
      ? (porHora.slice(0, hInt).reduce((a, b) => a + b, 0) + porHora[hInt] * (hora - hInt)) / totalCurva
      : hora / 24;
    const fracao = Math.min(1, Math.max(0.02, feitoAteAgora));
    // O ritmo do dia vem das vendas; o reembolso já feito sai inteiro (não é projetado para o resto do dia).
    const receitaDia = Math.max(0, receitaBrutaHoje / fracao - reembolsoHoje);
    const taxaDia = taxaHoje / fracao; // a taxa acompanha as vendas
    let gastoDia = hora > 0.5 ? gasto / (hora / 24) : gasto;
    if (tetoGasto > 0) gastoDia = Math.min(gastoDia, tetoGasto);
    gastoDia = Math.max(gastoDia, gasto);

    // ---- mês ----
    const rec = new Map(recDias.map((r) => [String(r.d), Number(r.v) || 0]));
    const gas = new Map(gastoDias.map((r) => [String(r.d), Number(r.g) || 0]));
    const tax = new Map(recDias.map((r) => [String(r.d), Number(r.t) || 0]));
    let taxMes = 0, tax7 = 0;
    for (const [d, t] of tax) { if (d >= inicioMes && d < hoje) taxMes += t; if (d >= d7 && d < hoje) tax7 += t; }
    let recMes = 0, gasMes = 0;
    for (const [d, v] of rec) if (d >= inicioMes && d < hoje) recMes += v;
    for (const [d, g] of gas) if (d >= inicioMes && d < hoje) gasMes += g;
    let rec7 = 0, gas7 = 0;
    for (const [d, v] of rec) if (d >= d7 && d < hoje) rec7 += v;
    for (const [d, g] of gas) if (d >= d7 && d < hoje) gas7 += g;
    const [ano, mes] = hoje.split('-').map(Number);
    const diasNoMes = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
    const diasRestantes = diasNoMes - Number(hoje.slice(8, 10)); // depois de hoje
    const receitaMes = recMes + receitaDia + (rec7 / 7) * diasRestantes;
    const gastoMes = gasMes + gastoDia + (gas7 / 7) * diasRestantes;
    const taxaMes = taxMes + taxaDia + (tax7 / 7) * diasRestantes;

    return NextResponse.json({
      hora: Math.round(hora * 10) / 10,
      confianca: fracao < 0.25 ? 'baixa' : fracao < 0.6 ? 'media' : 'alta',
      hoje: {
        receita: receitaHoje, gasto, taxa: taxaHoje, lucro: receitaHoje - gasto - taxaHoje, vendas: Number(recHoje[0]?.vendas) || 0,
        faturamento_total: Number(recHoje[0]?.total) || 0, reembolso: reembolsoHoje,
        projecao: { receita: receitaDia, gasto: gastoDia, taxa: taxaDia, lucro: receitaDia - gastoDia - taxaDia, roas: gastoDia > 0 ? receitaDia / gastoDia : null },
      },
      mes: {
        ate_ontem: { receita: recMes, gasto: gasMes, taxa: taxMes, lucro: recMes - gasMes - taxMes },
        projecao: { receita: receitaMes, gasto: gastoMes, taxa: taxaMes, lucro: receitaMes - gastoMes - taxaMes, roas: gastoMes > 0 ? receitaMes / gastoMes : null },
        dias_restantes: diasRestantes,
      },
      base: { media_7d: { receita: rec7 / 7, gasto: gas7 / 7 }, teto_gasto_dia: tetoGasto, parte_do_dia_vendida: fracao },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
