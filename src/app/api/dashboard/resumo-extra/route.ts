import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { resumoExtra } from '@/lib/resumo-extra';
import { opcoesFiltros } from '@/lib/filtros-resumo';

// Blocos extras do Resumo (iguais à UTMify): a conta fica em lib/resumo-extra.ts.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const sp = new URL(request.url).searchParams;
    // ?opcoes=1: só as opções dos filtros do cartão Resumo (contas de anúncio e plataformas de pagamento).
    if (sp.get('opcoes')) return NextResponse.json(await opcoesFiltros());
    return NextResponse.json(await resumoExtra(sp));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
