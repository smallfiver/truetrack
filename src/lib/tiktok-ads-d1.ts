import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { d1Query } from './d1';
import { ehOrcamentoDiario, MODO_DIARIO_SMART } from './tiktok-metricas';

/**
 * TikTok Ads (Marketing API v1.3) ligado ao D1 — mesmo desenho do meta-ads-d1.ts:
 *  - contas + token na tabela upfiy_tiktok_accounts (criada na primeira conexão);
 *  - métricas copiadas para o D1 por tiktok-sync.ts (as telas leem do banco);
 *  - uma conta com erro nunca derruba as outras;
 *  - pausar/ativar e orçamento direto na API.
 *
 * NÃO TESTADO contra o TikTok: o app ainda está em análise (sem App ID/Secret).
 * Endpoints e campos seguem a documentação v1.3; conferir na primeira conexão real.
 */

export const TIKTOK_API = 'https://business-api.tiktok.com/open_api/v1.3';
export const TIKTOK_AUTH_URL = 'https://business-api.tiktok.com/portal/auth';

export class TikTokApiError extends Error {
  code?: number;
  constructor(message: string, code?: number) {
    super(message);
    this.code = code;
  }
}

function credenciais() {
  const appId = process.env.TIKTOK_APP_ID?.trim();
  const secret = process.env.TIKTOK_APP_SECRET?.trim();
  const redirectUri = process.env.TIKTOK_REDIRECT_URI?.trim();
  return { appId, secret, redirectUri, ok: Boolean(appId && secret && redirectUri) };
}
export const tiktokConfigurado = () => credenciais().ok;

function erroAmigavel(code: number, message: string): TikTokApiError {
  // Códigos conferidos só pela documentação (sem chave para testar): a mensagem original do TikTok sempre acompanha.
  if (code === 40100) {
    return new TikTokApiError('Limite de chamadas da API do TikTok atingido — tente de novo em alguns minutos.', code);
  }
  if ([40101, 40102, 40104, 40105].includes(code) || /access.?token/i.test(message)) {
    return new TikTokApiError(`Token do TikTok inválido, expirado ou revogado — reconecte a conta em Integrações. (${message})`, code);
  }
  if (code === 40300 || code === 40301 || code === 40302 || /permission/i.test(message)) {
    return new TikTokApiError(`Sem permissão no TikTok: ${message}`, code);
  }
  if (code === 40001 || code === 40002 || code === 40003) {
    return new TikTokApiError(`TikTok recusou o pedido: ${message}`, code);
  }
  return new TikTokApiError(message || `TikTok API código ${code}`, code);
}

export async function chamar(method: 'GET' | 'POST', path: string, token: string | null, params: Record<string, unknown> = {}): Promise<any> {
  let url = `${TIKTOK_API}${path}`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Access-Token'] = token;
  let body: string | undefined;
  if (method === 'GET') {
    const q = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v == null) continue;
      q.set(k, typeof v === 'string' ? v : JSON.stringify(v)); // listas/objetos vão como JSON
    }
    const qs = q.toString();
    if (qs) url += `?${qs}`;
  } else {
    body = JSON.stringify(params);
  }
  const res = await fetch(url, { method, headers, body, cache: 'no-store' });
  const json: any = await res.json().catch(() => null);
  if (!json || typeof json.code !== 'number') throw new TikTokApiError(`TikTok API HTTP ${res.status}`);
  if (json.code !== 0) throw erroAmigavel(json.code, json.message || '');
  return json.data;
}

// ─── OAuth ────────────────────────────────────────────────────────────────────

/** Endereço da tela de autorização do TikTok (o dono da conta de anúncio clica aqui). */
export function urlDeAutorizacao(state: string): string {
  const { appId, redirectUri } = credenciais();
  if (!appId || !redirectUri) throw new Error('TIKTOK_APP_ID/TIKTOK_REDIRECT_URI não configurados.');
  const q = new URLSearchParams({ app_id: appId, state, redirect_uri: redirectUri });
  return `${TIKTOK_AUTH_URL}?${q.toString()}`;
}

