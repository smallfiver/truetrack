import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerProduto } from '@/lib/produtos';
import { lerPeriodo } from '@/lib/periodo';
import { analisarPaginas } from '@/lib/paginas';
import { cacheGet, cacheSet } from '@/lib/cache';

// Lucro por página de destino. Um produto (?product_id=) ou todos. Só lê o banco (zero operação do Google).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = lerProduto(sp);
  const { startDate, endDate, days } = lerPeriodo(sp, 7);
  if (days > 92) return NextResponse.json({ error: 'Escolha um período de até 92 dias.' }, { status: 400 });
  const key = `paginas:${produto || 'todos'}:${startDate}:${endDate}`;
  if (sp.get('atualizar') !== '1') {
    const hit = cacheGet<any>(key, 60_000);
    if (hit) return NextResponse.json(hit);
  }
  try {
    const r = await analisarPaginas({ produto, desde: startDate, ate: endDate });
    cacheSet(key, r);
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Falha ao montar o lucro por página.' }, { status: 500 });
  }
}
