/**
 * Métricas do TikTok Ads — parte PURA (sem banco, sem rede), para poder ser testada sozinha
 * (scripts/teste-tiktok-metricas.ts). Nomes dos campos conferidos em docs/tiktok-metricas.md.
 *
 * Regra: o que é contagem ou dinheiro é SOMADO; taxa (CTR, CPC, CPM, CPA, frequência, tempo médio)
 * é sempre CALCULADA a partir das somas, nunca somada.
 */

/** Orçamento diário editável pelo painel: o fixo e o "diário dinâmico" das campanhas Smart+ (09/11/2026: antes só o fixo,
 *  e a Smart+ aparecia "N/A" sem botão de editar). */
export const MODO_DIARIO_SMART = 'BUDGET_MODE_DYNAMIC_DAILY_BUDGET';
export const ehOrcamentoDiario = (modo: string | null | undefined) => modo === 'BUDGET_MODE_DAY' || modo === MODO_DIARIO_SMART;

/** Métricas pedidas ao /report/integrated/get/ (BASIC, AUCTION_AD, por ad_id + stat_time_day). */
export const METRICAS_RELATORIO = [
  // atributos (só valem no nível de anúncio)
  'campaign_name', 'campaign_id', 'adgroup_name', 'adgroup_id', 'ad_name',
  // base
  'spend', 'impressions', 'clicks', 'ctr', 'cpc', 'cpm', 'reach', 'frequency', 'cost_per_1000_reached',
  // vídeo
  'video_play_actions', 'video_watched_2s', 'video_watched_6s', 'average_video_play',
  'video_views_p25', 'video_views_p50', 'video_views_p75', 'video_views_p100',
  // engajamento
  'likes', 'comments', 'shares', 'follows', 'profile_visits', 'clicks_on_music_disc',
  'engagements', 'engaged_view', 'engaged_view_15s', 'paid_engaged_view',
  // conversões (otimização da campanha)
  'conversion', 'cost_per_conversion', 'conversion_rate', 'real_time_conversion',
  'result', 'cost_per_result', 'result_rate', 'real_time_result', 'secondary_goal_result',
  // eventos do pixel / site
  'complete_payment', 'value_per_complete_payment', 'total_complete_payment_rate', 'total_purchase_value',
  'total_pageview', 'page_content_view_events', 'total_view_content', 'web_event_add_to_cart',
  'purchase', 'registration', 'sales_lead', 'onsite_shopping', 'total_onsite_shopping_value',
  'vta_conversion', 'cta_conversion', 'vta_purchase', 'cta_purchase',
] as const;

/** Métrica do relatório → coluna própria em upfiy_tiktok_daily (somáveis). */
export const COLUNAS: Record<string, string> = {
  spend: 'spend',
  impressions: 'impressions',
  clicks: 'clicks',
  reach: 'reach',
  conversion: 'conversions',
  result: 'results',
  video_play_actions: 'video_plays',
  video_watched_2s: 'video_views_2s',
  video_watched_6s: 'video_views_6s',
  video_views_p25: 'video_p25',
  video_views_p50: 'video_p50',
  video_views_p75: 'video_p75',
  video_views_p100: 'video_p100',
  likes: 'likes',
  comments: 'comments',
  shares: 'shares',
  follows: 'follows',
  profile_visits: 'profile_visits',
  complete_payment: 'complete_payment',
};
export const NOMES_COLUNAS = [...Object.values(COLUNAS), 'video_watch_time', 'complete_payment_value'];

const ATRIBUTOS = new Set(['campaign_name', 'campaign_id', 'adgroup_name', 'adgroup_id', 'ad_name']);
/** Taxas e médias: não se somam (são recalculadas na leitura). */
const NAO_SOMAVEL = /(rate|^cost_per|^cpc$|^cpm$|^ctr$|frequency|average|value_per)/;

export type Somas = Record<string, number>;

export type LinhaDiaria = {
  advertiser_id: string;
  ad_id: string;
  date: string; // AAAA-MM-DD no fuso da conta
  campaign_id: string;
  adgroup_id: string;
  campaign_name: string;
  adgroup_name: string;
  ad_name: string;
  currency: string | null;
  colunas: Somas; // nome da coluna → valor
  extras: Somas; // demais métricas somáveis (vão para metrics_json; só as diferentes de zero)
};

