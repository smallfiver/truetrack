import { NextRequest, NextResponse } from 'next/server';
import { findUserById } from '@/lib/session';
import { getUserFromRequest } from '@/lib/supabase';
import { exchangeOAuthCode, upsertAccountsFromToken, verifyOAuthState } from '@/lib/meta-ads-d1';

// Callback do OAuth do Meta. Identidade: state assinado gerado em /api/auth/meta
// (vale 30 min). Isso cobre o fluxo normal (cookie de sessão SameSite=Lax também
// chega aqui por ser navegação top-level) e o link AdsPower (outro navegador,
// sem cookie). Sem state válido, nada é salvo.
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get('code');
  const error = searchParams.get('error');
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  if (error || !code) {
    return NextResponse.redirect(`${appUrl}/dashboard/integrations?error=meta_auth_failed`);
  }

  let userId: string | null = null;
  try {
    userId = verifyOAuthState(searchParams.get('state'));
  } catch {
    userId = null;
  }
  if (!userId || !(await findUserById(userId).catch(() => null))) {
    // state inválido/expirado: não confia no code, mesmo que exista sessão.
    const sessionUser = await getUserFromRequest(request).catch(() => null);
    return NextResponse.redirect(
      sessionUser
        ? `${appUrl}/dashboard/integrations?error=meta_state_invalid`
        : `${appUrl}/auth/login?error=not_authenticated`
    );
  }

  try {
    const { token } = await exchangeOAuthCode(code);
    const result = await upsertAccountsFromToken(token);
    return NextResponse.redirect(
      `${appUrl}/dashboard/integrations?success=meta_connected&accounts=${result.saved.length}`
    );
  } catch (err) {
    console.error('[Meta OAuth Callback]', err);
    return NextResponse.redirect(`${appUrl}/dashboard/integrations?error=meta_connection_failed`);
  }
}
