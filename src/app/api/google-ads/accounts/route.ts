import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Contas do Google Ads = tabela google_ads_accounts do D1 (as mesmas que o
// Worker usa para mandar conversões e o monitor da VPS usa para os alertas).

function formatCustomerId(id: string): string {
  const d = String(id || '').replace(/\D/g, '');
  return d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d;
}

// GET — lista contas conectadas (com refresh token)
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const rows = await d1Query(
      `SELECT a.id, a.label, a.customer_id, a.enabled, a.conversion_action_id, a.google_email,
              a.last_error, a.created_at, a.updated_at, s.account_status, s.checked_at
       FROM google_ads_accounts a
       LEFT JOIN ads_account_status s ON s.customer_id = a.customer_id
       WHERE a.refresh_token IS NOT NULL
       ORDER BY a.label`
    );
    const [gastos, receitas, camps] = await Promise.all([
      d1Query("SELECT customer_id, SUM(cost) AS c FROM upfiy_campaign_daily WHERE date >= date('now', '-30 days') GROUP BY customer_id"),
      d1Query(
        `SELECT m.customer_id, SUM(__BRL_P__) AS v FROM purchases p JOIN upfiy_campaign_meta m ON m.campaign_id = p.utm_campaign
         WHERE p.event_name = 'purchase' AND p.created_at >= datetime('now', '-30 days') GROUP BY m.customer_id`
      ),
      d1Query("SELECT customer_id, COUNT(*) AS n FROM upfiy_campaign_meta WHERE status = 'ENABLED' GROUP BY customer_id"),
    ]);
    const gasto = new Map(gastos.map((g) => [String(g.customer_id), Number(g.c) || 0]));
    const receita = new Map(receitas.map((g) => [String(g.customer_id), Number(g.v) || 0]));
    const nCamp = new Map(camps.map((g) => [String(g.customer_id), Number(g.n) || 0]));
    const accounts = rows.map((r) => ({
      id: String(r.id),
      account_id: formatCustomerId(r.customer_id),
      account_name: r.label || `Conta ${formatCustomerId(r.customer_id)}`,
      enabled: Number(r.enabled) === 1,
      last_synced_at: r.checked_at || r.updated_at,
      created_at: r.created_at,
      account_status: r.account_status || null,
      conversion_action_id: r.conversion_action_id || null,
      google_email: r.google_email || null,
      last_error: r.last_error || null,
      spend_30d: gasto.get(String(r.customer_id)) || 0,
      revenue_30d: receita.get(String(r.customer_id)) || 0,
      roas_30d: (gasto.get(String(r.customer_id)) || 0) > 0 ? (receita.get(String(r.customer_id)) || 0) / gasto.get(String(r.customer_id))! : 0,
      campaigns_count: nCamp.get(String(r.customer_id)) || 0,
      suspension_reason: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(String(r.account_status || '')) ? 'Conta suspensa no Google' : null,
    }));
    return NextResponse.json({ accounts });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// PATCH — habilita/desabilita uma conta
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { accountId, enabled } = await request.json();
  if (!accountId) return NextResponse.json({ error: 'accountId obrigatório.' }, { status: 400 });

  await d1Query('UPDATE google_ads_accounts SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
    enabled ? 1 : 0,
    Number(accountId),
  ]);
  return NextResponse.json({ ok: true });
}

// DELETE — desconecta uma conta (apaga o refresh token; o cadastro fica)
export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { accountId } = await request.json();
  if (!accountId) return NextResponse.json({ error: 'accountId obrigatório.' }, { status: 400 });

  await d1Query(
    'UPDATE google_ads_accounts SET refresh_token = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [Number(accountId)]
  );
  return NextResponse.json({ ok: true });
}
