import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// Contas Meta Ads = tabela upfiy_meta_accounts do D1. O access_token NUNCA sai daqui.

// GET — lista contas conectadas
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const rows = await d1Query(
      `SELECT id, name, currency, enabled, token_expires_at, last_error, last_synced_at, created_at, updated_at
       FROM upfiy_meta_accounts ORDER BY name`
    );
    const now = Date.now();
    const accounts = rows.map((r) => {
      const exp = r.token_expires_at ? Date.parse(String(r.token_expires_at).replace(' ', 'T') + 'Z') : null;
      const tokenExpired = exp != null && exp < now;
      return {
        id: String(r.id),
        account_id: String(r.id),
        account_name: r.name || String(r.id),
        currency: r.currency || null,
        enabled: Number(r.enabled) === 1,
        last_synced_at: r.last_synced_at || null,
        created_at: r.created_at,
        token_expires_at: r.token_expires_at || null,
        token_expired: tokenExpired,
        last_error: tokenExpired ? 'Token do Meta expirado — reconecte a conta.' : r.last_error || null,
        account_status: null,
      };
    });
    return NextResponse.json({ accounts });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// PATCH — habilita/desabilita uma conta
export async function PATCH(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { accountId, enabled } = await request.json().catch(() => ({}));
  if (!accountId) return NextResponse.json({ error: 'accountId obrigatório.' }, { status: 400 });

  try {
    await d1Query('UPDATE upfiy_meta_accounts SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [
      enabled ? 1 : 0,
      String(accountId),
    ]);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

// DELETE — remove a conta (e o token). As marcações campanha→produto ficam, para o caso de reconectar.
export async function DELETE(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { accountId } = await request.json().catch(() => ({}));
  if (!accountId) return NextResponse.json({ error: 'accountId obrigatório.' }, { status: 400 });

  try {
    await d1Query('DELETE FROM upfiy_meta_accounts WHERE id = ?', [String(accountId)]);
    return NextResponse.json({ ok: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
