import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { getVturbToken, saveVturbToken, testVturbToken } from '@/lib/vturb';

// GET: só diz se está configurado (o token nunca volta pro navegador).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const token = await getVturbToken();
  return NextResponse.json({ configured: !!token, hint: token ? `••••${token.slice(-4)}` : null });
}

// POST { token }: testa na VTurb e, se funcionar, grava no D1.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { token } = await request.json().catch(() => ({}));
  const clean = String(token ?? '').trim();
  if (clean.length < 10) return NextResponse.json({ error: 'Token inválido' }, { status: 400 });
  try {
    const players = await testVturbToken(clean);
    await saveVturbToken(clean);
    return NextResponse.json({ ok: true, players });
  } catch (err: any) {
    return NextResponse.json({ error: `A VTurb recusou o token (${err.message})` }, { status: 400 });
  }
}

export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await saveVturbToken(null);
  return NextResponse.json({ ok: true });
}
