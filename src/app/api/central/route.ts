import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1SafeQuery } from '@/lib/d1';
import { cacheGet, cacheSet } from '@/lib/cache';

// Central da Operação: tudo numa resposta, só do D1 (cópias locais que o monitor
// mantém) — nenhuma chamada ao Google aqui, pra abrir rápido e não gastar cota.
function brtDate(offsetDays = 0) {
  return new Date(Date.now() - 3 * 3600_000 - offsetDays * 86400_000).toISOString().slice(0, 10);
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const key = `central:${user.id}:${request.url}`;
  const hit = cacheGet<any>(key, 15_000);
  if (hit) return NextResponse.json(hit);

  const today = brtDate(0);
  const yesterday = brtDate(1);
  const week = brtDate(6);

  const q = (sql: string, params: any[] = []) => d1SafeQuery(sql, params).then((r) => r.rows);

  const [salesRows, spendRows, funnel, pageSales, accStatus, kv, topCamps, campSales, policyOpen, lastEvent, lastSale] = await Promise.all([
    q(
      // va/na = só as vendas vindas de campanhas das contas conectadas (base do ROAS e do lucro)
      `SELECT substr(datetime(created_at, '-3 hours'), 1, 10) AS d, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v,
              SUM(CASE WHEN utm_campaign IN (SELECT campaign_id FROM upfiy_campaign_meta) THEN 1 ELSE 0 END) AS na,
              COALESCE(SUM(CASE WHEN utm_campaign IN (SELECT campaign_id FROM upfiy_campaign_meta) THEN __BRL__ ELSE 0 END), 0) AS va
       FROM purchases WHERE event_name = 'purchase' AND datetime(created_at, '-3 hours') >= ? GROUP BY d`,
      [`${week} 00:00:00`]
    ),
    q(`SELECT date AS d, SUM(cost) AS cost FROM upfiy_campaign_daily WHERE date >= ? GROUP BY date`, [week]),
    q(
      `SELECT hostname, SUM(visitors) AS v, SUM(checkouts) AS c FROM upfiy_page_funnel
       WHERE date >= ? GROUP BY hostname HAVING SUM(visitors) >= 150`,
      [week]
    ),
    q(
      `SELECT hostname, COUNT(*) AS n FROM purchases WHERE event_name = 'purchase' AND hostname IS NOT NULL
         AND datetime(created_at, '-3 hours') >= ? GROUP BY hostname`,
      [`${week} 00:00:00`]
    ),
    q(`SELECT account_status, COUNT(*) AS n FROM ads_account_status GROUP BY account_status`),
    q(
      `SELECT key, value FROM kv_config WHERE key IN ('RISK_SCORES', 'PAGE_HEALTH', 'ADS_QUOTA_BACKOFF', 'RECOVERY_CONFIG', 'VTURB_API_TOKEN', 'ANTHROPIC_API_KEY', 'GOOGLE_API_KEY')
          OR key LIKE 'VIDEO_DOWN_%'`
    ),
    q(
      `SELECT d.campaign_id, MAX(m.name) AS name, MAX(m.account_label) AS account, SUM(d.cost) AS cost
       FROM upfiy_campaign_daily d LEFT JOIN upfiy_campaign_meta m ON m.customer_id = d.customer_id AND m.campaign_id = d.campaign_id
       WHERE d.date >= ? GROUP BY d.campaign_id ORDER BY cost DESC LIMIT 5`,
      [week]
    ),
    q(
      `SELECT utm_campaign, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v FROM purchases
       WHERE event_name = 'purchase' AND datetime(created_at, '-3 hours') >= ? GROUP BY utm_campaign`,
      [`${week} 00:00:00`]
    ),
    q(`SELECT COUNT(*) AS n FROM ads_policy_events WHERE resolved_at IS NULL AND severity IN ('high', 'critical') AND kind != 'account_suspended'`),
    q(`SELECT created_at FROM events ORDER BY id DESC LIMIT 1`),
    q(`SELECT created_at FROM purchases WHERE event_name = 'purchase' ORDER BY id DESC LIMIT 1`),
  ]);

  // ---- Dinheiro -----------------------------------------------------------------
  const money = (from: string, to: string) => {
    const s = salesRows.filter((r) => r.d >= from && r.d <= to);
    const sales = s.reduce((a, r) => a + Number(r.n), 0);
    const revenue = s.reduce((a, r) => a + Number(r.v), 0);
    const adsSales = s.reduce((a, r) => a + Number(r.na), 0);
    const adsRevenue = s.reduce((a, r) => a + Number(r.va), 0);
    const spend = spendRows.filter((r) => r.d >= from && r.d <= to).reduce((a, r) => a + Number(r.cost), 0);
    return { sales, revenue, spend, adsSales, adsRevenue, roas: spend ? adsRevenue / spend : null, profit: adsRevenue - spend };
  };

  // ---- Onde vaza ------------------------------------------------------------------
  const sold = new Map(pageSales.map((r) => [r.hostname, Number(r.n)]));
  const leaks = funnel
    .map((f) => {
      const v = Number(f.v), c = Number(f.c), n = sold.get(f.hostname) || 0;
      const where = c >= 50 && n / c < 0.02 ? 'checkout' : v >= 300 && c / v < 0.04 ? 'pagina' : null;
      return { hostname: f.hostname, visitors: v, checkouts: c, sales: n, where };
    })
    .filter((x) => x.where)
    .sort((a, b) => b.checkouts - a.checkouts)
    .slice(0, 4);

  // ---- Contas e alertas ---------------------------------------------------------
  const kvMap = new Map(kv.map((r) => [r.key, r.value]));
  let risk: any[] = [];
  try {
    risk = Object.values(JSON.parse(kvMap.get('RISK_SCORES') || '{}').accounts || {});
  } catch {}
  const bad = ['SUSPENDED', 'CANCELED', 'CLOSED'];
  const accounts = {
    active: accStatus.filter((r) => r.account_status === 'ENABLED').reduce((a, r) => a + Number(r.n), 0),
    suspended: accStatus.filter((r) => bad.includes(r.account_status)).reduce((a, r) => a + Number(r.n), 0),
    atRisk: risk.filter((r: any) => r.level === 'alto').map((r: any) => ({ label: r.label, score: r.score, reason: r.reasons?.[0] })),
  };
  let slowPages: any[] = [];
  try {
    const pages = JSON.parse(kvMap.get('PAGE_HEALTH') || '{}').pages || {};
    slowPages = Object.entries(pages)
      .filter(([, p]: any) => p.threat || p.runtime_error || (p.score != null && (p.score < 35 || p.lcp > 6)))
      .map(([url, p]: any) => ({ url: url.replace('https://', ''), score: p.score, lcp: p.lcp, threat: p.threat || null }));
  } catch {}
  const videosDown = kv.filter((r) => String(r.key).startsWith('VIDEO_DOWN_')).map((r) => String(r.key).slice(11));

  // ---- Campanhas ----------------------------------------------------------------
  const cs = new Map(campSales.map((r) => [String(r.utm_campaign), { n: Number(r.n), v: Number(r.v) }]));
  const campaigns = topCamps.map((c) => {
    const s = cs.get(String(c.campaign_id)) || { n: 0, v: 0 };
    const cost = Number(c.cost);
    return { name: c.name, account: c.account, cost, sales: s.n, revenue: s.v, cpa: s.n ? cost / s.n : null, roas: cost ? s.v / cost : null };
  });

  // ---- Saúde do sistema ---------------------------------------------------------
  const minsAgo = (ts?: string) => (ts ? Math.round((Date.now() - new Date(ts.replace(' ', 'T') + 'Z').getTime()) / 60000) : null);
  let recoveryOn = false;
  try {
    recoveryOn = !!JSON.parse(kvMap.get('RECOVERY_CONFIG') || '{}').enabled;
  } catch {}
  let chip: boolean | null = null;
  try {
    const h = await fetch('http://127.0.0.1:3002/health', { signal: AbortSignal.timeout(2000), cache: 'no-store' }).then((r) => r.json());
    chip = !!h.connected;
  } catch {}
  const quotaUntil = kvMap.get('ADS_QUOTA_BACKOFF');
  const system = {
    tracking_last_event_min: minsAgo(lastEvent[0]?.created_at),
    last_sale_min: minsAgo(lastSale[0]?.created_at),
    google_quota_ok: !(quotaUntil && quotaUntil > new Date().toISOString().replace('T', ' ').slice(0, 19)),
    recovery: { enabled: recoveryOn, chip },
    keys: {
      vturb: kvMap.has('VTURB_API_TOKEN'),
      anthropic: kvMap.has('ANTHROPIC_API_KEY') || !!process.env.ANTHROPIC_API_KEY,
      google: kvMap.has('GOOGLE_API_KEY'),
    },
  };

  const payload = {
    money: { today: money(today, today), yesterday: money(yesterday, yesterday), week: money(week, today) },
    leaks,
    accounts,
    alerts: { policy_open: Number(policyOpen[0]?.n || 0), slow_pages: slowPages, videos_down: videosDown },
    campaigns,
    system,
    generated_at: new Date().toISOString(),
  };
  cacheSet(key, payload);
  return NextResponse.json(payload);
}