/** Troca o auth_code (vale pouco tempo) pelo token de acesso. */
export async function trocarCodigo(authCode: string): Promise<{ token: string; advertiserIds: string[] }> {
  const { appId, secret } = credenciais();
  if (!appId || !secret) throw new Error('TIKTOK_APP_ID/TIKTOK_APP_SECRET não configurados.');
  const data = await chamar('POST', '/oauth2/access_token/', null, { app_id: appId, secret, auth_code: authCode });
  const token = String(data?.access_token || '');
  if (!token) throw new TikTokApiError('O TikTok não devolveu o token de acesso.');
  let ids: string[] = Array.isArray(data?.advertiser_ids) ? data.advertiser_ids.map(String) : [];
  if (!ids.length) {
    // versões novas da API não devolvem a lista aqui: pergunta quais contas foram autorizadas.
    const lista = await chamar('GET', '/oauth2/advertiser/get/', token, { app_id: appId, secret });
    ids = (lista?.list ?? []).map((a: any) => String(a.advertiser_id));
  }
  return { token, advertiserIds: ids };
}

// ─── Estado assinado do OAuth (mesmo desenho do Meta) ─────────────────────────

function stateSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET ausente ou curto demais.');
  return s;
}

/** `produto` (opcional): conta conectada pelo painel de um produto já nasce ligada a ele. */
export function criarState(userId: string, produto?: string | null, ttlMinutes = 30): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + ttlMinutes * 60_000, n: randomBytes(8).toString('hex'), p: 'tiktok', pr: produto || undefined })
  ).toString('base64url');
  const sig = createHmac('sha256', stateSecret()).update(`tiktok-oauth:${payload}`).digest('base64url');
  return `${payload}.${sig}`;
}

export function verificarState(state: string | null | undefined): string | null {
  if (!state) return null;
  const [payload, sig] = state.split('.');
  if (!payload || !sig) return null;
  const esperado = Buffer.from(createHmac('sha256', stateSecret()).update(`tiktok-oauth:${payload}`).digest('base64url'));
  const dado = Buffer.from(sig);
  if (esperado.length !== dado.length || !timingSafeEqual(esperado, dado)) return null;
  try {
    const { uid, exp, p } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (p !== 'tiktok' || !uid || typeof exp !== 'number' || exp < Date.now()) return null;
    return String(uid);
  } catch {
    return null;
  }
}

/** Produto gravado no state. Chamar só depois de verificarState() ter aceitado o mesmo state. */
export function produtoDoState(state: string | null | undefined): string | null {
  try {
    const { pr } = JSON.parse(Buffer.from(String(state).split('.')[0], 'base64url').toString('utf-8'));
    return typeof pr === 'string' && pr.trim() ? pr : null;
  } catch {
    return null;
  }
}

// ─── Contas no D1 ─────────────────────────────────────────────────────────────

let tabelaPronta = false;
export async function garantirTabela() {
  if (tabelaPronta) return;
  await d1Query(
    `CREATE TABLE IF NOT EXISTS upfiy_tiktok_accounts (
       id TEXT PRIMARY KEY,
       name TEXT,
       access_token TEXT NOT NULL,
       currency TEXT,
       timezone TEXT,
       enabled INTEGER DEFAULT 1,
       last_error TEXT,
       last_synced_at DATETIME,
       created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
       updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
     )`
  );
  // produtos ligados à conta (JSON de nomes), igual a google_ads_accounts.products
  await d1Query('ALTER TABLE upfiy_tiktok_accounts ADD COLUMN products TEXT').catch(() => {});
  tabelaPronta = true;
}

export function lerProdutos(v: unknown): string[] {
  try { const l = JSON.parse(String(v || '[]')); return Array.isArray(l) ? l.map(String) : []; } catch { return []; }
}

export type TikTokAccountRow = {
  id: string;
  name: string;
  currency: string | null;
  timezone: string | null;
  enabled: boolean;
  lastError: string | null;
  lastSyncedAt: string | null;
  products: string[];
  _token: string; // nunca devolver ao navegador
};

export async function listarContas(somenteAtivas = true): Promise<TikTokAccountRow[]> {
  await garantirTabela();
  const rows = await d1Query(
    `SELECT id, name, access_token, currency, timezone, enabled, last_error, last_synced_at, products
     FROM upfiy_tiktok_accounts ${somenteAtivas ? 'WHERE enabled = 1' : ''} ORDER BY name`
  );
  return rows
    .filter((r) => r.access_token)
    .map((r) => ({
      id: String(r.id),
      name: r.name || String(r.id),
      currency: r.currency || null,
      timezone: r.timezone || null,
      enabled: Number(r.enabled) === 1,
      lastError: r.last_error || null,
      lastSyncedAt: r.last_synced_at || null,
      products: lerProdutos(r.products),
      _token: r.access_token,
    }));
}

