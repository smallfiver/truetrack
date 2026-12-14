/**
 * Aviso no grupo do WhatsApp pela ponte que já roda na VPS (a mesma que o monitor usa).
 * WA_BRIDGE_URL no .env (padrão http://127.0.0.1:3001). Nunca derruba a ação principal: se a
 * ponte estiver fora, devolve false e segue.
 */
export async function avisarGrupo(texto: string): Promise<boolean> {
  const base = (process.env.WA_BRIDGE_URL || 'http://127.0.0.1:3001').replace(/\/+$/, '');
  try {
    const r = await fetch(`${base}/send`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text: texto }), signal: AbortSignal.timeout(10_000) });
    return r.ok;
  } catch { return false; }
}
