import { d1Query } from './d1';
import { gaqlForAccount, listLiveAccounts } from './google-ads-d1';

/**
 * Relatório de entrega do Google Ads (todas as contas conectadas): onde,
 * quando e para quem o anúncio foi entregue, com CPM/CPC/CTR/visualização, e
 * cruzado com as VENDAS REAIS do rastreamento (atribuídas pelo utm_campaign).
 */

export type Row = {
  key: string;
  label: string;
  impressions: number;
  clicks: number;
  cost: number;
  views: number;
  sales?: number;
  revenue?: number;
};

const NETWORK_PT: Record<string, string> = {
  YOUTUBE: 'YouTube',
  SEARCH: 'Pesquisa Google',
  SEARCH_PARTNERS: 'Parceiros de pesquisa',
  CONTENT: 'Rede de Display',
  DISCOVER: 'Discover',
  GMAIL: 'Gmail',
  GOOGLE_TV: 'Google TV',
  GOOGLE_OWNED_CHANNELS: 'Canais do Google (Discover/Gmail)',
  MIXED: 'Várias redes',
  UNKNOWN: 'Desconhecida',
};
const DOW_PT: Record<string, string> = {
  MONDAY: 'Segunda', TUESDAY: 'Terça', WEDNESDAY: 'Quarta', THURSDAY: 'Quinta',
  FRIDAY: 'Sexta', SATURDAY: 'Sábado', SUNDAY: 'Domingo',
};
const DOW_ORDER = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const DEVICE_PT: Record<string, string> = { MOBILE: 'Celular', DESKTOP: 'Computador', TABLET: 'Tablet', CONNECTED_TV: 'TV', OTHER: 'Outro' };
const AGE_PT: Record<string, string> = {
  AGE_RANGE_18_24: '18-24', AGE_RANGE_25_34: '25-34', AGE_RANGE_35_44: '35-44', AGE_RANGE_45_54: '45-54',
  AGE_RANGE_55_64: '55-64', AGE_RANGE_65_UP: '65+', AGE_RANGE_UNDETERMINED: 'Indefinida',
};
const GENDER_PT: Record<string, string> = { MALE: 'Masculino', FEMALE: 'Feminino', UNDETERMINED: 'Indefinido' };
const PLACEMENT_PT: Record<string, string> = {
  YOUTUBE_CHANNEL: 'Canal do YouTube', YOUTUBE_VIDEO: 'Vídeo do YouTube', WEBSITE: 'Site', MOBILE_APPLICATION: 'App',
  MOBILE_APP_CATEGORY: 'Categoria de app', GOOGLE_PRODUCTS: 'Produto Google',
};
// Device do Google -> device_type gravado pelo rastreamento
const DEVICE_TO_TRACKING: Record<string, string> = { MOBILE: 'mobile', DESKTOP: 'desktop', TABLET: 'tablet' };

function add(map: Map<string, Row>, key: string, label: string, m: any) {
  const cur = map.get(key) || { key, label, impressions: 0, clicks: 0, cost: 0, views: 0 };
  cur.impressions += Number(m?.impressions || 0);
  cur.clicks += Number(m?.clicks || 0);
  cur.cost += Number(m?.costMicros || 0) / 1_000_000;
  cur.views += Number(m?.videoTrueviewViews || 0);
  map.set(key, cur);
}

const list = (m: Map<string, Row>) => Array.from(m.values());

