import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { taxasDasPlataformas, sqlFracaoTaxaEImposto } from '@/lib/taxas-plataforma';
import { cacheOuBusca } from '@/lib/cache';
import { criarResolvedorDeProduto, getDailyMetricsAllAccounts, listContasComHistorico } from '@/lib/google-ads-d1';
import { subDays, format, parseISO } from 'date-fns';
import { lerPeriodo } from '@/lib/periodo';
import { carregarVendas, limitesBrt } from '@/lib/vendas-unificadas';
import { icsPorDia } from '@/lib/ics-dia';
import { gastoTikTokPorDia } from '@/lib/tiktok-leitura';
import { lerFiltros, temFiltro, chaveFiltros, sqlFiltros, filtrarVendas, filtrarContasGoogle, tiktokEntra, idsContasTikTok, gastoTikTokFiltrado, type FiltrosResumo } from '@/lib/filtros-resumo';

// Métricas de venda vêm do D1 do tracking-setup-agent (purchases); métricas de
// anúncio (gasto/clique/impressão) vêm ao vivo da API do Google Ads, pelas
// contas já conectadas em google_ads_accounts. Sem tabela de histórico própria
// pra gasto — o Google Ads já guarda esse histórico, não precisa duplicar.
//
// Filtro por produto (product_id = nome do produto): faturamento pelo produto
// da venda; gasto só das contas marcadas com aquele produto.

// purchases.created_at é UTC; o dia do dashboard (e do Google Ads) é o de
// Brasília (UTC-3, sem horário de verão desde 2019).
const SALES_SQL = `
  SELECT __BRL__ AS value, substr(datetime(created_at, '-3 hours'), 1, 10) AS dia
  FROM purchases
  WHERE event_name = 'purchase'
    AND datetime(created_at, '-3 hours') >= ? AND datetime(created_at, '-3 hours') <= ?`;

// Contagens REAIS do rastreamento (o Resumo antes estimava ICs = conversões×3,2 e checkout = ICs×0,62).
// Venda = só o produto principal (bump/upsell entram na receita, não na contagem); reembolso = valor devolvido.
const REAIS_SQL = `
  SELECT
    SUM(CASE WHEN event_name = 'purchase' AND COALESCE(purchase_type, 'front') = 'front' THEN 1 ELSE 0 END) AS vendas,
    COALESCE(SUM(CASE WHEN event_name IN ('refund', 'chargeback', 'chargedback') THEN __BRL__ ELSE 0 END), 0) AS reembolsos,
    COALESCE(SUM(CASE WHEN event_name IN ('refund', 'chargeback', 'chargedback') AND utm_campaign IN (SELECT campaign_id FROM upfiy_campaign_meta) THEN __BRL__ ELSE 0 END), 0) AS reembolsos_cobertos,
    COALESCE(SUM(CASE WHEN event_name = 'purchase' AND utm_campaign IN (SELECT campaign_id FROM upfiy_campaign_meta) THEN __BRL__ * __TAXA__ ELSE 0 END), 0) AS taxas_cobertas,
    COALESCE(SUM(CASE WHEN event_name = 'purchase' THEN __BRL__ * __TAXA__ ELSE 0 END), 0) AS taxas_total
  FROM purchases
  WHERE datetime(created_at, '-3 hours') >= ? AND datetime(created_at, '-3 hours') <= ?`;
// Por dia (mesma janela em Brasília): vendas do produto principal e iniciações de checkout — alimentam o Relatório diário.
const VENDAS_DIA_SQL = `
  SELECT substr(datetime(created_at, '-3 hours'), 1, 10) AS dia, COUNT(*) AS n FROM purchases
  WHERE event_name = 'purchase' AND COALESCE(purchase_type, 'front') = 'front'
    AND datetime(created_at, '-3 hours') >= ? AND datetime(created_at, '-3 hours') <= ? __P__ GROUP BY dia`;
// "Vendas Pendentes" da UTMify: Pix gerado / pagamento em análise que ainda NÃO virou compra (mesma transação sem 'purchase').
// Usa o índice de event_name e o índice único (transaction_id, event_name): leve mesmo com a tabela grande.
const PENDENTES_SQL = `
  SELECT COALESCE(SUM(__BRL__), 0) AS v, COUNT(*) AS n FROM purchases p
  WHERE event_name IN ('pix_generated', 'in_process') AND created_at BETWEEN ? AND ? __P__
    AND NOT EXISTS (SELECT 1 FROM purchases q WHERE q.event_name = 'purchase' AND q.transaction_id = p.transaction_id)`;
