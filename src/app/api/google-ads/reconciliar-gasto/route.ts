import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { reconciliarGasto } from '@/lib/reconciliar-gasto';

// POST { dias? }  — compara o gasto do Google com a cópia local e regrava só o que diverge (contas em BRL).
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const dias = Math.min(90, Math.max(1, Math.floor(Number(b.dias) || 35)));
  try {
    return NextResponse.json(await reconciliarGasto(dias));
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
