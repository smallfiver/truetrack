import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerProduto } from '@/lib/produtos';
import { d1Query } from '@/lib/d1';

// Relatório diário do produto (picos de venda, melhores horários, momento de escalar). Quem calcula é o monitor da VPS
// (atualiza a cada hora e manda no grupo 1x por dia); aqui só se lê o que ele guardou, para o dash e o grupo mostrarem o mesmo número.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const produto = lerProduto(new URL(request.url).searchParams);
  if (!produto) return NextResponse.json({ relatorio: null });
  try {
    const rows = await d1Query('SELECT value FROM kv_config WHERE key = ?', [`RELATORIO_PRODUTO:${produto}`]);
    return NextResponse.json({ relatorio: rows[0]?.value ? JSON.parse(String(rows[0].value)) : null });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'Falha ao ler o relatório.' }, { status: 500 });
  }
}
