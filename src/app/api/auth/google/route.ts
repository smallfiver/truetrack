import { NextRequest, NextResponse } from 'next/server';

// A conexão de contas do Google Ads é feita pelo Worker do rastreamento
// (/oauth/google/connect-new): ele descobre todas as contas do login autorizado
// e grava o refresh token em google_ads_accounts no D1 — o mesmo lugar de onde
// o TrueTrack, o painel de tracking e o monitor da VPS leem. Não existe mais um
// OAuth separado do TrueTrack, senão haveria dois cadastros de conta.
function connectUrl(): string | null {
  const base = (process.env.TRACKING_WORKER_URL || '').replace(/\/+$/, '');
  // connect-new = projeto OAuth antigo (MCP ads), VERIFICADO pelo Google em 08/10/2026: é o padrão para conectar contas novas.
  // (O contador de 100 usuários continua na tela do Google, mas não é aplicado a app verificado que pede só os escopos aprovados.)
  // connect-new2 = segundo projeto (upfiy-ads-2), não verificado. As contas já conectadas por ele continuam funcionando (o token guarda o cliente que o emitiu).
  return base ? `${base}/oauth/google/connect-new` : null;
}

export async function GET(request: NextRequest) {
  const url = connectUrl();
  if (!url) {
    return NextResponse.json({ error: 'TRACKING_WORKER_URL não configurado.' }, { status: 500 });
  }

  // ?mode=link devolve a URL para copiar no AdsPower/Multilogin
  if (request.nextUrl.searchParams.get('mode') === 'link') {
    return NextResponse.json({ url });
  }
  return NextResponse.redirect(url);
}
