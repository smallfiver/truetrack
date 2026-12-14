import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { garantirTabela, tiktokConfigurado } from '@/lib/tiktok-ads-d1';

// Contas TikTok Ads = tabela upfiy_tiktok_accounts do D1. O access_token NUNCA sai daqui.

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    await garantirTabela();
    const rows = await d1Query(
      `SELECT id, name, currency, timezone, enabled, last_error, last_synced_at, created_at
       FROM upfiy_tiktok_accounts ORDER BY name`
    );
    const accounts = rows.map((r) => ({
      id: String(r.id),
      account_id: String(r.id),
      account_name: r.name || String(r.id),
      currency: r.currency || null,
      timezone: r.timezone || null,
      enabled: Number(r.enabled) === 1,
      last_synced_at: r.last_synced_at || null,
      created_at: r.created_at,
      last_error: r.last_error || null,
    }));
    return NextResponse.json({ accounts, configured: tiktokConfigurado() });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// PATCH — liga/desliga uma conta
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { accountId, enabled } = await request.json().catch(() => ({}));
  if (!accountId) return NextResponse.json({ error: 'accountId obrigatório.' }, { status: 400 });
  try {
    await d1Query('UPDATE upfiy_tiktok_accounts SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [enabled ? 1 : 0, String(accountId)]);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// DELETE — remove a conta (e o token)
export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const { accountId } = await request.json().catch(() => ({}));
  if (!accountId) return NextResponse.json({ error: 'accountId obrigatório.' }, { status: 400 });
  try {
    await d1Query('DELETE FROM upfiy_tiktok_accounts WHERE id = ?', [String(accountId)]);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
