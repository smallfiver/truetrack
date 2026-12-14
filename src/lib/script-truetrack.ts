import { randomBytes } from 'crypto';
import { d1Query } from '@/lib/d1';
import { WORKER_BASE } from '@/lib/webhook-url';
import { acharColisoes, eventosDesdeSQL, gravarProductList, limparCacheProdutos, limparDominio, listarProdutos, type Produto } from '@/lib/produtos';

// SCRIPT TRUETRACK (Integrações › UTMs): uma tag só, <script src="<worker>/t.js?k=<chave>">. O Worker serve o
// snippet de sempre + carrega por baixo o GTM do produto (PRODUCT_GTM_MAP) e carimba o produto nos eventos.
// A chave é PÚBLICA (vai no HTML da página): só diz "esta página é do produto X". Mapa chave → produto mora no
// kv_config PRODUCT_SCRIPT_KEYS, que o Worker lê (cache de 60 s, sem deploy).
// O domínio da página entra sozinho no produto: o Worker grava a chave no evento só quando o Origin do navegador
// bate com a página, e aqui promovemos esse hostname a identificador (com as mesmas travas de colisão da tela).

const CHAVE_KV = 'PRODUCT_SCRIPT_KEYS';
const CHAVE_RE = /^[a-z0-9]{20,40}$/; // igual ao SCRIPT_KEY_RE do Worker
const MIN_PESSOAS = 3; // visitantes diferentes antes de cadastrar o domínio: um teste solto não vira identificador

export const tagScript = (chave: string) => `<script src="${WORKER_BASE}/t.js?k=${chave}" async></script>`;

export async function lerChaves(): Promise<Record<string, string>> {
  const rows = await d1Query('SELECT value FROM kv_config WHERE key = ?', [CHAVE_KV]);
  try {
    const v = JSON.parse(String(rows[0]?.value || '{}'));
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

export const chaveDe = (chaves: Record<string, string>, produto: string) =>
  Object.keys(chaves).find((k) => chaves[k] === produto && CHAVE_RE.test(k)) || null;

/** Cria a chave do produto (ou devolve a que já existe). Única escrita: a linha PRODUCT_SCRIPT_KEYS. */
export async function criarChave(produto: string): Promise<string> {
  const chaves = await lerChaves();
  const ja = chaveDe(chaves, produto);
  if (ja) return ja;
  const nova = randomBytes(12).toString('hex'); // 24 caracteres [0-9a-f]
  await d1Query(
    `INSERT INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
    [CHAVE_KV, JSON.stringify({ ...chaves, [nova]: produto })]
  );
  return nova;
}

// Hosts que nunca viram identificador: checkout (o snippet também roda lá às vezes), pré-visualização de editor,
// local e o próprio Worker. A lista de checkout é a mesma do snippet (CHECKOUT_HOSTS).
const CHECKOUT = /(kirvano|kiwify|hotmart|monetizze|braip|eduzz|perfectpay|centerpag|cartpanda|ticto|greenn|lastlink|pepper|payt|appmax|yampi|doppus|mercadopago|pagseguro|stripe|whop)/i;
const DOMINIO = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

export function motivoRecusaHost(host: string): string | null {
  const h = limparDominio(host);
  if (!h || !DOMINIO.test(h)) return 'endereço inválido';
  if (/^\d+(\.\d+){3}$/.test(h) || h === 'localhost' || h.endsWith('.local')) return 'endereço local';
  if (h.includes('preview') || h.endsWith('lovableproject.com') || h.endsWith('webcontainer.io')) return 'pré-visualização do editor';
  if (CHECKOUT.test(h)) return 'página de checkout';
  if (h === limparDominio(WORKER_BASE)) return 'o próprio TrueTrack';
  return null;
}

export type Detectado = { hostname: string; pessoas: number; ultimo: string | null };
export type Decisao = { hostname: string; acao: 'cadastrado' | 'ja_tinha' | 'ignorado'; motivo?: string; pessoas: number };

/** Regra pura (testada em scripts/teste-script-truetrack.ts): o que fazer com cada domínio visto pelo script. */
export function decidirDominios(detectados: Detectado[], dono: Produto, produtos: Produto[]): Decisao[] {
  const tem = new Set(dono.tokens.map((t) => t.token.toLowerCase()));
  return detectados.map((d) => {
    const hostname = limparDominio(d.hostname);
    const base = { hostname, pessoas: d.pessoas };
    if (tem.has(hostname)) return { ...base, acao: 'ja_tinha' };
    // Já reconhecido por um token do próprio produto (ex.: "minhaoferta" dentro do host): não precisa de outro.
    if (dono.tokens.some((t) => t.type !== 'regex' && hostname.includes(t.token.toLowerCase()))) return { ...base, acao: 'ja_tinha' };
    const recusa = motivoRecusaHost(hostname);
    if (recusa) return { ...base, acao: 'ignorado', motivo: recusa };
    if (d.pessoas < MIN_PESSOAS) return { ...base, acao: 'ignorado', motivo: `só ${d.pessoas} visitante(s) até agora` };
    const col = acharColisoes(hostname, dono.name, produtos);
    if (col.length) return { ...base, acao: 'ignorado', motivo: `colide com "${col[0].token}" (${col[0].product})` };
    return { ...base, acao: 'cadastrado' };
  });
}

/** Domínios onde a tag com a chave deste produto rodou nas últimas 24 h (só eventos com Origin conferido). */
export async function dominiosDetectados(produto: string, chave: string): Promise<Detectado[]> {
  if (!CHAVE_RE.test(chave)) return [];
  const rows = await d1Query(
    `SELECT hostname, COUNT(DISTINCT tsid) AS pessoas, MAX(created_at) AS ultimo FROM events
     WHERE ${eventosDesdeSQL('-1 day')} AND created_at >= datetime('now', '-1 day')
       AND event_name IN ('landing', 'page_view') AND product_name = ? AND hostname IS NOT NULL
       AND raw_params LIKE ?
     GROUP BY hostname ORDER BY pessoas DESC LIMIT 20`,
    [produto, `%"pk":"${chave}"%`]
  );
  return rows.map((r) => ({ hostname: String(r.hostname), pessoas: Number(r.pessoas) || 0, ultimo: r.ultimo ? String(r.ultimo) : null }));
}

/** Cadastra no produto os domínios aprovados por decidirDominios e regrava a PRODUCT_LIST do Worker. */
export async function sincronizarDominios(dono: Produto, chave: string): Promise<Decisao[]> {
  const decisoes = decidirDominios(await dominiosDetectados(dono.name, chave), dono, await listarProdutos(true));
  const novos = decisoes.filter((d) => d.acao === 'cadastrado');
  for (const d of novos) {
    await d1Query('INSERT INTO upfiy_product_tokens (product_id, token, type) VALUES (?, ?, ?)', [dono.id, d.hostname, 'domain']);
  }
  if (novos.length) { limparCacheProdutos(); await gravarProductList(); }
  return decisoes;
}
