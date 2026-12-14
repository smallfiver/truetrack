import { NextRequest, NextResponse } from 'next/server';
import { createHmac, timingSafeEqual } from 'crypto';
import { d1Query } from '@/lib/d1';

// Descadastro dos e-mails de marketing do funil. Rota PÚBLICA (vem do link no
// rodapé do e-mail e do cabeçalho List-Unsubscribe): não exige login.
//   GET  /api/funnels/descadastro?e=<e-mail em base64url>&t=<hmac>  → página "pronto"
//   POST (mesma query)                                               → One-Click (RFC 8058)
// O monitor da VPS monta o link assinando o e-mail com FUNNEL_OPTOUT_SECRET
// (kv_config); aqui só se aceita quem traz a assinatura certa, pra ninguém
// descadastrar outra pessoa. Quem entra em upfiy_email_optout deixa de receber
// marketing (recuperação e e-mails 2 e 3 da compra); acesso da compra, reembolso
// e chargeback continuam, porque são avisos sobre a compra.

function pagina(titulo: string, texto: string, status = 200) {
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${titulo}</title></head>
<body style="font-family:Arial,sans-serif;background:#f6f7f9;margin:0;padding:40px 16px"><div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;color:#222">
<h1 style="font-size:20px;margin:0 0 12px">${titulo}</h1><p style="font-size:15px;line-height:1.5;color:#444;margin:0">${texto}</p></div></body></html>`;
  return new NextResponse(html, { status, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } });
}

async function descadastrar(request: NextRequest, oneClick: boolean) {
  const url = new URL(request.url);
  const e64 = url.searchParams.get('e') || '';
  const t = url.searchParams.get('t') || '';
  const secret = (await d1Query("SELECT value FROM kv_config WHERE key = 'FUNNEL_OPTOUT_SECRET'"))[0]?.value;
  if (!secret) return pagina('Descadastro indisponível', 'Este link ainda não está ativo. Responda o e-mail que você recebeu e a gente tira você da lista na mão.', 503);
  let email = '';
  try {
    email = Buffer.from(e64, 'base64url').toString('utf-8').trim().toLowerCase();
  } catch {}
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || !/^[0-9a-f]{32}$/.test(t)) {
    return pagina('Link inválido', 'Este link de descadastro não é válido. Responda o e-mail que você recebeu e a gente tira você da lista na mão.', 400);
  }
  const esperado = createHmac('sha256', String(secret)).update(email).digest('hex').slice(0, 32);
  if (!timingSafeEqual(Buffer.from(esperado), Buffer.from(t))) {
    return pagina('Link inválido', 'Este link de descadastro não é válido. Responda o e-mail que você recebeu e a gente tira você da lista na mão.', 400);
  }
  await d1Query('INSERT OR IGNORE INTO upfiy_email_optout (email, source) VALUES (?, ?)', [email, oneClick ? 'one-click' : 'link']);
  if (oneClick) return NextResponse.json({ ok: true });
  return pagina('Pronto, você foi descadastrado', `O endereço <b>${email}</b> não vai mais receber nossos e-mails de ofertas e lembretes. Avisos sobre compras que você fizer (acesso, reembolso) continuam chegando.`);
}

export async function GET(request: NextRequest) {
  return descadastrar(request, false);
}

export async function POST(request: NextRequest) {
  return descadastrar(request, true);
}
