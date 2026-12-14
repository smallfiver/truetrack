import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { contasParaSubida, campanhasDaConta } from '@/lib/subidor/leitura';

/** SUBIDOR: todas as contas (status, oferta, domínio, tag, gasto, vendas, lucro, ROI). Com ?conta=<id>, as campanhas dessa conta. */
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'not_authenticated' }, { status: 401 });
  try {
    const conta = request.nextUrl.searchParams.get('conta');
    if (conta) {
      if (!/^\d{10}$/.test(conta)) return NextResponse.json({ error: 'conta inválida' }, { status: 400 });
      return NextResponse.json({ campanhas: await campanhasDaConta(conta) });
    }
    return NextResponse.json({ contas: await contasParaSubida() });
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
