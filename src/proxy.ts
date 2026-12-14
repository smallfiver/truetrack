import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

// ─── Trava de domínio canônico ─────────────────────────────────────────────
// Todo o app tem de operar em www.seudominio.com. Se o usuário entrar por outro
// host (ex.: seu-projeto.vercel.app ou o apex seudominio.com), o cookie de sessão do
// Supabase fica preso naquele domínio, e o callback do Google OAuth — que
// sempre volta para www.seudominio.com — não recebe o cookie, resultando em
// "not_authenticated". Forçar www em todo request mata essa classe de bug na
// raiz. localhost/127.0.0.1 ficam de fora para o desenvolvimento.
// Painel interno: o host canônico vem de CANONICAL_HOST. Sem ela, não
// redireciona nada (o painel roda no endereço em que for publicado).
const CANONICAL_HOST = (process.env.CANONICAL_HOST || '').toLowerCase();

export function proxy(request: NextRequest) {
  if (!CANONICAL_HOST) return NextResponse.next();

  const forwardedHost =
    request.headers.get('x-forwarded-host') ??
    request.headers.get('host') ??
    request.nextUrl.host;

  const host = forwardedHost.split(',')[0].trim().toLowerCase();
  const hostname = host.split(':')[0];

  // Host canônico ou ambiente local: segue normal.
  if (
    hostname === CANONICAL_HOST ||
    hostname === 'localhost' ||
    hostname === '127.0.0.1'
  ) {
    return NextResponse.next();
  }

  // Qualquer outro host → redireciona (308, preserva método) para www,
  // mantendo pathname e querystring.
  const url = request.nextUrl.clone();
  url.protocol = 'https:';
  url.host = CANONICAL_HOST;
  url.port = '';
  return NextResponse.redirect(url, 308);
}

export const config = {
  // Não roda em assets estáticos nem no otimizador de imagens.
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
