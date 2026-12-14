import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Domínios de e-mail no Resend (um por produto, se quiser). Mostra os registros DNS
// que precisam entrar na Cloudflare e o status da verificação.
async function resend(path: string, method = 'GET', body?: object) {
  const key = (await d1Query("SELECT value FROM kv_config WHERE key = 'RESEND_API_KEY'"))[0]?.value;
  if (!key) throw new Error('NO_KEY');
  const res = await fetch(`https://api.resend.com${path}`, {
    method, headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, cache: 'no-store', signal: AbortSignal.timeout(15000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || `Resend HTTP ${res.status}`);
  return data;
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const id = new URL(request.url).searchParams.get('id');
  try {
    if (id) return NextResponse.json(await resend(`/domains/${encodeURIComponent(id)}`));
    const list = await resend('/domains');
    return NextResponse.json({ domains: (list.data || []).map((d: any) => ({ id: d.id, name: d.name, status: d.status })) });
  } catch (err: any) {
    if (err.message === 'NO_KEY') return NextResponse.json({ noKey: true, domains: [] });
    return NextResponse.json({ error: `${err.message} (a chave do Resend precisa ter acesso total para gerenciar domínios)`, domains: [] });
  }
}

// POST { name } cria o domínio · POST { verify: id } pede a verificação.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  try {
    if (b.verify) return NextResponse.json(await resend(`/domains/${encodeURIComponent(String(b.verify))}/verify`, 'POST'));
    const name = String(b.name || '').trim().toLowerCase();
    if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(name)) return NextResponse.json({ error: 'Domínio inválido' }, { status: 400 });
    return NextResponse.json(await resend('/domains', 'POST', { name }));
  } catch (err: any) {
    return NextResponse.json({ error: err.message === 'NO_KEY' ? 'Salve a chave do Resend primeiro' : err.message }, { status: 400 });
  }
}
