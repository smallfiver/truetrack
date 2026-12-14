import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { PROVEDORES, type Provedor, getChave, getProvedor, salvarChave, setProvedor, testarChave } from '@/lib/ai-chat';

// Provedor de IA do chat + chave de cada um. GET: qual está em uso e quais têm chave (só os 4 últimos
// caracteres). POST { provedor, key? }: com key, testa e grava; sem key, só troca o provedor em uso.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const atual = await getProvedor();
  const lista = await Promise.all((Object.keys(PROVEDORES) as Provedor[]).map(async (p) => {
    const k = await getChave(p);
    return { id: p, ...PROVEDORES[p], base: undefined, kv: undefined, configured: !!k, hint: k ? `••••${k.slice(-4)}` : null };
  }));
  return NextResponse.json({ atual, provedores: lista, pronto: lista.some((l) => l.id === atual && l.configured) });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const p = String(b.provedor || '') as Provedor;
  if (!(p in PROVEDORES)) return NextResponse.json({ error: 'Provedor desconhecido.' }, { status: 400 });
  const key = String(b.key || '').trim();
  if (key) {
    if (!key.startsWith(PROVEDORES[p].prefixo)) return NextResponse.json({ error: `A chave da ${PROVEDORES[p].nome} começa com ${PROVEDORES[p].prefixo}` }, { status: 400 });
    try { await testarChave(p, key); } catch (e) { return NextResponse.json({ error: `${PROVEDORES[p].nome} recusou a chave (${String((e as Error)?.message || e).slice(0, 120)})` }, { status: 400 }); }
    await salvarChave(p, key);
  } else if (!(await getChave(p))) {
    return NextResponse.json({ error: `${PROVEDORES[p].nome} ainda não tem chave.` }, { status: 400 });
  }
  await setProvedor(p);
  return NextResponse.json({ ok: true, atual: p });
}
