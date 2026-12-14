import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { taxasDasPlataformas, sqlFracaoDaTaxa } from '@/lib/taxas-plataforma';
import { criarResolvedorDeProduto, getCampaignsWithMetrics } from '@/lib/google-ads-d1';
import { subDays, format, parseISO } from 'date-fns';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto } from '@/lib/produtos';

// Lucro por produto.
// - Faturamento: vendas aprovadas do D1 pelo produto que o tracking classificou.
// - Gasto: campanhas do Google Ads ligadas ao produto (Campanhas → produto) ou
//   todas as campanhas de uma conta marcada com o produto no painel de tracking.
// - Impostos/taxas: configurados em Taxas & Despesas.
async function trackingProductNames(): Promise<Array<{ name: string; short_label: string }>> {
  const rows = await d1Query("SELECT value FROM kv_config WHERE key = 'PRODUCT_LIST'");
  try {
    return (JSON.parse(rows[0]?.value || '[]') as any[])
      .filter((p) => p?.name)
      .map((p) => ({ name: p.name, short_label: p.bump ? (p.step === 'upsell' ? 'upsell' : 'bump') : '' }));
  } catch {
    return [];
  }
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const productId = lerProduto(searchParams);
  const { startDate, endDate, days } = lerPeriodo(searchParams, 30);
  const period = [`${startDate} 00:00:00`, `${endDate} 23:59:59`];

  try {
    // Taxa da plataforma de pagamento (kv FIN_FEE_<plataforma>), por venda: Kirvano 4%, e assim por diante.
    const fracaoTaxa = sqlFracaoDaTaxa(await taxasDasPlataformas());
    const [allProducts, campaigns, { produtoDe }, taxes, salesByProduct, salesByDay, spendByDay, adsByProduct] = await Promise.all([
      trackingProductNames(),
      getCampaignsWithMetrics(startDate, endDate),
      criarResolvedorDeProduto(),
      d1Query('SELECT type, rate, calculation_base FROM upfiy_tax_configs WHERE is_active = 1'),
      d1Query(
        `SELECT product_name, COUNT(*) AS n, SUM(__BRL__) AS revenue, SUM(__BRL__ * ${fracaoTaxa}) AS taxa FROM purchases
         WHERE event_name = 'purchase' AND datetime(created_at, '-3 hours') BETWEEN ? AND ?
         GROUP BY product_name`,
        period
      ),
      d1Query(
        `SELECT substr(datetime(created_at, '-3 hours'), 1, 10) AS dia, product_name, SUM(__BRL__) AS revenue FROM purchases
         WHERE event_name = 'purchase' AND datetime(created_at, '-3 hours') BETWEEN ? AND ?
         GROUP BY dia, product_name`,
        period
      ),
      d1Query(
        'SELECT customer_id, campaign_id, date, cost FROM upfiy_campaign_daily WHERE date BETWEEN ? AND ?',
        [startDate, endDate]
      ),
      // ROAS = receita de vendas que vieram de campanha com gasto conhecido ÷ gasto (mesma regra das outras telas).
      d1Query(
        `SELECT product_name, SUM(__BRL__) AS revenue FROM purchases
         WHERE event_name = 'purchase' AND datetime(created_at, '-3 hours') BETWEEN ? AND ?
           AND utm_campaign IN (SELECT campaign_id FROM upfiy_campaign_meta)
         GROUP BY product_name`,
        period
      ),
    ]);
    const adsMap = new Map(adsByProduct.map((s) => [s.product_name, Number(s.revenue) || 0]));

    const products = productId ? allProducts.filter((p) => p.name === productId) : allProducts;
    const productOf = (c: { customerId: string; campaignId: string }) => produtoDe(c.customerId, c.campaignId);

    const salesMap = new Map(salesByProduct.map((s) => [s.product_name, { n: Number(s.n) || 0, revenue: Number(s.revenue) || 0, taxa: Number(s.taxa) || 0 }]));

    const productResults = products.map((p) => {
      const mine = campaigns.filter((c) => productOf(c) === p.name);
      const spend = mine.reduce((a, c) => a + c.spend, 0);
      const clicks = mine.reduce((a, c) => a + c.clicks, 0);
      const impressions = mine.reduce((a, c) => a + c.impressions, 0);
      const sales = salesMap.get(p.name) || { n: 0, revenue: 0, taxa: 0 };
      const revenue = sales.revenue;
      let taxAmount = sales.taxa; // começa pela taxa da plataforma de pagamento; os impostos/taxas configurados somam em cima
      for (const t of taxes) {
        const rate = Number(t.rate) / 100;
        taxAmount += t.calculation_base === 'spending' ? spend * rate : revenue * rate;
      }
      const net_profit = revenue - spend - taxAmount;
      return {
        id: p.name,
        name: p.name,
        short_label: p.short_label,
        spend,
        revenue,
        net_profit,
        roas: spend > 0 ? (adsMap.get(p.name) || 0) / spend : 0,
        conversions: sales.n,
        clicks,
        impressions,
        cpa: sales.n > 0 ? spend / sales.n : 0,
        tax_amount: taxAmount,
        margin: revenue > 0 ? (net_profit / revenue) * 100 : 0,
        campaigns_linked: mine.length,
      };
    });

    // Série diária: faturamento e gasto dos produtos listados, dia a dia.
    const names = new Set(products.map((p) => p.name));
    const byDay: Record<string, { date: string; spend: number; revenue: number; profit: number }> = {};
    for (let i = 0; i < days; i++) {
      const d = format(subDays(parseISO(endDate), days - 1 - i), 'yyyy-MM-dd');
      byDay[d] = { date: d, spend: 0, revenue: 0, profit: 0 };
    }
    for (const s of salesByDay) {
      if (byDay[s.dia] && names.has(s.product_name)) byDay[s.dia].revenue += Number(s.revenue) || 0;
    }
    for (const g of spendByDay) {
      const dono = produtoDe(String(g.customer_id), String(g.campaign_id));
      if (byDay[g.date] && dono && names.has(dono)) byDay[g.date].spend += Number(g.cost) || 0;
    }
    const daily = Object.values(byDay).map((d) => ({ ...d, profit: d.revenue - d.spend }));

    productResults.sort((a, b) => b.revenue - a.revenue);
    return NextResponse.json({ products: productResults, daily });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
