import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto, filtroProdutoSQL } from '@/lib/produtos';
import { converterMoeda, moedaDoProduto } from '@/lib/fx';

// Vendas rastreadas: todos os parâmetros que o tracking capturou em cada venda
// (gclid/gbraid/wbraid, UTMs, tsid, aparelho, cidade) + a jornada da pessoa (eventos do mesmo tsid).
const has = (c: string) => `SUM(CASE WHEN ${c} IS NOT NULL AND ${c} != '' THEN 1 ELSE 0 END)`;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;

  // Jornada de uma venda
  const journey = sp.get('journey');
  if (journey) {
    const sale = (await d1Query('SELECT tsid, customer_email, created_at FROM purchases WHERE id = ?', [Number(journey)]))[0];
    if (!sale) return NextResponse.json({ events: [] });
    const [ev, pay] = await Promise.all([
      sale.tsid
        ? d1Query(
            `SELECT event_name, source, hostname, page_location, utm_campaign, utm_content, gclid, gbraid, wbraid, device_type, geo_city, as_org, bot_score, created_at
             FROM events WHERE tsid = ? ORDER BY id LIMIT 40`,
            [sale.tsid]
          )
        : Promise.resolve([]),
      sale.customer_email
        ? d1Query(
            `SELECT event_name, product_name, value, currency, payment_method, purchase_type, created_at FROM purchases
             WHERE customer_email = ? AND created_at BETWEEN datetime(?, '-3 days') AND datetime(?, '+1 days') ORDER BY id LIMIT 30`,
            [sale.customer_email, sale.created_at, sale.created_at]
          )
        : Promise.resolve([]),
    ]);
    const bruto = [
      ...ev.map((e) => ({ at: e.created_at, where: 'página', origem: e.source, name: e.event_name, detail: [e.hostname, e.device_type, e.geo_city, e.as_org].filter(Boolean).join(' · '), gclid: !!(e.gclid || e.gbraid || e.wbraid) })),
      ...pay.map((p) => ({ at: p.created_at, where: 'checkout', name: p.event_name, detail: [p.product_name, p.purchase_type !== 'front' ? p.purchase_type : '', p.payment_method, p.value ? `${p.currency === 'USD' ? 'US$' : 'R$'} ${Number(p.value).toFixed(2)}` : ''].filter(Boolean).join(' · '), gclid: false })),
    ]
      .sort((a, b) => String(a.at).localeCompare(String(b.at)))
      // o mesmo clique às vezes chega 2–4x no mesmo segundo: mostra uma vez só
      .filter((e, i, arr) => !arr.slice(0, i).some((p) => p.name === e.name && p.where === e.where && String(p.at).slice(0, 16) === String(e.at).slice(0, 16)));
    // A venda chega DUAS vezes: como evento (do webhook, com o clique de origem) e como registro da compra (com produto e valor).
    // Junta numa linha só: fica a do pagamento, marcada com o clique do Google quando o evento tinha.
    const mesmoMinuto = (a: any, b: any) => a.name === b.name && String(a.at).slice(0, 16) === String(b.at).slice(0, 16);
    const events = bruto
      .filter((e: any) => !(e.where === 'página' && e.origem === 'webhook' && bruto.some((p: any) => p.where === 'checkout' && mesmoMinuto(p, e))))
      .map((e: any) => (e.where === 'checkout' && !e.gclid && bruto.some((x: any) => x.where === 'página' && x.origem === 'webhook' && x.gclid && mesmoMinuto(x, e)) ? { ...e, gclid: true } : e));
    return NextResponse.json({ events });
  }

  const { days, desdeUtc, ateUtc } = lerPeriodo(sp, 7);
  const produto = lerProduto(sp);
  const fp = filtroProdutoSQL(produto);
  const [cov, byPlatform, sales, camps, conv] = await Promise.all([
    d1Query(
      `SELECT COUNT(*) AS total, ${has('gclid')} AS gclid, ${has('gbraid')} AS gbraid, ${has('wbraid')} AS wbraid, ${has('fbclid')} AS fbclid,
              SUM(CASE WHEN COALESCE(gclid, '') != '' OR COALESCE(gbraid, '') != '' OR COALESCE(wbraid, '') != '' THEN 1 ELSE 0 END) AS any_click,
              ${has('utm_campaign')} AS utm_campaign, ${has('utm_content')} AS utm_content, ${has('utm_source')} AS utm_source,
              ${has('tsid')} AS tsid, ${has('hostname')} AS hostname, ${has('customer_email')} AS email, ${has('customer_phone')} AS phone
       FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?${fp.sql}`,
      [desdeUtc, ateUtc, ...fp.params]
    ),
    d1Query(
      `SELECT platform, COUNT(*) AS total, ${has('tsid')} AS tsid,
              SUM(CASE WHEN COALESCE(gclid, '') != '' OR COALESCE(gbraid, '') != '' OR COALESCE(wbraid, '') != '' THEN 1 ELSE 0 END) AS any_click
       FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?${fp.sql} GROUP BY platform`,
      [desdeUtc, ateUtc, ...fp.params]
    ),
    d1Query(
      `SELECT id, created_at, platform, product_name, purchase_type, __BRL__ AS value_brl, currency, payment_method, first_name, hostname,
              utm_source, utm_medium, utm_campaign, utm_content, utm_term, gclid, gbraid, wbraid, fbclid, tsid, attribution_source,
              device_type, geo_city, geo_region
       FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?${fp.sql} ORDER BY id DESC LIMIT 150`,
      [desdeUtc, ateUtc, ...fp.params]
    ),
    d1Query('SELECT campaign_id, name, account_label FROM upfiy_campaign_meta'),
    d1Query(
      `SELECT destination, status, COUNT(*) AS n, MAX(detail) AS detail FROM conversions_log
       WHERE created_at BETWEEN ? AND ? AND event_name = 'purchase' GROUP BY destination, status`,
      [desdeUtc, ateUtc]
    ),
  ]);
  const camp = new Map(camps.map((c) => [String(c.campaign_id), c]));
  const short = (v: string | null) => (v ? (v.length > 14 ? `${v.slice(0, 8)}…${v.slice(-4)}` : v) : null);

  // Moeda própria só na tela de UM produto (filtro ativo) — com vários produtos juntos
  // (sem filtro), fica em BRL: não dá pra somar moedas diferentes numa lista só.
  const currency = await moedaDoProduto(produto);
  const paraMoeda = async (v: number) => (currency === 'BRL' ? v : (await converterMoeda(v, 'BRL', currency)).valor);

  return NextResponse.json({
    days,
    currency,
    coverage: cov[0] || {},
    byPlatform,
    conversions: conv,
    sales: await Promise.all(sales.map(async (s) => {
      const c = camp.get(String(s.utm_campaign));
      const adId = String(s.utm_content || '').split('::')[0] || null;
      return {
        id: s.id, at: s.created_at, platform: s.platform, product: s.product_name, step: s.purchase_type, value: await paraMoeda(Number(s.value_brl) || 0),
        payment: s.payment_method, name: s.first_name, page: s.hostname, device: s.device_type, city: [s.geo_city, s.geo_region].filter(Boolean).join(' / '),
        utm_source: s.utm_source, utm_medium: s.utm_medium, utm_term: s.utm_term && s.utm_term !== '::' ? s.utm_term : null,
        campaign_id: s.utm_campaign, campaign: c?.name || null, account: c?.account_label || null, ad_id: adId,
        gclid: short(s.gclid), gbraid: short(s.gbraid), wbraid: short(s.wbraid), fbclid: short(s.fbclid), tsid: short(s.tsid),
        matched: s.attribution_source === 'webhook' || s.attribution_source === 'stitched',
        source: s.attribution_source,
      };
    })),
  });
}
