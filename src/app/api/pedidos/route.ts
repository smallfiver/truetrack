import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { taxasDasPlataformas, sqlFracaoTaxaEImposto } from '@/lib/taxas-plataforma';

// Aba "Pedidos" no formato da UTMify (09/11/2026): cada evento de pedido de `purchases` (checkout abandonado fica de fora),
// 100 por página, mais recente primeiro. Fat. Líquido = valor − taxa da plataforma − imposto sobre a venda (mesma conta do Resumo).
// Os totais do rodapé somam só as aprovadas, para bater com o faturamento do Relatórios.
const STATUS: Record<string, string[]> = {
  aprovada: ['purchase'], pendente: ['pix_generated', 'in_process'], recusada: ['payment_refused'],
  cancelada: ['canceled'], reembolsada: ['refund'], chargeback: ['chargeback', 'chargedback'],
};
const TODOS = Object.values(STATUS).flat();
const POR_PAGINA = 100;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const eventos = STATUS[sp.get('status') || ''] ?? TODOS;
  const produto = sp.get('product_id') || null;
  const pagina = Math.max(1, Math.floor(Number(sp.get('pagina')) || 1));
  const { desdeUtc, ateUtc } = lerPeriodo(sp, 1);

  const onde = `event_name IN (${eventos.map(() => '?').join(',')}) AND created_at BETWEEN ? AND ?${produto ? ' AND product_name = ?' : ''}`;
  const params = [...eventos, desdeUtc, ateUtc, ...(produto ? [produto] : [])];
  try {
    const { sql: fracao } = await sqlFracaoTaxaEImposto(await taxasDasPlataformas());
    const [linhas, totais] = await Promise.all([
      d1Query(
        `SELECT id, created_at, event_name, product_name, purchase_type, customer_email, utm_source, utm_medium, utm_campaign, utm_content, utm_term,
                __BRL__ AS bruto, __BRL__ * (1 - ${fracao}) AS liquido
         FROM purchases WHERE ${onde} ORDER BY created_at DESC, id DESC LIMIT ${POR_PAGINA} OFFSET ${(pagina - 1) * POR_PAGINA}`,
        params
      ),
      d1Query(
        `SELECT COUNT(*) AS n, SUM(CASE WHEN event_name = 'purchase' THEN __BRL__ ELSE 0 END) AS bruto,
                SUM(CASE WHEN event_name = 'purchase' THEN __BRL__ * (1 - ${fracao}) ELSE 0 END) AS liquido
         FROM purchases WHERE ${onde}`,
        params
      ),
    ]);
    const t = totais[0] || {};
    return NextResponse.json({
      pedidos: linhas.map((l) => ({ ...l, bruto: Number(l.bruto) || 0, liquido: Number(l.liquido) || 0 })),
      total: Number(t.n) || 0, bruto: Number(t.bruto) || 0, liquido: Number(t.liquido) || 0, porPagina: POR_PAGINA, pagina,
    });
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : String(err) }, { status: 500 });
  }
}
