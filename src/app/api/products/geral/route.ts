import { NextRequest, NextResponse } from 'next/server';
import { subDays, format, parseISO } from 'date-fns';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { listarProdutos } from '@/lib/produtos';
import { criarResolvedorDeProduto } from '@/lib/google-ads-d1';
import { taxasDasPlataformas, sqlFracaoTaxaEImposto } from '@/lib/taxas-plataforma';

// VISÃO GERAL DOS PRODUTOS — todos lado a lado, com o que importa para comparar.
//
// Definições (cada venda pertence ao PRÓPRIO produto, sem dupla contagem):
//   vendas    = pedidos aprovados (purchase) gravados com o nome do produto — principal,
//               bump e upsell entram cada um no seu produto. A soma das linhas é o
//               faturamento total da empresa, sem sobra nem falta.
//   reembolso = reembolso + chargeback do produto no período (quantidade e valor).
//   gasto     = campanhas ligadas ao produto (só contas conectadas ao painel).
//   lucro     = faturamento − reembolso − gasto − taxa da plataforma − imposto sobre a venda
//               (taxa = FIN_FEE_<plataforma> e imposto = tela Dinheiro, ambos sobre a venda aprovada do próprio produto;
//               reembolso não devolve taxa; imposto sobre gasto e despesas fixas ficam só na tela Dinheiro).
// Vendas de nomes que não estão cadastrados entram em linhas próprias, marcadas, para o
// total fechar — e para ninguém achar que aquele dinheiro não existe.
//
// O painel individual do produto (/api/products/painel) mostra a receita do produto
// MAIS o que foi vendido junto no mesmo pedido; por isso os números dele podem ser
// maiores que os desta tela. Aqui a soma fecha com a empresa.

