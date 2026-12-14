import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { criarState, tiktokConfigurado, urlDeAutorizacao } from '@/lib/tiktok-ads-d1';
import { acharProduto } from '@/lib/produtos';

// Inicia o OAuth do TikTok. Exige sessão do TrueTrack; o state vai assinado (uid + validade),
// então o retorno funciona mesmo se o TikTok for aberto em outro navegador (?mode=link → AdsPower).
export async function GET(request: NextRequest) {
  const mode = request.nextUrl.searchParams.get('mode');
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'http://localhost:3000';

  const user = await getUserFromRequest(request);
  if (!user) {
    if (mode === 'link') return NextResponse.json({ error: 'Faça login no TrueTrack primeiro.' }, { status: 401 });
    return NextResponse.redirect(`${appUrl}/auth/login?error=not_authenticated`);
  }

  if (!tiktokConfigurado()) {
    const msg = 'TikTok ainda não configurado (faltam TIKTOK_APP_ID, TIKTOK_APP_SECRET e TIKTOK_REDIRECT_URI). O app está em análise no TikTok.';
    if (mode === 'link') return NextResponse.json({ error: msg }, { status: 503 });
    return NextResponse.redirect(`${appUrl}/dashboard/integrations?error=tiktok_not_configured`);
  }

  // ?produto= → a conta conectada já sai ligada a ele (o produto precisa existir)
  const nomeProduto = request.nextUrl.searchParams.get('produto');
  const produto = nomeProduto ? await acharProduto(nomeProduto) : null;
  const url = urlDeAutorizacao(criarState(user.id, produto?.name ?? null));
  if (mode === 'link') return NextResponse.json({ url });
  return NextResponse.redirect(url);
}
