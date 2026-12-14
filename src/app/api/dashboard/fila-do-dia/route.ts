import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerProduto } from '@/lib/produtos';
import { montarFila } from '@/lib/fila-do-dia';
import { cacheGet, cacheSet } from '@/lib/cache';

// Fila do dia: o que o gestor precisa fazer hoje. ?product_id= (oferta), ?gestor=<id>|sem. Só lê o D1; cache curto.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = lerProduto(sp);
  const g = sp.get('gestor');
  const gestor = g === 'sem' ? 'sem' : g && Number.isInteger(Number(g)) ? Number(g) : null;
  const key = `fila:${produto || 'todos'}:${gestor ?? ''}`;
  const hit = cacheGet<any>(key, 30_000);
  if (hit) return NextResponse.json(hit);
  try {
    const r = await montarFila({ produto, gestor });
    cacheSet(key, r);
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Falha ao montar a fila.' }, { status: 500 });
  }
}
