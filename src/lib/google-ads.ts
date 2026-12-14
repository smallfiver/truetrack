// ─── Google Ads REST API v17 ───────────────────────────────────────────────
// Docs: https://developers.google.com/google-ads/api/rest/reference/rest/v17

const API_BASE = 'https://googleads.googleapis.com/v17';

// ─── Trava de segurança: allowlist de redirect_uri ─────────────────────────
// Estas são as ÚNICAS URLs autorizadas no Google Cloud Console. O redirect_uri
// enviado ao Google TEM de ser byte a byte idêntico a uma destas — caso
// contrário o Google retorna "Erro 400: redirect_uri_mismatch".
// O domínio do painel vem do .env (GOOGLE_REDIRECT_URI / NEXT_PUBLIC_GOOGLE_REDIRECT_URI).
export const ALLOWED_GOOGLE_REDIRECT_URIS: readonly string[] = [
  'http://localhost:3000/api/auth/google/callback',
  process.env.GOOGLE_REDIRECT_URI,
  process.env.NEXT_PUBLIC_GOOGLE_REDIRECT_URI,
].filter((u): u is string => !!u);

const CANONICAL_GOOGLE_REDIRECT_URI =
  process.env.GOOGLE_REDIRECT_URI ?? process.env.NEXT_PUBLIC_GOOGLE_REDIRECT_URI ?? 'http://localhost:3000/api/auth/google/callback';

// Deriva o redirect_uri a partir do host da requisição (com/sem www, localhost)
// e o valida contra a allowlist. Nunca devolve um valor fora da lista.
export function resolveGoogleRedirectUri(request: Request): string {
  const headers = request.headers;

  // Em produção (Vercel) o host real vem em x-forwarded-*; em dev, no host.
  const rawHost = headers.get('x-forwarded-host') ?? headers.get('host') ?? '';
  const host = rawHost.split(',')[0].trim();

  const rawProto = headers.get('x-forwarded-proto') ?? '';
  const proto =
    rawProto.split(',')[0].trim() ||
    (host.startsWith('localhost') || host.startsWith('127.0.0.1') ? 'http' : 'https');

  const candidate = `${proto}://${host}/api/auth/google/callback`;

  // 1. Se o host atual corresponde exatamente a uma URI autorizada, use-a.
  if ((ALLOWED_GOOGLE_REDIRECT_URIS as readonly string[]).includes(candidate)) {
    return candidate;
  }

  // 2. Fallback: variável de ambiente (precisa estar na allowlist).
  const envUri =
    process.env.NEXT_PUBLIC_GOOGLE_REDIRECT_URI ?? process.env.GOOGLE_REDIRECT_URI;
  if (envUri && (ALLOWED_GOOGLE_REDIRECT_URIS as readonly string[]).includes(envUri)) {
    return envUri;
  }

  // 3. Último recurso seguro: URL canônica de produção.
  return CANONICAL_GOOGLE_REDIRECT_URI;
}

function headers(accessToken: string, managerId?: string | null) {
  const h: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'developer-token': process.env.GOOGLE_ADS_DEVELOPER_TOKEN ?? '',
    'Content-Type': 'application/json',
  };
  if (managerId) h['login-customer-id'] = managerId.replace(/-/g, '');
  return h;
}

async function gaqlSearch(
  accessToken: string,
  customerId: string,
  query: string,
  managerId?: string | null
) {
  const cleanId = customerId.replace(/-/g, '');
  const resp = await fetch(`${API_BASE}/customers/${cleanId}/googleAds:search`, {
    method: 'POST',
    headers: headers(accessToken, managerId),
    body: JSON.stringify({ query }),
  });
  const data = await resp.json();
  if (!resp.ok) {
    const msg = data?.error?.message ?? JSON.stringify(data);
    throw new Error(`Google Ads API error: ${msg}`);
  }
  return (data.results ?? []) as Record<string, unknown>[];
}

// ─── OAuth2 ───────────────────────────────────────────────────────────────

// IMPORTANTE: o redirect_uri passado aqui TEM de ser exatamente o mesmo usado
// no passo de autorização (/authorize). Por isso ele é obrigatório e vem do
// resolveGoogleRedirectUri() da rota de callback.
export async function exchangeCodeForTokens(code: string, redirectUri: string) {
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri,
      code,
      grant_type: 'authorization_code',
    }),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.error_description ?? data.error);
  return {
    accessToken: data.access_token as string,
    refreshToken: data.refresh_token as string,
    expiresAt: new Date(Date.now() + (data.expires_in as number) * 1000),
  };
}

