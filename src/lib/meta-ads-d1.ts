import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { d1Query } from './d1';

/**
 * Meta Ads ligado ao D1 — mesmo desenho do google-ads-d1.ts:
 *  - contas + token de acesso na tabela upfiy_meta_accounts (sem Supabase);
 *  - métricas lidas AO VIVO da Graph API (nada é copiado para tabela de métricas);
 *  - uma conta com erro nunca derruba o resto (entra com zero e o erro volta na resposta);
 *  - mutações (status/orçamento) direto na Graph API.
 *
 * Marketing API v25.0 (mais recente em set/2026; v24 expira em 06/10/2026).
 */

export const META_API_VERSION = 'v25.0';
export const GRAPH = `https://graph.facebook.com/${META_API_VERSION}`;

// ─── Graph helpers ────────────────────────────────────────────────────────────

export class MetaApiError extends Error {
  code?: number;
  constructor(message: string, code?: number) {
    super(message);
    this.code = code;
  }
}

function friendlyError(err: any, status: number): MetaApiError {
  const code = Number(err?.code) || undefined;
  if (code === 190) {
    return new MetaApiError('Token do Meta expirado ou revogado — reconecte a conta em Integrações.', code);
  }
  if (code === 200 || code === 10 || (code && code >= 200 && code < 300)) {
    return new MetaApiError(`Sem permissão no Meta: ${err?.error_user_msg || err?.message || 'verifique ads_management/ads_read.'}`, code);
  }
  if (code === 17 || code === 4 || code === 80004 || code === 613) {
    return new MetaApiError('Limite de chamadas da API do Meta atingido — tente de novo em alguns minutos.', code);
  }
  return new MetaApiError(err?.error_user_msg || err?.message || `Meta Graph API HTTP ${status}`, code);
}

export async function graphGet(path: string, token: string, params: Record<string, string> = {}): Promise<any> {
  const qs = new URLSearchParams({ ...params, access_token: token });
  const res = await fetch(`${GRAPH}/${path.replace(/^\//, '')}?${qs}`, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) throw friendlyError(data?.error, res.status);
  return data;
}

/** GET que segue paging.next até o fim (limite de segurança de páginas). */
export async function graphGetAll(path: string, token: string, params: Record<string, string> = {}, maxPages = 20): Promise<any[]> {
  const out: any[] = [];
  let data = await graphGet(path, token, { limit: '500', ...params });
  out.push(...(data.data ?? []));
  let pages = 1;
  while (data?.paging?.next && pages < maxPages) {
    const res = await fetch(data.paging.next, { cache: 'no-store' });
    data = await res.json().catch(() => ({}));
    if (!res.ok || data?.error) throw friendlyError(data?.error, res.status);
    out.push(...(data.data ?? []));
    pages++;
  }
  return out;
}

