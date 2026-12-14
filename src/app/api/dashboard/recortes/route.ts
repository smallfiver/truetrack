import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerProduto } from '@/lib/produtos';
import { lerPeriodo } from '@/lib/periodo';
import { analisarRecortes } from '@/lib/recortes';
import { cacheGet, cacheSet } from '@/lib/cache';

// Lucro por recorte: estado, aparelho, hora, dia da semana, idade e sexo. Um produto (?product_id=) ou todos.
// Estado, aparelho, idade e sexo vêm do Google (4 operações por conta, guardadas por dia); hora e dia saem da cópia local.
// ?atualizar=1 relê o Google (no máximo a cada 30 min por conta).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = lerProduto(sp);
  const { startDate, endDate, days } = lerPeriodo(sp, 7);
  if (days > 92) return NextResponse.json({ error: 'Escolha um período de até 92 dias.' }, { status: 400 });
  const atualizar = sp.get('atualizar') === '1';
  const key = `recortes:${produto || 'todos'}:${startDate}:${endDate}`;
  if (!atualizar) {
    const hit = cacheGet<any>(key, 60_000);
    if (hit) return NextResponse.json(hit);
  }
  try {
    const r = await analisarRecortes({ produto, desde: startDate, ate: endDate, forcar: atualizar });
    cacheSet(key, r);
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Falha ao montar o lucro por recorte.' }, { status: 500 });
  }
}
