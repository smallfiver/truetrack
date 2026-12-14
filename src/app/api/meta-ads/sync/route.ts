import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { syncRateLimit, rateLimitResponse } from '@/lib/rate-limit';
import { d1Query } from '@/lib/d1';
import {
  META_ACCOUNT_STATUS,
  exchangeForLongLived,
  graphGet,
  inspectToken,
  listMetaAccounts,
  toSqlDate,
} from '@/lib/meta-ads-d1';

// POST — "Sincronizar": as métricas agora são lidas ao vivo, então isto só
// confere a saúde das contas: valida o token, atualiza nome/moeda/last_synced_at,
// grava last_error e tenta estender tokens que vencem em menos de 7 dias.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const rl = await syncRateLimit(user.id);
  const rlRes = rateLimitResponse(rl, 180);
  if (rlRes) return rlRes;

  let accounts;
  try {
    accounts = await listMetaAccounts(true);
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
  if (!accounts.length) {
    return NextResponse.json({ error: 'Nenhuma conta Meta Ads conectada ou habilitada.' }, { status: 400 });
  }

  // 1) Tokens distintos: estende se estiver perto de vencer.
  const tokenMap = new Map<string, { token: string; expiresAt: string | null; renewed: boolean }>();
  for (const acc of accounts) {
    if (tokenMap.has(acc._token)) continue;
    let token = acc._token;
    let expiresAt = acc.tokenExpiresAt;
    let renewed = false;
    const expMs = expiresAt ? Date.parse(expiresAt.replace(' ', 'T') + 'Z') : null;
    if (expMs != null && expMs - Date.now() < 7 * 86_400_000 && expMs > Date.now()) {
      try {
        const ll = await exchangeForLongLived(token);
        if (ll.token && ll.token !== token) {
          token = ll.token;
          renewed = true;
        }
        const info = await inspectToken(token);
        const newExp = info?.expiresAt ?? ll.expiresAt;
        if (newExp) expiresAt = toSqlDate(newExp);
      } catch {
        // não deu para estender — a conta segue com o token atual e o aviso de expiração
      }
    }
    tokenMap.set(acc._token, { token, expiresAt, renewed });
  }

  // 2) Cada conta: lê dados básicos da Graph e grava o resultado.
  const results = await Promise.all(
    accounts.map(async (acc) => {
      const t = tokenMap.get(acc._token)!;
      try {
        const d = await graphGet(acc.id, t.token, { fields: 'name,currency,account_status,disable_reason' });
        const status = Number(d.account_status);
        const label = META_ACCOUNT_STATUS[status] ?? `STATUS_${status}`;
        const expMs = t.expiresAt ? Date.parse(t.expiresAt.replace(' ', 'T') + 'Z') : null;
        const daysLeft = expMs != null ? Math.floor((expMs - Date.now()) / 86_400_000) : null;
        const warning =
          status !== 1
            ? `Conta com status ${label} no Meta.`
            : daysLeft != null && daysLeft < 7
              ? `Token do Meta vence em ${Math.max(daysLeft, 0)} dia(s) — reconecte a conta.`
              : null;
        await d1Query(
          `UPDATE upfiy_meta_accounts SET name = ?, currency = ?, access_token = ?, token_expires_at = ?,
             last_error = ?, last_synced_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [d.name || acc.name, d.currency || acc.currency, t.token, t.expiresAt, warning, acc.id]
        );
        return { account_id: acc.id, account_name: d.name || acc.name, ok: true, account_status: label, warning };
      } catch (err: any) {
        await d1Query(
          'UPDATE upfiy_meta_accounts SET last_error = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
          [err.message, acc.id]
        ).catch(() => {});
        return { account_id: acc.id, account_name: acc.name, ok: false, error: err.message };
      }
    })
  );

  const ok = results.filter((r) => r.ok).length;
  return NextResponse.json({
    ok: ok > 0,
    synced_at: new Date().toISOString(),
    total: results.length,
    healthy: results.filter((r) => r.ok && !r.warning).length,
    warnings: results.filter((r) => r.ok && r.warning).length,
    failed: results.length - ok,
    tokens_renewed: Array.from(tokenMap.values()).filter((t) => t.renewed).length,
    results,
  }, { status: ok > 0 ? 200 : 502 });
}

// GET — status da última verificação
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  try {
    const rows = await d1Query(
      'SELECT id, name, enabled, last_synced_at, last_error FROM upfiy_meta_accounts ORDER BY name'
    );
    return NextResponse.json({
      accounts: rows.map((r) => ({
        account_id: String(r.id),
        account_name: r.name,
        enabled: Number(r.enabled) === 1,
        last_synced_at: r.last_synced_at || null,
        last_error: r.last_error || null,
      })),
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
