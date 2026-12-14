import { NextResponse } from 'next/server';
import { clearSessionCookieHeader, esquecerUsuario, idDaSessao } from '@/lib/session';

export async function POST(request: Request) {
  esquecerUsuario(idDaSessao(request)); // tira o usuário do login em memória (lib/session.ts)
  const res = NextResponse.json({ ok: true });
  res.headers.set('Set-Cookie', clearSessionCookieHeader());
  return res;
}
