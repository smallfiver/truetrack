import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { subDays, format } from 'date-fns';
import { lerPeriodo } from '@/lib/periodo';
import { taxasDasPlataformas, sqlFracaoDaTaxa } from '@/lib/taxas-plataforma';

// Vendas aprovadas do D1 agrupadas por origem/campanha/mídia, por hora (hoje)
// e por dia da semana. Horário de Brasília (purchases.created_at é UTC).
// product_id = nome do produto (ver /api/products).
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const range = searchParams.get('range') ?? '30d';
  const productId = searchParams.get('product_id') || null;
  const { startDate, endDate, days } = lerPeriodo(searchParams, 30);

  const params: any[] = [`${startDate} 00:00:00`, `${endDate} 23:59:59`];
  let productSql = '';
  if (productId) {
    productSql = 'AND product_name = ?';
    params.push(productId);
  }

  let rows: any[];
  try {
    // Faturamento = líquido (comissão do aviso), igual ao Relatório de UTMs da UTMify; mesma conta do Resumo.
    const fracao = sqlFracaoDaTaxa(await taxasDasPlataformas());
    rows = await d1Query(
      `SELECT utm_source, utm_medium, utm_campaign, __BRL__ * (1 - ${fracao}) AS value, datetime(created_at, '-3 hours') AS local_at
       FROM purchases
       WHERE event_name = 'purchase' AND datetime(created_at, '-3 hours') >= ? AND datetime(created_at, '-3 hours') <= ? ${productSql}`,
      params
    );
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }

  const aggregate = (keyOf: (r: any) => string) => {
    const map: Record<string, { sales: number; revenue: number }> = {};
    for (const r of rows) {
      const key = keyOf(r);
      map[key] ||= { sales: 0, revenue: 0 };
      map[key].sales += 1;
      map[key].revenue += Number(r.value) || 0;
    }
    return Object.entries(map)
      .map(([name, v]) => ({ name, sales: v.sales, revenue: v.revenue }))
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 10);
  };

  const by_source = aggregate((r) => r.utm_source || '(direct)').map((s) => ({ ...s, conversions: s.sales }));
  const by_campaign = aggregate((r) => r.utm_campaign || '(none)'); // sem ROAS aqui: o gasto por campanha não entra nesta consulta (antes devolvia roas: 0 fixo)
  const by_medium = aggregate((r) => r.utm_medium || '(none)');

  // local_at vem como "YYYY-MM-DD HH:MM:SS" já em horário de Brasília
  const todayStr = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10); // dia de Brasília (o servidor roda em UTC)
  const hourCount = Array.from({ length: 24 }, () => 0);
  const dowAgg = Array.from({ length: 7 }, () => ({ sales: 0, revenue: 0 }));
  for (const r of rows) {
    const local = String(r.local_at || '');
    if (!local) continue;
    if (local.startsWith(todayStr)) hourCount[Number(local.slice(11, 13))] += 1;
    const dow = new Date(`${local.slice(0, 10)}T12:00:00`).getDay();
    dowAgg[dow].sales += 1;
    dowAgg[dow].revenue += Number(r.value) || 0;
  }

  const dayLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  return NextResponse.json({
    by_source,
    by_campaign,
    by_medium,
    hourly: hourCount.map((sales, h) => ({ hour: `${String(h).padStart(2, '0')}h`, sales })),
    dow: dowAgg.map((v, d) => ({ day: dayLabels[d], sales: v.sales, revenue: v.revenue })),
    period: { startDate, endDate, days },
  });
}
