/**
 * GA4 Data API (somente leitura) com a service account do tracking. Uma propriedade
 * GA4 por produto. Traz o que o D1 não guarda: tempo na página, progresso da VSL
 * (video_progress + video_mark) e taxa de engajamento. Sem dependência: o JWT é
 * assinado com o crypto do Node.
 */
import { createSign } from 'crypto';

type SA = { client_email: string; private_key: string };
let tokenCache: { token: string; until: number } | null = null;

function serviceAccount(): SA {
  const b64 = process.env.GA4_SERVICE_ACCOUNT_B64;
  if (!b64) throw new Error('GA4_SERVICE_ACCOUNT_B64 não configurado');
  return JSON.parse(Buffer.from(b64, 'base64').toString('utf8'));
}

let tokenEmVoo: Promise<string> | null = null;

// As propriedades saem juntas: todas esperam o MESMO pedido de token, em vez de um pedido cada.
function accessToken(): Promise<string> {
  if (tokenCache && tokenCache.until > Date.now()) return Promise.resolve(tokenCache.token);
  tokenEmVoo ??= novoToken().finally(() => { tokenEmVoo = null; });
  return tokenEmVoo;
}

async function novoToken(): Promise<string> {
  const sa = serviceAccount();
  const now = Math.floor(Date.now() / 1000);
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const unsigned = `${enc({ alg: 'RS256', typ: 'JWT' })}.${enc({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/analytics.readonly',
    aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })}`;
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }),
  });
  const body = await res.json();
  if (!res.ok) throw new Error(body.error_description || 'Falha ao autenticar no GA4');
  tokenCache = { token: body.access_token, until: Date.now() + 50 * 60_000 };
  return body.access_token;
}

/** Erro do GA4 com o código HTTP (0 = sem resposta dentro do tempo limite). */
export class Ga4Error extends Error {
  constructor(message: string, public status: number) { super(message); }
}

async function api(url: string, data?: object, timeoutMs?: number) {
  const token = await accessToken();
  let res: Response;
  try {
    res = await fetch(url, {
      method: data ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
      cache: 'no-store',
      signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined,
    });
  } catch (err: any) {
    if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
      throw new Ga4Error(`GA4 sem resposta em ${Math.round((timeoutMs || 0) / 1000)} s`, 0);
    }
    throw err;
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Ga4Error(body?.error?.message || `GA4 HTTP ${res.status}`, res.status);
  return body;
}

export async function listProperties(): Promise<{ id: string; name: string }[]> {
  const r = await api('https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200', undefined, 15_000);
  return (r.accountSummaries || []).flatMap((a: any) =>
    (a.propertySummaries || []).map((p: any) => ({ id: String(p.property).split('/')[1], name: p.displayName }))
  );
}

// A lista de propriedades muda pouco (só quando criam um produto novo) e custa de 0,4 a 1 s.
// Até 10 min: usa a guardada. De 10 min a 6 h: devolve a guardada NA HORA e busca a nova por trás.
const PROPS_FRESCO_MS = 10 * 60_000;
const PROPS_VELHO_MS = 6 * 3600_000;
let propsCache: { at: number; list: { id: string; name: string }[] } | null = null;
let propsEmVoo: Promise<{ id: string; name: string }[]> | null = null;

function recarregarProps() {
  propsEmVoo ??= listProperties()
    .then((list) => {
      propsCache = { at: Date.now(), list };
      return list;
    })
    .finally(() => { propsEmVoo = null; });
  return propsEmVoo;
}

/** Lista de propriedades com cache (para a visão geral). `forcar` ignora o que está guardado. */
export async function listPropertiesCached(forcar = false): Promise<{ id: string; name: string }[]> {
  const idade = propsCache ? Date.now() - propsCache.at : Infinity;
  if (!forcar && propsCache && idade < PROPS_FRESCO_MS) return propsCache.list;
  if (!forcar && propsCache && idade < PROPS_VELHO_MS) {
    recarregarProps().catch(() => {});
    return propsCache.list;
  }
  return recarregarProps();
}

/** Tempo limite de cada chamada de relatório (o normal é de 0,5 a 3 s; às vezes uma fica pendurada). */
const RELATORIO_TEMPO_LIMITE_MS = 15_000;
/** Na visão geral o limite é menor e há uma segunda tentativa: uma propriedade travada não segura as outras. */
const GERAL_TEMPO_LIMITE_MS = 6_000;

/** Vários relatórios da MESMA propriedade numa chamada só (o GA4 aceita até 5 por chamada). */
async function batch(id: string, requests: object[], timeoutMs = RELATORIO_TEMPO_LIMITE_MS): Promise<any[]> {
  const r = await api(`https://analyticsdata.googleapis.com/v1beta/properties/${id}:batchRunReports`, { requests }, timeoutMs);
  return r.reports || [];
}

