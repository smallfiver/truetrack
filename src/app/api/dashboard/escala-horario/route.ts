import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerProduto } from '@/lib/produtos';
import { analisarEscala } from '@/lib/escala-horario';
import { cacheGet, cacheSet } from '@/lib/cache';

// Radar de escala por horário: um produto (?product_id=) ou todos. Lê a cópia por hora que o monitor guarda; não chama o Google.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = lerProduto(sp);
  const dias = Number(sp.get('days')) || undefined;
  const desde = sp.get('from'), ate = sp.get('to');
  // dow=1,2,3,4,5 (0 = domingo … 6 = sábado): só esses dias da semana, na data local do mercado
  const dow = (sp.get('dow') || '').split(',').filter(Boolean).map((x) => Number(x)).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  const key = `escala:${produto || 'todos'}:${dias || ''}:${desde || ''}:${ate || ''}:${dow.join('')}`;
  const hit = cacheGet<any>(key, 60_000);
  if (hit) return NextResponse.json(hit);
  try {
    const r = await analisarEscala({ produto, dias, desde, ate, dow });
    cacheSet(key, r);
    return NextResponse.json(r);
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Falha ao montar o radar de escala.' }, { status: 500 });
  }
}
