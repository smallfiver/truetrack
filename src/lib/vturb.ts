/**
 * VTurb Analytics API (https://analytics.vturb.net) — funil da VSL.
 *
 * O token fica no D1 (kv_config.VTURB_API_TOKEN), gravado pela própria tela do
 * painel e nunca devolvido pro navegador. As duas métricas que o time persegue:
 *   - play rate      = quem deu play ÷ quem viu o player      (meta 90%)
 *   - retenção pitch = quem chegou no pitch ÷ quem deu play     (meta 30%)
 */
import { d1Query } from '@/lib/d1';

const BASE = 'https://analytics.vturb.net';
const TZ = 'America/Sao_Paulo';
export const PLAY_RATE_TARGET = 90;
export const PITCH_TARGET = 30;

export class VturbNotConfiguredError extends Error {}

let tokenCache: { value: string | null; at: number } | null = null;
let tokenEmVoo: Promise<string | null> | null = null;

export async function getVturbToken(): Promise<string | null> {
  if (tokenCache && Date.now() - tokenCache.at < 60_000) return tokenCache.value;
  // Várias chamadas saem juntas: todas esperam a MESMA leitura do token, em vez de uma leitura cada.
  tokenEmVoo ??= d1Query("SELECT value FROM kv_config WHERE key = 'VTURB_API_TOKEN'")
    .then((rows) => {
      tokenCache = { value: rows[0]?.value || null, at: Date.now() };
      return tokenCache.value;
    })
    .finally(() => { tokenEmVoo = null; });
  return tokenEmVoo;
}

export async function saveVturbToken(token: string | null) {
  if (token) {
    await d1Query(
      "INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('VTURB_API_TOKEN', ?, CURRENT_TIMESTAMP)",
      [token]
    );
  } else {
    await d1Query("DELETE FROM kv_config WHERE key = 'VTURB_API_TOKEN'");
  }
  tokenCache = null;
  // Token trocado ou apagado: o que estava guardado era da conta antiga.
  playersCache = null;
  vturbSwrLimpar();
}

/** A VTurb não respondeu dentro do tempo limite. */
export class VturbTimeoutError extends Error {}

