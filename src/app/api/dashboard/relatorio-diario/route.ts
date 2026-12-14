import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { relatorioDiario } from '@/lib/relatorio-diario';

// Tela "Relatórios" (igual UTMify): a conta fica em lib/relatorio-diario.ts.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    return NextResponse.json(await relatorioDiario(new URL(request.url).searchParams));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
