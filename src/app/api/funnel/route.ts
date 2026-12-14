import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { periodFromRange } from '../vturb/_range';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto, listarProdutos, produtoDoHost } from '@/lib/produtos';
import { converterMoeda, moedaDoProduto } from '@/lib/fx';

// Funil por página: visitantes -> clicaram em comprar (upfiy_page_funnel, calculado
// pelo monitor) -> Pix / abandono / cartão recusado / venda (purchases, por hostname).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const { startDate, endDate, days } = lerPeriodo(sp, 7);
  const produto = lerProduto(sp);
  const produtos = await listarProdutos();

  // Limite de ruído (20 visitantes numa semana) escala com o período: fixo em 20,
  // "Hoje"/"Ontem" (1-2 dias) nunca mostram nada até acumular quase 3 dias de tráfego,
  // mesmo já tendo visita e clique de verdade.
  const limiteRuido = Math.max(3, Math.round((20 * days) / 7));
  const [funnel, outcomes, healthRow] = await Promise.all([
    d1Query(
      `SELECT hostname, SUM(visitors) AS visitors, SUM(checkouts) AS checkouts, MAX(updated_at) AS updated_at
       FROM upfiy_page_funnel WHERE date BETWEEN ? AND ? GROUP BY hostname HAVING SUM(visitors) >= ?`,
      [startDate, endDate, limiteRuido]
    ),
    d1Query(
      `SELECT hostname, event_name, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v FROM purchases
       WHERE hostname IS NOT NULL AND event_name IN ('purchase', 'pix_generated', 'abandoned_checkout', 'payment_refused')
         AND datetime(created_at, '-3 hours') BETWEEN ? AND ?
       GROUP BY hostname, event_name`,
      [`${startDate} 00:00:00`, `${endDate} 23:59:59`]
    ),
    d1Query("SELECT value FROM kv_config WHERE key = 'PAGE_HEALTH'"),
  ]);

  // Dias em que o rastreamento de página gravou pouco ou nada (queda de tráfego não explica: comparamos com a mediana dos 14 dias anteriores
  // ao período, no site inteiro). Essas visitas não voltam; a tela avisa em vez de parecer que ninguém visitou.
  const ini14 = new Date(Date.parse(startDate + 'T00:00:00Z') - 14 * 86400000).toISOString().slice(0, 10);
  const diario = await d1Query('SELECT date, SUM(visitors) AS v FROM upfiy_page_funnel WHERE date BETWEEN ? AND ? GROUP BY date', [ini14, endDate]).catch(() => [] as any[]);
  const porDia = new Map(diario.map((d) => [String(d.date), Number(d.v) || 0]));
  const antes = diario.map((d) => Number(d.v) || 0).sort((a, b) => a - b); // todos os dias com dado (o período e os 14 antes dele)
  const mediana = antes.length ? antes[Math.floor(antes.length / 2)] : 0;
  const primeiroDia = String((await d1Query('SELECT MIN(date) AS d FROM upfiy_page_funnel').catch(() => [] as any[]))[0]?.d || '0000-00-00'); // antes disso não é falha: ainda não havia dado
  const hojeBrt = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const diasSemDado: string[] = [];
  if (mediana >= 100) {
    for (let t = Date.parse(startDate + 'T00:00:00Z'); ; t += 86400000) {
      const d = new Date(t).toISOString().slice(0, 10);
      if (d > endDate || d >= hojeBrt) break;
      if (d >= primeiroDia && (porDia.get(d) || 0) < mediana * 0.2) diasSemDado.push(d);
    }
  }

  let health: Record<string, any> = {};
  try {
    const pages = JSON.parse(healthRow[0]?.value || '{}').pages || {};
    for (const [url, v] of Object.entries(pages)) {
      try {
        health[new URL(url).hostname] = v;
      } catch {}
    }
  } catch {}

  const out = new Map<string, any>();
  for (const f of funnel) {
    out.set(f.hostname, { hostname: f.hostname, visitors: Number(f.visitors), checkouts: Number(f.checkouts), sales: 0, revenue: 0, pix: 0, abandoned: 0, refused: 0 });
  }
  for (const o of outcomes) {
    const row = out.get(o.hostname);
    if (!row) continue;
    const n = Number(o.n) || 0;
    if (o.event_name === 'purchase') {
      row.sales += n;
      row.revenue += Number(o.v) || 0;
    } else if (o.event_name === 'pix_generated') row.pix += n;
    else if (o.event_name === 'abandoned_checkout') row.abandoned += n;
    else if (o.event_name === 'payment_refused') row.refused += n;
  }

  // Cada página ganha o produto dono do domínio (mesmo casamento por trecho do Worker).
  // Com produto selecionado, ficam só as páginas dele.
  const pages = Array.from(out.values())
    .map((r) => ({ ...r, product: produtoDoHost(r.hostname, produtos)?.name || null }))
    .filter((r) => !produto || r.product === produto)
    .map((r) => {
      const click_rate = r.visitors ? (r.checkouts / r.visitors) * 100 : 0;
      const close_rate = r.checkouts ? (r.sales / r.checkouts) * 100 : 0;
      const h = health[r.hostname];
      let leak: string | null = null;
      if (r.checkouts >= 50 && close_rate < 2) leak = 'checkout';
      else if (r.visitors >= 300 && click_rate < 4) leak = 'pagina';
      return {
        ...r,
        click_rate,
        close_rate,
        conv_rate: r.visitors ? (r.sales / r.visitors) * 100 : 0,
        rpv: r.visitors ? r.revenue / r.visitors : 0,
        speed: h ? { score: h.score ?? null, lcp: h.lcp ?? null } : null,
        leak,
      };
    })
    .sort((a, b) => b.visitors - a.visitors)
    .slice(0, 60);

  const tot = pages.reduce(
    (a, p) => ({ visitors: a.visitors + p.visitors, checkouts: a.checkouts + p.checkouts, sales: a.sales + p.sales, revenue: a.revenue + p.revenue }),
    { visitors: 0, checkouts: 0, sales: 0, revenue: 0 }
  );

  // Só troca de moeda quando é a tela de UM produto (filtro ativo). Com vários produtos
  // juntos (sem filtro), fica em BRL — não dá pra somar moedas diferentes numa linha só.
  const currency = await moedaDoProduto(produto);
  if (currency !== 'BRL') {
    for (const p of pages) {
      p.revenue = (await converterMoeda(p.revenue, 'BRL', currency)).valor;
      p.rpv = (await converterMoeda(p.rpv, 'BRL', currency)).valor;
    }
    tot.revenue = (await converterMoeda(tot.revenue, 'BRL', currency)).valor;
  }

  return NextResponse.json({ pages, totals: tot, period: { startDate, endDate, days }, product: produto, currency, diasSemDado });
}