/** "12.5" → 12.5; "-", "", null → 0 (o TikTok devolve números como texto e "-" quando não há dado). */
export function numero(v: unknown): number {
  if (v == null || v === '' || v === '-') return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

/** Uma linha do relatório ({ dimensions, metrics }) → linha da tabela diária. null se faltar ad_id ou dia. */
export function parsearLinha(r: any, advertiserId: string, currency: string | null): LinhaDiaria | null {
  const d = r?.dimensions ?? {};
  const m = r?.metrics ?? {};
  const adId = String(d.ad_id ?? '').trim();
  const date = String(d.stat_time_day ?? '').slice(0, 10);
  if (!adId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const colunas: Somas = {};
  for (const [metrica, coluna] of Object.entries(COLUNAS)) colunas[coluna] = numero(m[metrica]);
  // tempo médio vira tempo TOTAL (somável): médio × reproduções. Valor por compra vira valor total.
  colunas.video_watch_time = numero(m.average_video_play) * numero(m.video_play_actions);
  colunas.complete_payment_value = numero(m.value_per_complete_payment) * numero(m.complete_payment);
  const extras: Somas = {};
  for (const [k, v] of Object.entries(m)) {
    if (ATRIBUTOS.has(k) || k in COLUNAS || NAO_SOMAVEL.test(k)) continue;
    const n = numero(v);
    if (n !== 0) extras[k] = n;
  }
  return {
    advertiser_id: advertiserId,
    ad_id: adId,
    date,
    campaign_id: String(m.campaign_id ?? ''),
    adgroup_id: String(m.adgroup_id ?? ''),
    campaign_name: String(m.campaign_name ?? ''),
    adgroup_name: String(m.adgroup_name ?? ''),
    ad_name: String(m.ad_name ?? ''),
    currency,
    colunas,
    extras,
  };
}

/** Soma b em a (novo objeto). */
export function somar(a: Somas, b: Somas): Somas {
  const out: Somas = { ...a };
  for (const [k, v] of Object.entries(b)) out[k] = (out[k] ?? 0) + (Number(v) || 0);
  return out;
}

const div = (a: number, b: number) => (b > 0 ? a / b : null);

export type Derivadas = {
  ctr: number | null; // %
  cpc: number | null;
  cpm: number | null;
  cpaTikTok: number | null; // gasto ÷ conversões do TikTok
  custoPorResultado: number | null;
  taxaConversao: number | null; // % conversões ÷ cliques
  frequencia: number | null; // impressões ÷ alcance (alcance somado por dia: aproximado)
  custoPorMilAlcance: number | null;
  tempoMedioVideo: number | null; // segundos por reprodução
  taxa2s: number | null; // % reproduções de 2s ÷ impressões
  taxa6s: number | null;
  conclusao: number | null; // % assistiram 100% ÷ reproduções
  engajamento: number; // curtidas + comentários + compart. + seguidores + visitas ao perfil
  taxaEngajamento: number | null; // % engajamento ÷ impressões
  valorTikTok: number; // valor de compra completa que o TikTok atribui
  roasTikTok: number | null;
};

/** Taxas calculadas a partir das somas (nunca da soma de taxas). */
export function derivar(s: Somas): Derivadas {
  const g = (k: string) => s[k] ?? 0;
  const engajamento = g('likes') + g('comments') + g('shares') + g('follows') + g('profile_visits');
  const pct = (v: number | null) => (v == null ? null : v * 100);
  return {
    ctr: pct(div(g('clicks'), g('impressions'))),
    cpc: div(g('spend'), g('clicks')),
    cpm: g('impressions') > 0 ? (g('spend') / g('impressions')) * 1000 : null,
    cpaTikTok: div(g('spend'), g('conversions')),
    custoPorResultado: div(g('spend'), g('results')),
    taxaConversao: pct(div(g('conversions'), g('clicks'))),
    frequencia: div(g('impressions'), g('reach')),
    custoPorMilAlcance: g('reach') > 0 ? (g('spend') / g('reach')) * 1000 : null,
    tempoMedioVideo: div(g('video_watch_time'), g('video_plays')),
    taxa2s: pct(div(g('video_views_2s'), g('impressions'))),
    taxa6s: pct(div(g('video_views_6s'), g('impressions'))),
    conclusao: pct(div(g('video_p100'), g('video_plays'))),
    engajamento,
    taxaEngajamento: pct(div(engajamento, g('impressions'))),
    valorTikTok: g('complete_payment_value'),
    roasTikTok: div(g('complete_payment_value'), g('spend')),
  };
}

/** Datas [inicio, fim] (AAAA-MM-DD) em pedaços de no máximo `max` dias (o TikTok limita o período por pedido). */
export function fatiarDatas(inicio: string, fim: string, max = 30): [string, string][] {
  const out: [string, string][] = [];
  const dia = 86_400_000;
  let a = Date.parse(`${inicio}T00:00:00Z`);
  const z = Date.parse(`${fim}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(z) || a > z) return out;
  while (a <= z) {
    const b = Math.min(z, a + (max - 1) * dia);
    out.push([new Date(a).toISOString().slice(0, 10), new Date(b).toISOString().slice(0, 10)]);
    a = b + dia;
  }
  return out;
}

/** Hoje (AAAA-MM-DD) no fuso da conta; fuso inválido cai em São Paulo. */
export function hojeNoFuso(timezone: string | null, agora = new Date()): string {
  const f = (tz: string) => new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(agora);
  try { return f(timezone || 'America/Sao_Paulo'); } catch { return f('America/Sao_Paulo'); }
}

// ─── SQL (SQLite/D1). Fica aqui para o autoteste rodar o mesmo texto num SQLite em memória. ──

export const SQL_TABELA_DIARIA = `CREATE TABLE IF NOT EXISTS upfiy_tiktok_daily (
  advertiser_id TEXT NOT NULL,
  ad_id TEXT NOT NULL,
  date TEXT NOT NULL,
  campaign_id TEXT,
  adgroup_id TEXT,
  campaign_name TEXT,
  adgroup_name TEXT,
  ad_name TEXT,
  currency TEXT,
  ${NOMES_COLUNAS.map((c) => `${c} REAL DEFAULT 0`).join(',\n  ')},
  metrics_json TEXT,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (advertiser_id, ad_id, date)
)`;
export const SQL_INDICES_DIARIA = [
  'CREATE INDEX IF NOT EXISTS idx_tiktok_daily_conta_dia ON upfiy_tiktok_daily (advertiser_id, date)',
  'CREATE INDEX IF NOT EXISTS idx_tiktok_daily_campanha ON upfiy_tiktok_daily (campaign_id, date)',
];

export const SQL_TABELA_ENTIDADES = `CREATE TABLE IF NOT EXISTS upfiy_tiktok_entities (
  advertiser_id TEXT NOT NULL,
  level TEXT NOT NULL,
  id TEXT NOT NULL,
  campaign_id TEXT,
  adgroup_id TEXT,
  name TEXT,
  operation_status TEXT,
  secondary_status TEXT,
  budget REAL,
  budget_mode TEXT,
  bid_type TEXT,
  bid_price REAL,
  optimization_goal TEXT,
  placements TEXT,
  updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (advertiser_id, level, id)
)`;

const CAMPOS_TEXTO = ['advertiser_id', 'ad_id', 'date', 'campaign_id', 'adgroup_id', 'campaign_name', 'adgroup_name', 'ad_name', 'currency'];
const TODOS_CAMPOS = [...CAMPOS_TEXTO, ...NOMES_COLUNAS, 'metrics_json'];

/** Upsert de várias linhas com UM parâmetro (JSON): o D1 aceita só 100 parâmetros por consulta. */
export const SQL_UPSERT_DIARIA = `INSERT INTO upfiy_tiktok_daily (${TODOS_CAMPOS.join(', ')}, updated_at)
SELECT ${TODOS_CAMPOS.map((c) => `json_extract(value, '$.${c}')`).join(', ')}, CURRENT_TIMESTAMP
FROM json_each(?) WHERE true
ON CONFLICT(advertiser_id, ad_id, date) DO UPDATE SET
  ${TODOS_CAMPOS.filter((c) => !['advertiser_id', 'ad_id', 'date'].includes(c)).map((c) => `${c} = excluded.${c}`).join(', ')},
  updated_at = CURRENT_TIMESTAMP`;

export function paramUpsert(linhas: LinhaDiaria[]): string {
  return JSON.stringify(linhas.map((l) => ({
    advertiser_id: l.advertiser_id, ad_id: l.ad_id, date: l.date, campaign_id: l.campaign_id, adgroup_id: l.adgroup_id,
    campaign_name: l.campaign_name, adgroup_name: l.adgroup_name, ad_name: l.ad_name, currency: l.currency,
    ...l.colunas, metrics_json: JSON.stringify(l.extras),
  })));
}

/** Linha lida do banco → somas (colunas + extras do metrics_json). */
export function somasDaLinha(r: Record<string, unknown>): Somas {
  const s: Somas = {};
  for (const c of NOMES_COLUNAS) s[c] = numero(r[c]);
  try {
    const extras = JSON.parse(String(r.metrics_json || '{}'));
    for (const [k, v] of Object.entries(extras)) s[k] = (s[k] ?? 0) + numero(v);
  } catch { /* json quebrado: fica só com as colunas */ }
  return s;
}

// ─── Agregação por nível (campanha → grupo → anúncio) ──────────────────────────

export type NivelMetrica = 'campanha' | 'grupo' | 'anuncio';
/** Somas que são dinheiro: convertidas para reais com o fator da conta. */
export const DINHEIRO = new Set(['spend', 'complete_payment_value', 'total_purchase_value', 'total_onsite_shopping_value']);

export type ContaInfo = { id: string; name: string; currency: string | null; fator: number };

export type LinhaAgregada = {
  nivel: NivelMetrica;
  accountId: string;
  accountName: string;
  currency: string | null;
  fator: number; // moeda da conta → reais
  id: string;
  name: string;
  campaignId: string;
  adgroupId: string | null;
  status: 'ACTIVE' | 'PAUSED' | 'OTHER';
  rawStatus: string;
  secondaryStatus: string | null;
  budget: number | null; // orçamento DIÁRIO na moeda da conta (null = sem orçamento diário próprio)
  budgetBrl: number | null;
  budgetMode: string | null;
  bidType: string | null;
  bidPrice: number | null;
  optimizationGoal: string | null;
  placements: string | null;
  somas: Somas; // dinheiro já em reais
  porDiaBrl: Record<string, number>; // gasto por dia, em reais
};

const NIVEL_ENTIDADE: Record<NivelMetrica, string> = { campanha: 'campaign', grupo: 'adgroup', anuncio: 'ad' };

function statusDe(raw: string): 'ACTIVE' | 'PAUSED' | 'OTHER' {
  return raw === 'ENABLE' ? 'ACTIVE' : raw === 'DISABLE' ? 'PAUSED' : 'OTHER';
}

/**
 * Soma as linhas diárias no nível pedido. `parent` filtra: no nível grupo é a campanha; no nível anúncio, o grupo.
 * Entidade ATIVA sem gasto no período também entra (acabou de subir).
 */
export function agregar(
  diario: Record<string, unknown>[], entidades: Record<string, unknown>[], contas: ContaInfo[],
  nivel: NivelMetrica, parent?: string | null
): LinhaAgregada[] {
  const conta = new Map(contas.map((c) => [c.id, c]));
  const ent = new Map(entidades.filter((e) => e.level === NIVEL_ENTIDADE[nivel]).map((e) => [`${e.advertiser_id}:${e.id}`, e]));
  const chaveDe = (r: Record<string, unknown>) => String(nivel === 'campanha' ? r.campaign_id : nivel === 'grupo' ? r.adgroup_id : r.ad_id ?? '');
  const passa = (r: Record<string, unknown>) =>
    !parent || (nivel === 'grupo' ? String(r.campaign_id) === parent : nivel === 'anuncio' ? String(r.adgroup_id) === parent : true);
  const out = new Map<string, LinhaAgregada>();
  const linha = (accId: string, id: string, r: Record<string, unknown>): LinhaAgregada | null => {
    const c = conta.get(accId);
    if (!c || !id) return null;
    const k = `${accId}:${id}`;
    const atual = out.get(k);
    if (atual) return atual;
    const e = ent.get(k);
    const raw = String(e?.operation_status ?? '');
    const modo = e?.budget_mode ? String(e.budget_mode) : null;
    const budget = ehOrcamentoDiario(modo) && numero(e?.budget) > 0 ? numero(e?.budget) : null;
    const nomeLinha = nivel === 'campanha' ? r.campaign_name : nivel === 'grupo' ? r.adgroup_name : r.ad_name;
    const nova: LinhaAgregada = {
      nivel, accountId: accId, accountName: c.name, currency: c.currency, fator: c.fator, id,
      name: String(e?.name || nomeLinha || id),
      campaignId: String(r.campaign_id ?? e?.campaign_id ?? ''),
      adgroupId: nivel === 'campanha' ? null : String(r.adgroup_id ?? e?.adgroup_id ?? '') || null,
      status: statusDe(raw), rawStatus: raw, secondaryStatus: e?.secondary_status ? String(e.secondary_status) : null,
      budget, budgetBrl: budget == null ? null : budget * c.fator, budgetMode: modo,
      bidType: e?.bid_type ? String(e.bid_type) : null, bidPrice: e?.bid_price == null ? null : numero(e.bid_price),
      optimizationGoal: e?.optimization_goal ? String(e.optimization_goal) : null,
      placements: e?.placements ? String(e.placements) : null,
      somas: {}, porDiaBrl: {},
    };
    out.set(k, nova);
    return nova;
  };
  for (const r of diario) {
    if (!passa(r)) continue;
    const l = linha(String(r.advertiser_id), chaveDe(r), r);
    if (!l) continue;
    const s = somasDaLinha(r);
    for (const k of Object.keys(s)) if (DINHEIRO.has(k)) s[k] *= l.fator;
    l.somas = somar(l.somas, s);
    const d = String(r.date);
    l.porDiaBrl[d] = (l.porDiaBrl[d] ?? 0) + (s.spend ?? 0);
  }
  for (const e of ent.values()) {
    if (String(e.operation_status) !== 'ENABLE') continue;
    const r = { campaign_id: e.campaign_id, adgroup_id: e.adgroup_id };
    if (!passa(r)) continue;
    linha(String(e.advertiser_id), String(e.id), r);
  }
  return [...out.values()].sort((a, b) => (b.somas.spend ?? 0) - (a.somas.spend ?? 0));
}

export function menosDias(data: string, n: number): string {
  return new Date(Date.parse(`${data}T00:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10);
}
