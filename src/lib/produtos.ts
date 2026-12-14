import { d1Query } from '@/lib/d1';

// PRODUTOS — um lugar só para tudo que é "de qual produto é isto?".
//
// Fonte da verdade: tabelas upfiy_products + upfiy_product_tokens. O JSON
// kv_config.PRODUCT_LIST, que o Worker lê para classificar venda e visita, é
// GERADO daqui (gravarProductList) a cada alteração — o Worker não muda.
// As mesmas regras vivem em D:\tracking-setup-agent\lib\produtos.mjs (migração
// e testes); se mudar uma, mude a outra.

export type TipoToken = 'checkout' | 'regex' | 'domain' | 'text';
export type Etapa = 'front' | 'order_bump' | 'upsell' | 'downsell';

export type Produto = {
  id: number;
  name: string; // chave: é o que o Worker grava em purchases.product_name
  label: string; // nome de exibição
  kind: Etapa;
  position: number;
  cpaTarget: number | null;
  ga4PropertyId: string | null;
  vturbPlayers: string[];
  active: boolean;
  tokens: { id: number; token: string; type: TipoToken }[];
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOMINIO = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

export function tipoToken(token: string): TipoToken {
  const t = String(token || '').trim();
  if (t.startsWith('re:')) return 'regex';
  if (UUID.test(t)) return 'checkout';
  if (DOMINIO.test(t)) return 'domain';
  return 'text';
}

/** Domínio limpo a partir de qualquer coisa colada (URL inteira, com www, com barra...). */
export function limparDominio(bruto: string): string {
  let s = String(bruto || '').trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z]+:\/\//, '').replace(/^www\./, '');
  return s.split(/[/?#\s]/)[0];
}

let cache: { at: number; data: Produto[] } | null = null;
export function limparCacheProdutos() { cache = null; }

export async function listarProdutos(incluirInativos = false): Promise<Produto[]> {
  if (!cache || Date.now() - cache.at > 30_000) {
    const [prods, toks] = await Promise.all([
      d1Query('SELECT * FROM upfiy_products ORDER BY position, id'),
      d1Query('SELECT id, product_id, token, type FROM upfiy_product_tokens ORDER BY id'),
    ]);
    const porProduto = new Map<number, Produto['tokens']>();
    for (const t of toks) {
      const lista = porProduto.get(Number(t.product_id)) || [];
      lista.push({ id: Number(t.id), token: String(t.token), type: String(t.type) as TipoToken });
      porProduto.set(Number(t.product_id), lista);
    }
    cache = {
      at: Date.now(),
      data: prods.map((p) => {
        let players: string[] = [];
        try { players = JSON.parse(p.vturb_players || '[]'); } catch { players = []; }
        return {
          id: Number(p.id), name: String(p.name), label: String(p.label || p.name),
          kind: (String(p.kind || 'front') as Etapa), position: Number(p.position) || 0,
          cpaTarget: p.cpa_target == null ? null : Number(p.cpa_target),
          ga4PropertyId: p.ga4_property_id ? String(p.ga4_property_id) : null,
          vturbPlayers: Array.isArray(players) ? players.map(String) : [],
          active: Number(p.active) === 1,
          tokens: porProduto.get(Number(p.id)) || [],
        };
      }),
    };
  }
  return incluirInativos ? cache.data : cache.data.filter((p) => p.active);
}

export async function acharProduto(nome: string | null): Promise<Produto | null> {
  if (!nome) return null;
  return (await listarProdutos(true)).find((p) => p.name === nome) || null;
}

/** Tabelas → o JSON que o Worker entende. A ORDEM importa: o primeiro que casar ganha. */
export function compilarLista(produtos: Produto[]) {
  return [...produtos]
    .filter((p) => p.active)
    .sort((a, b) => a.position - b.position || a.id - b.id)
    .map((p) => {
      const out: { name: string; match: string[]; bump?: boolean; step?: string } = {
        name: p.name, match: p.tokens.map((t) => t.token),
      };
      if (p.kind !== 'front') {
        out.bump = true;
        if (p.kind !== 'order_bump') out.step = p.kind;
      }
      return out;
    });
}

/**
 * Regrava kv_config.PRODUCT_LIST a partir das tabelas. O Worker pega a lista
 * nova em até 60s (cache dele), sem deploy. Nunca grava lista vazia: isso faria
 * TODA venda virar "produto desconhecido".
 */
export async function gravarProductList(): Promise<{ produtos: number; bytes: number }> {
  limparCacheProdutos();
  const lista = compilarLista(await listarProdutos(true));
  if (!lista.length) throw new Error('Lista de produtos vazia — não gravei, para não desclassificar as vendas.');
  const json = JSON.stringify(lista);
  await d1Query(
    `INSERT INTO kv_config (key, value, updated_at) VALUES ('PRODUCT_LIST', ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
    [json]
  );
  return { produtos: lista.length, bytes: json.length };
}

export type Colisao = { product: string; token: string; how: 'igual' | 'contido' | 'contem' };

/**
 * O Worker casa por TRECHO, então um token novo colide quando é igual, está
 * contido ou contém um token (ou o NOME) de OUTRO produto. Regex fica de fora.
 */
export function acharColisoes(token: string, donoNome: string, produtos: Produto[]): Colisao[] {
  const t = String(token || '').trim().toLowerCase();
  const out: Colisao[] = [];
  if (!t || t.startsWith('re:')) return out;
  for (const p of produtos) {
    if (p.name === donoNome || !p.active) continue;
    const outros = p.tokens.map((x) => x.token.trim().toLowerCase()).concat(p.name.toLowerCase());
    for (const o of outros) {
      if (!o || o.startsWith('re:')) continue;
      if (o === t) out.push({ product: p.name, token: o, how: 'igual' });
      else if (o.includes(t)) out.push({ product: p.name, token: o, how: 'contido' });
      else if (t.includes(o)) out.push({ product: p.name, token: o, how: 'contem' });
    }
  }
  return out;
}

// ─── Filtro de produto nas APIs ───────────────────────────────────────────────

/** Produto pedido na URL. Aceita product_id e product; vazio/"todos" = sem filtro. */
export function lerProduto(sp: URLSearchParams): string | null {
  const v = (sp.get('product_id') ?? sp.get('product') ?? '').trim();
  if (!v || v === 'all' || v === 'todos' || v === 'null' || v === 'undefined') return null;
  return v;
}

/** Pedaço de WHERE para tabelas que têm product_name (purchases, events). */
export function filtroProdutoSQL(nome: string | null, coluna = 'product_name'): { sql: string; params: string[] } {
  return nome ? { sql: ` AND ${coluna} = ?`, params: [nome] } : { sql: '', params: [] };
}

/** Domínios (landing pages) cadastrados no produto. */
export function hostsDoProduto(p: Produto | null): string[] {
  return p ? p.tokens.filter((t) => t.type === 'domain').map((t) => t.token.toLowerCase()) : [];
}

/** Pedaço de WHERE por hostname — para tabelas sem product_name (upfiy_page_funnel, etc.). */
export function filtroHostSQL(p: Produto | null, coluna = 'hostname'): { sql: string; params: string[] } {
  const hosts = hostsDoProduto(p).slice(0, 90); // D1 aceita no máx. 100 parâmetros
  if (!p) return { sql: '', params: [] };
  if (!hosts.length) return { sql: ' AND 1 = 0', params: [] }; // produto sem domínio: nada, em vez de tudo
  return { sql: ` AND ${coluna} IN (${hosts.map(() => '?').join(',')})`, params: hosts };
}

/**
 * Pedaço de WHERE para `events`: só os ids a partir de `datetime('now', modificador)` — a "faixa de id" de /api/live.
 * Com filtro de domínio o D1 escolhia o índice de hostname e lia o histórico INTEIRO do domínio (94–400 mil linhas, 1–3 s
 * de SQL, travando as outras consultas) pra contar a última hora. O primeiro id do período sai do índice de created_at
 * (1 linha lida) e a contagem só anda dali pra frente. Vai com 1 h de folga e NÃO substitui o filtro de data: use os dois,
 * `WHERE ${eventosDesdeSQL('-7 days')} AND created_at >= datetime('now', '-7 days') AND hostname IN (...)`.
 */
export function eventosDesdeSQL(modificador: string): string {
  if (!/^-\d+ (hour|hours|day|days)$/.test(modificador)) throw new Error(`Período inválido: ${modificador}`);
  return `id >= (SELECT id FROM events WHERE created_at >= datetime('now', '${modificador}', '-1 hour') ORDER BY created_at LIMIT 1)`;
}

/** De qual produto é este domínio? (casamento por trecho, igual ao Worker, na ordem da lista) */
export function produtoDoHost(host: string, produtos: Produto[]): Produto | null {
  const h = limparDominio(host);
  if (!h) return null;
  for (const p of [...produtos].filter((x) => x.active).sort((a, b) => a.position - b.position)) {
    for (const t of p.tokens) {
      if (t.type === 'regex') {
        try { if (new RegExp(t.token.slice(3), 'i').test(h)) return p; } catch { /* regex inválida */ }
      } else if (h.includes(t.token.trim().toLowerCase())) return p;
    }
  }
  return null;
}

/**
 * REGRA ÚNICA de "campanhas do produto": só vale a ligação gravada em
 * upfiy_campaign_settings (manual, ou automática por domínio/vendas). Antes
 * havia três regras diferentes e o mesmo produto mostrava gastos diferentes
 * conforme a tela.
 */
export async function campanhasDoProduto(nome: string): Promise<{ customerId: string; campaignId: string }[]> {
  const rows = await d1Query(
    'SELECT customer_id, campaign_id FROM upfiy_campaign_settings WHERE product_name = ?', [nome]
  );
  return rows.map((r) => ({ customerId: String(r.customer_id), campaignId: String(r.campaign_id) }));
}

/**
 * Contas do Google Ads ligadas ao produto — mesma definição da tela "Contas" do
 * produto (/api/products/contas): etiqueta em google_ads_accounts.products OU
 * campanha ligada em upfiy_campaign_settings. Só contas com refresh_token.
 */
export async function contasDoProduto(nome: string): Promise<Set<string>> {
  const alvo = nome.trim().toLowerCase();
  const [contas, camps] = await Promise.all([
    d1Query('SELECT customer_id, products FROM google_ads_accounts WHERE refresh_token IS NOT NULL'),
    campanhasDoProduto(nome),
  ]);
  const out = new Set(camps.map((c) => c.customerId));
  for (const r of contas) {
    let tags: string[] = [];
    try { const l = JSON.parse(String(r.products || '[]')); tags = Array.isArray(l) ? l.map(String) : []; } catch { /* sem etiqueta */ }
    if (tags.some((t) => t.trim().toLowerCase() === alvo)) out.add(String(r.customer_id));
  }
  return out;
}

/** WHERE customer_id IN (contas do produto). Produto sem conta: nada (AND 1 = 0). */
export function filtroContasSQL(contas: Set<string> | null, coluna = 'customer_id'): { sql: string; params: string[] } {
  if (!contas) return { sql: '', params: [] };
  const ids = [...contas].slice(0, 90); // D1 aceita no máx. 100 parâmetros
  if (!ids.length) return { sql: ' AND 1 = 0', params: [] };
  return { sql: ` AND ${coluna} IN (${ids.map(() => '?').join(',')})`, params: ids };
}
