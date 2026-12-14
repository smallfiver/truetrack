import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { getAnthropicKey, saveAnthropicKey, testAnthropicKey } from '@/lib/ai';

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const key = await getAnthropicKey();
  return NextResponse.json({ configured: !!key, hint: key ? `••••${key.slice(-4)}` : null });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { key } = await request.json().catch(() => ({}));
  const clean = String(key ?? '').trim();
  if (!clean.startsWith('sk-ant-')) return NextResponse.json({ error: 'A chave da Anthropic começa com sk-ant-' }, { status: 400 });
  try {
    await testAnthropicKey(clean);
    await saveAnthropicKey(clean);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: `A Anthropic recusou a chave (${err.message?.slice(0, 120)})` }, { status: 400 });
  }
}