export async function refreshAccessToken(refreshToken: string) {
  const resp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data.error_description ?? data.error);
  return {
    accessToken: data.access_token as string,
    expiresAt: new Date(Date.now() + (data.expires_in as number) * 1000),
  };
}

// ─── Accounts ─────────────────────────────────────────────────────────────

export async function listAccessibleCustomers(accessToken: string, managerId?: string | null) {
  const resp = await fetch(`${API_BASE}/customers:listAccessibleCustomers`, {
    headers: headers(accessToken, managerId),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data?.error?.message ?? JSON.stringify(data));
  return ((data.resourceNames ?? []) as string[]).map((r) => r.replace('customers/', ''));
}

export async function getCustomerInfo(accessToken: string, customerId: string, managerId?: string | null) {
  const rows = await gaqlSearch(accessToken, customerId,
    `SELECT customer.id, customer.descriptive_name, customer.currency_code,
            customer.time_zone, customer.manager, customer.test_account
     FROM customer LIMIT 1`,
    managerId
  );
  return rows[0]?.customer as Record<string, unknown> | undefined;
}

// ─── Campaigns ────────────────────────────────────────────────────────────

export async function getCampaigns(accessToken: string, customerId: string, managerId?: string | null) {
  return gaqlSearch(accessToken, customerId,
    `SELECT campaign.id, campaign.name, campaign.status,
            campaign.advertising_channel_type,
            campaign_budget.amount_micros,
            metrics.cost_micros, metrics.clicks,
            metrics.impressions, metrics.conversions,
            metrics.conversions_value
     FROM campaign
     WHERE campaign.status != 'REMOVED'
     ORDER BY metrics.cost_micros DESC`,
    managerId
  );
}

// ─── Daily metrics ────────────────────────────────────────────────────────

export async function getDailyMetrics(
  accessToken: string,
  customerId: string,
  startDate: string,
  endDate: string,
  managerId?: string | null
) {
  return gaqlSearch(accessToken, customerId,
    `SELECT campaign.id, campaign.name,
            ad_group.id, ad_group.name,
            segments.date,
            metrics.cost_micros, metrics.clicks,
            metrics.impressions, metrics.conversions,
            metrics.conversions_value
     FROM ad_group
     WHERE segments.date BETWEEN '${startDate}' AND '${endDate}'
       AND campaign.status != 'REMOVED'
     ORDER BY segments.date DESC, metrics.cost_micros DESC`,
    managerId
  );
}

// ─── Mutations ────────────────────────────────────────────────────────────

export async function updateCampaignBudget(
  accessToken: string,
  customerId: string,
  budgetResourceName: string,
  amountMicros: number,
  managerId?: string | null
) {
  const cleanId = customerId.replace(/-/g, '');
  const resp = await fetch(`${API_BASE}/customers/${cleanId}/campaignBudgets:mutate`, {
    method: 'POST',
    headers: headers(accessToken, managerId),
    body: JSON.stringify({
      operations: [{ update: { resourceName: budgetResourceName, amountMicros }, updateMask: 'amountMicros' }],
    }),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data?.error?.message ?? JSON.stringify(data));
  return data;
}

export async function setCampaignStatus(
  accessToken: string,
  customerId: string,
  campaignResourceName: string,
  status: 'ENABLED' | 'PAUSED',
  managerId?: string | null
) {
  const cleanId = customerId.replace(/-/g, '');
  const resp = await fetch(`${API_BASE}/customers/${cleanId}/campaigns:mutate`, {
    method: 'POST',
    headers: headers(accessToken, managerId),
    body: JSON.stringify({
      operations: [{ update: { resourceName: campaignResourceName, status }, updateMask: 'status' }],
    }),
  });
  const data = await resp.json();
  if (!resp.ok) throw new Error(data?.error?.message ?? JSON.stringify(data));
  return data;
}

// ─── Helpers ──────────────────────────────────────────────────────────────

export function microsToBRL(micros: number | string): number {
  return Math.round(Number(micros) / 1_000_000 * 100) / 100;
}
