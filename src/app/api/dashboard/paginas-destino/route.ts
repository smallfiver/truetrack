import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerPeriodo } from '@/lib/periodo';
import { paginasDeDestino } from '@/lib/paginas-destino';

// GET ?range=7d — páginas que recebem clique pago × visitas que o rastreamento gravou nelas (só leitura).
export const maxDuration = 120;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const p = lerPeriodo(new URL(request.url).searchParams, 7);
    return NextResponse.json({ periodo: { startDate: p.startDate, endDate: p.endDate }, ...(await paginasDeDestino(p.startDate, p.endDate, p.desdeUtc, p.ateUtc)) });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
