import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { cacheGet, cacheSet } from '@/lib/cache';
import { acharProduto, lerProduto, filtroHostSQL, filtroProdutoSQL } from '@/lib/produtos';

// Funil AO VIVO (hoje, horário de Brasília). Truque de performance: acha o primeiro
// id de events do período pelo índice de created_at e depois conta por faixa de id
// (chave primária) — 0,1–0,2s em vez de ~20s varrendo por data.
function utc(d: Date) {
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const host = sp.get('host') || null;
  // Por produto (dash do produto): eventos pelos domínios dele, vendas pelo nome.
  const produto = await acharProduto(lerProduto(sp));
  const key = `live:${user.id}:${request.url}`;
  const hit = cacheGet<any>(key, 10_000);
  if (hit) return NextResponse.json(hit);

  const now = new Date();
  const brtToday = new Date(now.getTime() - 3 * 3600_000).toISOString().slice(0, 10);
  const dayStartUtc = `${brtToday} 03:00:00`;
  const fiveMinAgo = utc(new Date(now.getTime() - 5 * 60_000));

  const firstId = async (since: string) =>
    Number((await d1Query('SELECT id FROM events WHERE created_at >= ? ORDER BY created_at LIMIT 1', [since]))[0]?.id ?? 0);
  const [dayId, nowId] = await Promise.all([firstId(dayStartUtc), firstId(fiveMinAgo)]);
  const fHost = filtroHostSQL(produto);
  const fProd = filtroProdutoSQL(produto?.name ?? null);
  // eventos: host escolhido + domínios do produto; vendas: host escolhido + nome do produto
  const hostSql = (host ? ' AND hostname = ?' : '') + fHost.sql;
  const hp = [...(host ? [host] : []), ...fHost.params];
  const purSql = (host ? ' AND hostname = ?' : '') + fProd.sql;
  const pp = [...(host ? [host] : []), ...fProd.params];

  const [evTotals, evPages, online, pur, feedEv, feedPur] = await Promise.all([
    dayId
      ? d1Query(
          `SELECT event_name, COUNT(DISTINCT COALESCE(tsid, session_id)) AS u FROM events
           WHERE id >= ? AND event_name IN ('landing', 'initiate_checkout')${hostSql} GROUP BY event_name`,
          [dayId, ...hp]
        )
      : Promise.resolve([]),
    dayId
      ? d1Query(
          `SELECT hostname, event_name, COUNT(DISTINCT COALESCE(tsid, session_id)) AS u FROM events
           WHERE id >= ? AND event_name IN ('landing', 'initiate_checkout') AND hostname IS NOT NULL${fHost.sql}
           GROUP BY hostname, event_name`,
          [dayId, ...fHost.params]
        )
      : Promise.resolve([]),
    nowId
      ? d1Query(
          `SELECT COUNT(DISTINCT COALESCE(tsid, session_id)) AS u FROM events WHERE id >= ? AND event_name = 'landing'${hostSql}`,
          [nowId, ...hp]
        )
      : Promise.resolve([{ u: 0 }]),
    d1Query(
      `SELECT event_name, COALESCE(purchase_type, 'front') AS step, hostname, COUNT(*) AS n,
              COUNT(DISTINCT COALESCE(customer_email, customer_phone, transaction_id)) AS people, COALESCE(SUM(__BRL__), 0) AS v
       FROM purchases WHERE created_at >= ?${purSql} GROUP BY event_name, step, hostname`,
      [dayStartUtc, ...pp]
    ),
    dayId
      ? d1Query(
          `SELECT id, event_name, hostname, device_type, geo_city, geo_region, utm_campaign, created_at FROM events
           WHERE id >= ? AND event_name IN ('landing', 'initiate_checkout')${hostSql} ORDER BY id DESC LIMIT 25`,
          [dayId, ...hp]
        )
      : Promise.resolve([]),
    d1Query(
      `SELECT id, event_name, COALESCE(purchase_type, 'front') AS step, product_name, value, currency, first_name, customer_name,
              hostname, payment_method, created_at FROM purchases WHERE created_at >= ?${purSql} ORDER BY id DESC LIMIT 25`,
      [dayStartUtc, ...pp]
    ),
  ]);

  const ev = (name: string) => Number(evTotals.find((r) => r.event_name === name)?.u || 0);
  const sum = (filter: (r: any) => boolean, f: 'n' | 'people' | 'v' = 'n') => pur.filter(filter).reduce((a, r) => a + Number(r[f] || 0), 0);
  const isFront = (r: any) => r.step === 'front';

  const funnel = {
    visitors: ev('landing'),
    clicked_buy: ev('initiate_checkout'),
    reached_checkout: sum((r) => isFront(r) && ['abandoned_checkout', 'pix_generated', 'payment_refused', 'purchase'].includes(r.event_name), 'people'),
    abandoned: sum((r) => isFront(r) && r.event_name === 'abandoned_checkout', 'people'),
    pix_generated: sum((r) => isFront(r) && r.event_name === 'pix_generated'),
    card_refused: sum((r) => isFront(r) && r.event_name === 'payment_refused'),
    purchases: sum((r) => isFront(r) && r.event_name === 'purchase'),
    order_bump: sum((r) => r.step === 'order_bump' && r.event_name === 'purchase'),
    upsell: sum((r) => r.step === 'upsell' && r.event_name === 'purchase'),
    downsell: sum((r) => r.step === 'downsell' && r.event_name === 'purchase'),
    revenue: sum((r) => r.event_name === 'purchase', 'v'),
    refunds: sum((r) => ['refund', 'canceled', 'chargeback'].includes(r.event_name)),
  };

  // Páginas de hoje
  const pages = new Map<string, any>();
  for (const r of evPages) {
    const p = pages.get(r.hostname) || { hostname: r.hostname, visitors: 0, clicked_buy: 0, purchases: 0, revenue: 0 };
    if (r.event_name === 'landing') p.visitors = Number(r.u);
    else p.clicked_buy = Number(r.u);
    pages.set(r.hostname, p);
  }
  for (const r of pur) {
    if (r.event_name !== 'purchase' || !r.hostname) continue;
    const p = pages.get(r.hostname) || { hostname: r.hostname, visitors: 0, clicked_buy: 0, purchases: 0, revenue: 0 };
    if (r.step === 'front') p.purchases += Number(r.n);
    p.revenue += Number(r.v);
    pages.set(r.hostname, p);
  }

  // Linha do tempo (só primeiro nome — nada de e-mail/telefone na tela)
  const feed = [
    ...feedEv.map((e) => ({
      at: e.created_at, kind: e.event_name, host: e.hostname,
      detail: [e.device_type, e.geo_city || e.geo_region].filter(Boolean).join(' · '),
    })),
    ...feedPur.map((p) => ({
      at: p.created_at, kind: p.event_name, step: p.step, host: p.hostname,
      detail: [String(p.first_name || p.customer_name || '').split(' ')[0], p.product_name, p.value ? `${p.currency === 'USD' ? 'US$' : 'R$'} ${Number(p.value).toFixed(2)}` : '', p.payment_method]
        .filter(Boolean).join(' · '),
    })),
  ]
    .sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .slice(0, 40);

  const payload = {
    online_now: Number(online[0]?.u || 0),
    funnel,
    pages: Array.from(pages.values()).sort((a, b) => b.visitors - a.visitors).slice(0, 15),
    feed,
    at: now.toISOString(),
  };
  cacheSet(key, payload);
  return NextResponse.json(payload);
}
