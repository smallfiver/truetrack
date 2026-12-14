import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { META_API_VERSION, createOAuthState } from '@/lib/meta-ads-d1';

// Inicia o OAuth do Meta. Exige sessão do TrueTrack: o state vai assinado (uid +
// expiração), então o callback funciona mesmo se o login no Facebook for feito
// em outro navegador (?mode=link → link para AdsPower/Multilogin).
// O ?state= que o front manda é ignorado — o state confiável é gerado aqui.
export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get('mode');
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  const user = await getUserFromRequest(request);
  if (!user) {
    if (mode === 'link') return NextResponse.json({ error: 'Faça login no TrueTrack primeiro.' }, { status: 401 });
    return NextResponse.redirect(`${appUrl}/auth/login?error=not_authenticated`);
  }

  const clientId = process.env.META_APP_ID?.trim();
  const redirectUri = process.env.META_REDIRECT_URI?.trim();
  if (!clientId || !redirectUri) {
    const msg = 'META_APP_ID/META_REDIRECT_URI não configurados.';
    if (mode === 'link') return NextResponse.json({ error: msg }, { status: 500 });
    return NextResponse.redirect(`${appUrl}/dashboard/integrations?error=meta_not_configured`);
  }

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: 'ads_read,ads_management',
    response_type: 'code',
    state: createOAuthState(user.id),
  });
  const oauthUrl = `https://www.facebook.com/${META_API_VERSION}/dialog/oauth?${params.toString()}`;

  if (mode === 'link') return NextResponse.json({ url: oauthUrl });
  return NextResponse.redirect(oauthUrl);
}
