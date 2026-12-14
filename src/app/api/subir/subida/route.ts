import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { prepararSubida, confirmarSubida, type PedidoSubida } from '@/lib/subidor/subida';

/** SUBIDOR pela tela: { acao: 'preparar', ...pedido } monta a prévia validada; { acao: 'confirmar', plano_id } cria. */
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  try {
    if (b.acao === 'confirmar') return NextResponse.json(await confirmarSubida(Number(b.plano_id), user));
    if (b.acao === 'preparar') return NextResponse.json(await prepararSubida(b as PedidoSubida, user));
    return NextResponse.json({ error: 'acao deve ser preparar ou confirmar' }, { status: 400 });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 });
  }
}
