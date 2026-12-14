import { d1Query } from '@/lib/d1';

// URL de webhook do Worker por plataforma. Quando existe token de entrada
// (INBOUND_WEBHOOK_TOKEN no kv_config — o Worker recusa POST sem ele), a URL sai
// com ?wtoken=. INBOUND_WEBHOOK_TOKEN_PENDENTE é o token já gerado mas ainda não
// ativado: a URL já sai com ele para você atualizar as plataformas ANTES de ativar
// (senão as vendas param de entrar no intervalo).
export const WORKER_BASE = (process.env.TRACKING_WORKER_URL || 'https://track.seudominio.com');

let cache: { at: number; token: string | null; pendente: boolean } | null = null;

export async function inboundToken(): Promise<{ token: string | null; pendente: boolean }> {
  if (cache && Date.now() - cache.at < 60_000) return cache;
  let token: string | null = null, pendente = false;
  try {
    const rows = await d1Query("SELECT key, value FROM kv_config WHERE key IN ('INBOUND_WEBHOOK_TOKEN', 'INBOUND_WEBHOOK_TOKEN_PENDENTE')");
    const ativo = rows.find((r) => r.key === 'INBOUND_WEBHOOK_TOKEN')?.value;
    const pend = rows.find((r) => r.key === 'INBOUND_WEBHOOK_TOKEN_PENDENTE')?.value;
    if (ativo) token = String(ativo);
    else if (pend) { token = String(pend); pendente = true; }
  } catch { /* sem token: URL simples */ }
  cache = { at: Date.now(), token, pendente };
  return cache;
}

export async function webhookUrl(platform: string): Promise<string> {
  const { token } = await inboundToken();
  return `${WORKER_BASE}/webhook/${platform}${token ? `?wtoken=${encodeURIComponent(token)}` : ''}`;
}