export type ProductGa4 = {
  id: string; name: string; users: number; sessions: number; avg_session_sec: number; engagement_rate: number;
  page_views: number; video_users: number; checkout_users: number; purchases: number; abandoned: number;
};

export async function propertyOverview(p: { id: string; name: string }, startDate: string, endDate: string): Promise<ProductGa4> {
  const dateRanges = [{ startDate, endDate }];
  // Os dois relatórios (totais + eventos) vão na mesma chamada: metade das idas ao GA4.
  // Não dá para juntar num relatório só: o segundo é quebrado por evento e o primeiro não.
  const [tot, ev] = await batch(p.id, [
    { dateRanges, metrics: [{ name: 'totalUsers' }, { name: 'sessions' }, { name: 'averageSessionDuration' }, { name: 'engagementRate' }] },
    {
      dateRanges, dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }, { name: 'totalUsers' }],
      dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: ['page_view', 'video_progress', 'initiate_checkout', 'purchase', 'abandoned_checkout'] } } },
    },
  ], GERAL_TEMPO_LIMITE_MS);
  const m = tot?.rows?.[0]?.metricValues?.map((x: any) => Number(x.value)) || [0, 0, 0, 0];
  const e = new Map<string, { n: number; u: number }>(
    (ev?.rows || []).map((r: any) => [r.dimensionValues[0].value, { n: Number(r.metricValues[0].value), u: Number(r.metricValues[1].value) }])
  );
  return {
    id: p.id, name: p.name, users: m[0], sessions: m[1], avg_session_sec: m[2], engagement_rate: m[3] * 100,
    page_views: e.get('page_view')?.n || 0, video_users: e.get('video_progress')?.u || 0,
    checkout_users: e.get('initiate_checkout')?.u || 0, purchases: e.get('purchase')?.n || 0, abandoned: e.get('abandoned_checkout')?.n || 0,
  };
}

// Quantas propriedades ao mesmo tempo. Cada propriedade tem a própria cota no GA4 (até 10 pedidos
// simultâneos e 40 mil "tokens" por hora, cada uma); aqui cada propriedade recebe 1 chamada com 2
// relatórios. Medido em 07/10/2026 com as 25 propriedades: 5 → 10 → 25 juntas, sem 429 nem 5xx.
export const GA4_CONCORRENCIA = 25;

/** Visão geral de várias propriedades em paralelo, na ordem recebida. Falha passageira (tempo limite, 5xx, rede) tenta mais uma vez. */
export async function propertiesOverview(
  props: { id: string; name: string }[], startDate: string, endDate: string, concorrencia = GA4_CONCORRENCIA
): Promise<PromiseSettledResult<ProductGa4>[]> {
  const out: PromiseSettledResult<ProductGa4>[] = new Array(props.length);
  let proximo = 0;
  const uma = async (p: { id: string; name: string }) => {
    try {
      return await propertyOverview(p, startDate, endDate);
    } catch (err: any) {
      // Cota (429) e erro do pedido (4xx) não repetem. Tempo limite, 5xx e queda de rede tentam mais uma vez.
      if (err instanceof Ga4Error && err.status >= 400 && err.status < 500) throw err;
      await new Promise((r) => setTimeout(r, 300));
      return propertyOverview(p, startDate, endDate);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concorrencia, props.length)) }, async () => {
    while (proximo < props.length) {
      const i = proximo++;
      try {
        out[i] = { status: 'fulfilled', value: await uma(props[i]) };
      } catch (reason) {
        out[i] = { status: 'rejected', reason };
      }
    }
  }));
  return out;
}

export type Demografia ={ dim: 'idade' | 'genero' | 'aparelho'; valor: string; users: number; compradores: number }[];

/** Quem visita e quem compra: faixa etária, gênero e aparelho (pedido do Bryan, reunião 23/09).
 *  Idade e gênero só aparecem quando a propriedade tem os "sinais do Google" ligados e volume
 *  suficiente; fora disso o GA4 devolve "(not set)" ou nada. */
