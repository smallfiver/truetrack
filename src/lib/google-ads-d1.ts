import { d1Query } from './d1';

/**
 * Google Ads (v25) ligado ao mesmo modelo do tracking-setup-agent: um app
 * OAuth só (Client ID/Secret/Developer Token nas env vars), refresh token por
 * conta salvo no D1 (tabela google_ads_accounts, preenchida pelo fluxo
 * "conectar direto" do Worker). Sem OAuth por usuário aqui — a conexão da
 * conta já foi feita uma vez, no painel do tracking.
 */

const API = 'https://googleads.googleapis.com/v25';

function credentials() {
  const clientId = process.env.GOOGLE_ADS_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  const developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  if (!clientId || !clientSecret || !developerToken) {
    throw new Error('GOOGLE_ADS_CLIENT_ID/SECRET/DEVELOPER_TOKEN não configurados no .env.');
  }
  return { clientId, clientSecret, developerToken };
}

export type ConnectedAccount = {
  id: number;
  label: string;
  customerId: string;
  loginCustomerId: string | null;
};

/**
 * As MESMAS contas de listConnectedAccounts(), como subconsulta SQL (`customer_id IN (${CONTAS_LIGADAS_SQL})`).
 * Serve pra ler gasto/campanhas das contas ligadas sem esperar a lista chegar antes (uma ida ao D1 a menos, em fila).
 * Se o filtro de listConnectedAccounts mudar, mude aqui também.
 */
export const CONTAS_LIGADAS_SQL = "SELECT customer_id FROM google_ads_accounts WHERE refresh_token IS NOT NULL AND refresh_token != '' AND enabled = 1";

/**
 * Todas as contas cadastradas, como subconsulta SQL. Serve para LER histórico (gasto e campanhas): conta que perdeu o login
 * ou foi desativada continua com o que já gastou. Para AGIR no Google use sempre as contas ligadas (listConnectedAccounts).
 */
export const CONTAS_HISTORICO_SQL = 'SELECT customer_id FROM google_ads_accounts';

/**
 * Contas para LEITURA de histórico: as ligadas e também as que perderam o login ou foram desativadas (`conectada: false`).
 * Sem isso o gasto antigo dessas contas sumia das métricas e do produto. Não traz o token: não serve para chamar o Google.
 */
export async function listContasComHistorico(): Promise<(ConnectedAccount & { products: string[]; conectada: boolean; googleEmail: string | null })[]> {
  const rows = await d1Query(
    "SELECT id, label, customer_id, login_customer_id, google_email, products, (refresh_token IS NOT NULL AND refresh_token != '' AND enabled = 1) AS conectada FROM google_ads_accounts"
  );
  return rows.map((r) => {
    let products: string[] = [];
    try { products = JSON.parse(r.products || '[]'); } catch { products = []; }
    return { id: Number(r.id), label: r.label || r.customer_id, customerId: String(r.customer_id), loginCustomerId: r.login_customer_id || null, googleEmail: r.google_email || null, products, conectada: Number(r.conectada) === 1 };
  });
}

/** Contas conectadas (com refresh token salvo) — vem do painel de tracking, não daqui. */
export async function listConnectedAccounts(): Promise<ConnectedAccount[]> {
  const rows = await d1Query(
    `SELECT id, label, customer_id, login_customer_id, refresh_token, products
     FROM google_ads_accounts WHERE refresh_token IS NOT NULL AND enabled = 1`
  );
  return rows
    .filter((r) => r.refresh_token)
    .map((r) => {
      let products: string[] = [];
      try {
        products = JSON.parse(r.products || '[]');
      } catch {
        products = [];
      }
      return {
        id: Number(r.id),
        label: r.label || r.customer_id,
        customerId: r.customer_id,
        loginCustomerId: r.login_customer_id || null,
        products,
        _refreshToken: r.refresh_token,
      } as any;
    });
}

/**
 * Contas que vale consultar AO VIVO no Google: tira as suspensas/canceladas e
 * as que o monitor marcou sem permissão (ACC_BACKOFF). Economiza a cota diária.
 */
/** Aviso único de por que o painel não copia campanha de conta suspensa. */
export const RISCO_CONTA_SUSPENSA = 'Esta campanha é de uma conta SUSPENSA. O painel não copia campanha de conta que caiu: subir a mesma campanha em outra conta é tratado pelo Google como tentativa de contornar a suspensão e costuma derrubar a conta nova também. Corrija o que causou a suspensão (ou peça a revisão ao Google) e duplique a partir de uma conta ativa.';
/** A conta está suspensa, cancelada ou encerrada no Google Ads (pela última leitura do monitor)? */
export async function contaEstaSuspensa(customerId: string): Promise<boolean> {
  const r = await d1Query("SELECT account_status FROM ads_account_status WHERE customer_id = ?", [String(customerId)]).catch(() => [] as any[]);
  return ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(String(r[0]?.account_status || ''));
}

