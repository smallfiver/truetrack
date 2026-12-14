import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerProduto } from '@/lib/produtos';
import { analisarPublico } from '@/lib/escala-publico';
import { cacheGet, cacheSet } from '@/lib/cache';

// Quem compra (gênero, idade, aparelho) por oferta. Vai ao Google ao vivo: cache de 30 min por período.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = lerProduto(sp);
  const desde = sp.get('from') || '', ate = sp.get('to') || '';
  const key = `escala-publico:${produto || 'todos'}:${desde}:${ate}`;
  const hit = cacheGet<any>(key, 30 * 60_000);
  if (hit) return NextResponse.json(hit);
  try {
    const r = await analisarPublico({ produto, desde, ate });
    cacheSet(key, r);
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Falha ao buscar o público.' }, { status: 500 });
  }
}
