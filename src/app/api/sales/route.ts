import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto } from '@/lib/produtos';

// Vendas vêm da tabela purchases do D1 (gravadas pelo Worker a partir dos
// webhooks das plataformas). O evento do Worker vira o "status" do TrueTrack.
// Checkout abandonado fica de fora da lista: são milhares por mês e afogariam
// as vendas de verdade (eles têm tela própria no painel de recuperação).
const STATUS_BY_EVENT: Record<string, string> = {
  purchase: 'approved',
  pix_generated: 'pending',
  in_process: 'pending',
  refund: 'refunded',
  chargeback: 'chargeback',
  chargedback: 'chargeback',
  canceled: 'canceled',
  payment_refused: 'refused',
};

const EVENTS_BY_STATUS: Record<string, string[]> = {};
for (const [event, status] of Object.entries(STATUS_BY_EVENT)) {
  (EVENTS_BY_STATUS[status] ||= []).push(event);
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { searchParams } = new URL(request.url);
  const platform = searchParams.get('platform') ?? '';
  const status = searchParams.get('status') ?? '';
  const { startDate, days, desdeUtc, ateUtc } = lerPeriodo(searchParams, 30);
  const produto = lerProduto(searchParams);

  const events = status ? EVENTS_BY_STATUS[status] || [] : Object.keys(STATUS_BY_EVENT);
  if (!events.length) {
    return NextResponse.json({ sales: [], total: 0, count: 0, approved: 0, period: { startDate, days } });
  }

  const where = [
    `event_name IN (${events.map(() => '?').join(', ')})`,
    'created_at BETWEEN ? AND ?',
  ];
  const params: any[] = [...events, desdeUtc, ateUtc];
  if (produto) {
    where.push('product_name = ?');
    params.push(produto);
  }
  if (platform) {
    where.push('platform = ?');
    params.push(platform);
  }

  try {
    const rows = await d1Query(
      `SELECT id, platform, transaction_id, event_name, __BRL__ AS value, currency, value AS valor_original, product_name, customer_email,
              utm_source, utm_campaign, utm_medium, utm_content, utm_term, device_type, created_at
       FROM purchases WHERE ${where.join(' AND ')}
       ORDER BY created_at DESC LIMIT 500`,
      params
    );

    const sales = rows.map((r) => ({
      id: String(r.id),
      platform: r.platform,
      transaction_id: r.transaction_id,
      status: STATUS_BY_EVENT[r.event_name] || r.event_name,
      amount: Number(r.value) || 0,
      product_name: r.product_name,
      customer_email: r.customer_email,
      utm_source: r.utm_source,
      utm_campaign: r.utm_campaign,
      utm_medium: r.utm_medium,
      utm_content: r.utm_content,
      utm_term: r.utm_term,
      utm_device: r.device_type,
      received_at: `${String(r.created_at).replace(' ', 'T')}Z`,
    }));

    const approved = sales.filter((s) => s.status === 'approved');
    return NextResponse.json({
      sales,
      total: approved.reduce((sum, s) => sum + s.amount, 0),
      count: sales.length,
      approved: approved.length,
      period: { startDate, days },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
