import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { cacheOuBusca } from '@/lib/cache';
import { montarListaDeContas, TTL_CONTAS_MS } from '@/lib/contas-controle-dados';

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json(await cacheOuBusca(`contas-controle:${user.id}`, TTL_CONTAS_MS, montarListaDeContas));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Erro ao ler o banco' }, { status: 500 });
  }
}
