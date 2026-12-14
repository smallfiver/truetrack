// ─── Meta Marketing API v25 ──────────────────────────────────────────────────
// Docs: https://developers.facebook.com/docs/marketing-api

const API_BASE = 'https://graph.facebook.com/v25.0';

// ─── OAuth2 ───────────────────────────────────────────────────────────────────

export async function exchangeCodeForToken(code: string) {
  const params = new URLSearchParams({
    client_id:     process.env.META_APP_ID!.trim(),
    client_secret: process.env.META_APP_SECRET!.trim(),
    redirect_uri:  process.env.META_REDIRECT_URI!.trim(),
    code,
  });
  const resp = await fetch(`${API_BASE}/oauth/access_token?${params}`);
  const data = await resp.json();
  if (!resp.ok || data.error) throw new Error(data.error?.message ?? 'Token exchange failed');

  // Troca o token de curta duração pelo de longa duração (60 dias)
  const longLived = await exchangeForLongLivedToken(data.access_token as string);
  return longLived;
}

export async function exchangeForLongLivedToken(shortToken: string) {
  const params = new URLSearchParams({
    grant_type:        'fb_exchange_token',
    client_id:         process.env.META_APP_ID!.trim(),
    client_secret:     process.env.META_APP_SECRET!.trim(),
    fb_exchange_token: shortToken,
  });
  const resp = await fetch(`${API_BASE}/oauth/access_token?${params}`);
  const data = await resp.json();
  if (!resp.ok || data.error) throw new Error(data.error?.message ?? 'Long-lived token exchange failed');

  const expiresIn = (data.expires_in as number) ?? 5184000; // 60 dias padrão
  return {
    accessToken: data.access_token as string,
    expiresAt:   new Date(Date.now() + expiresIn * 1000),
  };
}

export async function refreshLongLivedToken(currentToken: string) {
  // Meta: basta trocar o token atual por um novo de longa duração
  return exchangeForLongLivedToken(currentToken);
}

// ─── Accounts ─────────────────────────────────────────────────────────────────

export async function listAdAccounts(accessToken: string) {
  const params = new URLSearchParams({
    access_token: accessToken,
    fields: 'id,name,account_status,currency,timezone_name',
    limit: '50',
  });
  const resp = await fetch(`${API_BASE}/me/adaccounts?${params}`);
  const data = await resp.json();
  if (!resp.ok || data.error) throw new Error(data.error?.message ?? 'Failed to list ad accounts');
  return (data.data ?? []) as MetaAdAccount[];
}

export interface MetaAdAccount {
  id: string;             // "act_XXXXXXXXXX"
  name: string;
  account_status: number; // 1=ACTIVE, 2=DISABLED, 3=UNSETTLED, 7=PENDING, 9=IN_GRACE_PERIOD
  currency: string;
  timezone_name: string;
}

// account_status codes
export const META_ACCOUNT_STATUS: Record<number, string> = {
  1: 'ACTIVE',
  2: 'DISABLED',
  3: 'UNSETTLED',
  7: 'PENDING_REVIEW',
  8: 'PENDING_SETTLEMENT',
  9: 'IN_GRACE_PERIOD',
  100: 'TEMPORARILY_UNAVAILABLE',
  101: 'PENDING_CLOSURE',
};

// ─── Campaigns ────────────────────────────────────────────────────────────────

export interface MetaCampaign {
  id: string;
  name: string;
  status: 'ACTIVE' | 'PAUSED' | 'DELETED' | 'ARCHIVED';
  objective: string;
  daily_budget?: string;
  lifetime_budget?: string;
  created_time: string;
}

export async function getCampaigns(accessToken: string, adAccountId: string) {
  const params = new URLSearchParams({
    access_token: accessToken,
    fields: 'id,name,status,objective,daily_budget,lifetime_budget,created_time',
    limit: '200',
  });
  const resp = await fetch(`${API_BASE}/${adAccountId}/campaigns?${params}`);
  const data = await resp.json();
  if (!resp.ok || data.error) throw new Error(data.error?.message ?? 'Failed to fetch campaigns');
  const all = (data.data ?? []) as MetaCampaign[];
  // Filter client-side — exclude deleted/archived
  return all.filter(c => c.status === 'ACTIVE' || c.status === 'PAUSED');
}

// ─── Insights (métricas) ──────────────────────────────────────────────────────

export interface MetaInsight {
  campaign_id: string;
  campaign_name: string;
  date_start: string;
  date_stop: string;
  spend: string;
  impressions: string;
  clicks: string;
  actions?: { action_type: string; value: string }[];
  action_values?: { action_type: string; value: string }[];
}

export async function getCampaignInsights(
  accessToken: string,
  adAccountId: string,
  options: { datePreset?: string; since?: string; until?: string } = {}
) {
  const { datePreset = 'last_30d', since, until } = options;

  const base: Record<string, string> = {
    access_token:   accessToken,
    level:          'campaign',
    fields:         'campaign_id,campaign_name,spend,impressions,clicks,actions,action_values',
    limit:          '500',
    time_increment: '1',
  };

  // Intervalo explícito tem prioridade; caso contrário usa date_preset
  if (since && until) {
    base.time_range = JSON.stringify({ since, until });
  } else {
    base.date_preset = datePreset;
  }

  const params = new URLSearchParams(base);
  const resp = await fetch(`${API_BASE}/${adAccountId}/insights?${params}`);
  const data = await resp.json();
  if (!resp.ok || data.error) throw new Error(data.error?.message ?? 'Failed to fetch insights');
  return (data.data ?? []) as MetaInsight[];
}

// ─── Mutations ────────────────────────────────────────────────────────────────

export async function setCampaignStatus(
  accessToken: string,
  campaignId: string,
  status: 'ACTIVE' | 'PAUSED'
) {
  const params = new URLSearchParams({ access_token: accessToken });
  const resp = await fetch(`${API_BASE}/${campaignId}?${params}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ status }),
  });
  const data = await resp.json();
  if (!resp.ok || data.error) throw new Error(data.error?.message ?? 'Failed to update campaign status');
  return data;
}

export async function setCampaignDailyBudget(
  accessToken: string,
  campaignId: string,
  dailyBudgetCents: number // em centavos (100 = R$1,00)
) {
  const params = new URLSearchParams({ access_token: accessToken });
  const resp = await fetch(`${API_BASE}/${campaignId}?${params}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ daily_budget: String(dailyBudgetCents) }),
  });
  const data = await resp.json();
  if (!resp.ok || data.error) throw new Error(data.error?.message ?? 'Failed to update campaign budget');
  return data;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Extrai valor de uma action type específica */
export function getActionValue(
  actions: { action_type: string; value: string }[] | undefined,
  type: string
): number {
  const found = actions?.find((a) => a.action_type === type);
  return found ? parseFloat(found.value) || 0 : 0;
}

/** Soma múltiplos action types */
export function sumActions(
  actions: { action_type: string; value: string }[] | undefined,
  types: string[]
): number {
  return (actions ?? [])
    .filter((a) => types.includes(a.action_type))
    .reduce((sum, a) => sum + (parseFloat(a.value) || 0), 0);
}

/** Tipos de conversão de compra */
export const PURCHASE_ACTION_TYPES = [
  'offsite_conversion.fb_pixel_purchase',
  'omni_purchase',
  'purchase',
];

/** Tipos de valor de compra */
export const PURCHASE_VALUE_TYPES = [
  'offsite_conversion.fb_pixel_purchase',
  'omni_purchase',
  'purchase',
];
