import { NextRequest, NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import { d1Query } from '@/lib/d1';
import { garantirColunasAbertura } from '@/lib/funil-aberturas';

// Pixel de abertura dos e-mails do funil. Rota PÚBLICA (o e-mail do cliente chama): sem login.
//   GET /api/funnels/abrir?e=<id do evento>&k=<id do passo>&t=<hmac de "e.k">
// O monitor da VPS monta o endereço assinando "e.k" com FUNNEL_OPTOUT_SECRET; só quem traz a assinatura certa conta.
// Sempre devolve o GIF de 1 pixel (mesmo com assinatura errada), para o e-mail não mostrar imagem quebrada.

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const resposta = () => new NextResponse(GIF, { status: 200, headers: { 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0', 'Content-Length': String(GIF.length) } });

export async function GET(request: NextRequest) {
  const sp = new URL(request.url).searchParams;
  const e = Number(sp.get('e')), k = Number(sp.get('k')), t = sp.get('t') || '';
  if (!Number.isInteger(e) || !Number.isInteger(k) || e <= 0 || k <= 0 || !/^[0-9a-f]{32}$/.test(t)) return resposta();
  try {
    const secret = (await d1Query("SELECT value FROM kv_config WHERE key = 'FUNNEL_OPTOUT_SECRET'"))[0]?.value;
    if (!secret) return resposta();
    const esperado = createHmac('sha256', String(secret)).update(`${e}.${k}`).digest('hex').slice(0, 32);
    if (!timingSafeEqual(Buffer.from(esperado), Buffer.from(t))) return resposta();
    await garantirColunasAbertura();
    await d1Query(
      `UPDATE upfiy_funnel_sends SET opens = COALESCE(opens, 0) + 1, opened_at = COALESCE(opened_at, CURRENT_TIMESTAMP)
       WHERE event_id = ? AND step_id = ? AND channel = 'email' AND status = 'enviado'`, [e, k]);
  } catch { /* nunca quebra o e-mail do cliente */ }
  return resposta();
}