// "Vendas Inic." do funil da UTMify: pedidos do produto principal criados no período (aprovado, Pix gerado, em análise,
// recusado, cancelado), contando cada transação uma vez.
const INICIADAS_SQL = `
  SELECT COUNT(DISTINCT COALESCE(transaction_id, CAST(id AS TEXT))) AS n FROM purchases
  WHERE event_name IN ('purchase', 'pix_generated', 'in_process', 'payment_refused', 'canceled') AND COALESCE(purchase_type, 'front') = 'front'
    AND created_at BETWEEN ? AND ? __P__`;
// Receita que veio de campanha cujo gasto o painel conhece. O resto (contas que caíram, não conectadas, tráfego sem campanha)
// tem receita no painel mas o gasto NÃO — por isso ROAS/lucro/ROI de período longo podem ficar inflados. A tela avisa.
const COBERTA_SQL = `
  SELECT COALESCE(SUM(__BRL__), 0) AS v FROM purchases
  WHERE event_name = 'purchase' AND utm_campaign IN (SELECT campaign_id FROM upfiy_campaign_meta)
    AND datetime(created_at, '-3 hours') >= ? AND datetime(created_at, '-3 hours') <= ?`;

// Resposta guardada por 45 s (e dividida entre pedidos iguais que chegam juntos): a Visão geral reabre/recarrega esta rota o
// tempo todo, e cada vez eram ~15 idas ao D1. Escrita do painel que muda o gasto/produto esquece o cache (lib/d1.ts).
const TTL_MS = 45_000;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const productId = searchParams.get('product_id') || null;
  const periodo = lerPeriodo(searchParams, 30);
  // Filtros do cartão Resumo (conta, fonte, plataforma de pagamento, tipo de venda). Sem nenhum, a conta é a mesma de antes.
  const filtros = lerFiltros(searchParams);
  const chave = `dash-metrics:${periodo.startDate}:${periodo.endDate}:${productId ?? ''}${temFiltro(filtros) ? `:${chaveFiltros(filtros)}` : ''}`;
  return NextResponse.json(await cacheOuBusca(chave, TTL_MS, () => calcular(productId, periodo.startDate, periodo.endDate, periodo.days, filtros)));
}

