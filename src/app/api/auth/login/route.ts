import { NextRequest, NextResponse } from 'next/server';
import { loginRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { createSessionToken, findUserByEmail, sessionCookieHeader, toSessionUser, verifyPassword } from '@/lib/session';

export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for') ?? '127.0.0.1';
  const rlRes = rateLimitResponse(await loginRateLimit(ip), 900);
  if (rlRes) return rlRes;

  try {
    const { email, password } = await request.json();
    if (!email || !password) {
      return NextResponse.json({ error: 'Email e senha são obrigatórios.' }, { status: 400 });
    }

    const row = await findUserByEmail(String(email));
    if (!row || !verifyPassword(String(password), row.password_hash)) {
      return NextResponse.json({ error: 'Email ou senha incorretos.' }, { status: 401 });
    }

    const user = toSessionUser(row);
    const { token, maxAge } = createSessionToken(user.id);
    const res = NextResponse.json({ user: { id: user.id, email: user.email, name: user.user_metadata.name } });
    res.headers.set('Set-Cookie', sessionCookieHeader(token, maxAge));
    return res;
  } catch (err: any) {
    console.error('[auth/login]', err?.message);
    return NextResponse.json({ error: 'Erro interno do servidor.' }, { status: 500 });
  }
}
