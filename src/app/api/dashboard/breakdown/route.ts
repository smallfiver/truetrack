import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';

// Repartição do período: vendas por origem (utm_source, ou a campanha quando a
// origem não veio) e receita por produto — os dois blocos com anel de percentual
// que aparecem no resumo mobile, no padrão que os concorrentes (UTMify) usam.
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const productId = searchParams.get('product_id') || null;
  const { startDate, endDate } = lerPeriodo(searchParams, 30);
  const desde = `${startDate} 00:00:00`;
  const ate = `${endDate} 23:59:59`;

  const filtroProduto = productId ? ' AND product_name = ?' : '';
  const paramsProduto = productId ? [productId] : [];

  const [porOrigem, porProduto] = await Promise.all([
    d1Query(
      `SELECT COALESCE(NULLIF(TRIM(utm_source), ''), NULLIF(TRIM(utm_campaign), ''), 'direto') AS origem,
              COUNT(*) AS n
       FROM purchases
       WHERE event_name = 'purchase' AND datetime(created_at, '-3 hours') BETWEEN ? AND ?${filtroProduto}
       GROUP BY origem ORDER BY n DESC LIMIT 15`,
      [desde, ate, ...paramsProduto],
    ),
    d1Query(
      `SELECT COALESCE(NULLIF(TRIM(product_name), ''), 'Sem produto') AS produto,
              COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS receita
       FROM purchases
       WHERE event_name = 'purchase' AND datetime(created_at, '-3 hours') BETWEEN ? AND ?${filtroProduto}
       GROUP BY produto ORDER BY receita DESC LIMIT 15`,
      [desde, ate, ...paramsProduto],
    ),
  ]);

  const totalVendas = porOrigem.reduce((a, r) => a + Number(r.n || 0), 0);
  const totalReceita = porProduto.reduce((a, r) => a + Number(r.receita || 0), 0);

  return NextResponse.json({
    bySource: porOrigem.map((r) => ({
      name: String(r.origem),
      count: Number(r.n || 0),
      pct: totalVendas ? (Number(r.n || 0) / totalVendas) * 100 : 0,
    })),
    byProduct: porProduto.map((r) => ({
      name: String(r.produto),
      revenue: Number(r.receita || 0),
      count: Number(r.n || 0),
      pct: totalReceita ? (Number(r.receita || 0) / totalReceita) * 100 : 0,
    })),
    period: { startDate, endDate },
  });
}