async function calcular(productId: string | null, startDate: string, endDate: string, days: number, filtros?: FiltrosResumo) {
  const comFiltro = !!filtros && temFiltro(filtros);
  const ff = comFiltro ? sqlFiltros(filtros!) : { sql: '', params: [] as string[] };

  const prevEndDate = format(subDays(parseISO(startDate), 1), 'yyyy-MM-dd');
  const prevStartDate = format(subDays(parseISO(prevEndDate), days - 1), 'yyyy-MM-dd');

  const salesSql = productId ? `${SALES_SQL} AND product_name = ?` : SALES_SQL;
  const productParam = productId ? [productId] : [];

  // Taxa da plataforma de pagamento (kv FIN_FEE_<plataforma>) sobre as vendas de campanha com gasto conhecido: sai do lucro.
  const taxasPlataforma = await taxasDasPlataformas();
  // O imposto cadastrado na tela Dinheiro (ex.: 6% sobre a venda) entra junto, na mesma conta.
  const { sql: fracaoTaxa, impostoPct } = await sqlFracaoTaxaEImposto(taxasPlataforma);
  const reaisBase = REAIS_SQL.replaceAll('__TAXA__', fracaoTaxa);
  const reaisSql = (productId ? `${reaisBase} AND product_name = ?` : reaisBase) + ff.sql;
  const janela = [`${startDate} 00:00:00`, `${endDate} 23:59:59`, ...productParam, ...ff.params];
  // Venda única: front + bump + upsell + downsell do mesmo cliente = 1 venda (lib/vendas-unificadas).
  const { desdeUtc, ateUtc } = limitesBrt(startDate, endDate);
  const prevLim = limitesBrt(prevStartDate, prevEndDate);
  // Tudo independente sai JUNTO (antes eram 4 etapas em fila). As contas e o resolvedor de produto são pedidos uma vez e
  // servem ao período atual e ao anterior.
  const todasContas = listContasComHistorico(); // inclui conta sem login/desativada: o gasto que ela já fez entra no total
  const resolvedor = productId ? todasContas.then((c) => criarResolvedorDeProduto(c)) : undefined;
  // Com filtro de Conta/Fonte, o gasto do Google é só das contas que passam; o do TikTok entra ou não (e só da conta pedida).
  const contasTk = comFiltro ? await idsContasTikTok() : new Set<string>();
  const contas = comFiltro ? todasContas.then((c) => filtrarContasGoogle(c, filtros!, contasTk)) : todasContas;
  const lerTikTok = (ini: string, fim: string) => (!comFiltro ? gastoTikTokPorDia(productId, ini, fim)
    : tiktokEntra(filtros!, contasTk) ? gastoTikTokFiltrado(productId, ini, fim, filtros!.conta) : Promise.resolve({} as Record<string, number>));
  // Gasto do TikTok (em reais, por dia) entra no gasto do Resumo, igual à UTMify (antes só o Google somava).
  const tkDia = await lerTikTok(startDate, endDate).catch(() => ({} as Record<string, number>));
  const tkDiaPrev = await lerTikTok(prevStartDate, prevEndDate).catch(() => ({} as Record<string, number>));
  const [vendasTodas, vendasTodasPrev, conhecidas, icsDia, reais, adMetrics, adMetricsPrev, pendentes, iniciadas] = await Promise.all([
    carregarVendas(desdeUtc, ateUtc, { produto: productId }),
    carregarVendas(prevLim.desdeUtc, prevLim.ateUtc, { produto: productId }),
    d1Query('SELECT campaign_id FROM upfiy_campaign_meta').catch(() => [] as any[]),
    icsPorDia(desdeUtc, ateUtc, startDate, endDate, productId).catch(() => [] as any[]),
    d1Query(reaisSql, janela).catch(() => [] as any[]),
    getDailyMetricsAllAccounts(startDate, endDate, productId, { contas, resolvedor }),
    getDailyMetricsAllAccounts(prevStartDate, prevEndDate, productId, { contas, resolvedor }),
    d1Query(PENDENTES_SQL.replace('__P__', (productId ? 'AND product_name = ?' : '') + ff.sql), [desdeUtc, ateUtc, ...productParam, ...ff.params]).catch(() => [] as any[]),
    d1Query(INICIADAS_SQL.replace('__P__', (productId ? 'AND product_name = ?' : '') + ff.sql), [desdeUtc, ateUtc, ...productParam, ...ff.params]).catch(() => [] as any[]),
  ]);
  const [vendasUnicas, vendasUnicasPrev] = comFiltro
    ? await Promise.all([filtrarVendas(vendasTodas, filtros!, desdeUtc, ateUtc), filtrarVendas(vendasTodasPrev, filtros!, prevLim.desdeUtc, prevLim.ateUtc)])
    : [vendasTodas, vendasTodasPrev];
  const idsConhecidos = new Set(conhecidas.map((r) => String(r.campaign_id)));
  const coberta = [{ v: vendasUnicas.filter((v) => v.campanha && idsConhecidos.has(v.campanha)).reduce((a, v) => a + v.receita, 0) }];
  // Vendas = itens aprovados (front, bump, upsell e downsell contam um cada), como a UTMify conta pedidos aprovados.
  const vendasDia = Object.entries(vendasUnicas.reduce((m, v) => { m[v.dia] = (m[v.dia] || 0) + v.qtdItens; return m; }, {} as Record<string, number>))
    .map(([dia, n]) => ({ dia, n }));
  // O total de checkouts do período é a soma dos dias (era uma segunda consulta idêntica, só sem o "por dia").
  const ics = [{ n: icsDia.reduce((a, r) => a + (Number(r.n) || 0), 0) }];
  const sales = vendasUnicas.map((v) => ({ value: v.receita, dia: v.dia }));
  const salesPrev = vendasUnicasPrev.map((v) => ({ value: v.receita }));

  type DayData = { date: string; spend: number; revenue: number; conversions: number; clicks: number; impressions: number; vendas: number; ics: number };
  const byDay: Record<string, DayData> = {};
  for (let i = 0; i < days; i++) {
    const d = format(subDays(parseISO(endDate), days - 1 - i), 'yyyy-MM-dd');
    byDay[d] = { date: d, spend: 0, revenue: 0, conversions: 0, clicks: 0, impressions: 0, vendas: 0, ics: 0 };
  }

  for (const m of adMetrics) {
    const d = byDay[m.date];
    if (!d) continue;
    d.spend = m.spend;
    d.clicks = m.clicks;
    d.impressions = m.impressions;
    d.conversions = m.conversions;
  }

  for (const [dia, v] of Object.entries(tkDia)) if (byDay[dia]) byDay[dia].spend += v;

  for (const s of sales) {
    const d = String(s.dia);
    if (byDay[d]) byDay[d].revenue += Number(s.value) || 0;
  }

  for (const v of vendasDia) { const d = byDay[String(v.dia)]; if (d) d.vendas = Number(v.n) || 0; }
  for (const v of icsDia) { const d = byDay[String(v.dia)]; if (d) d.ics = Number(v.n) || 0; }
  const daily = Object.values(byDay);
  const totalSpend = daily.reduce((a, d) => a + d.spend, 0);
  const totalRevenue = daily.reduce((a, d) => a + d.revenue, 0);
  const totalConversions = daily.reduce((a, d) => a + d.conversions, 0);
  const totalClicks = daily.reduce((a, d) => a + d.clicks, 0);
  const totalImpressions = daily.reduce((a, d) => a + d.impressions, 0);

  const spendPrev = adMetricsPrev.reduce((a, m) => a + m.spend, 0) + Object.values(tkDiaPrev).reduce((a, v) => a + v, 0);
  const tiktokSpend = Object.entries(tkDia).filter(([d]) => byDay[d]).reduce((a, [, v]) => a + v, 0);
  // Líquido = comissão do aviso em reais (o "faturamento" da UTMify), das MESMAS vendas do bruto; taxa = bruto − líquido.
  const liquido = vendasUnicas.filter((v) => byDay[v.dia]).reduce((a, v) => a + v.liquido, 0);
  const taxasTotal = totalRevenue - liquido;
  const convPrev = adMetricsPrev.reduce((a, m) => a + m.conversions, 0);
  const revenuePrev = salesPrev.reduce((a, s) => a + (Number(s.value) || 0), 0);

  return {
    summary: {
      spend: totalSpend,
      revenue: totalRevenue,
      spend_tiktok: tiktokSpend, // já somado em spend
      liquido,
      profit: liquido - totalSpend, // igual UTMify: faturamento líquido − gasto (Google + TikTok)
      roas: totalSpend > 0 ? liquido / totalSpend : 0, // igual UTMify: líquido ÷ gasto
      conversions: totalConversions, // o que o GOOGLE diz que converteu
      vendas_reais: vendasUnicas.reduce((a, v) => a + v.qtdItens, 0), // itens aprovados, como a UTMify (bump/upsell contam)
      vendas_unicas: vendasUnicas.length, // venda única: front+bump+upsell do mesmo cliente conta 1
      reembolsos: Number(reais[0]?.reembolsos) || 0,
      reembolsos_cobertos: Number(reais[0]?.reembolsos_cobertos) || 0, // reembolso de campanha com gasto conhecido: é o que sai do lucro
      taxas_cobertas: Number(reais[0]?.taxas_cobertas) || 0, // taxa da plataforma de pagamento sobre essas vendas: também sai do lucro
      taxas_total: taxasTotal, // taxa de TODAS as vendas: lucro do Resumo igual à UTMify (faturamento total − gasto)
      imposto_pct: impostoPct, // imposto sobre a venda (%) já somado em taxas_cobertas
      taxas_plataforma: taxasPlataforma, // { kirvano: 4 } — o que está configurado; plataforma fora daqui entra com taxa zero
      ics_reais: Number(ics[0]?.n) || 0,
      visitas: icsDia.reduce((a, r) => a + (Number(r.visitas) || 0), 0), // entradas na página (funil)
      vendas_iniciadas: Number(iniciadas[0]?.n) || 0, // pedidos criados (funil "Vendas Inic.")
      vendas_pendentes: Number(pendentes[0]?.v) || 0, // valor de Pix gerado/em análise que ainda não foi pago (igual "Vendas Pendentes" da UTMify)
      receita_coberta: Number(coberta[0]?.v) || 0, // receita de campanhas com gasto conhecido
      cpa: totalConversions > 0 ? totalSpend / totalConversions : 0,
      clicks: totalClicks,
      impressions: totalImpressions,
      ctr: totalImpressions > 0 ? (totalClicks / totalImpressions) * 100 : 0,
      cpc: totalClicks > 0 ? totalSpend / totalClicks : 0,
      spend_prev: spendPrev,
      revenue_prev: revenuePrev,
      conversions_prev: convPrev,
    },
    daily,
    period: { startDate, endDate, days },
  };
}
