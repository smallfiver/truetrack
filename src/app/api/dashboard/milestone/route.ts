import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Faturamento acumulado de TODOS OS TEMPOS (não filtra por período nem produto) —
// é o número que o selo de meta/prêmio no cabeçalho mostra, igual à UTMify: o
// mesmo valor aparece em qualquer tela do painel, não muda com o filtro de data.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const rows = await d1Query(
    "SELECT COALESCE(SUM(__BRL__), 0) AS receita FROM purchases WHERE event_name = 'purchase'",
  );
  return NextResponse.json({ receitaTotal: Number(rows[0]?.receita || 0) });
}
