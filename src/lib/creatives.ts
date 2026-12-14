/**
 * Ranking de criativos por VENDA REAL.
 *
 * O anúncio manda utm_content={creative} (id do anúncio no Google), então cada
 * venda do rastreamento aponta pro anúncio exato. Nas contas conectadas, o
 * anúncio vira o VÍDEO do YouTube que ele usa — o mesmo vídeo rodando em várias
 * campanhas/contas soma num criativo só. Vendas de contas não conectadas
 * aparecem pelo id do anúncio (rótulo = utm_source), sem gasto.
 */
import { d1Query } from './d1';
import { gaqlForAccount, listLiveAccounts } from './google-ads-d1';

export type Creative = {
  key: string; // "yt:<videoId>" ou "ad:<adId>"
  videoId: string | null;
  title: string;
  thumbnail: string | null;
  adIds: string[];
  accounts: string[];
  campaigns: number;
  /** ids das campanhas em que o criativo roda — usado para o filtro por produto */
  campaignIds: string[];
  headlines: string[];
  products: string[];
  cost: number;
  impressions: number;
  clicks: number;
  views: number;
  hook_rate: number; // % que assistiu 25% do vídeo
  p50_rate: number;  // % que assistiu metade
  p75_rate: number;  // % que assistiu 75%
  complete_rate: number;
  /** Dados públicos do vídeo no YouTube (YouTube Data API, com a chave GOOGLE_API_KEY). null quando não deu para consultar. */
  duracaoSeg: number | null;
  ytViews: number | null;
  enviadoEm: string | null;
  /** true = o YouTube não devolve mais o vídeo (removido ou privado) ou ele foi rejeitado: o anúncio não entrega. */
  foraDoAr: boolean;
  ctr: number;
  sales: number;
  revenue: number;
  cpa: number | null;
  roas: number | null;
  connected: boolean;
  /** Só com { comDias: true }: série diária da janela (período + 10 dias antes de hoje). [gasto, impressões, cliques, vendas, faturamento, views] */
  dias?: Record<string, number[]>;
};

const titleCache = new Map<string, string>();

async function youtubeTitle(videoId: string): Promise<string | null> {
  if (titleCache.has(videoId)) return titleCache.get(videoId)!;
  try {
    const res = await fetch(`https://www.youtube.com/oembed?format=json&url=https://youtu.be/${videoId}`, { cache: 'no-store' });
    if (!res.ok) return null;
    const body = await res.json();
    if (body?.title) titleCache.set(videoId, body.title);
    return body?.title ?? null;
  } catch {
    return null;
  }
}

type Acc = Omit<Creative, 'hook_rate' | 'p50_rate' | 'p75_rate' | 'complete_rate' | 'ctr' | 'cpa' | 'roas' | 'campaignIds'> & {
  _p25: number; // soma de p25 * impressões (média ponderada)
  _p50: number;
  _p75: number;
  _p100: number;
  _campaigns: Set<string>;
  _dias: Record<string, number[]>;
};

function blank(key: string, title: string, videoId: string | null): Acc {
  return {
    key, videoId, title,
    thumbnail: videoId ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : null,
    adIds: [], accounts: [], campaigns: 0, headlines: [], products: [],
    cost: 0, impressions: 0, clicks: 0, views: 0, sales: 0, revenue: 0, connected: !!videoId,
    duracaoSeg: null, ytViews: null, enviadoEm: null, foraDoAr: false,
    _p25: 0, _p50: 0, _p75: 0, _p100: 0, _campaigns: new Set(), _dias: {},
  };
}

/** "PT3M34S" -> 214 segundos. */
function segundosDaDuracao(iso: string | undefined): number | null {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(String(iso || ''));
  return m ? (Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)) : null;
}

type DadosYt = { duracaoSeg: number | null; ytViews: number | null; enviadoEm: string | null; foraDoAr: boolean };

/**
 * Dados públicos dos vídeos no YouTube (duração, visualizações, data de envio e se ainda está no ar). Não precisa conectar canal:
 * usa a chave GOOGLE_API_KEY do painel, que só aceita chamadas vindas do servidor. Sem chave, sem resposta ou fora do servidor
 * devolve um mapa vazio e a tela segue sem esses dados (nunca marca "fora do ar" por falha de consulta).
 */