export async function propertyDemographics(id: string, startDate: string, endDate: string): Promise<Demografia> {
  const dims: { dim: Demografia[number]['dim']; ga: string }[] = [
    { dim: 'idade', ga: 'userAgeBracket' }, { dim: 'genero', ga: 'userGender' }, { dim: 'aparelho', ga: 'deviceCategory' },
  ];
  const dateRanges = [{ startDate, endDate }];
  const compraFiltro = { filter: { fieldName: 'eventName', stringFilter: { value: 'purchase' } } };
  // batchRunReports aceita no máximo 5 relatórios por chamada; são 6 (3 dimensões × visitantes/compradores).
  const requests = dims.flatMap((d) => [
    { dateRanges, dimensions: [{ name: d.ga }], metrics: [{ name: 'totalUsers' }], limit: 20 },
    { dateRanges, dimensions: [{ name: d.ga }], metrics: [{ name: 'totalUsers' }], dimensionFilter: compraFiltro, limit: 20 },
  ]);
  const lotes = await Promise.all([requests.slice(0, 4), requests.slice(4)].map((req) =>
    api(`https://analyticsdata.googleapis.com/v1beta/properties/${id}:batchRunReports`, { requests: req })
  ));
  const reps: any[] = lotes.flatMap((l) => l.reports || []);
  const out: Demografia = [];
  dims.forEach((d, i) => {
    const users = new Map<string, number>((reps[i * 2]?.rows || []).map((x: any) => [x.dimensionValues[0].value, Number(x.metricValues[0].value)]));
    const comp = new Map<string, number>((reps[i * 2 + 1]?.rows || []).map((x: any) => [x.dimensionValues[0].value, Number(x.metricValues[0].value)]));
    for (const [valor, n] of users) {
      if (!valor || valor === '(not set)' || valor === 'unknown') continue;
      out.push({ dim: d.dim, valor, users: n, compradores: comp.get(valor) || 0 });
    }
  });
  return out.sort((a, b) => a.dim.localeCompare(b.dim) || b.users - a.users);
}

/** Quantas pessoas chegaram em cada marca da VSL (video_mark), por aparelho. */
export async function propertyVideoMarks(id: string, startDate: string, endDate: string) {
  // Os dois relatórios na mesma chamada (antes eram duas idas, uma depois da outra).
  const [r, dev] = await batch(id, [
    {
      dateRanges: [{ startDate, endDate }],
      dimensions: [{ name: 'customEvent:video_mark' }],
      metrics: [{ name: 'totalUsers' }],
      dimensionFilter: { filter: { fieldName: 'eventName', stringFilter: { value: 'video_progress' } } },
      limit: 60,
    },
    {
      dateRanges: [{ startDate, endDate }], dimensions: [{ name: 'deviceCategory' }],
      metrics: [{ name: 'totalUsers' }, { name: 'engagementRate' }, { name: 'averageSessionDuration' }],
    },
  ]);
  const marks = (r?.rows || [])
    .map((x: any) => ({ mark: x.dimensionValues[0].value, users: Number(x.metricValues[0].value) }))
    .filter((x: any) => x.mark && x.mark !== '(not set)')
    .sort((a: any, b: any) => (parseFloat(a.mark) || 1e9) - (parseFloat(b.mark) || 1e9)); // "pitch" por último
  const devices = (dev?.rows || []).map((x: any) => ({
    device: x.dimensionValues[0].value, users: Number(x.metricValues[0].value),
    engagement_rate: Number(x.metricValues[1].value) * 100, avg_session_sec: Number(x.metricValues[2].value),
  }));
  return { marks, devices };
}

// ─── Cache "serve o antigo e atualiza por trás" (rota /api/ga4) ───────────────────
// A tela não espera o GA4 de novo: dentro do prazo "fresco" devolve o guardado; passado o
// fresco e dentro do prazo "velho", devolve o guardado NA HORA e dispara a atualização por trás
// (a próxima abertura já vem nova). Só espera de verdade quando não há nada guardado, quando o
// guardado passou do prazo "velho" ou quando pedem `fresh=1`.
type SwrEntrada = { at: number; data: any; curto: boolean };
const swrStore = new Map<string, SwrEntrada>();
const swrEmVoo = new Map<string, Promise<SwrEntrada>>();
const SWR_MAX_CHAVES = 200;
/** Resultado com falha parcial (alguma propriedade sem resposta) vale só isto como "fresco". */
const SWR_CURTO_MS = 30_000;

export function ga4SwrLimpar() {
  swrStore.clear();
}

/** Tem resposta guardada e ainda fresca? (só consulta; não busca nada) */
export function ga4SwrFresco(key: string, frescoMs: number): boolean {
  const e = swrStore.get(key);
  return !!e && Date.now() - e.at < (e.curto ? Math.min(SWR_CURTO_MS, frescoMs) : frescoMs);
}

export async function ga4Swr<T>(
  key: string,
  carregar: () => Promise<{ data: T; degradado?: boolean }>,
  o: { frescoMs: number; velhoMs: number; forcar?: boolean }
): Promise<{ data: T; at: number; atualizando: boolean }> {
  const e = swrStore.get(key);
  if (!o.forcar && e && ga4SwrFresco(key, o.frescoMs)) return { data: e.data, at: e.at, atualizando: false };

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
