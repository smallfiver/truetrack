import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { lerPeriodo } from '@/lib/periodo';
import { carregarVendas, limitesBrt } from '@/lib/vendas-unificadas';
import { lerProduto } from '@/lib/produtos';

/**
 * VENDA REAL POR CLIENTE — front + bump + upsell do mesmo cliente = 1 venda (regra de lib/vendas-unificadas).
 * GET ?range=…&product_id=<nome>. Só lê o banco. O gasto (para o CPA real) a tela pega do /api/dashboard/metrics.
 */
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const periodo = lerPeriodo(sp, 7);
  const { desdeUtc, ateUtc } = limitesBrt(periodo.startDate, periodo.endDate);
  try {
    const vendas = await carregarVendas(desdeUtc, ateUtc, { produto: lerProduto(sp) });
    // qtdItens conta como a UTMify (a Kirvano manda bump/upsell dentro do mesmo aviso do front).
    const itens = vendas.reduce((a, v) => a + v.qtdItens, 0);
    const comExtra = vendas.filter((v) => v.qtdItens > 1 || v.itens.some((i) => i.tipo !== 'front')).length;
    return NextResponse.json({
      periodo,
      clientes: vendas.length,
      itens,
      comExtra,
      receita: vendas.reduce((a, v) => a + v.receita, 0),
      liquido: vendas.reduce((a, v) => a + v.liquido, 0),
      ultimas: [...vendas].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 50).map((v) => ({
        id: v.id, dia: v.dia, produto: v.produto, receita: v.receita, sozinha: v.sozinha, qtdItens: v.qtdItens,
        itens: v.itens.map((i) => ({ tipo: i.tipo, produto: i.produto, valor: i.valor })),
      })),
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Erro ao ler as vendas.' }, { status: 500 });
  }
}
