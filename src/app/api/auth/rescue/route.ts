import { NextRequest, NextResponse } from 'next/server';
import { createSessionToken, sessionCookieHeader } from '@/lib/session';

/**
 * Rota TEMPORÁRIA de resgate de acesso.
 *
 * Não faz NENHUMA leitura no D1 (funciona mesmo com a cota diária do D1
 * esgotada). Só abre sessão quando o código bate com RESCUE_CODE do servidor
 * — sem esse env a rota é inerte. UID do usuário vem de RESCUE_UID.
 */
export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get('code');
  const rescueCode = process.env.RESCUE_CODE;
  const uid = process.env.RESCUE_UID;
  if (!rescueCode || !uid || code !== rescueCode) {
    return NextResponse.json({ error: 'Código inválido.' }, { status: 403 });
  }
  const { token, maxAge } = createSessionToken(uid);
  const dest = request.nextUrl.searchParams.get('next') || '/dashboard';
  // Atrás do Caddy o request.url pode vir com host interno (127.0.0.1:3100);
  // RESCUE_HOST fixa o domínio público do redirect.
  const base = process.env.RESCUE_HOST || request.nextUrl.origin;
  const res = NextResponse.redirect(new URL(dest, base));
  res.headers.set('Set-Cookie', sessionCookieHeader(token, maxAge));
  return res;
}
