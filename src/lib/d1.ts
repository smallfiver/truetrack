/**
 * Cliente do Cloudflare D1 (REST API) — substitui o Supabase para os dados de
 * negócio (vendas, campanhas, métricas). Login/usuário continua no Supabase;
 * isso aqui é só para o que vem do motor de rastreamento (tracking-setup-agent).
 *
 * Mesmo padrão do crm-panel (D:\tracking-setup-agent\crm-panel\lib\db.ts) —
 * uma unica instância D1, uso interno (sem multiempresa por enquanto).
 */

import { cacheEsquecer } from './cache';

const API = 'https://api.cloudflare.com/client/v4';

// Tabelas que alimentam as contas guardadas em cache curto (lib/metricas-campanhas.ts e /api/dashboard/metrics).
// Quando o PRÓPRIO painel grava numa delas (meta de CPA, produto da campanha, pausar, orçamento, conta ligada…),
// o cache é esquecido na hora, pra tela não mostrar o valor antigo logo depois de salvar.
const TABELAS_DO_CACHE = /\b(upfiy_campaign_settings|upfiy_campaign_meta|upfiy_campaign_daily|google_ads_accounts|ads_account_status|upfiy_products|upfiy_product_tokens)\b/;
export const PREFIXOS_CACHE_CONTAS = ['metricas-campanhas:', 'dash-metrics:'];

export class D1NotConfiguredError extends Error {}

function context() {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID;
  const apiToken = process.env.CLOUDFLARE_API_TOKEN;
  const databaseId = process.env.CLOUDFLARE_D1_DATABASE_ID;
  if (!accountId || !apiToken || !databaseId) {
    throw new D1NotConfiguredError(
      'D1 não configurado. Defina CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN e CLOUDFLARE_D1_DATABASE_ID.'
    );
  }
  return { accountId, apiToken, databaseId };
}

export type D1Row = Record<string, any>;

/** Executa SQL no D1 e devolve as linhas como objetos. */
export async function d1Query(sql: string, params: any[] = []): Promise<D1Row[]> {
  const { accountId, apiToken, databaseId } = context();
  // __BRL__ = valor da venda já em reais (vendas LATAM chegam em USD). Ver lib/fx.ts.
  if (sql.includes('__BRL__') || sql.includes('__BRL_P__')) {
    const { brlSql } = await import('./fx');
    sql = sql.split('__BRL_P__').join(await brlSql('p.value', 'p.currency'));
    sql = sql.split('__BRL__').join(await brlSql());
  }

  const res = await fetch(`${API}/accounts/${accountId}/d1/database/${databaseId}/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql, params }),
    cache: 'no-store',
  });

  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) {
    const first = body?.errors?.[0];
    if (res.status === 403 || first?.code === 10000) {
      throw new Error('Token da Cloudflare sem permissão de D1 (precisa de "Account > D1 > Edit").');
    }
    throw new Error(first?.message || `Falha ao consultar o D1 (HTTP ${res.status})`);
  }
  if (!/^\s*(select|with)\b/i.test(sql) && TABELAS_DO_CACHE.test(sql)) cacheEsquecer(...PREFIXOS_CACHE_CONTAS);
  return body.result?.[0]?.results || [];
}

/** Consulta que devolve lista vazia (e a mensagem) em vez de quebrar a rota. */
export async function d1SafeQuery(sql: string, params: any[] = []): Promise<{ rows: D1Row[]; error: string | null }> {
  try {
    return { rows: await d1Query(sql, params), error: null };
  } catch (err: any) {
    return { rows: [], error: err.message };
  }
}
