import { NextRequest, NextResponse } from 'next/server';
import { registerRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { countUsers, createSessionToken, createUser, findUserByEmail, sessionCookieHeader } from '@/lib/session';

// Painel de uso interno: o primeiro cadastro fica aberto (é quem monta o
// painel). Depois disso só abre com ALLOW_REGISTRATION=true, para ninguém de
// fora criar conta se o painel for publicado na internet.
export async function POST(request: NextRequest) {
  const ip = request.headers.get('x-forwarded-for') ?? '127.0.0.1';
  const rlRes = rateLimitResponse(await registerRateLimit(ip), 3600);
  if (rlRes) return rlRes;

  try {
    const { name, email, password, company_name } = await request.json();

    if (!name || !email || !password) {
      return NextResponse.json({ error: 'Nome, email e senha são obrigatórios.' }, { status: 400 });
    }
    if (String(password).length < 8) {
      return NextResponse.json({ error: 'Senha deve ter pelo menos 8 caracteres.' }, { status: 400 });
    }

    if ((await countUsers()) > 0 && process.env.ALLOW_REGISTRATION !== 'true') {
      return NextResponse.json(
        { error: 'Cadastro fechado. Peça para um administrador criar seu acesso.' },
        { status: 403 }
      );
    }
    if (await findUserByEmail(String(email))) {
      return NextResponse.json({ error: 'Este email já está cadastrado.' }, { status: 400 });
    }

    const id = await createUser({ name: String(name), email: String(email), password: String(password), company_name });
    const { token, maxAge } = createSessionToken(id);
    const res = NextResponse.json({ user: { id, email: String(email).trim().toLowerCase(), name } }, { status: 201 });
    res.headers.set('Set-Cookie', sessionCookieHeader(token, maxAge));
    return res;
  } catch (err: any) {
    console.error('[auth/register]', err?.message);
    return NextResponse.json({ error: 'Erro interno do servidor.' }, { status: 500 });
  }
}