export async function graphPost(path: string, token: string, body: Record<string, string>): Promise<any> {
  const res = await fetch(`${GRAPH}/${path.replace(/^\//, '')}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...body, access_token: token }),
    cache: 'no-store',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) throw friendlyError(data?.error, res.status);
  return data;
}

// ─── Tokens ───────────────────────────────────────────────────────────────────

function appCredentials(): { appId: string; appSecret: string } | null {
  const appId = process.env.META_APP_ID?.trim();
  const appSecret = process.env.META_APP_SECRET?.trim();
  return appId && appSecret ? { appId, appSecret } : null;
}

/** Troca token curto (ou longo de usuário) por um de longa duração (~60 dias). */
export async function exchangeForLongLived(token: string): Promise<{ token: string; expiresAt: Date | null }> {
  const app = appCredentials();
  if (!app) throw new Error('META_APP_ID/META_APP_SECRET não configurados.');
  const qs = new URLSearchParams({
    grant_type: 'fb_exchange_token',
    client_id: app.appId,
    client_secret: app.appSecret,
    fb_exchange_token: token,
  });
  const res = await fetch(`${GRAPH}/oauth/access_token?${qs}`, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) throw friendlyError(data?.error, res.status);
  const expiresIn = Number(data.expires_in) || 0;
  return { token: data.access_token, expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null };
}

/** Troca o code do OAuth por token e já estende para longa duração. */
export async function exchangeOAuthCode(code: string): Promise<{ token: string; expiresAt: Date | null }> {
  const app = appCredentials();
  const redirectUri = process.env.META_REDIRECT_URI?.trim();
  if (!app || !redirectUri) throw new Error('META_APP_ID/META_APP_SECRET/META_REDIRECT_URI não configurados.');
  const qs = new URLSearchParams({ client_id: app.appId, client_secret: app.appSecret, redirect_uri: redirectUri, code });
  const res = await fetch(`${GRAPH}/oauth/access_token?${qs}`, { cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data?.error) throw friendlyError(data?.error, res.status);
  try {
    return await exchangeForLongLived(data.access_token);
  } catch {
    const expiresIn = Number(data.expires_in) || 0;
    return { token: data.access_token, expiresAt: expiresIn ? new Date(Date.now() + expiresIn * 1000) : null };
  }
}

export type TokenInfo = { valid: boolean; expiresAt: Date | null; neverExpires: boolean; scopes: string[]; error?: string };

/** /debug_token com o app token. null se o app não estiver configurado (não dá para inspecionar). */
export async function inspectToken(token: string): Promise<TokenInfo | null> {
  const app = appCredentials();
  if (!app) return null;
  try {
    const data = await graphGet('debug_token', `${app.appId}|${app.appSecret}`, { input_token: token });
    const d = data?.data ?? {};
    const exp = Number(d.expires_at) || 0;
    const dataExp = Number(d.data_access_expires_at) || 0;
    // expires_at = 0 → token que não expira (System User). Mesmo assim o acesso a dados expira em data_access_expires_at.
    const effective = exp || dataExp;
    return {
      valid: Boolean(d.is_valid),
      expiresAt: effective ? new Date(effective * 1000) : null,
      neverExpires: !exp,
      scopes: Array.isArray(d.scopes) ? d.scopes : [],
      error: d.error?.message,
    };
  } catch {
    return null;
  }
}

/** Token recebido → melhor token possível (longa duração se der) + expiração. */
export async function normalizeToken(raw: string): Promise<{ token: string; expiresAt: Date | null }> {
  let token = raw.trim();
  let expiresAt: Date | null = null;
  if (appCredentials()) {
    try {
      const ll = await exchangeForLongLived(token);
      token = ll.token;
      expiresAt = ll.expiresAt;
    } catch {
      // Token de System User ou de outro app: não troca, usa como veio.
    }
    const info = await inspectToken(token);
    if (info?.expiresAt) expiresAt = info.expiresAt;
    else if (info?.neverExpires) expiresAt = null;
  }
  return { token, expiresAt };
}

// ─── Contas ───────────────────────────────────────────────────────────────────

export const META_ACCOUNT_STATUS: Record<number, string> = {
  1: 'ACTIVE',
  2: 'DISABLED',
  3: 'UNSETTLED',
  7: 'PENDING_RISK_REVIEW',
  8: 'PENDING_SETTLEMENT',
  9: 'IN_GRACE_PERIOD',
  100: 'PENDING_CLOSURE',
  101: 'CLOSED',
  201: 'ANY_ACTIVE',
  202: 'ANY_CLOSED',
};

export type GraphAdAccount = { id: string; name: string; account_status: number; currency: string; timezone_name?: string };

/** Contas de anúncio que o token enxerga (valida o token de quebra). */
export async function listAdAccountsForToken(token: string): Promise<GraphAdAccount[]> {
  return graphGetAll('me/adaccounts', token, { fields: 'id,name,account_status,currency,timezone_name' }, 10);
}

/** Salva (upsert) todas as contas visíveis pelo token. Devolve as salvas. */
export async function upsertAccountsFromToken(rawToken: string) {
  const accountsList = await listAdAccountsForToken(rawToken.trim());
  if (!accountsList.length) return { saved: [] as { id: string; name: string }[], skipped: 0, expiresAt: null as Date | null };

  const { token, expiresAt } = await normalizeToken(rawToken);
  const saved: { id: string; name: string }[] = [];
  let skipped = 0;
  for (const a of accountsList) {
    if (a.account_status === 101) {
      skipped++;
      continue; // conta encerrada
    }
    const statusLabel = META_ACCOUNT_STATUS[a.account_status] ?? `STATUS_${a.account_status}`;
    await d1Query(
      `INSERT INTO upfiy_meta_accounts (id, name, access_token, token_expires_at, currency, enabled, last_error, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
       ON CONFLICT(id) DO UPDATE SET name = excluded.name, access_token = excluded.access_token,
         token_expires_at = excluded.token_expires_at, currency = excluded.currency,
         last_error = excluded.last_error, updated_at = CURRENT_TIMESTAMP`,
      [
        a.id,
        a.name,
        token,
        expiresAt ? toSqlDate(expiresAt) : null,
        a.currency || null,
        a.account_status === 1 ? null : `Conta com status ${statusLabel} no Meta.`,
      ]
    );
    saved.push({ id: a.id, name: a.name });
  }
  return { saved, skipped, expiresAt };
}

export function toSqlDate(d: Date): string {
  return d.toISOString().slice(0, 19).replace('T', ' ');
}

export type MetaAccountRow = {
  id: string;
  name: string;
  currency: string | null;
  enabled: boolean;
  tokenExpiresAt: string | null;
  lastError: string | null;
  lastSyncedAt: string | null;
  createdAt: string | null;
  _token: string;
};

/** Contas do D1 (com token — nunca devolver isso ao navegador). */
export async function listMetaAccounts(onlyEnabled = true): Promise<MetaAccountRow[]> {
  const rows = await d1Query(
    `SELECT id, name, access_token, token_expires_at, currency, enabled, last_error, last_synced_at, created_at
     FROM upfiy_meta_accounts ${onlyEnabled ? 'WHERE enabled = 1' : ''} ORDER BY name`
  );
  return rows
    .filter((r) => r.access_token)
    .map((r) => ({
      id: String(r.id),
      name: r.name || String(r.id),
      currency: r.currency || null,
      enabled: Number(r.enabled) === 1,
      tokenExpiresAt: r.token_expires_at || null,
      lastError: r.last_error || null,
      lastSyncedAt: r.last_synced_at || null,
      createdAt: r.created_at || null,
      _token: r.access_token,
    }));
}

export async function setAccountError(accountId: string, error: string | null) {
  try {
    await d1Query('UPDATE upfiy_meta_accounts SET last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [error, accountId]);
  } catch {
    // best-effort
  }
}

// ─── Moeda ────────────────────────────────────────────────────────────────────

// Orçamentos na Graph API vêm na menor unidade da moeda (centavos para BRL/USD).
// Moedas sem casas decimais no Meta (offset 1):
const ZERO_DECIMAL = new Set(['CLP', 'COP', 'CRC', 'HUF', 'ISK', 'IDR', 'JPY', 'KRW', 'PYG', 'TWD', 'VND']);
export function currencyOffset(currency: string | null | undefined): number {
  return currency && ZERO_DECIMAL.has(currency.toUpperCase()) ? 1 : 100;
}

// ─── Campanhas + insights ─────────────────────────────────────────────────────

type Action = { action_type: string; value: string };

/**
 * Compras reportadas pelo Meta. 'omni_purchase', 'purchase' e
 * 'offsite_conversion.fb_pixel_purchase' são a MESMA compra vista de ângulos
 * diferentes — somar os três triplica. Pega o primeiro que existir.
 */
const PURCHASE_PRIORITY = ['omni_purchase', 'purchase', 'offsite_conversion.fb_pixel_purchase'];
export function pickPurchase(actions: Action[] | undefined): number {
  for (const t of PURCHASE_PRIORITY) {
    const f = actions?.find((a) => a.action_type === t);
    if (f) return parseFloat(f.value) || 0;
  }
  return 0;
}

export type BudgetLevel = 'campaign_daily' | 'campaign_lifetime' | 'adset';

export type MetaCampaignWithMetrics = {
  accountId: string;
  accountName: string;
  currency: string | null;
  campaignId: string;
  name: string;
  status: string; // ACTIVE | PAUSED
  effectiveStatus: string;
  objective: string;
  budgetLevel: BudgetLevel;
  dailyBudget: number; // em unidades da moeda (R$); para ABO = soma dos conjuntos ativos
  lifetimeBudget: number;
  spend: number;
  clicks: number;
  impressions: number;
  metaPurchases: number;
  metaPurchaseValue: number;
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Todas as campanhas (ativas/pausadas) de todas as contas habilitadas, com
 * métricas do período. Três leituras por conta: campanhas, conjuntos (para o
 * orçamento de ABO) e insights no nível de campanha.
 */
export async function getMetaCampaignsWithMetrics(
  startDate: string,
  endDate: string
): Promise<{ campaigns: MetaCampaignWithMetrics[]; errors: { account_id: string; account_name: string; error: string }[] }> {
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) throw new Error('Data inválida.');
  const accounts = await listMetaAccounts(true);
  const campaigns: MetaCampaignWithMetrics[] = [];
  const errors: { account_id: string; account_name: string; error: string }[] = [];

  await Promise.all(
    accounts.map(async (acc) => {
      try {
        const offset = currencyOffset(acc.currency);
        const [list, adsets, insights] = await Promise.all([
          graphGetAll(`${acc.id}/campaigns`, acc._token, {
            fields: 'id,name,status,effective_status,objective,daily_budget,lifetime_budget',
          }),
          graphGetAll(`${acc.id}/adsets`, acc._token, {
            fields: 'campaign_id,status,daily_budget,lifetime_budget',
          }),
          graphGetAll(`${acc.id}/insights`, acc._token, {
            level: 'campaign',
            fields: 'campaign_id,spend,impressions,clicks,actions,action_values',
            time_range: JSON.stringify({ since: startDate, until: endDate }),
          }),
        ]);

        const ins = new Map<string, any>();
        for (const r of insights) ins.set(String(r.campaign_id), r);

        const adsetBudget = new Map<string, number>();
        for (const s of adsets) {
          if (s.status !== 'ACTIVE') continue;
          const v = Number(s.daily_budget || 0);
          if (v > 0) adsetBudget.set(String(s.campaign_id), (adsetBudget.get(String(s.campaign_id)) || 0) + v);
        }

        for (const c of list) {
          if (c.status !== 'ACTIVE' && c.status !== 'PAUSED') continue;
          const id = String(c.id);
          const m = ins.get(id) || {};
          const daily = Number(c.daily_budget || 0);
          const lifetime = Number(c.lifetime_budget || 0);
          const budgetLevel: BudgetLevel = daily > 0 ? 'campaign_daily' : lifetime > 0 ? 'campaign_lifetime' : 'adset';
          campaigns.push({
            accountId: acc.id,
            accountName: acc.name,
            currency: acc.currency,
            campaignId: id,
            name: c.name,
            status: c.status,
            effectiveStatus: c.effective_status || c.status,
            objective: c.objective || 'UNKNOWN',
            budgetLevel,
            dailyBudget: (budgetLevel === 'adset' ? adsetBudget.get(id) || 0 : daily) / offset,
            lifetimeBudget: lifetime / offset,
            spend: parseFloat(m.spend) || 0,
            clicks: Number(m.clicks) || 0,
            impressions: Number(m.impressions) || 0,
            metaPurchases: pickPurchase(m.actions),
            metaPurchaseValue: pickPurchase(m.action_values),
          });
        }
        if (acc.lastError) await setAccountError(acc.id, null);
      } catch (err: any) {
        console.error(`[meta-ads-d1] conta ${acc.name} (${acc.id}):`, err.message);
        errors.push({ account_id: acc.id, account_name: acc.name, error: err.message });
        await setAccountError(acc.id, err.message);
      }
    })
  );
  return { campaigns, errors };
}

export type MetaAdObjectWithMetrics = {
  accountId: string;
  accountName: string;
  currency: string | null;
  id: string; // id do conjunto ou do anúncio
  campaignId: string;
  adsetId: string | null; // anúncio: conjunto pai · conjunto: ele mesmo
  name: string;
  status: string; // ACTIVE | PAUSED
  effectiveStatus: string;
  dailyBudget: number | null; // só conjunto com orçamento próprio (ABO); em R$
  lifetimeBudget: number | null;
  spend: number;
  clicks: number;
  impressions: number;
  metaPurchases: number;
  metaPurchaseValue: number;
};

/**
 * SOMENTE LEITURA: conjuntos ou anúncios (ativos/pausados) de todas as contas
 * habilitadas, com métricas do período. Duas leituras por conta: a lista e os
 * insights no mesmo nível. Mesmo contrato de erro de getMetaCampaignsWithMetrics.
 */
export async function getMetaAdObjectsWithMetrics(
  level: 'adset' | 'ad',
  startDate: string,
  endDate: string
): Promise<{ objects: MetaAdObjectWithMetrics[]; errors: { account_id: string; account_name: string; error: string }[] }> {
  if (!DATE_RE.test(startDate) || !DATE_RE.test(endDate)) throw new Error('Data inválida.');
  const accounts = await listMetaAccounts(true);
  const objects: MetaAdObjectWithMetrics[] = [];
  const errors: { account_id: string; account_name: string; error: string }[] = [];
  const idField = level === 'adset' ? 'adset_id' : 'ad_id';

  await Promise.all(
    accounts.map(async (acc) => {
      try {
        const offset = currencyOffset(acc.currency);
        const [list, insights] = await Promise.all([
          graphGetAll(`${acc.id}/${level === 'adset' ? 'adsets' : 'ads'}`, acc._token, {
            fields: level === 'adset'
              ? 'id,name,status,effective_status,campaign_id,daily_budget,lifetime_budget'
              : 'id,name,status,effective_status,campaign_id,adset_id',
          }),
          graphGetAll(`${acc.id}/insights`, acc._token, {
            level,
            fields: `${idField},spend,impressions,clicks,actions,action_values`,
            time_range: JSON.stringify({ since: startDate, until: endDate }),
          }),
        ]);
        const ins = new Map<string, any>();
        for (const r of insights) ins.set(String(r[idField]), r);

        for (const o of list) {
          if (o.status !== 'ACTIVE' && o.status !== 'PAUSED') continue;
          const id = String(o.id);
          const m = ins.get(id) || {};
          const daily = Number(o.daily_budget || 0);
          const lifetime = Number(o.lifetime_budget || 0);
          objects.push({
            accountId: acc.id,
            accountName: acc.name,
            currency: acc.currency,
            id,
            campaignId: String(o.campaign_id || ''),
            adsetId: level === 'adset' ? id : o.adset_id ? String(o.adset_id) : null,
            name: o.name,
            status: o.status,
            effectiveStatus: o.effective_status || o.status,
            dailyBudget: daily > 0 ? daily / offset : null,
            lifetimeBudget: lifetime > 0 ? lifetime / offset : null,
            spend: parseFloat(m.spend) || 0,
            clicks: Number(m.clicks) || 0,
            impressions: Number(m.impressions) || 0,
            metaPurchases: pickPurchase(m.actions),
            metaPurchaseValue: pickPurchase(m.action_values),
          });
        }
      } catch (err: any) {
        console.error(`[meta-ads-d1] ${level} conta ${acc.name} (${acc.id}):`, err.message);
        errors.push({ account_id: acc.id, account_name: acc.name, error: err.message });
      }
    })
  );
  return { objects, errors };
}

// ─── Mutações ─────────────────────────────────────────────────────────────────

/**
 * Acha a conta dona da campanha. id = "act_123:456" ou só "456".
 * Sem conta no id: pergunta à Graph (campo account_id) com cada token distinto.
 */
export async function findAccountForMetaCampaign(raw: string): Promise<{ acc: MetaAccountRow; campaignId: string }> {
  const s = String(raw).replace(/^meta_/, '');
  const [accPart, campPart] = s.includes(':') ? s.split(':') : [null, s];
  const campaignId = String(campPart);
  if (!/^\d+$/.test(campaignId)) throw new Error('ID de campanha inválido.');
  const accounts = await listMetaAccounts(false);
  if (accPart) {
    const acc = accounts.find((a) => a.id === accPart);
    if (!acc) throw new Error('Conta Meta não conectada.');
    return { acc, campaignId };
  }
  const tried = new Set<string>();
  for (const acc of accounts) {
    if (tried.has(acc._token)) continue;
    tried.add(acc._token);
    try {
      const d = await graphGet(campaignId, acc._token, { fields: 'account_id' });
      const owner = accounts.find((a) => a.id === `act_${d.account_id}`);
      if (owner) return { acc: owner, campaignId };
    } catch {
      // token sem acesso a essa campanha — tenta o próximo
    }
  }
  throw new Error('Campanha não encontrada em nenhuma conta Meta conectada.');
}

export async function setMetaCampaignStatus(acc: MetaAccountRow, campaignId: string, status: 'ACTIVE' | 'PAUSED') {
  return graphPost(campaignId, acc._token, { status });
}

export class BudgetLevelError extends Error {
  level: BudgetLevel;
  constructor(message: string, level: BudgetLevel) {
    super(message);
    this.level = level;
  }
}

/**
 * Orçamento diário no nível da campanha (CBO / Advantage+ campaign budget).
 * ABO (orçamento nos conjuntos) e orçamento vitalício → erro explicando.
 */
export async function setMetaCampaignDailyBudget(acc: MetaAccountRow, campaignId: string, dailyBudget: number) {
  const c = await graphGet(campaignId, acc._token, { fields: 'name,daily_budget,lifetime_budget' });
  if (Number(c.daily_budget || 0) > 0) {
    const minor = Math.round(dailyBudget * currencyOffset(acc.currency));
    await graphPost(campaignId, acc._token, { daily_budget: String(minor) });
    return { level: 'campaign_daily' as BudgetLevel };
  }
  if (Number(c.lifetime_budget || 0) > 0) {
    throw new BudgetLevelError(
      'Esta campanha usa orçamento VITALÍCIO (total), não diário. Altere o orçamento total no Gerenciador de Anúncios do Meta.',
      'campaign_lifetime'
    );
  }
  let n = 0;
  try {
    const sets = await graphGetAll(`${campaignId}/adsets`, acc._token, { fields: 'id,status' }, 3);
    n = sets.filter((s) => s.status === 'ACTIVE').length;
  } catch {
    // só para a mensagem
  }
  throw new BudgetLevelError(
    `Esta campanha usa orçamento por CONJUNTO DE ANÚNCIOS (ABO)${n ? `, com ${n} conjunto${n > 1 ? 's' : ''} ativo${n > 1 ? 's' : ''}` : ''}. ` +
      'Não existe orçamento diário da campanha para mudar — ajuste o orçamento de cada conjunto no Gerenciador de Anúncios, ' +
      'ou ative o orçamento de campanha (Advantage+/CBO) lá.',
    'adset'
  );
}

// ─── Atribuição de receita (D1 purchases) ─────────────────────────────────────

/**
 * Vendas aprovadas agrupadas por utm_campaign no período (datas locais BR).
 * is_meta = veio de tráfego Meta (utm_source facebook/instagram/… ou com fbclid).
 */
export async function getPurchasesByUtmCampaign(startDate: string, endDate: string) {
  return getPurchasesByUtm('utm_campaign', startDate, endDate);
}

/**
 * Igual a getPurchasesByUtmCampaign, agrupando pela coluna pedida. O padrão de UTM do Meta
 * (AbaUtms) manda utm_medium = "{{adset.name}}|{{adset.id}}" e utm_content = "{{ad.name}}|{{ad.id}}",
 * então attributeRevenue casa conjunto/anúncio do mesmo jeito que casa campanha.
 * O campo de saída continua utmCampaign (é o que attributeRevenue lê), mas traz o valor da coluna pedida.
 */
export async function getPurchasesByUtm(col: 'utm_campaign' | 'utm_medium' | 'utm_content', startDate: string, endDate: string) {
  if (!['utm_campaign', 'utm_medium', 'utm_content'].includes(col)) throw new Error('Coluna de UTM inválida.');
  const rows = await d1Query(
    `SELECT ${col} AS utm,
            CASE WHEN lower(COALESCE(utm_source,'')) IN ('facebook','fb','meta','instagram','ig','facebook_ads','fb_ads','meta_ads')
                   OR (fbclid IS NOT NULL AND fbclid <> '') THEN 1 ELSE 0 END AS is_meta,
            COUNT(*) AS n, SUM(__BRL__) AS revenue
     FROM purchases
     WHERE event_name = 'purchase' AND ${col} IS NOT NULL AND ${col} <> ''
       AND datetime(created_at, '-3 hours') >= ? AND datetime(created_at, '-3 hours') <= ?
     GROUP BY ${col}, is_meta`,
    [`${startDate} 00:00:00`, `${endDate} 23:59:59`]
  );
  return rows.map((r) => ({
    utmCampaign: String(r.utm),
    isMeta: Number(r.is_meta) === 1,
    n: Number(r.n) || 0,
    revenue: Number(r.revenue) || 0,
  }));
}

/**
 * Casa cada grupo de vendas com UMA campanha Meta:
 *  1. pelo ID da campanha — utm_campaign = "{{campaign.id}}", ou o ID aparece
 *     como pedaço separado por | (padrão UTMify "{{campaign.name}}|{{campaign.id}}");
 *  2. senão, pelo NOME da campanha ({{campaign.name}}), só em vendas vindas do
 *     Meta e só se o nome for único entre as campanhas (nome repetido = ambíguo).
 * Cada venda conta para no máximo uma campanha.
 */
export function attributeRevenue(
  campaigns: { campaignId: string; name: string }[],
  groups: { utmCampaign: string; isMeta: boolean; n: number; revenue: number }[]
): Map<string, { n: number; revenue: number }> {
  const ids = new Set(campaigns.map((c) => c.campaignId));
  const nameCount = new Map<string, number>();
  const byName = new Map<string, string>();
  for (const c of campaigns) {
    const k = c.name.trim().toLowerCase();
    nameCount.set(k, (nameCount.get(k) || 0) + 1);
    byName.set(k, c.campaignId);
  }
  const out = new Map<string, { n: number; revenue: number }>();
  const add = (id: string, g: { n: number; revenue: number }) => {
    const cur = out.get(id) || { n: 0, revenue: 0 };
    cur.n += g.n;
    cur.revenue += g.revenue;
    out.set(id, cur);
  };

  for (const g of groups) {
    const raw = g.utmCampaign.trim();
    const pieces = raw.split('|').map((p) => p.trim()).filter(Boolean);
    const idHit = [raw, ...pieces].find((p) => ids.has(p));
    if (idHit) {
      add(idHit, g);
      continue;
    }
    if (!g.isMeta) continue;
    const nameHit = [raw, ...pieces]
      .map((p) => p.toLowerCase())
      .find((p) => nameCount.get(p) === 1);
    if (nameHit) add(byName.get(nameHit)!, g);
  }
  return out;
}

// ─── OAuth state assinado ─────────────────────────────────────────────────────

/**
 * state do OAuth = uid + expiração assinados com SESSION_SECRET. Funciona mesmo
 * quando o login no Facebook acontece em outro navegador (link AdsPower), onde
 * não há cookie de sessão do TrueTrack — e impede que alguém de fora injete contas.
 */
function stateSecret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET ausente ou curto demais.');
  return s;
}

export function createOAuthState(userId: string, ttlMinutes = 30): string {
  const payload = Buffer.from(
    JSON.stringify({ uid: userId, exp: Date.now() + ttlMinutes * 60_000, n: randomBytes(8).toString('hex'), p: 'meta' })
  ).toString('base64url');
  const sig = createHmac('sha256', stateSecret()).update(`meta-oauth:${payload}`).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifyOAuthState(state: string | null | undefined): string | null {
  if (!state) return null;
  const [payload, sig] = state.split('.');
  if (!payload || !sig) return null;
  const expected = Buffer.from(createHmac('sha256', stateSecret()).update(`meta-oauth:${payload}`).digest('base64url'));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { uid, exp, p } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (p !== 'meta' || !uid || typeof exp !== 'number' || exp < Date.now()) return null;
    return String(uid);
  } catch {
    return null;
  }
}