/** Liga/desliga a conta TikTok a um produto (etiqueta em products). Devolve as etiquetas, ou null se a conta não existe. */
export async function etiquetarProduto(id: string, produto: string, ligar: boolean): Promise<string[] | null> {
  await garantirTabela();
  const linha = await d1Query('SELECT products FROM upfiy_tiktok_accounts WHERE id = ? LIMIT 1', [id]);
  if (!linha[0]) return null;
  const alvo = produto.trim().toLowerCase();
  const resto = lerProdutos(linha[0].products).filter((t) => t.trim().toLowerCase() !== alvo);
  const etiquetas = ligar ? [...resto, produto] : resto;
  await d1Query('UPDATE upfiy_tiktok_accounts SET products = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [JSON.stringify(etiquetas), id]);
  return etiquetas;
}

export async function registrarErro(id: string, erro: string | null) {
  try {
    await d1Query('UPDATE upfiy_tiktok_accounts SET last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [erro, id]);
  } catch {
    // melhor esforço
  }
}

const STATUS_CONTA: Record<string, string> = {
  STATUS_ENABLE: '',
  STATUS_DISABLE: 'Conta desativada no TikTok.',
  STATUS_PENDING_CONFIRM: 'Conta aguardando confirmação no TikTok.',
  STATUS_PENDING_VERIFIED: 'Conta aguardando verificação no TikTok.',
  STATUS_CONFIRM_FAIL: 'Conta reprovada no TikTok.',
  STATUS_LIMIT: 'Conta com limite de gasto atingido.',
  STATUS_WAIT_FOR_BPM_AUDIT: 'Conta em auditoria no TikTok.',
  STATUS_CONTRACT_PENDING: 'Contrato da conta pendente no TikTok.',
};

/** Salva (upsert) as contas autorizadas por um token. Devolve as salvas. */
export async function salvarContasDoToken(token: string, advertiserIds: string[]) {
  await garantirTabela();
  const saved: { id: string; name: string }[] = [];
  if (!advertiserIds.length) return { saved };
  const info = await chamar('GET', '/advertiser/info/', token, {
    advertiser_ids: advertiserIds,
    fields: ['advertiser_id', 'name', 'currency', 'timezone', 'status'],
  });
  const lista: any[] = Array.isArray(info) ? info : info?.list ?? [];
  for (const a of lista) {
    const id = String(a.advertiser_id ?? a.id);
    const aviso = STATUS_CONTA[String(a.status)] ?? '';
    await d1Query(
      `INSERT INTO upfiy_tiktok_accounts (id, name, access_token, currency, timezone, enabled, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, access_token = excluded.access_token,
         currency = excluded.currency, timezone = excluded.timezone,
         last_error = excluded.last_error, updated_at = CURRENT_TIMESTAMP`,
      [id, a.name || id, token, a.currency || null, a.timezone || null, aviso || null]
    );
    saved.push({ id, name: a.name || id });
  }
  return { saved };
}

// ─── Campanhas (leitura ao vivo) ──────────────────────────────────────────────

export type TikTokCampaign = {
  accountId: string;
  accountName: string;
  currency: string | null;
  id: string;
  name: string;
  status: 'ACTIVE' | 'PAUSED' | 'OTHER';
  rawStatus: string;
  budget: number | null; // orçamento diário, na moeda da conta (null = sem orçamento na campanha)
  budgetMode: string | null;
  spend: number;
  porDia: Record<string, number>; // AAAA-MM-DD → gasto, na moeda da conta
};

export async function todasAsPaginas(path: string, token: string, params: Record<string, unknown>, pageSize = 1000, maxPaginas = 10): Promise<any[]> {
  const out: any[] = [];
  for (let page = 1; page <= maxPaginas; page++) {
    const data = await chamar('GET', path, token, { ...params, page, page_size: pageSize });
    const lista: any[] = data?.list ?? [];
    out.push(...lista);
    const total = Number(data?.page_info?.total_page ?? 1);
    if (page >= total) break;
  }
  return out;
}

/** Campanhas de uma conta com o gasto do período (datas AAAA-MM-DD, fuso da conta). */
export async function campanhasDaConta(acc: TikTokAccountRow, inicio: string, fim: string): Promise<TikTokCampaign[]> {
  const camps = await todasAsPaginas('/campaign/get/', acc._token, {
    advertiser_id: acc.id,
    fields: ['campaign_id', 'campaign_name', 'operation_status', 'budget', 'budget_mode'],
  });
  const relatorio = await todasAsPaginas('/report/integrated/get/', acc._token, {
    advertiser_id: acc.id,
    report_type: 'BASIC',
    data_level: 'AUCTION_CAMPAIGN',
    dimensions: ['campaign_id', 'stat_time_day'],
    metrics: ['spend'],
    start_date: inicio,
    end_date: fim,
  });
  const gasto = new Map<string, number>();
  const dias = new Map<string, Record<string, number>>();
  for (const r of relatorio) {
    const id = String(r.dimensions?.campaign_id ?? '');
    if (!id) continue;
    const valor = Number(r.metrics?.spend ?? 0);
    gasto.set(id, (gasto.get(id) ?? 0) + valor);
    const dia = String(r.dimensions?.stat_time_day ?? '').slice(0, 10);
    if (dia) {
      const d = dias.get(id) ?? {};
      d[dia] = (d[dia] ?? 0) + valor;
      dias.set(id, d);
    }
  }
  return camps.map((c) => {
    const raw = String(c.operation_status ?? '');
    const modo = c.budget_mode ? String(c.budget_mode) : null;
    return {
      accountId: acc.id,
      accountName: acc.name,
      currency: acc.currency,
      id: String(c.campaign_id),
      name: String(c.campaign_name ?? c.campaign_id),
      status: raw === 'ENABLE' ? 'ACTIVE' : raw === 'DISABLE' ? 'PAUSED' : 'OTHER',
      rawStatus: raw,
      budget: ehOrcamentoDiario(modo) && Number(c.budget) > 0 ? Number(c.budget) : null,
      budgetMode: modo,
      spend: gasto.get(String(c.campaign_id)) ?? 0,
      porDia: dias.get(String(c.campaign_id)) ?? {},
    };
  });
}

// Leitura por produto (do banco, não ao vivo): src/lib/tiktok-leitura.ts → tiktokDoProduto.

// ─── Ações (mudam conta de verdade: só chamadas por clique do usuário) ────────
// Pausar/ativar nos três níveis e orçamento do grupo: tiktok-sync.ts (mudarStatusNivel, mudarOrcamentoGrupo).

export class OrcamentoNaoSuportado extends Error {}
// Smart+ ("diário dinâmico") só aceita mudança por smart_plus/campaign/update/ (o vigia já usa assim). Regra em tiktok-metricas.

/** Orçamento diário da campanha. Campanha sem orçamento próprio (fica no grupo) ou vitalícia: erro explicando. */
export async function mudarOrcamentoDiario(acc: TikTokAccountRow, campaignId: string, valor: number) {
  if (!(valor > 0)) throw new OrcamentoNaoSuportado('Informe um orçamento maior que zero.');
  const lista = await chamar('GET', '/campaign/get/', acc._token, {
    advertiser_id: acc.id,
    filtering: { campaign_ids: [campaignId] },
    fields: ['campaign_id', 'budget', 'budget_mode'],
  });
  const c = (lista?.list ?? [])[0];
  if (!c) throw new OrcamentoNaoSuportado('Campanha não encontrada nesta conta do TikTok.');
  const modo = String(c.budget_mode ?? '');
  if (modo === 'BUDGET_MODE_TOTAL') {
    throw new OrcamentoNaoSuportado('Esta campanha usa orçamento TOTAL (vitalício), não diário. Mude no Gerenciador de Anúncios do TikTok.');
  }
  if (!ehOrcamentoDiario(modo)) {
    throw new OrcamentoNaoSuportado('Esta campanha não tem orçamento próprio: o orçamento fica nos grupos de anúncios. Mude lá, no Gerenciador do TikTok.');
  }
  return chamar('POST', modo === MODO_DIARIO_SMART ? '/smart_plus/campaign/update/' : '/campaign/update/', acc._token, {
    advertiser_id: acc.id,
    campaign_id: campaignId,
    budget: Math.round(valor * 100) / 100,
  });
}