export async function listLiveAccounts(): Promise<ConnectedAccount[]> {
  const [accounts, bad, backoff] = await Promise.all([
    listConnectedAccounts(),
    d1Query("SELECT customer_id FROM ads_account_status WHERE account_status IN ('SUSPENDED','CANCELED','CLOSED')"),
    d1Query("SELECT key FROM kv_config WHERE key LIKE 'ACC_BACKOFF_%' AND value > datetime('now')"),
  ]);
  const skip = new Set([...bad.map((r) => r.customer_id), ...backoff.map((r) => String(r.key).slice('ACC_BACKOFF_'.length))]);
  return accounts.filter((a) => !skip.has(a.customerId));
}

/**
 * Segundo projeto OAuth (o primeiro encheu o limite de 100 usuários do Google): contas conectadas pelo cliente 2 têm
 * google_ads_accounts.oauth_client = 2. Um refresh token só vale no cliente que o emitiu; por isso a renovação escolhe o cliente pelo token.
 */
export function credenciaisDoCliente(cliente: number | null | undefined): { clientId: string; clientSecret: string } {
  if (cliente === 2) {
    const clientId = process.env.GOOGLE_ADS_CLIENT_ID_2, clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET_2;
    if (!clientId || !clientSecret) throw new Error('GOOGLE_ADS_CLIENT_ID_2/SECRET_2 não configurados no .env (conta conectada pelo 2º projeto OAuth).');
    return { clientId, clientSecret };
  }
  const { clientId, clientSecret } = credentials();
  return { clientId, clientSecret };
}
let tokensCliente2 = { at: 0, set: new Set<string>() };
let lendoTokensCliente2: Promise<void> | null = null;
async function clienteDoToken(refreshToken: string): Promise<number> {
  // Sem GOOGLE_ADS_CLIENT_ID_2 no .env isto NÃO pode cair em silêncio no cliente 1: o token do cliente 2 seria renovado com o secret
  // errado ("The provided client secret is invalid"). Detecta o token do cliente 2 mesmo assim e deixa credenciaisDoCliente(2) avisar o que falta.
  if (Date.now() - tokensCliente2.at > 60_000) {
    // Uma leitura só, dividida por quem chegar junto: uma tela que consulta 50 contas de uma vez fazia 50 vezes esta mesma
    // consulta no D1 (medido: 243 consultas iguais numa abertura de Insights), porque todas chegavam antes da primeira voltar.
    lendoTokensCliente2 ??= (async () => {
      try {
        const rows = await d1Query('SELECT refresh_token FROM google_ads_accounts WHERE oauth_client = 2 AND refresh_token IS NOT NULL');
        tokensCliente2 = { at: Date.now(), set: new Set(rows.map((r) => String(r.refresh_token))) };
      } catch { tokensCliente2 = { at: Date.now(), set: tokensCliente2.set }; }
    })().finally(() => { lendoTokensCliente2 = null; });
    await lendoTokensCliente2;
  }
  return tokensCliente2.set.has(refreshToken) ? 2 : 1;
}

async function refreshAccessToken(refreshToken: string): Promise<string> {
  const { clientId, clientSecret } = credenciaisDoCliente(await clienteDoToken(refreshToken));
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error_description || body.error || `Falha ao renovar token (HTTP ${res.status})`);
  return body.access_token;
}

/** Mensagem do Google Ads com o código do erro e o texto interno (sem isso "The caller does not have permission" não diz o motivo). */
function erroGoogleAds(data: any, status: number): string {
  const base = data?.error?.message || `Google Ads API HTTP ${status}`;
  const det: string[] = [];
  for (const d of (data?.error?.details || []) as any[]) for (const e of (d?.errors || []) as any[]) {
    const cod = e?.errorCode ? Object.values(e.errorCode)[0] : '';
    const txt = [cod, e?.message].filter(Boolean).join(': ');
    if (txt && !det.includes(txt)) det.push(txt);
  }
  return det.length ? `${base} [${det.slice(0, 3).join(' | ')}]` : base;
}

async function gaqlSearch(customerId: string, loginCustomerId: string | null, accessToken: string, query: string) {
  const { developerToken } = credentials();
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'developer-token': developerToken,
    'Content-Type': 'application/json',
  };
  if (loginCustomerId) headers['login-customer-id'] = loginCustomerId.replace(/\D/g, '');

  const res = await fetch(`${API}/customers/${customerId}/googleAds:search`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ query }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(erroGoogleAds(data, res.status));
  return (data.results || []) as Record<string, any>[];
}

// Token de acesso vale ~1h; reaproveita por 50 min em vez de renovar a cada consulta.
const tokenCache = new Map<string, { token: string; until: number }>();
// Renovação em andamento, por conta: várias consultas da MESMA conta disparadas juntas esperam a mesma renovação,
// em vez de cada uma pedir um token novo ao Google (medido: 144 renovações para 120 consultas). Falha não fica guardada.
const renovando = new Map<string, Promise<string>>();

