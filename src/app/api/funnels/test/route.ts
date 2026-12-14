import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';

// POST { step_id, lang, to } — manda o e-mail do passo para o próprio usuário, com dados de exemplo.
const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/&lt;(\/?)b>/g, '<$1b>').replace(/\n/g, '<br>');

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const to = String(b.to || '').trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return NextResponse.json({ error: 'E-mail inválido' }, { status: 400 });
  const lang = b.lang === 'es' ? 'es' : 'pt';
  const step = (await d1Query('SELECT * FROM upfiy_funnel_steps WHERE id = ?', [Number(b.step_id)]))[0];
  if (!step || step.channel !== 'email') return NextResponse.json({ error: 'Passo de e-mail não encontrado' }, { status: 404 });
  const kv = await d1Query("SELECT key, value FROM kv_config WHERE key IN ('RESEND_API_KEY', 'RECOVERY_EMAIL_FROM', 'FUNNEL_REPLY_TO')");
  const key = kv.find((r) => r.key === 'RESEND_API_KEY')?.value;
  const senders = await d1Query("SELECT product, from_addr FROM upfiy_email_senders WHERE product IN (?, '')", [step.product]);
  const from = senders.find((s) => s.product === step.product)?.from_addr || senders.find((s) => s.product === '')?.from_addr || kv.find((r) => r.key === 'RECOVERY_EMAIL_FROM')?.value;
  if (!key) return NextResponse.json({ error: 'Salve a chave do Resend primeiro' }, { status: 400 });
  if (!from) return NextResponse.json({ error: 'Defina o remetente (padrão ou deste produto) primeiro' }, { status: 400 });

  const nome = lang === 'es' ? 'María' : 'Maria', produto = step.product || (lang === 'es' ? 'Producto Ejemplo' : 'Produto Exemplo');
  const link = step.kind === 'purchase' ? 'https://track.seudominio.com/acesso/exemplo' : 'https://pay.exemplo.com/teste';
  const valor = lang === 'es' ? 'US$ 19.90' : 'R$ 97,00';
  const fill = (t: string) => String(t || '').replace(/\{nome\}/g, nome).replace(/\{produto\}/g, produto).replace(/\{link\}/g, link).replace(/\{valor\}/g, valor);
  // Mesmo botão e rodapé que o monitor da VPS usa (_email_html): recuperação chama pra
  // finalizar, compra aprovada aponta pro acesso, reembolso e chargeback vão sem botão.
  const BTN: Record<string, Record<string, string>> = { recovery: { pt: 'Finalizar minha compra', es: 'Terminar mi compra' }, purchase: { pt: 'Acessar meu produto', es: 'Acceder a mi producto' } };
  const FOOT: Record<string, Record<string, string>> = {
    recovery: { pt: 'Se você já finalizou, pode ignorar este e-mail.', es: 'Si ya lo completaste, ignora este correo.' },
    purchase: { pt: 'Guarde este e-mail: ele tem o seu link de acesso.', es: 'Guarda este correo: tiene tu enlace de acceso.' },
    refund: { pt: 'Este é um aviso sobre a sua compra. Dúvidas? Responda este e-mail.', es: 'Este es un aviso sobre tu compra. ¿Dudas? Responde este correo.' },
    chargeback: { pt: 'Este é um aviso sobre a sua compra. Dúvidas? Responda este e-mail.', es: 'Este es un aviso sobre tu compra. ¿Dudas? Responde este correo.' },
  };
  const tipo = FOOT[step.kind] ? step.kind : 'recovery';
  const btn = BTN[tipo]?.[lang];
  const pix = step.kind === 'pix'
    ? `<p style="margin:18px 0 6px;color:#555">${lang === 'pt' ? 'Código Pix (copia e cola):' : 'Código de pago:'}</p><div style="padding:12px;background:#f4f4f5;border-radius:8px;font-family:monospace;font-size:12px;word-break:break-all">00020126580014br.gov.bcb.pix…EXEMPLO</div>` : '';
  const transacional = tipo === 'refund' || tipo === 'chargeback' || (tipo === 'purchase' && Number(step.delay_min) <= 60);
  const unsub = transacional ? '' : `<br>${lang === 'pt' ? 'Não quer mais receber estes e-mails?' : '¿No quieres recibir más estos correos?'} <a href="#" style="color:#999">${lang === 'pt' ? 'Descadastrar' : 'Darse de baja'}</a>. <i>(no envio real este link é individual)</i>`;
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222;max-width:520px">${esc(fill(step[`body_${lang}`] || step.body_pt))}${pix}
    ${btn ? `<p style="margin:22px 0"><a href="${link}" style="background:#16a34a;color:#fff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold">${btn}</a></p>` : ''}
    <p style="color:#999;font-size:12px;margin-top:28px">${FOOT[tipo][lang]}${unsub}</p></div>`;
  const replyTo = kv.find((r) => r.key === 'FUNNEL_REPLY_TO')?.value;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from, to: [to], subject: `[TESTE] ${fill(step[`subject_${lang}`] || step.subject_pt)}`, html, ...(replyTo ? { reply_to: replyTo } : {}) }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) return NextResponse.json({ error: `Resend: ${data?.message || res.status}` }, { status: 400 });
  return NextResponse.json({ ok: true });
}