async function dadosDoYoutube(ids: string[]): Promise<Map<string, DadosYt>> {
  const saida = new Map<string, DadosYt>();
  const unicos = [...new Set(ids)].slice(0, 200);
  if (!unicos.length) return saida;
  const key = String((await d1Query("SELECT value FROM kv_config WHERE key = 'GOOGLE_API_KEY'"))[0]?.value || '');
  if (!key) return saida;
  for (let i = 0; i < unicos.length; i += 50) {
    const lote = unicos.slice(i, i + 50);
    try {
      const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=status,contentDetails,statistics,snippet&maxResults=50&id=${lote.join(',')}&key=${encodeURIComponent(key)}`, { cache: 'no-store' });
      if (!res.ok) return new Map();
      const itens: any[] = (await res.json())?.items || [];
      const vistos = new Set<string>();
      for (const it of itens) {
        vistos.add(String(it.id));
        const fora = ['rejected', 'deleted', 'failed'].includes(it.status?.uploadStatus) || it.status?.privacyStatus === 'private';
        saida.set(String(it.id), {
          duracaoSeg: segundosDaDuracao(it.contentDetails?.duration), ytViews: it.statistics?.viewCount != null ? Number(it.statistics.viewCount) : null,
          enviadoEm: it.snippet?.publishedAt ? String(it.snippet.publishedAt).slice(0, 10) : null, foraDoAr: fora,
        });
      }
      for (const id of lote) if (!vistos.has(id)) saida.set(id, { duracaoSeg: null, ytViews: null, enviadoEm: null, foraDoAr: true });
    } catch { return new Map(); }
  }
  return saida;
}

function somaNoDia(c: Acc, dia: string, i: number, v: number) {
  const d = c._dias[dia] ?? (c._dias[dia] = [0, 0, 0, 0, 0, 0]);
  d[i] += v;
}

/**
 * comDias: lê também os 10 dias antes de hoje (mesma consulta, com segments.date) para a tela mostrar hoje × ontem × 7 dias
 * e o selo "cansando". Os totais continuam só do período pedido.
 * shortcut: googleAds:search sem paginação devolve até 10.000 linhas por conta; com a data, conta muito grande pode cortar. Paginar se acontecer.
 */
export async function getCreativeRanking(startDate: string, endDate: string, opts: { comDias?: boolean } = {}) {
  const errors: string[] = [];
  const hojeBrt = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
  const dezAntes = new Date(Date.parse(hojeBrt + 'T00:00:00Z') - 10 * 86400_000).toISOString().slice(0, 10);
  const ini = opts.comDias && dezAntes < startDate ? dezAntes : startDate;
  const fim = opts.comDias && hojeBrt > endDate ? hojeBrt : endDate;
  const noPeriodo = (dia: string | undefined) => !dia || (dia >= startDate && dia <= endDate);
  const byKey = new Map<string, Acc>();
  const adToKey = new Map<string, string>();

  const accounts = await listLiveAccounts();
  await Promise.all(
    accounts.map(async (acc: any) => {
      try {
        const [ads, assets] = await Promise.all([
          gaqlForAccount(
            acc,
            `SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, campaign.id,${opts.comDias ? ' segments.date,' : ''}
                    ad_group_ad.ad.demand_gen_video_responsive_ad.videos,
                    ad_group_ad.ad.demand_gen_video_responsive_ad.headlines,
                    ad_group_ad.ad.video_responsive_ad.videos,
                    ad_group_ad.ad.video_responsive_ad.headlines,
                    metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.video_trueview_views,
                    metrics.video_quartile_p25_rate, metrics.video_quartile_p50_rate, metrics.video_quartile_p75_rate, metrics.video_quartile_p100_rate
             FROM ad_group_ad
             WHERE segments.date BETWEEN '${ini}' AND '${fim}' AND metrics.impressions > 0`
          ),
          gaqlForAccount(
            acc,
            `SELECT asset.resource_name, asset.youtube_video_asset.youtube_video_id, asset.youtube_video_asset.youtube_video_title
             FROM asset WHERE asset.type = 'YOUTUBE_VIDEO'`
          ),
        ]);
        const videoOf = new Map<string, { id: string; title?: string }>();
        for (const a of assets) {
          const y = a.asset?.youtubeVideoAsset;
          if (y?.youtubeVideoId) videoOf.set(a.asset.resourceName, { id: y.youtubeVideoId, title: y.youtubeVideoTitle });
        }
        for (const r of ads) {
          const ad = r.adGroupAd?.ad ?? {};
          const rich = ad.demandGenVideoResponsiveAd ?? ad.videoResponsiveAd ?? {};
          const v = (rich.videos ?? []).map((x: any) => videoOf.get(x.asset)).find(Boolean);
          const key = v ? `yt:${v.id}` : `ad:${ad.id}`;
          const c = byKey.get(key) ?? blank(key, v?.title || ad.name || `Anúncio ${ad.id}`, v?.id ?? null);
          const m = r.metrics ?? {};
          const impr = Number(m.impressions || 0);
          const dia: string | undefined = r.segments?.date;
          adToKey.set(String(ad.id), key);
          byKey.set(key, c);
          if (opts.comDias && dia) {
            somaNoDia(c, dia, 0, Number(m.costMicros || 0) / 1_000_000);
            somaNoDia(c, dia, 1, impr);
            somaNoDia(c, dia, 2, Number(m.clicks || 0));
            somaNoDia(c, dia, 5, Number(m.videoTrueviewViews || 0));
          }
          if (!noPeriodo(dia)) continue;
          c.cost += Number(m.costMicros || 0) / 1_000_000;
          c.impressions += impr;
          c.clicks += Number(m.clicks || 0);
          c.views += Number(m.videoTrueviewViews || 0);
          c._p25 += Number(m.videoQuartileP25Rate || 0) * impr;
          c._p50 += Number(m.videoQuartileP50Rate || 0) * impr;
          c._p75 += Number(m.videoQuartileP75Rate || 0) * impr;
          c._p100 += Number(m.videoQuartileP100Rate || 0) * impr;
          if (!c.adIds.includes(String(ad.id))) c.adIds.push(String(ad.id));
          if (!c.accounts.includes(acc.label)) c.accounts.push(acc.label);
          c._campaigns.add(String(r.campaign?.id));
          for (const h of rich.headlines ?? []) if (h.text && c.headlines.length < 5 && !c.headlines.includes(h.text)) c.headlines.push(h.text);
          c.connected = true;
        }
      } catch (err: any) {
        errors.push(`${acc.label}: ${err.message}`);
      }
    })
  );

  // Vendas reais por anúncio (utm_content = id do anúncio).
  const sales = await d1Query(
    // Alguns checkouts devolvem utm_content como "<id do anúncio>::<gclid>::" — fica só o id.
    `SELECT CASE WHEN instr(utm_content, '::') > 0 THEN substr(utm_content, 1, instr(utm_content, '::') - 1)
                 ELSE utm_content END AS ad,
            substr(datetime(created_at, '-3 hours'), 1, 10) AS d,
            MAX(utm_source) AS src, GROUP_CONCAT(DISTINCT product_name) AS products,
            COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v
     FROM purchases
     WHERE event_name = 'purchase' AND utm_content IS NOT NULL AND utm_content != ''
       AND datetime(created_at, '-3 hours') BETWEEN ? AND ?
     GROUP BY ad, d`,
    [`${ini} 00:00:00`, `${fim} 23:59:59`]
  );
  for (const s of sales) {
    const ad = String(s.ad);
    const key = adToKey.get(ad) ?? `ad:${ad}`;
    const c = byKey.get(key) ?? blank(key, s.src ? `${s.src}` : `Anúncio ${ad}`, null);
    byKey.set(key, c);
    if (opts.comDias) { somaNoDia(c, String(s.d), 3, Number(s.n) || 0); somaNoDia(c, String(s.d), 4, Number(s.v) || 0); }
    if (!noPeriodo(String(s.d))) continue;
    c.sales += Number(s.n) || 0;
    c.revenue += Number(s.v) || 0;
    if (!c.adIds.includes(ad)) c.adIds.push(ad);
    for (const p of String(s.products || '').split(',')) if (p && !c.products.includes(p)) c.products.push(p);
  }

  // Títulos do YouTube (o asset quase nunca traz o título).
  // Com a janela maior, entra criativo que só rodou fora do período: fica fora do ranking (igual a sem comDias).
  for (const [k, c] of byKey) if (c.impressions === 0 && c.sales === 0) byKey.delete(k);

  const needTitle = Array.from(byKey.values()).filter((c) => c.videoId && (!c.title || c.title.startsWith('Anúncio') || c.title === 'AD UNICO'));
  await Promise.all(needTitle.slice(0, 60).map(async (c) => {
    const t = await youtubeTitle(c.videoId!);
    if (t) c.title = t;
  }));

  // Só os vídeos que gastaram ou venderam no período: não vale consultar o YouTube por vídeo sem movimento.
  const yt = await dadosDoYoutube(Array.from(byKey.values()).filter((c) => c.videoId && (c.cost > 0 || c.sales > 0)).map((c) => c.videoId!));

  const creatives: Creative[] = Array.from(byKey.values()).map(({ _p25, _p50, _p75, _p100, _campaigns, _dias, ...c }) => ({
    ...c,
    ...(opts.comDias ? { dias: _dias } : {}),
    ...(c.videoId && yt.get(c.videoId) ? yt.get(c.videoId)! : {}),
    campaigns: _campaigns.size,
    campaignIds: Array.from(_campaigns),
    hook_rate: c.impressions ? (_p25 / c.impressions) * 100 : 0,
    p50_rate: c.impressions ? (_p50 / c.impressions) * 100 : 0,
    p75_rate: c.impressions ? (_p75 / c.impressions) * 100 : 0,
    complete_rate: c.impressions ? (_p100 / c.impressions) * 100 : 0,
    ctr: c.impressions ? (c.clicks / c.impressions) * 100 : 0,
    cpa: c.sales && c.cost ? c.cost / c.sales : null,
    roas: c.cost ? c.revenue / c.cost : null,
  }));
  creatives.sort((a, b) => b.revenue - a.revenue || b.sales - a.sales || b.cost - a.cost);

  return { creatives, accounts: accounts.length, errors };
}