export async function getDeliveryInsights(startDate: string, endDate: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) throw new Error('Data inválida.');
  const W = `segments.date BETWEEN '${startDate}' AND '${endDate}'`;
  const accounts = await listLiveAccounts();

  const network = new Map<string, Row>();
  const hour = new Map<string, Row>();
  const dow = new Map<string, Row>();
  const device = new Map<string, Row>();
  const region = new Map<string, Row>();
  const age = new Map<string, Row>();
  const gender = new Map<string, Row>();
  const placements = new Map<string, Row & { type: string; url: string; account: string }>();
  const campaignIds = new Set<string>();
  let q25w = 0, q100w = 0, videoImpr = 0;
  const errors: string[] = [];
  const regionNames = new Map<string, string>();

  await Promise.all(
    accounts.map(async (acc: any) => {
      try {
        const run = (query: string) => gaqlForAccount(acc, query);
        const [net, hr, dw, dev, geo, ag, gd, grp, det] = await Promise.all([
          run(`SELECT campaign.id, segments.ad_network_type, metrics.impressions, metrics.clicks, metrics.cost_micros,
                      metrics.video_trueview_views, metrics.video_quartile_p25_rate, metrics.video_quartile_p100_rate
               FROM campaign WHERE ${W}`),
          run(`SELECT segments.hour, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.video_trueview_views FROM campaign WHERE ${W}`),
          run(`SELECT segments.day_of_week, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.video_trueview_views FROM campaign WHERE ${W}`),
          run(`SELECT segments.device, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.video_trueview_views FROM campaign WHERE ${W}`),
          run(`SELECT segments.geo_target_region, metrics.impressions, metrics.clicks, metrics.cost_micros FROM geographic_view WHERE ${W}`),
          run(`SELECT ad_group_criterion.age_range.type, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.video_trueview_views FROM age_range_view WHERE ${W}`),
          run(`SELECT ad_group_criterion.gender.type, metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.video_trueview_views FROM gender_view WHERE ${W}`),
          run(`SELECT group_placement_view.display_name, group_placement_view.placement_type, group_placement_view.target_url,
                      metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.video_trueview_views
               FROM group_placement_view WHERE ${W} ORDER BY metrics.cost_micros DESC LIMIT 60`),
          run(`SELECT detail_placement_view.display_name, detail_placement_view.placement_type, detail_placement_view.target_url,
                      metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.video_trueview_views
               FROM detail_placement_view WHERE ${W} ORDER BY metrics.cost_micros DESC LIMIT 60`),
        ]);

        for (const r of net) {
          campaignIds.add(String(r.campaign.id));
          const t = r.segments.adNetworkType || 'UNKNOWN';
          add(network, t, NETWORK_PT[t] || t, r.metrics);
          const impr = Number(r.metrics?.impressions || 0);
          if (r.metrics?.videoQuartileP25Rate != null && impr > 0) {
            q25w += Number(r.metrics.videoQuartileP25Rate) * impr;
            q100w += Number(r.metrics.videoQuartileP100Rate || 0) * impr;
            videoImpr += impr;
          }
        }
        for (const r of hr) add(hour, String(r.segments.hour), `${String(r.segments.hour).padStart(2, '0')}h`, r.metrics);
        for (const r of dw) add(dow, r.segments.dayOfWeek, DOW_PT[r.segments.dayOfWeek] || r.segments.dayOfWeek, r.metrics);
        for (const r of dev) add(device, r.segments.device, DEVICE_PT[r.segments.device] || r.segments.device, r.metrics);
        for (const r of geo) {
          const rn = r.segments?.geoTargetRegion;
          if (rn) add(region, rn, rn, r.metrics);
        }
        for (const r of ag) {
          const t = r.adGroupCriterion?.ageRange?.type;
          if (t) add(age, t, AGE_PT[t] || t, r.metrics);
        }
        for (const r of gd) {
          const t = r.adGroupCriterion?.gender?.type;
          if (t) add(gender, t, GENDER_PT[t] || t, r.metrics);
        }
        for (const [rows, view] of [[grp, 'groupPlacementView'], [det, 'detailPlacementView']] as const) {
          for (const r of rows) {
            const v = r[view];
            const key = `${v.placementType}:${v.targetUrl || v.displayName}`;
            const cur = placements.get(key) || {
              key, label: v.displayName || v.targetUrl, type: PLACEMENT_PT[v.placementType] || v.placementType,
              url: v.targetUrl || '', account: acc.label, impressions: 0, clicks: 0, cost: 0, views: 0,
            };
            cur.impressions += Number(r.metrics?.impressions || 0);
            cur.clicks += Number(r.metrics?.clicks || 0);
            cur.cost += Number(r.metrics?.costMicros || 0) / 1_000_000;
            cur.views += Number(r.metrics?.videoTrueviewViews || 0);
            placements.set(key, cur);
          }
        }
        // nomes das regiões (uma consulta só por conta)
        const regionIds = geo.map((r: any) => r.segments?.geoTargetRegion).filter(Boolean);
        const missing = Array.from(new Set(regionIds)).filter((id) => !regionNames.has(id as string));
        if (missing.length) {
          const names = await run(
            `SELECT geo_target_constant.resource_name, geo_target_constant.name FROM geo_target_constant
             WHERE geo_target_constant.resource_name IN (${missing.map((m) => `'${m}'`).join(', ')})`
          );
          for (const n of names) regionNames.set(n.geoTargetConstant.resourceName, n.geoTargetConstant.name);
        }
      } catch (err: any) {
        errors.push(`${acc.label}: ${err.message}`);
      }
    })
  );

  for (const r of region.values()) {
    const name = regionNames.get(r.key);
    r.label = name ? name.replace(/^State of /, '').replace(/^Federal District$/, 'Distrito Federal') : r.key.replace('geoTargetConstants/', 'região ');
  }

  // ---- Vendas reais das campanhas das contas conectadas ----
  const ids = Array.from(campaignIds);
  let sales: any[] = [];
  if (ids.length) {
    sales = await d1Query(
      `SELECT __BRL__ AS value, device_type, COALESCE(geo_region, customer_state) AS regiao,
              CAST(strftime('%H', datetime(created_at, '-3 hours')) AS INTEGER) AS hora,
              CAST(strftime('%w', datetime(created_at, '-3 hours')) AS INTEGER) AS dow
       FROM purchases
       WHERE event_name = 'purchase' AND utm_campaign IN (${ids.map(() => '?').join(', ')})
         AND datetime(created_at, '-3 hours') BETWEEN ? AND ?`,
      [...ids, `${startDate} 00:00:00`, `${endDate} 23:59:59`]
    );
  }
  const attach = (map: Map<string, Row>, keyOf: (s: any) => string | null) => {
    for (const s of sales) {
      const k = keyOf(s);
      if (k == null) continue;
      const row = map.get(k);
      if (!row) continue;
      row.sales = (row.sales || 0) + 1;
      row.revenue = (row.revenue || 0) + (Number(s.value) || 0);
    }
  };
  attach(hour, (s) => String(s.hora));
  attach(dow, (s) => DOW_ORDER[(Number(s.dow) + 6) % 7]); // strftime %w: 0 = domingo
  attach(device, (s) => Object.keys(DEVICE_TO_TRACKING).find((k) => DEVICE_TO_TRACKING[k] === String(s.device_type || '').toLowerCase()) || null);
  // região: a venda traz o nome (ou sigla) do estado; casa sem acento com o nome do Google
  const norm = (v: string) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
  const UF: Record<string, string> = {
    ac: 'acre', al: 'alagoas', ap: 'amapa', am: 'amazonas', ba: 'bahia', ce: 'ceara', df: 'distrito federal',
    es: 'espirito santo', go: 'goias', ma: 'maranhao', mt: 'mato grosso', ms: 'mato grosso do sul', mg: 'minas gerais',
    pa: 'para', pb: 'paraiba', pr: 'parana', pe: 'pernambuco', pi: 'piaui', rj: 'rio de janeiro', rn: 'rio grande do norte',
    rs: 'rio grande do sul', ro: 'rondonia', rr: 'roraima', sc: 'santa catarina', sp: 'sao paulo', se: 'sergipe', to: 'tocantins',
  };
  const regionByName = new Map(list(region).map((r) => [norm(r.label), r.key]));
  attach(region, (s) => {
    const raw = norm(String(s.regiao || ''));
    return regionByName.get(UF[raw] || raw) || null;
  });

  const totals = list(network).reduce(
    (a, r) => ({ impressions: a.impressions + r.impressions, clicks: a.clicks + r.clicks, cost: a.cost + r.cost, views: a.views + r.views }),
    { impressions: 0, clicks: 0, cost: 0, views: 0 }
  );
  const salesCount = sales.length;
  const revenue = sales.reduce((a, s) => a + (Number(s.value) || 0), 0);

  return {
    totals: {
      ...totals,
      sales: salesCount,
      revenue,
      cpm: totals.impressions ? (totals.cost / totals.impressions) * 1000 : 0,
      cpc: totals.clicks ? totals.cost / totals.clicks : 0,
      ctr: totals.impressions ? (totals.clicks / totals.impressions) * 100 : 0,
      view_rate: totals.impressions ? (totals.views / totals.impressions) * 100 : 0,
      hook_rate: videoImpr ? (q25w / videoImpr) * 100 : 0,
      complete_rate: videoImpr ? (q100w / videoImpr) * 100 : 0,
      cpa: salesCount ? totals.cost / salesCount : 0,
      roas: totals.cost ? revenue / totals.cost : 0,
    },
    network: list(network).sort((a, b) => b.cost - a.cost),
    hour: Array.from({ length: 24 }, (_, h) => hour.get(String(h)) || { key: String(h), label: `${String(h).padStart(2, '0')}h`, impressions: 0, clicks: 0, cost: 0, views: 0 }),
    day_of_week: DOW_ORDER.map((d) => dow.get(d) || { key: d, label: DOW_PT[d], impressions: 0, clicks: 0, cost: 0, views: 0 }),
    device: list(device).sort((a, b) => b.cost - a.cost),
    region: list(region).sort((a, b) => b.cost - a.cost).slice(0, 27),
    age: list(age).sort((a, b) => a.label.localeCompare(b.label)),
    gender: list(gender).sort((a, b) => b.cost - a.cost),
    placements: Array.from(placements.values()).sort((a, b) => b.cost - a.cost).slice(0, 80),
    accounts: accounts.length,
    errors,
  };
}