async function vturb(path: string, body?: Record<string, any>, token?: string, timeoutMs?: number): Promise<any> {
  const t = token ?? (await getVturbToken());
  if (!t) throw new VturbNotConfiguredError('Token da VTurb não configurado');
  let res: Response;
  let text: string;
  try {
    res = await fetch(`${BASE}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { 'X-Api-Token': t, 'X-Api-Version': 'v1', 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      cache: 'no-store',
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    });
    text = await res.text();
  } catch (err: any) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new VturbTimeoutError(`VTurb ${path}: sem resposta em ${Math.round((timeoutMs || 0) / 1000)} s`);
    }
    throw err;
  }
  if (!res.ok) throw new Error(`VTurb ${path} HTTP ${res.status}: ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : null;
}

/** Testa um token antes de salvar (lista players). */
export async function testVturbToken(token: string): Promise<number> {
  const players = await vturb('/players/list', undefined, token);
  return Array.isArray(players) ? players.length : 0;
}

export type Player = { id: string; name: string; pitch_time: number; duration: number; created_at: string };

export async function listPlayers(): Promise<Player[]> {
  const list = await vturb('/players/list');
  return Array.isArray(list) ? list : [];
}

// A lista de players muda pouco (só quando sobem um vídeo novo) e custa ~0,8 s.
// Até 10 min: usa a guardada. De 10 min a 6 h: devolve a guardada NA HORA e busca a nova por trás.
const PLAYERS_FRESCO_MS = 10 * 60_000;
const PLAYERS_VELHO_MS = 6 * 3600_000;
let playersCache: { at: number; list: Player[] } | null = null;
let playersEmVoo: Promise<Player[]> | null = null;

function recarregarPlayers(): Promise<Player[]> {
  playersEmVoo ??= vturb('/players/list', undefined, undefined, 15_000)
    .then((list) => {
      playersCache = { at: Date.now(), list: Array.isArray(list) ? list : [] };
      return playersCache.list;
    })
    .finally(() => { playersEmVoo = null; });
  return playersEmVoo;
}

/** Lista de players com cache (para a visão geral). `forcar` ignora o que está guardado. */
export async function listPlayersCached(forcar = false): Promise<Player[]> {
  const idade = playersCache ? Date.now() - playersCache.at : Infinity;
  if (!forcar && playersCache && idade < PLAYERS_FRESCO_MS) return playersCache.list;
  if (!forcar && playersCache && idade < PLAYERS_VELHO_MS) {
    recarregarPlayers().catch(() => {});
    return playersCache.list;
  }
  return recarregarPlayers();
}

const range =(start: string, end: string) => ({
  start_date: `${start} 00:00:00`,
  end_date: `${end} 23:59:59`,
  timezone: TZ,
});

export type FunnelStats = {
  views: number;
  plays: number;
  pitch: number;
  clicks: number;
  finished: number;
  conversions: number;
  revenue_brl: number;
  play_rate: number;
  pitch_rate: number;
  engagement_rate: number;
  click_rate: number;
  conversion_rate: number;
};

/** Normaliza a resposta de /sessions/stats (e das variantes por campo/UTM). */
export function toFunnel(s: any): FunnelStats {
  const views = Number(s?.total_viewed_device_uniq ?? s?.total_viewed ?? 0);
  const plays = Number(s?.total_started_device_uniq ?? s?.total_started ?? 0);
  const pitch = Number(s?.total_over_pitch ?? 0);
  const clicks = Number(s?.total_clicked_device_uniq ?? s?.total_clicked ?? 0);
  const conversions = Number(s?.total_conversions ?? 0);
  return {
    views,
    plays,
    pitch,
    clicks,
    finished: Number(s?.total_finished_device_uniq ?? s?.total_finished ?? 0),
    conversions,
    revenue_brl: Number(s?.total_amount_brl ?? 0),
    play_rate: s?.play_rate != null ? Number(s.play_rate) : views ? (plays / views) * 100 : 0,
    pitch_rate: s?.over_pitch_rate != null ? Number(s.over_pitch_rate) : plays ? (pitch / plays) * 100 : 0,
    engagement_rate: Number(s?.engagement_rate ?? 0),
    click_rate: plays ? (clicks / plays) * 100 : 0,
    conversion_rate: plays ? (conversions / plays) * 100 : 0,
  };
}

export async function playerStats(p: Player, start: string, end: string, opts?: { timeoutMs?: number }): Promise<FunnelStats> {
  const s = await vturb('/sessions/stats', {
    player_id: p.id,
    ...range(start, end),
    video_duration: p.duration,
    pitch_time: p.pitch_time || undefined,
  }, undefined, opts?.timeoutMs);
  return toFunnel(s);
}

export async function playerStatsByDay(p: Player, start: string, end: string) {
  const rows = await vturb('/sessions/stats_by_day', {
    player_id: p.id,
    ...range(start, end),
    video_duration: p.duration,
    pitch_time: p.pitch_time || undefined,
  });
  return (Array.isArray(rows) ? rows : []).map((r: any) => ({ date: String(r.date_key).slice(0, 10), ...toFunnel(r) }));
}

/**
 * Curva de retenção: % de quem deu play que ainda estava assistindo em cada
 * segundo. Reduzida a ~60 pontos pro gráfico.
 */
export async function retentionCurve(p: Player, start: string, end: string) {
  const r = await vturb('/times/user_engagement', { player_id: p.id, video_duration: p.duration, ...range(start, end) });
  // grouped_timed é uma DISTRIBUIÇÃO (quantos pararam em cada segundo), não
  // quantos ainda assistiam — a retenção no segundo t é a soma de quem parou em t ou depois.
  const pts: { timed: number; total_users: number }[] = (r?.grouped_timed ?? [])
    .map((x: any) => ({ timed: Number(x.timed), total_users: Number(x.total_users) }));
  const total = pts.reduce((a, x) => a + x.total_users, 0);
  if (!total) return { average_watched_time: Number(r?.average_watched_time ?? 0), points: [] };
  const stepSec = Math.max(5, Math.ceil(p.duration / 60));
  const points: { second: number; pct: number }[] = [];
  for (let s = 0; s <= p.duration; s += stepSec) {
    const still = pts.reduce((a, x) => (x.timed >= s ? a + x.total_users : a), 0);
    points.push({ second: s, pct: (still / total) * 100 });
  }
  return { average_watched_time: Number(r?.average_watched_time ?? 0), points };
}

/** Funil quebrado por um parâmetro da URL (utm_campaign, utm_content...). */
export async function statsByUtm(p: Player, start: string, end: string, queryKey: string) {
  const r = await vturb('/traffic_origin/stats', {
    player_id: p.id,
    ...range(start, end),
    query_key: queryKey,
    video_duration: p.duration,
    pitch_time: p.pitch_time || undefined,
  });
  const rows: any[] = Array.isArray(r) ? r : Array.isArray(r?.data) ? r.data : r ? [r] : [];
  return rows
    .map((x) => ({ value: String(x.grouped_field ?? x.field ?? ''), ...toFunnel(x) }))
    .filter((x) => x.value && x.value !== 'null');
}

export async function quotaUsage() {
  return vturb('/quota/usage');
}

// ─── Cache "serve o antigo e atualiza por trás" (visão geral das VSLs) ───────────────────
// A tela não espera a VTurb de novo: dentro do prazo "fresco" devolve o guardado; passado o
// fresco e dentro do prazo "velho", devolve o guardado NA HORA e dispara a atualização por trás
// (a próxima abertura já vem nova). Só espera de verdade quando não há nada guardado, quando o
// guardado passou do prazo "velho" ou quando pedem `fresh=1`.
type SwrEntrada = { at: number; data: any; curto: boolean };
const swrStore = new Map<string, SwrEntrada>();
const swrEmVoo = new Map<string, Promise<SwrEntrada>>();
const SWR_MAX_CHAVES = 200;
/** Resultado com falha parcial (algum player sem resposta) vale só isto como "fresco". */
const SWR_CURTO_MS = 30_000;

export function vturbSwrLimpar() {
  swrStore.clear();
}

/** Tem resposta guardada e ainda fresca? (só consulta; não busca nada) */
export function vturbSwrFresco(key: string, frescoMs: number): boolean {
  const e = swrStore.get(key);
  return !!e && Date.now() - e.at < (e.curto ? Math.min(SWR_CURTO_MS, frescoMs) : frescoMs);
}

export async function vturbSwr<T>(
  key: string,
  carregar: () => Promise<{ data: T; degradado?: boolean }>,
  o: { frescoMs: number; velhoMs: number; forcar?: boolean }
): Promise<{ data: T; at: number; atualizando: boolean }> {
  const e = swrStore.get(key);
  if (!o.forcar && e && vturbSwrFresco(key, o.frescoMs)) return { data: e.data, at: e.at, atualizando: false };

  const atualizar = () => {
    let p = swrEmVoo.get(key);
    if (!p) {
      p = carregar()
        .then((r) => {
          const nova: SwrEntrada = { at: Date.now(), data: r.data, curto: !!r.degradado };
          if (swrStore.size >= SWR_MAX_CHAVES && !swrStore.has(key)) swrStore.clear();
          swrStore.set(key, nova);
          return nova;
        })
        .finally(() => { swrEmVoo.delete(key); });
      swrEmVoo.set(key, p);
    }
    return p;
  };

  if (!o.forcar && e && Date.now() - e.at < o.velhoMs) {
    atualizar().catch(() => {}); // por trás; se falhar, fica o guardado e a próxima abertura tenta de novo
    return { data: e.data, at: e.at, atualizando: true };
  }
  const nova = await atualizar();
  return { data: nova.data, at: nova.at, atualizando: false };
}