const REEMBOLSO = new Set(['refund', 'chargeback', 'chargedback']);

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const per = lerPeriodo(sp, 30);

  const antFim = format(subDays(parseISO(per.startDate), 1), 'yyyy-MM-dd');
  const antIni = format(subDays(parseISO(per.startDate), per.days), 'yyyy-MM-dd');
  const antDesde = `${antIni} 03:00:00`;
  const antAte = `${per.startDate} 02:59:59`;

  try {
    const fracaoTaxa = (await sqlFracaoTaxaEImposto(await taxasDasPlataformas())).sql;
    const [eventos, anterior, plataformas, ultimas, gastoLinhas, produtos, resolvedor, atribuida] = await Promise.all([
      d1Query(
        `SELECT COALESCE(product_name, '') AS pn, event_name AS ev, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v,
                COALESCE(SUM(CASE WHEN event_name = 'purchase' THEN __BRL__ * ${fracaoTaxa} ELSE 0 END), 0) AS tx
         FROM purchases WHERE created_at BETWEEN ? AND ? GROUP BY 1, 2`,
        [per.desdeUtc, per.ateUtc]
      ),
      d1Query(
        `SELECT COALESCE(product_name, '') AS pn, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v
         FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ? GROUP BY 1`,
        [antDesde, antAte]
      ),
      d1Query(
        `SELECT COALESCE(product_name, '') AS pn, LOWER(platform) AS p, COUNT(*) AS n
         FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ? GROUP BY 1, 2`,
        [per.desdeUtc, per.ateUtc]
      ),
      d1Query(`SELECT COALESCE(product_name, '') AS pn, MAX(created_at) AS u FROM purchases WHERE event_name = 'purchase' GROUP BY 1`),
      d1Query(
        `SELECT customer_id, campaign_id, SUM(cost) AS c FROM upfiy_campaign_daily WHERE date BETWEEN ? AND ? GROUP BY 1, 2`,
        [per.startDate, per.endDate]
      ),
      listarProdutos(true),
      criarResolvedorDeProduto(),
      // Receita que veio de campanha cujo gasto a gente conhece — a MESMA regra do painel do produto.
      // ROAS = essa receita ÷ gasto. Antes dividia a receita de TODAS as vendas (inclusive orgânicas) pelo gasto.
      d1Query(
        `SELECT COALESCE(product_name, '') AS pn, COALESCE(SUM(__BRL__), 0) AS v FROM purchases
         WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ? AND utm_campaign IN (SELECT campaign_id FROM upfiy_campaign_meta) GROUP BY 1`,
        [per.desdeUtc, per.ateUtc]
      ),
    ]);

    type Linha = {
      name: string; label: string; kind: string; cadastrado: boolean; ativo: boolean;
      vendas: number; receita: number; vendasAnt: number; receitaAnt: number;
      reembolsoN: number; reembolsoV: number; chargebackN: number;
      pix: number; abandono: number; recusado: number; gasto: number;
      plataformas: string[]; ultimaVenda: string | null; receitaAds: number; taxaV: number;
    };
    const linhas = new Map<string, Linha>();
    const nova = (name: string, label: string, kind: string, cadastrado: boolean, ativo: boolean): Linha => ({
      name, label, kind, cadastrado, ativo, vendas: 0, receita: 0, vendasAnt: 0, receitaAnt: 0,
      reembolsoN: 0, reembolsoV: 0, chargebackN: 0, pix: 0, abandono: 0, recusado: 0, gasto: 0, plataformas: [], ultimaVenda: null, receitaAds: 0, taxaV: 0,
    });
    for (const p of produtos) linhas.set(p.name, nova(p.name, p.label, p.kind, true, p.active));
    const pega = (pn: string) => {
      const chave = pn || '(sem nome)';
      if (!linhas.has(chave)) linhas.set(chave, nova(chave, chave, 'front', false, true));
      return linhas.get(chave)!;
    };

    for (const e of eventos) {
      const l = pega(String(e.pn));
      const n = Number(e.n) || 0, v = Number(e.v) || 0, ev = String(e.ev);
      if (ev === 'purchase') { l.vendas += n; l.receita += v; l.taxaV += Number(e.tx) || 0; }
      else if (REEMBOLSO.has(ev)) { l.reembolsoN += n; l.reembolsoV += v; if (ev !== 'refund') l.chargebackN += n; }
      else if (ev === 'pix_generated') l.pix += n;
      else if (ev === 'abandoned_checkout') l.abandono += n;
      else if (ev === 'payment_refused') l.recusado += n;
    }
    for (const a of atribuida) { pega(String(a.pn)).receitaAds += Number(a.v) || 0; }
    for (const a of anterior) { const l = pega(String(a.pn)); l.vendasAnt += Number(a.n) || 0; l.receitaAnt += Number(a.v) || 0; }
    for (const p of plataformas) { const l = pega(String(p.pn)); if (!l.plataformas.includes(String(p.p))) l.plataformas.push(String(p.p)); }
    for (const u of ultimas) { const l = linhas.get(String(u.pn) || '(sem nome)'); if (l) l.ultimaVenda = String(u.u); }
    for (const g of gastoLinhas) {
      const nome = resolvedor.produtoDe(String(g.customer_id), String(g.campaign_id));
      if (nome && linhas.has(nome)) linhas.get(nome)!.gasto += Number(g.c) || 0;
    }

    const agora = Date.now();
    const saida = [...linhas.values()]
      // produto desativado sem nenhum movimento no período some; com movimento, aparece
      .filter((l) => l.ativo || l.vendas + l.reembolsoN + l.pix + l.abandono + l.recusado > 0)
      .map((l) => {
        const diasSemVenda = l.ultimaVenda ? Math.floor((agora - new Date(l.ultimaVenda.replace(' ', 'T') + 'Z').getTime()) / 86_400_000) : null;
        return {
          ...l,
          ticket: l.vendas > 0 ? l.receita / l.vendas : 0,
          reembolsoPct: l.vendas > 0 ? (l.reembolsoN / l.vendas) * 100 : null,
          roas: l.gasto > 0 ? l.receitaAds / l.gasto : null,
          lucro: l.receita - l.reembolsoV - l.gasto - l.taxaV,
          diasSemVenda,
        };
      })
      .sort((a, b) => b.receita - a.receita || b.vendas - a.vendas);

    const soma = (f: (l: (typeof saida)[number]) => number) => saida.reduce((s, l) => s + f(l), 0);
    const total = {
      vendas: soma((l) => l.vendas), receita: soma((l) => l.receita), vendasAnt: soma((l) => l.vendasAnt), receitaAnt: soma((l) => l.receitaAnt),
      reembolsoN: soma((l) => l.reembolsoN), reembolsoV: soma((l) => l.reembolsoV), chargebackN: soma((l) => l.chargebackN),
      pix: soma((l) => l.pix), abandono: soma((l) => l.abandono), recusado: soma((l) => l.recusado), gasto: soma((l) => l.gasto),
      taxaV: soma((l) => l.taxaV),
    };
    return NextResponse.json({
      periodo: { startDate: per.startDate, endDate: per.endDate, days: per.days, anterior: { startDate: antIni, endDate: antFim } },
      produtos: saida,
      total: {
        ...total,
        ticket: total.vendas > 0 ? total.receita / total.vendas : 0,
        reembolsoPct: total.vendas > 0 ? (total.reembolsoN / total.vendas) * 100 : null,
        roas: total.gasto > 0 ? soma((l) => l.receitaAds) / total.gasto : null,
        lucro: total.receita - total.reembolsoV - total.gasto - total.taxaV,
      },
      naoCadastrados: saida.filter((l) => !l.cadastrado).map((l) => ({ nome: l.name, vendas: l.vendas, receita: l.receita })),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
