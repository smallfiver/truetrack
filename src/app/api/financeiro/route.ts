import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerProduto } from '@/lib/produtos';
import { lerPeriodo } from '@/lib/periodo';
import { criarResolvedorDeProduto } from '@/lib/google-ads-d1';
import { cotacoes, moedaDoProduto } from '@/lib/fx';

// Lucro real: faturamento -> taxa da plataforma -> reembolso -> imposto -> gasto em ads -> despesas.
// A taxa da Kirvano vem do próprio webhook (campo commission = quanto sobrou pra gente).
// Para as outras plataformas usamos uma % que o usuário configura (kv FIN_FEE_<plataforma>).

const DEFAULT_FEE = 10; // % — só usado enquanto o usuário não configurar a plataforma

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  // Período: o mesmo leitor das outras telas (range=today|yesterday|Nd, days=N ou from/to), sempre
  // como intervalo de DIAS em Brasília — "Ontem" é o dia de ontem, não "as últimas 24 h".
  const { startDate: from, endDate: to, days } = lerPeriodo(sp, 30);
  const intervalo = true;
  const since = `-${days} days`;

  // Quando o usuario escolhe as datas, filtramos por elas em vez de "ultimos N dias".
  // O `to` entra com o dia inteiro (ate 23:59:59).
  // Compara pelo dia em horario de Brasilia — o mesmo criterio do agrupamento
  // diario. Sem isso, escolher 01/09 trazia venda da noite de 31/08 (UTC).
  const janela = (coluna = 'created_at') =>
    intervalo ? `date(${coluna}, '-3 hours') BETWEEN ? AND ?` : `${coluna} >= datetime('now', ?)`;
  const pJanela: string[] = intervalo ? [from!, to!] : [since];
  const janelaData = (coluna = 'date') =>
    intervalo ? `${coluna} BETWEEN ? AND ?` : `${coluna} >= date('now', ?)`;
  const pJanelaData: string[] = intervalo ? [from!, to!] : [since];

  // Com produto selecionado: faturamento, taxa e reembolso só dele; gasto só das
  // campanhas dele (regra única). Despesa geral da empresa NÃO é rateada por
  // produto — seria um número inventado; a tela avisa.
  const produto = lerProduto(sp);
  const fpSql = produto ? ' AND product_name = ?' : '';
  const fpPar: string[] = produto ? [produto] : [];

  const [byPlat, refunds, spend, spendCov, taxes, expenses, fees, byProduct, byDay] = await Promise.all([
    // Faturamento e comissão recebida, por plataforma
    d1Query(
      `SELECT platform, COUNT(*) AS sales, SUM(__BRL__) AS gross,
              SUM(CASE WHEN commission > 0 AND commission <= value THEN commission * (__BRL__) / value ELSE 0 END) AS net_known,
              SUM(CASE WHEN commission > 0 AND commission <= value THEN __BRL__ ELSE 0 END) AS gross_known
       FROM purchases WHERE event_name = 'purchase' AND ${janela()}${fpSql} GROUP BY platform`,
      [...pJanela, ...fpPar]
    ),
    d1Query(
      `SELECT event_name AS kind, COUNT(*) AS n, SUM(__BRL__) AS v FROM purchases
       WHERE event_name IN ('refund', 'chargeback', 'chargedback') AND ${janela()}${fpSql} GROUP BY event_name`,
      [...pJanela, ...fpPar]
    ),
    d1Query(`SELECT customer_id, campaign_id, SUM(cost) AS cost FROM upfiy_campaign_daily WHERE ${janelaData()} GROUP BY customer_id, campaign_id`, pJanelaData),
    d1Query(`SELECT COUNT(DISTINCT customer_id) AS n FROM upfiy_campaign_meta`),
    d1Query('SELECT id, name, type, rate, calculation_base FROM upfiy_tax_configs WHERE is_active = 1'),
    d1Query(`SELECT id, description, type, category, value, date FROM upfiy_expenses WHERE type = 'recorrente' OR ${janelaData()}`, pJanelaData),
    d1Query("SELECT key, value FROM kv_config WHERE key LIKE 'FIN_FEE_%'"),
    d1Query(
      `SELECT product_name AS product, COUNT(*) AS sales, SUM(__BRL__) AS gross,
              SUM(CASE WHEN commission > 0 AND commission <= value THEN commission * (__BRL__) / value ELSE 0 END) AS net_known,
              SUM(CASE WHEN commission > 0 AND commission <= value THEN __BRL__ ELSE 0 END) AS gross_known
       FROM purchases WHERE event_name = 'purchase' AND ${janela()}${fpSql}
       GROUP BY product_name ORDER BY gross DESC LIMIT 30`,
      [...pJanela, ...fpPar]
    ),
    d1Query(
      `SELECT date(created_at, '-3 hours') AS d, SUM(__BRL__) AS gross FROM purchases
       WHERE event_name = 'purchase' AND ${janela()}${fpSql} GROUP BY d ORDER BY d`,
      [...pJanela, ...fpPar]
    ),
  ]);

  const feePct = new Map(fees.map((r) => [String(r.key).replace('FIN_FEE_', ''), Number(r.value)]));
  // Taxa de cada plataforma: se o webhook manda a comissão, calculamos a taxa real;
  // se não manda, usamos a % configurada.
  const platforms = byPlat.map((r) => {
    const gross = Number(r.gross) || 0;
    const grossKnown = Number(r.gross_known) || 0;
    const netKnown = Number(r.net_known) || 0;
    const realPct = grossKnown > 0 ? (1 - netKnown / grossKnown) * 100 : null;
    const configured = feePct.get(String(r.platform).toLowerCase());
    const pct = configured ?? realPct ?? DEFAULT_FEE;
    return {
      platform: r.platform, sales: Number(r.sales) || 0, gross,
      fee_pct: pct, fee: (gross * pct) / 100,
      source: configured != null ? 'configurada' : realPct != null ? 'medida no webhook' : 'padrão',
      measured_pct: realPct, coverage: gross > 0 ? grossKnown / gross : 0,
    };
  });

  const gross = platforms.reduce((a, p) => a + p.gross, 0);
  const platformFee = platforms.reduce((a, p) => a + p.fee, 0);
  const refund = refunds.reduce((a, r) => a + (Number(r.v) || 0), 0);
  const resolvedor = produto ? await criarResolvedorDeProduto() : null;
  const adsSpend = spend.reduce((a, r) => {
    if (produto && resolvedor!.produtoDe(String(r.customer_id), String(r.campaign_id)) !== produto) return a;
    return a + (Number(r.cost) || 0);
  }, 0);
  const afterFees = gross - platformFee - refund;

  // Impostos: base 'revenue' incide no que sobrou das taxas; base 'spending' incide no gasto de ads.
  const taxLines = taxes.map((t) => {
    const base = t.calculation_base === 'spending' ? adsSpend : afterFees;  // imposto sobre ads usa só o gasto medido
    return { id: String(t.id), name: t.name, rate: Number(t.rate) || 0, base: t.calculation_base, value: (base * (Number(t.rate) || 0)) / 100 };
  });
  const tax = taxLines.reduce((a, t) => a + t.value, 0);

  // Despesa recorrente é mensal: proporcional ao período consultado.
  const allExpenses = (produto ? [] : expenses).map((e) => ({
    id: String(e.id), description: e.description, category: String(e.category || ''), type: e.type,
    value: e.type === 'recorrente' ? ((Number(e.value) || 0) * days) / 30 : Number(e.value) || 0,
  }));
  // "Anúncios" = gasto de conta que ainda não está conectada; soma na linha de anúncios.
  const isAds = (c: string) => c.toLowerCase().startsWith('anúncio') || c.toLowerCase().startsWith('anuncio');
  const expenseLines = allExpenses.filter((e) => !isAds(e.category));
  const manualAds = allExpenses.filter((e) => isAds(e.category));
  const manualAdsTotal = manualAds.reduce((a, e) => a + e.value, 0);
  const expense = expenseLines.reduce((a, e) => a + e.value, 0);

  const adsTotal = adsSpend + manualAdsTotal;
  const profit = afterFees - tax - adsTotal - expense;
  const platformMap = new Map(platforms.map((p) => [p.platform, p.fee_pct]));
  const fallbackPct = gross > 0 ? (platformFee / gross) * 100 : 0;

  // Moeda própria só na tela de UM produto (filtro ativo) — com vários produtos juntos
  // (sem filtro), fica em BRL: não dá pra somar moedas diferentes numa linha só.
  const moeda = await moedaDoProduto(produto);
  let conv = (v: number) => v;
  if (moeda !== 'BRL') {
    const taxasBrl = await cotacoes();
    const taxa = (taxasBrl as Record<string, number>)[moeda];
    if (taxa > 0) conv = (v: number) => v / taxa;
  }

  return NextResponse.json({
    days,
    periodo: intervalo ? { from, to } : null,
    product: produto,
    currency: moeda,
    cascade: {
      gross: conv(gross), platformFee: conv(platformFee), refund: conv(refund), tax: conv(tax),
      adsSpend: conv(adsTotal), adsConnected: conv(adsSpend), adsManual: conv(manualAdsTotal),
      expense: conv(expense), profit: conv(profit), margin: gross > 0 ? (profit / gross) * 100 : 0,
    },
    platforms: platforms.map((p) => ({ ...p, gross: conv(p.gross), fee: conv(p.fee) })),
    refunds: refunds.map((r) => ({ kind: r.kind, n: Number(r.n), value: conv(Number(r.v) || 0) })),
    taxes: taxLines.map((t) => ({ ...t, value: conv(t.value) })),
    expenses: expenseLines.map((e) => ({ ...e, value: conv(e.value) })),
    manualAds: manualAds.map((e) => ({ ...e, value: conv(e.value) })),
    products: byProduct.map((r) => {
      const g = Number(r.gross) || 0;
      const gk = Number(r.gross_known) || 0;
      const pct = gk > 0 ? (1 - Number(r.net_known) / gk) * 100 : fallbackPct;
      const after = g - (g * pct) / 100;
      const taxPct = taxLines.filter((t) => t.base !== 'spending').reduce((a, t) => a + t.rate, 0);
      return { product: r.product, sales: Number(r.sales), gross: conv(g), fee: conv((g * pct) / 100), tax: conv((after * taxPct) / 100), net: conv(after - (after * taxPct) / 100) };
    }),
    daily: byDay.map((r) => ({ date: r.d, gross: conv(Number(r.gross) || 0) })),
    // Avisos honestos: o gasto só cobre as contas conectadas e o imposto só existe se configurado.
    warnings: {
      accountsWithSpend: Number(spendCov[0]?.n) || 0,
      noTaxes: taxLines.length === 0,
      noExpenses: expenseLines.length === 0,
      platformsWithoutFee: platforms.filter((p) => p.source === 'padrão').map((p) => p.platform),
      unusedPlatformConfig: [...platformMap.keys()].length === 0,
    },
  });
}

// Salva a % de taxa de uma plataforma (ex.: PerfectPay 9.9)
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const platform = String(b.platform || '').trim().toLowerCase();
  const pct = Number(b.pct);
  if (!platform || !(pct >= 0 && pct < 100)) return NextResponse.json({ error: 'Plataforma e porcentagem (0 a 99) são obrigatórias' }, { status: 400 });
  await d1Query(
    `INSERT INTO kv_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [`FIN_FEE_${platform}`, String(pct)]
  );
  return NextResponse.json({ ok: true });
}
