import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { upsertAccountsFromToken } from '@/lib/meta-ads-d1';

// POST — conecta contas Meta Ads colando um token (de usuário ou de System User).
// Valida em /me/adaccounts, troca por token de longa duração quando possível e
// salva TODAS as contas que o token enxerga em upfiy_meta_accounts.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const { token } = (await request.json().catch(() => ({}))) as { token?: string };
  if (!token?.trim()) {
    return NextResponse.json({ error: 'Token obrigatório.' }, { status: 400 });
  }

  let result;
  try {
    result = await upsertAccountsFromToken(token);
  } catch (err: any) {
    const msg = String(err?.message || err);
    const isD1 = /D1|Cloudflare/i.test(msg);
    return NextResponse.json(
      { error: isD1 ? `Erro ao salvar no banco: ${msg}` : `Token inválido ou sem permissão (precisa de ads_read/ads_management): ${msg}` },
      { status: isD1 ? 500 : 422 }
    );
  }

  if (!result.saved.length) {
    return NextResponse.json(
      {
        error: result.skipped
          ? 'Todas as contas de anúncio deste token estão encerradas.'
          : 'Nenhuma conta de anúncio encontrada para este token.',
      },
      { status: 404 }
    );
  }

  return NextResponse.json({
    ok: true,
    saved: result.saved,
    total: result.saved.length,
    token_expires_at: result.expiresAt ? result.expiresAt.toISOString() : null,
  });
}
