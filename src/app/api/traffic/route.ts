import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { cacheGet, cacheSet } from '@/lib/cache';
import { acharProduto, lerProduto, filtroHostSQL, campanhasDoProduto } from '@/lib/produtos';

// Tráfego de robô + canais que gastam sem converter.
// - Robô: nota por visita (bot_score, calculada no Worker pela rede de origem,
//   navegador automatizado e user-agent). Consulta por faixa de id — rápido.
// - Canais: upfiy_placements (monitor, 6 em 6h), 7 dias, por conta.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const days = Math.min(7, Math.max(1, Number(new URL(request.url).searchParams.get('days') || 3)));
  const since = new Date(Date.now() - days * 86400_000).toISOString().replace('T', ' ').slice(0, 19);
  // Por produto: robôs pelos domínios dele; canais só das contas que têm campanha ligada a ele.
  const produto = await acharProduto(lerProduto(new URL(request.url).searchParams));
  const key = `traffic:${user.id}:${request.url}`;
  const hit = cacheGet<any>(key, 15_000);
  if (hit) return NextResponse.json(hit);
  const fHost = filtroHostSQL(produto);
  const contasDoProduto = produto ? new Set((await campanhasDoProduto(produto.name)).map((c) => c.customerId)) : null;

  const first = await d1Query('SELECT id FROM events WHERE created_at >= ? ORDER BY created_at LIMIT 1', [since]);
  const firstId = Number(first[0]?.id || 0);
  // Limite de ruído (10 visitas numa janela de 3 dias) escala com "days": senão, filtrar por
  // 1 dia só nunca mostra nada, mesmo com tráfego de robô de verdade rolando agora.
  const limiteRuido = Math.max(3, Math.round((10 * days) / 3));

  const [byCamp, orgs, placements, excluded, meta, accounts, autoRow] = await Promise.all([
    firstId
      ? d1Query(
          `SELECT hostname, utm_campaign, COUNT(*) AS n, SUM(CASE WHEN bot_score >= 50 THEN 1 ELSE 0 END) AS bots
           FROM events WHERE id >= ? AND event_name = 'landing' AND bot_score IS NOT NULL${fHost.sql}
           GROUP BY hostname, utm_campaign HAVING COUNT(*) >= ? ORDER BY n DESC LIMIT 40`,
          [firstId, ...fHost.params, limiteRuido]
        )
      : Promise.resolve([]),
    firstId
      ? d1Query(
          `SELECT as_org, COUNT(*) AS n FROM events
           WHERE id >= ? AND event_name = 'landing' AND bot_score >= 50${fHost.sql} GROUP BY as_org ORDER BY n DESC LIMIT 10`,
          [firstId, ...fHost.params]
        )
      : Promise.resolve([]),
    d1Query(
      `SELECT customer_id, placement, type, name, url, cost, clicks, impressions, conversions, updated_at
       FROM upfiy_placements WHERE cost > 0
         -- Conta suspensa nao aceita nenhuma alteracao: oferecer canal dela so gera erro no clique.
         AND customer_id NOT IN (SELECT customer_id FROM ads_account_status WHERE account_status IN ('SUSPENDED','CANCELED','CLOSED'))
       ORDER BY cost DESC LIMIT 400`
    ),
    d1Query('SELECT id, customer_id, placement, type, name, reason, resource_name, created_at FROM upfiy_exclusions ORDER BY id DESC'),
    d1Query('SELECT campaign_id, name FROM upfiy_campaign_meta'),
    d1Query('SELECT customer_id, label FROM google_ads_accounts'),
    d1Query("SELECT value FROM kv_config WHERE key = 'AUTO_EXCLUDE_ENABLED'"),
  ]);

  const campName = new Map(meta.map((m) => [String(m.campaign_id), m.name]));
  const accName = new Map(accounts.map((a) => [a.customer_id, a.label]));
  const ex = new Set(excluded.map((e) => `${e.customer_id}|${e.placement}`));

  const campaigns = byCamp.map((r) => ({
    hostname: r.hostname,
    campaign: campName.get(String(r.utm_campaign)) || r.utm_campaign || 'sem campanha',
    visits: Number(r.n),
    bots: Number(r.bots || 0),
    bot_rate: Number(r.n) ? (Number(r.bots || 0) / Number(r.n)) * 100 : 0,
  }));
  const totals = campaigns.reduce((a, c) => ({ visits: a.visits + c.visits, bots: a.bots + c.bots }), { visits: 0, bots: 0 });

  // CTR médio por conta, pra achar canal com clique "bom demais" (acidental/robô).
  const ctrAcc = new Map<string, { c: number; i: number }>();
  for (const p of placements) {
    const a = ctrAcc.get(p.customer_id) || { c: 0, i: 0 };
    a.c += Number(p.clicks);
    a.i += Number(p.impressions);
    ctrAcc.set(p.customer_id, a);
  }
  const rows = placements.filter((p) => !contasDoProduto || contasDoProduto.has(String(p.customer_id))).map((p) => {
    const cost = Number(p.cost), clicks = Number(p.clicks), impr = Number(p.impressions), conv = Number(p.conversions);
    const acc = ctrAcc.get(p.customer_id)!;
    const ctr = impr ? (clicks / impr) * 100 : 0;
    const accCtr = acc.i ? (acc.c / acc.i) * 100 : 0;
    const reasons: string[] = [];
    if (conv === 0 && cost >= 5 && clicks >= 5) reasons.push('gastou e não converteu');
    if (impr >= 200 && accCtr > 0 && ctr >= accCtr * 3) reasons.push(`CTR ${ctr.toFixed(1)}% (3x a média: clique acidental/robô)`);
    if (p.type === 'MOBILE_APPLICATION' && conv === 0 && clicks >= 3) reasons.push('app de celular sem conversão');
    const excludable = !(p.type === 'WEBSITE' && /(^|\.)(youtube\.com|google\.com)$/.test(String(p.placement)));
    return {
      customer_id: p.customer_id, account: accName.get(p.customer_id) || p.customer_id,
      placement: p.placement, type: p.type, name: p.name || p.placement, url: p.url,
      cost, clicks, impressions: impr, conversions: conv, ctr,
      suspect: reasons.length > 0 && excludable, reasons,
      excluded: ex.has(`${p.customer_id}|${p.placement}`), excludable,
    };
  });

  const payload = {
    days,
    totals: { ...totals, bot_rate: totals.visits ? (totals.bots / totals.visits) * 100 : 0 },
    campaigns: campaigns.sort((a, b) => b.bots - a.bots),
    orgs: orgs.map((o) => ({ org: o.as_org || 'desconhecida', visits: Number(o.n) })),
    placements: rows,
    suspects_cost: rows.filter((r) => r.suspect && !r.excluded).reduce((a, r) => a + r.cost, 0),
    updated_at: placements[0]?.updated_at ?? null,
    auto_enabled: autoRow[0]?.value === '1',
    exclusions: excluded.slice(0, 100).map((e) => ({
      id: Number(e.id), account: accName.get(e.customer_id) || e.customer_id, name: e.name || e.placement, type: e.type,
      reason: e.reason, created_at: e.created_at, can_undo: !!e.resource_name,
    })),
  };
  cacheSet(key, payload);
  return NextResponse.json(payload);
}

// POST { auto: boolean } — liga/desliga a exclusão automática.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  if (typeof b.auto !== 'boolean') return NextResponse.json({ error: 'auto obrigatório' }, { status: 400 });
  await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('AUTO_EXCLUDE_ENABLED', ?, CURRENT_TIMESTAMP)", [b.auto ? '1' : '0']);
  return NextResponse.json({ ok: true });
}