async function cachedAccessToken(refreshToken: string): Promise<string> {
  const hit = tokenCache.get(refreshToken);
  if (hit && hit.until > Date.now()) return hit.token;
  let p = renovando.get(refreshToken);
  if (!p) {
    p = refreshAccessToken(refreshToken)
      .then((token) => { tokenCache.set(refreshToken, { token, until: Date.now() + 50 * 60 * 1000 }); return token; })
      .finally(() => { renovando.delete(refreshToken); });
    renovando.set(refreshToken, p);
  }
  return p;
}

/**
 * Token de acesso da conta (renovado pelo refresh token e reaproveitado por ~50 min). Serve para APIs do Google fora da
 * Google Ads API que aceitam o MESMO login da conta: a Data Manager API (públicos de Customer Match) é a que usa hoje.
 */
export async function tokenDeAcessoDaConta(acc: any): Promise<string> {
  return cachedAccessToken(acc._refreshToken);
}

/** GAQL numa conta conectada (objeto de listConnectedAccounts). */
export async function gaqlForAccount(acc: any, query: string) {
  const token = await cachedAccessToken(acc._refreshToken);
  return gaqlSearch(acc.customerId, acc.loginCustomerId, token, query);
}

/** Contas que este login enxerga direto (a mesma chamada que o Worker faz ao conectar). */
export async function listAccessibleCustomers(refreshToken: string): Promise<string[]> {
  const { developerToken } = credentials();
  const token = await cachedAccessToken(refreshToken);
  const res = await fetch(`${API}/customers:listAccessibleCustomers`, {
    headers: { Authorization: `Bearer ${token}`, 'developer-token': developerToken },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || `Google Ads API HTTP ${res.status}`);
  return ((data.resourceNames || []) as string[]).map((r) => r.split('/')[1]).filter(Boolean);
}

export type SubConta = { customerId: string; nome: string; manager: boolean; status: string; nivel: number };

/**
 * Sub-contas de uma conta administradora (MCC): tudo que está abaixo dela na árvore.
 * Conta comum devolve só ela mesma (nível 0). Falha com "not a manager" é normal.
 */
export async function listCustomerClients(refreshToken: string, managerId: string): Promise<SubConta[]> {
  const token = await cachedAccessToken(refreshToken);
  const rows = await gaqlSearch(managerId, managerId, token,
    `SELECT customer_client.id, customer_client.descriptive_name, customer_client.manager, customer_client.status, customer_client.level
     FROM customer_client WHERE customer_client.level <= 2 AND customer_client.status != 'CANCELED'`);
  return rows.map((r) => ({
    customerId: String(r.customerClient?.id || ''), nome: String(r.customerClient?.descriptiveName || ''),
    manager: !!r.customerClient?.manager, status: String(r.customerClient?.status || ''), nivel: Number(r.customerClient?.level || 0),
  })).filter((c) => c.customerId);
}

export type DayMetrics = { date: string; spend: number; clicks: number; impressions: number; conversions: number };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function assertDate(d: string) {
  if (!DATE_RE.test(d)) throw new Error(`Data inválida: ${d}`);
}

/** Campanha -> produto, marcado no painel (tabela upfiy_campaign_settings). */
export type CampaignSetting = {
  product_name: string | null;
  cpa_target: number | null;
  /** manual | dominio | vendas — de onde veio a ligação com o produto */
  product_source: string | null;
  final_domain: string | null;
};

export async function getCampaignSettings(): Promise<Map<string, CampaignSetting>> {
  const rows = await d1Query(
    'SELECT customer_id, campaign_id, product_name, cpa_target, product_source, final_domain FROM upfiy_campaign_settings'
  );
  return new Map(
    rows.map((r) => [
      `${r.customer_id}:${r.campaign_id}`,
      {
        product_name: r.product_name || null,
        cpa_target: r.cpa_target == null ? null : Number(r.cpa_target),
        product_source: r.product_source || null,
        final_domain: r.final_domain || null,
      },
    ])
  );
}

/**
 * REGRA ÚNICA de "de qual produto é esta campanha" — usada por TODAS as telas.
 * (Antes eram três regras diferentes e o mesmo produto mostrava gastos
 * diferentes no Dashboard, em Lucro por Produto e em Campanhas.)
 *
 *   1) a ligação da própria campanha (manual, ou automática pelo domínio do
 *      anúncio / pelas vendas) — inclusive um "desligar" manual, que vale como
 *      "sem produto" e não cai no passo 2;
 *   2) só se a campanha não tem ligação nenhuma: a conta marcada com UM produto.
 */
export async function criarResolvedorDeProduto(contasJaLidas?: ConnectedAccount[]): Promise<{
  produtoDe: (customerId: string, campaignId: string) => string | null;
  settings: Map<string, CampaignSetting>;
}> {
  // Quem já leu as contas passa a lista: evita repetir a mesma consulta no D1 (~0,2 s de rede cada).
  // A etiqueta de produto vale também para conta sem login ou desativada: o gasto que ela já fez é do produto.
  const [settings, accounts] = await Promise.all([getCampaignSettings(), contasJaLidas ?? listContasComHistorico()]);
  const tags = new Map<string, string[]>(accounts.map((a: any) => [String(a.customerId), (a.products || []) as string[]]));
  const produtoDe = (customerId: string, campaignId: string) => {
    const s = settings.get(`${customerId}:${campaignId}`);
    if (s && (s.product_name || s.product_source === 'manual')) return s.product_name;
    const t = tags.get(String(customerId)) || [];
    return t.length === 1 ? t[0] : null;
  };
  return { produtoDe, settings };
}

/**
 * Soma as métricas diárias de TODAS as contas cadastradas (ligadas ou não: o gasto já feito conta), num intervalo.
 * Com produto: só as campanhas dele, pela regra única (criarResolvedorDeProduto).
 *
 * Lê da cópia local (upfiy_campaign_daily), que o monitor da VPS atualiza de
 * hora em hora — abrir o dashboard não gasta a cota diária da API do Google.
 */
export async function getDailyMetricsAllAccounts(
  startDate: string,
  endDate: string,
  productName?: string | null,
  // Quem chama duas vezes seguidas (período atual + anterior) passa as contas e o resolvedor já pedidos, pra não repetir as consultas.
  jaPedidos: { contas?: Promise<ConnectedAccount[]>; resolvedor?: ReturnType<typeof criarResolvedorDeProduto> } = {}
): Promise<DayMetrics[]> {
  assertDate(startDate);
  assertDate(endDate);
  // As três leituras saem JUNTAS (antes era contas → resolvedor → gasto, uma esperando a outra). O gasto filtra as contas
  // ligadas no próprio SQL; o ORDER BY é a ordem em que o D1 já devolvia (índice da chave primária) e fixa a ordem das somas.
  const contasP = jaPedidos.contas ?? listContasComHistorico();
  const [accounts, resolvedor, rows] = await Promise.all([
    contasP,
    productName ? jaPedidos.resolvedor ?? contasP.then((contas) => criarResolvedorDeProduto(contas)) : null,
    d1Query(
      `SELECT customer_id, campaign_id, date, cost, clicks, impressions, conversions FROM upfiy_campaign_daily
       WHERE date BETWEEN ? AND ? AND customer_id IN (${CONTAS_HISTORICO_SQL}) ORDER BY customer_id, campaign_id, date`,
      [startDate, endDate]
    ),
  ]);
  if (!accounts.length) return [];
  const byDay = new Map<string, DayMetrics>();
  for (const r of rows) {
    if (productName && resolvedor!.produtoDe(String(r.customer_id), String(r.campaign_id)) !== productName) continue;
    const cur = byDay.get(r.date) || { date: r.date, spend: 0, clicks: 0, impressions: 0, conversions: 0 };
    cur.spend += Number(r.cost || 0);
    cur.clicks += Number(r.clicks || 0);
    cur.impressions += Number(r.impressions || 0);
    cur.conversions += Number(r.conversions || 0);
    byDay.set(r.date, cur);
  }
  return Array.from(byDay.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export type CampaignWithMetrics = {
  customerId: string;
  accountLabel: string;
  campaignId: string;
  name: string;
  status: string;
  channelType: string;
  dailyBudget: number;
  spend: number;
  clicks: number;
  impressions: number;
  conversions: number;
};

/**
 * Todas as campanhas (não removidas) de todas as contas, com orçamento e as
 * métricas do período. Lê da cópia local (upfiy_campaign_meta + _daily) que o
 * monitor da VPS mantém: a tela abre na hora e não consome a cota do Google.
 */
export async function getCampaignsWithMetrics(startDate: string, endDate: string): Promise<CampaignWithMetrics[]> {
  assertDate(startDate);
  assertDate(endDate);
  const accounts = await listConnectedAccounts();
  const ids = accounts.map((a: any) => a.customerId);
  if (!ids.length) return [];
  const rows = await d1Query(
    `SELECT m.customer_id, m.account_label, m.campaign_id, m.name, m.status, m.channel_type, m.budget,
            COALESCE(SUM(d.cost), 0) AS cost, COALESCE(SUM(d.clicks), 0) AS clicks,
            COALESCE(SUM(d.impressions), 0) AS impressions, COALESCE(SUM(d.conversions), 0) AS conversions
     FROM upfiy_campaign_meta m
     LEFT JOIN upfiy_campaign_daily d ON d.customer_id = m.customer_id AND d.campaign_id = m.campaign_id
       AND d.date BETWEEN ? AND ?
     WHERE m.status != 'REMOVED' AND m.customer_id IN (${ids.map(() => '?').join(',')})
     GROUP BY m.customer_id, m.campaign_id`,
    [startDate, endDate, ...ids]
  );
  const labels = new Map(accounts.map((a: any) => [a.customerId, a.label]));
  return rows.map((r) => ({
    customerId: r.customer_id,
    accountLabel: labels.get(r.customer_id) || r.account_label || r.customer_id,
    campaignId: String(r.campaign_id),
    name: r.name,
    status: r.status,
    channelType: r.channel_type,
    dailyBudget: Number(r.budget || 0),
    spend: Number(r.cost || 0),
    clicks: Number(r.clicks || 0),
    impressions: Number(r.impressions || 0),
    conversions: Number(r.conversions || 0),
  }));
}

/**
 * Lê as campanhas da conta DIRETO no Google e grava na cópia local (upfiy_campaign_meta), do mesmo jeito que o monitor da VPS faz a cada ~30 min.
 * É o que faz uma campanha criada direto no Google Ads aparecer no painel na hora, sem esperar o monitor. Não mexe em métricas diárias
 * (essas o monitor refaz de hora em hora). Devolve quantas campanhas são NOVAS para o painel.
 */
export async function sincronizarCampanhasDaConta(acc: any): Promise<{ total: number; novas: number; nomesNovos: string[] }> {
  const rows = await gaqlForAccount(
    acc,
    `SELECT campaign.id, campaign.name, campaign.status, campaign.primary_status, campaign.advertising_channel_type, campaign.bidding_strategy_type,
            campaign_budget.resource_name, campaign_budget.amount_micros, campaign_budget.explicitly_shared
     FROM campaign WHERE campaign.status != 'REMOVED'`
  );
  const conhecidas = new Set(
    (await d1Query('SELECT campaign_id FROM upfiy_campaign_meta WHERE customer_id = ?', [acc.customerId])).map((r: any) => String(r.campaign_id))
  );
  const novas = rows.filter((r: any) => !conhecidas.has(String(r.campaign.id)));
  for (let i = 0; i < rows.length; i += 8) { // D1: no máximo 100 parâmetros por consulta
    const lote = rows.slice(i, i + 8);
    await d1Query(
      'INSERT OR REPLACE INTO upfiy_campaign_meta (customer_id, campaign_id, account_label, name, status, primary_status, channel_type, bidding, budget, budget_rn, budget_shared, updated_at) VALUES ' +
        lote.map(() => '(?,?,?,?,?,?,?,?,?,?,?,CURRENT_TIMESTAMP)').join(','),
      lote.flatMap((r: any) => [
        acc.customerId, String(r.campaign.id), acc.label || acc.customerId, r.campaign.name, r.campaign.status,
        r.campaign.primaryStatus ?? null, r.campaign.advertisingChannelType ?? null, r.campaign.biddingStrategyType ?? null,
        Number(r.campaignBudget?.amountMicros || 0) / 1_000_000, r.campaignBudget?.resourceName ?? null, r.campaignBudget?.explicitlyShared ? 1 : 0,
      ])
    );
  }
  return { total: rows.length, novas: novas.length, nomesNovos: novas.slice(0, 5).map((r: any) => String(r.campaign.name)) };
}

/** Atualiza a cópia local depois de uma mudança feita pelo painel (status/orçamento). */
export async function updateCampaignCache(customerId: string, campaignId: string, patch: { status?: string; budget?: number }) {
  if (patch.status) {
    await d1Query('UPDATE upfiy_campaign_meta SET status = ?, updated_at = CURRENT_TIMESTAMP WHERE customer_id = ? AND campaign_id = ?', [patch.status, customerId, campaignId]);
  }
  if (patch.budget != null) {
    await d1Query('UPDATE upfiy_campaign_meta SET budget = ?, updated_at = CURRENT_TIMESTAMP WHERE customer_id = ? AND campaign_id = ?', [patch.budget, customerId, campaignId]);
  }
}

async function mutate(acc: any, path: string, operations: any[]) {
  const { developerToken } = credentials();
  const accessToken = await refreshAccessToken(acc._refreshToken);
  const headers: Record<string, string> = {
    Authorization: `Bearer ${accessToken}`,
    'developer-token': developerToken,
    'Content-Type': 'application/json',
  };
  if (acc.loginCustomerId) headers['login-customer-id'] = String(acc.loginCustomerId).replace(/\D/g, '');
  const res = await fetch(`${API}/customers/${acc.customerId}/${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ operations }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const detail = data?.error?.details?.[0]?.errors?.[0]?.message;
    throw new Error(detail || data?.error?.message || `Google Ads API HTTP ${res.status}`);
  }
  return data;
}

/** Acha a conta dona de uma campanha (ids de campanha são únicos no Google Ads). */
export async function findAccountForCampaign(customerId: string | null, campaignId: string) {
  if (!/^\d+$/.test(campaignId)) throw new Error('ID de campanha inválido.');
  const accounts = await listConnectedAccounts();
  if (customerId) {
    const acc = accounts.find((a: any) => a.customerId === customerId);
    if (!acc) throw new Error('Conta não conectada.');
    return acc;
  }
  for (const acc of accounts as any[]) {
    const accessToken = await refreshAccessToken(acc._refreshToken);
    const rows = await gaqlSearch(acc.customerId, acc.loginCustomerId, accessToken,
      `SELECT campaign.id FROM campaign WHERE campaign.id = ${campaignId}`);
    if (rows.length) return acc;
  }
  throw new Error('Campanha não encontrada em nenhuma conta conectada.');
}

export async function setCampaignStatus(acc: any, campaignId: string, status: 'ENABLED' | 'PAUSED') {
  const res = await mutate(acc, 'campaigns:mutate', [
    { update: { resourceName: `customers/${acc.customerId}/campaigns/${campaignId}`, status }, updateMask: 'status' },
  ]);
  await updateCampaignCache(acc.customerId, campaignId, { status }).catch(() => {});
  return res;
}

export type ConversionAction = {
  id: string;
  name: string;
  type: string;
  category: string;
  status: string;
  primary: boolean;
  uploadable: boolean;
  /** Como o Google conta: MANY_PER_CLICK (todas por clique) ou ONE_PER_CLICK (uma por clique). */
  contagem: string | null;
  /** Janela de clique, em dias. */
  janelaDias: number | null;
};

/** A ação de importação do TrueTrack está no padrão? (todas por clique e janela de 90 dias) */
export const tagNoPadrao = (a: Pick<ConversionAction, 'contagem' | 'janelaDias'>) => a.contagem === 'MANY_PER_CLICK' && (a.janelaDias ?? 0) >= 90;

/** Ações de conversão da conta. Só as do tipo UPLOAD_CLICKS aceitam venda enviada pelo tracking. */
export async function listConversionActions(acc: any): Promise<ConversionAction[]> {
  const accessToken = await cachedAccessToken(acc._refreshToken); // o token vale ~1 h: não precisa renovar a cada listagem (a lista em si continua ao vivo)
  const rows = await gaqlSearch(acc.customerId, acc.loginCustomerId, accessToken,
    `SELECT conversion_action.id, conversion_action.name, conversion_action.type, conversion_action.category,
            conversion_action.status, conversion_action.primary_for_goal, conversion_action.counting_type,
            conversion_action.click_through_lookback_window_days
     FROM conversion_action WHERE conversion_action.status != 'REMOVED'`);
  return rows.map((r) => {
    const c = r.conversionAction;
    return {
      id: String(c.id),
      name: c.name,
      type: c.type,
      category: c.category,
      status: c.status,
      primary: Boolean(c.primaryForGoal),
      uploadable: c.type === 'UPLOAD_CLICKS' && c.status === 'ENABLED',
      contagem: c.countingType ? String(c.countingType) : null,
      janelaDias: c.clickThroughLookbackWindowDays != null ? Number(c.clickThroughLookbackWindowDays) : null,
    };
  });
}

/** Renomeia uma ação de conversão. O ID e o histórico não mudam, então o Worker (que usa o ID) e o monitor continuam iguais. */
export async function renomearAcaoConversao(acc: any, acaoId: string, novoNome: string) {
  if (!/^\d+$/.test(acaoId)) throw new Error('ID de ação inválido.');
  if (!novoNome.trim() || novoNome.length > 100) throw new Error('Nome inválido.');
  return mutate(acc, 'conversionActions:mutate', [
    { update: { resourceName: `customers/${acc.customerId}/conversionActions/${acaoId}`, name: novoNome }, updateMask: 'name' },
  ]);
}

/**
 * Põe a ação do TrueTrack no padrão (todas por clique, janela de 90 dias, último clique) SEM mudar nome nem se é principal ou secundária.
 * Só mexe em conta que ainda não gasta: em conta rodando, trocar "uma" por "todas por clique" muda a contagem no Google e pode mexer no lance.
 */
export async function padronizarTagUpfiy(acc: any, acaoId: string) {
  if (!/^\d+$/.test(acaoId)) throw new Error('ID de ação inválido.');
  const resourceName = `customers/${acc.customerId}/conversionActions/${acaoId}`;
  const base = { resourceName, countingType: 'MANY_PER_CLICK', clickThroughLookbackWindowDays: 90 };
  try {
    await mutate(acc, 'conversionActions:mutate', [{ update: { ...base, attributionModelSettings: { attributionModel: 'GOOGLE_ADS_LAST_CLICK' } }, updateMask: 'counting_type,click_through_lookback_window_days,attribution_model_settings.attribution_model' }]);
  } catch (e) {
    if (!/attribution/i.test(e instanceof Error ? e.message : String(e))) throw e;
    await mutate(acc, 'conversionActions:mutate', [{ update: base, updateMask: 'counting_type,click_through_lookback_window_days' }]);
  }
}

/**
 * Nome da ação de conversão do TrueTrack (o que aparece no Google Ads). O painel NÃO cria mais essa ação (16/11/2026); serve para reconhecer as que já existem.
 * Contas antigas têm "TAG UPFIY - Compra" ou "Tracking CRM - Compra": todas contam como a MESMA ação (nada é renomeado no Google;
 * o id e o histórico da ação não mudam). Por isso a lista abaixo guarda os três nomes — nunca tire um nome dela.
 */
export const NOME_TAG_UPFIY = 'TAG TrueTrack - Compra';
export const NOMES_TAG_UPFIY = ['TAG TrueTrack - Compra', 'TAG UPFIY - Compra', 'Tracking CRM - Compra'];
export const ehNossaAcao = (nome: string) => NOMES_TAG_UPFIY.some((n) => nome === n || nome.startsWith(n + ' '));

// A criação da ação "TAG TrueTrack - Compra" (createTrackingConversionAction / garantirTagUpfiy / garantirMetaDaTag) foi REMOVIDA
// em 16/11/2026 (decisão do dono: só tag nativa). Tag nativa + META COMPRA: lib/tag-nativa.ts. Ações já existentes não são tocadas.

/**
 * Define QUAL ação de compra guia o lance da conta: a escolhida vira principal e as outras ações de COMPRA ativas viram secundárias
 * (continuam registrando, só param de guiar). Promove primeiro e rebaixa depois: a conta nunca fica sem nenhuma principal.
 * Devolve o que mudou. Não mexe em ações que não são de compra.
 */
export async function definirPrincipalDaConta(acc: any, acaoId: string): Promise<{ nome: string; promovida: boolean; rebaixadas: string[] }> {
  const compras = (await listConversionActions(acc)).filter((a) => a.status === 'ENABLED' && a.category === 'PURCHASE');
  const alvo = compras.find((a) => String(a.id) === String(acaoId));
  if (!alvo) throw new Error('A ação escolhida para ser a principal não é uma ação de compra ativa desta conta.');
  let promovida = false;
  if (!alvo.primary) { await setConversionActionPrimary(acc, alvo.id, true); promovida = true; }
  const rebaixadas: string[] = [];
  for (const a of compras) {
    if (a.id !== alvo.id && a.primary) { await setConversionActionPrimary(acc, a.id, false); rebaixadas.push(a.name); }
  }
  return { nome: alvo.name, promovida, rebaixadas };
}

export async function setConversionActionPrimary(acc: any, conversionActionId: string, primary: boolean) {
  if (!/^\d+$/.test(conversionActionId)) throw new Error('ID de ação inválido.');
  return mutate(acc, 'conversionActions:mutate', [
    {
      update: { resourceName: `customers/${acc.customerId}/conversionActions/${conversionActionId}`, primaryForGoal: primary },
      updateMask: 'primary_for_goal',
    },
  ]);
}

/** Muda o orçamento diário (em reais). O orçamento é um recurso próprio, ligado à campanha. */
export async function setCampaignBudget(acc: any, campaignId: string, dailyBudget: number) {
  // Recurso do orçamento vem da cópia local; só consulta o Google se ainda não tiver.
  const cached = await d1Query('SELECT budget_rn FROM upfiy_campaign_meta WHERE customer_id = ? AND campaign_id = ?', [acc.customerId, campaignId]);
  let budgetResource = cached[0]?.budget_rn as string | undefined;
  if (!budgetResource) {
    const accessToken = await refreshAccessToken(acc._refreshToken);
    const rows = await gaqlSearch(acc.customerId, acc.loginCustomerId, accessToken,
      `SELECT campaign_budget.resource_name FROM campaign WHERE campaign.id = ${campaignId}`);
    budgetResource = rows[0]?.campaignBudget?.resourceName;
  }
  if (!budgetResource) throw new Error('Orçamento da campanha não encontrado.');
  const res = await mutate(acc, 'campaignBudgets:mutate', [
    {
      update: { resourceName: budgetResource, amountMicros: String(Math.round(dailyBudget * 1_000_000)) },
      updateMask: 'amount_micros',
    },
  ]);
  await updateCampaignCache(acc.customerId, campaignId, { budget: dailyBudget }).catch(() => {});
  return res;
}

/**
 * Exclui um canal do YouTube / app / site em NÍVEL DE CONTA (vale para todas as
 * campanhas da conta). Nunca exclui youtube.com/google.com inteiros.
 */
export async function excludePlacement(acc: any, type: string, placement: string): Promise<string> {
  let criterion: Record<string, any>;
  if (type === 'YOUTUBE_CHANNEL') criterion = { youtubeChannel: { channelId: placement } };
  else if (type === 'YOUTUBE_VIDEO') criterion = { youtubeVideo: { videoId: placement } };
  else if (type === 'MOBILE_APPLICATION') criterion = { mobileApplication: { appId: placement.replace(/^mobileapp::/, '') } };
  else if (type === 'WEBSITE') {
    const host = placement.replace(/^https?:\/\//, '').split('/')[0].toLowerCase();
    if (/(^|\.)(youtube\.com|google\.com|youtu\.be)$/.test(host)) throw new Error('youtube.com/google.com não podem ser excluídos inteiros');
    criterion = { placement: { url: placement } };
  } else throw new Error(`Tipo de posicionamento não suportado: ${type}`);
  const res = await mutate(acc, 'customerNegativeCriteria:mutate', [{ create: criterion }]);
  return res?.results?.[0]?.resourceName ?? '';
}

/**
 * Cria um grupo de anúncios PAUSADO numa campanha existente, segmentado só nos canais
 * do YouTube informados (os "vencedores"). Nasce sem anúncios: a equipe copia os
 * anúncios no Google Ads, revisa e ativa. Tudo numa operação atômica.
 */
export async function createChannelAdGroup(acc: any, campaignId: string, name: string, channelIds: string[]) {
  const cid = acc.customerId;
  const temp = `customers/${cid}/adGroups/-1`;
  const mutateOperations = [
    { adGroupOperation: { create: { resourceName: temp, campaign: `customers/${cid}/campaigns/${campaignId}`, name, status: 'PAUSED' } } },
    ...channelIds.map((id) => ({ adGroupCriterionOperation: { create: { adGroup: temp, youtubeChannel: { channelId: id } } } })),
  ];
  const { developerToken } = credentials();
  const accessToken = await refreshAccessToken(acc._refreshToken);
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}`, 'developer-token': developerToken, 'Content-Type': 'application/json' };
  if (acc.loginCustomerId) headers['login-customer-id'] = String(acc.loginCustomerId).replace(/\D/g, '');
  const res = await fetch(`${API}/customers/${cid}/googleAds:mutate`, { method: 'POST', headers, body: JSON.stringify({ mutateOperations }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.details?.[0]?.errors?.[0]?.message || data?.error?.message || `Google Ads API HTTP ${res.status}`);
  return data?.mutateOperationResponses?.[0]?.adGroupResult?.resourceName ?? '';
}

/** googleAds:mutate genérico (várias entidades numa chamada, ids temporários) — usado pelo "Novo teste". Atômico: ou tudo, ou nada. */
export async function mutateGoogleAds(acc: any, mutateOperations: any[], opts: { validateOnly?: boolean } = {}) {
  const { developerToken } = credentials();
  const accessToken = await refreshAccessToken(acc._refreshToken);
  const headers: Record<string, string> = { Authorization: `Bearer ${accessToken}`, 'developer-token': developerToken, 'Content-Type': 'application/json' };
  if (acc.loginCustomerId) headers['login-customer-id'] = String(acc.loginCustomerId).replace(/\D/g, '');
  const res = await fetch(`${API}/customers/${acc.customerId}/googleAds:mutate`, { method: 'POST', headers, body: JSON.stringify({ mutateOperations, partialFailure: false, ...(opts.validateOnly ? { validateOnly: true } : {}) }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = data?.error?.details?.[0]?.errors?.[0];
    const onde = e?.location?.fieldPathElements?.map((f: any) => f.fieldName + (f.index != null ? `[${f.index}]` : '')).join('.');
    throw new Error((e?.message || data?.error?.message || `Google Ads API HTTP ${res.status}`) + (onde ? ` (${onde})` : ''));
  }
  return data;
}

/** Desfaz uma exclusão feita pelo painel/monitor (remove o critério negativo da conta). */
/**
 * Grava o modelo de rastreamento (UTMs) nas campanhas informadas, numa chamada só.
 * O Google dá preferência ao modelo do anúncio quando ele existe, então isto não
 * mexe no que já está configurado — vale para anúncio que não tem o seu.
 */
export async function applyTrackingTemplate(acc: any, operations: any[]) {
  return mutate(acc, 'campaigns:mutate', operations);
}

export async function removeExclusion(acc: any, resourceName: string) {
  // Exclusão feita na CAMPANHA (tela "Onde o anúncio apareceu") tem resource name customers/x/campaignCriteria/...; a da conta, customerNegativeCriteria.
  const caminho = resourceName.includes('/campaignCriteria/') ? 'campaignCriteria:mutate' : 'customerNegativeCriteria:mutate';
  return mutate(acc, caminho, [{ remove: resourceName }]);
}

export async function findConnectedAccount(customerId: string) {
  const accounts = await listConnectedAccounts();
  return accounts.find((a) => a.customerId === customerId) ?? null;
}
