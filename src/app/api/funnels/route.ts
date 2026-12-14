import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { garantirColunasAbertura } from '@/lib/funil-aberturas';

// Funis de recuperação: passos por produto ('' = padrão) e por tipo de evento.
// Quem envia é o monitor da VPS (run_funnels). Aqui é só configuração + resultado.
// 'purchase' fala com quem JA comprou (boas-vindas, entrega, proxima oferta);
// 'refund' confirma o reembolso e o prazo; 'chargeback' oferece ajuda a quem contestou.
// Os tres chegam do Worker em purchases.event_name com esses mesmos nomes.
const KINDS = ['pix', 'payment_refused', 'abandoned_checkout', 'purchase', 'refund', 'chargeback'] as const;

const DEFAULT_STEPS: Record<string, any[]> = {
  pix: [
    { delay_min: 10, channel: 'whatsapp', body_pt: 'Oi {nome}! Vi que você gerou o Pix do {produto} e ainda não finalizou. O código continua válido, é só copiar e colar no app do seu banco: {link}', body_es: '¡Hola {nome}! Vi que generaste el pago de {produto} y aún no lo completaste. El código sigue válido, cópialo y pégalo en tu banco: {link}' },
    { delay_min: 120, channel: 'email', subject_pt: '{nome}, seu Pix do {produto} ainda está te esperando', subject_es: '{nome}, tu pago de {produto} te está esperando', body_pt: 'Oi {nome}!\n\nVi que você gerou o Pix do <b>{produto}</b> e ainda não finalizou. O código continua válido: é só copiar abaixo e colar no app do seu banco (Pix copia e cola).', body_es: '¡Hola {nome}!\n\nVi que generaste el pago de <b>{produto}</b> y todavía no lo completaste. El código sigue válido: cópialo abajo y pégalo en tu banco.' },
    { delay_min: 1440, channel: 'email', subject_pt: 'Última chamada: {produto}', subject_es: 'Último aviso: {produto}', body_pt: 'Oi {nome},\n\nSeu acesso ao <b>{produto}</b> ainda está reservado, mas o código Pix expira em breve. Se ficou alguma dúvida, é só responder este e-mail.', body_es: 'Hola {nome},\n\nTu acceso a <b>{produto}</b> sigue reservado, pero el código expira pronto. Si tienes dudas, responde este correo.' },
  ],
  payment_refused: [
    { delay_min: 5, channel: 'whatsapp', body_pt: 'Oi {nome}, o pagamento do {produto} não passou no cartão (acontece muito por limite ou segurança do banco). Dá para tentar de novo ou pagar no Pix por aqui: {link}', body_es: 'Hola {nome}, el pago de {produto} no pasó con la tarjeta (suele ser por límite o seguridad del banco). Puedes intentar de nuevo aquí: {link}' },
    { delay_min: 60, channel: 'email', subject_pt: '{nome}, o pagamento do {produto} não passou', subject_es: '{nome}, el pago de {produto} no pasó', body_pt: 'Oi {nome},\n\nO pagamento do <b>{produto}</b> não passou no cartão. Isso acontece muito por limite ou segurança do banco. Você pode tentar de novo ou pagar no Pix:', body_es: 'Hola {nome},\n\nEl pago de <b>{produto}</b> no pasó con la tarjeta. Puedes intentar de nuevo aquí:' },
  ],
  abandoned_checkout: [
    { delay_min: 30, channel: 'whatsapp', body_pt: 'Oi {nome}! Você começou a garantir o {produto} e parou no meio. Ficou alguma dúvida? Seu acesso ainda está reservado aqui: {link}', body_es: '¡Hola {nome}! Empezaste a asegurar {produto} y te detuviste. ¿Te quedó alguna duda? Tu acceso sigue reservado aquí: {link}' },
    { delay_min: 180, channel: 'email', subject_pt: '{nome}, você esqueceu algo: {produto}', subject_es: '{nome}, olvidaste algo: {produto}', body_pt: 'Oi {nome}!\n\nVocê começou a garantir o <b>{produto}</b> e parou no meio. Seu acesso ainda está reservado, é só terminar por aqui:', body_es: '¡Hola {nome}!\n\nEmpezaste a asegurar <b>{produto}</b> y te detuviste. Tu acceso sigue reservado, termínalo aquí:' },
    { delay_min: 1440, channel: 'email', subject_pt: 'Ainda dá tempo: {produto}', subject_es: 'Aún estás a tiempo: {produto}', body_pt: 'Oi {nome},\n\nPassando para avisar que o seu acesso ao <b>{produto}</b> continua reservado por pouco tempo.', body_es: 'Hola {nome},\n\nTu acceso a <b>{produto}</b> sigue reservado por poco tiempo.' },
  ],
};

async function seedDefaults() {
  const n = await d1Query("SELECT COUNT(*) AS n FROM upfiy_funnel_steps WHERE product = ''");
  if (Number(n[0]?.n || 0) > 0) return;
  for (const kind of KINDS) {
    let pos = 0;
    for (const s of DEFAULT_STEPS[kind] ?? []) { // 'purchase' não tem passo padrão
      await d1Query(
        `INSERT INTO upfiy_funnel_steps (product, kind, position, delay_min, channel, enabled, subject_pt, subject_es, body_pt, body_es)
         VALUES ('', ?, ?, ?, ?, 1, ?, ?, ?, ?)`,
        [kind, pos++, s.delay_min, s.channel, s.subject_pt ?? null, s.subject_es ?? null, s.body_pt, s.body_es]
      );
    }
  }
}

function mascarar(dest: unknown): string | null {
  const s = String(dest ?? '').trim();
  if (!s) return null;
  if (s.includes('@')) { const [u, d] = s.split('@'); return `${u.slice(0, 2)}***@${d}`; }
  const dig = s.replace(/\D/g, '');
  return dig.length >= 4 ? `final ${dig.slice(-4)}` : null;
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  await seedDefaults();
  await garantirColunasAbertura();
  const product = new URL(request.url).searchParams.get('product') ?? '';
  // Totais e envios recentes: com produto, só os dele (o dash do produto usa isto); sem produto, a empresa toda.
  const fp = product ? { sql: ' AND product = ?', params: [product] } : { sql: '', params: [] as string[] };
  const [steps, stats, kv, prodRow, custom, senders, recent] = await Promise.all([
    d1Query('SELECT * FROM upfiy_funnel_steps WHERE product = ? ORDER BY kind, delay_min', [product]),
    d1Query(
      `SELECT step_id, SUM(status = 'enviado') AS sent, SUM(status = 'erro') AS errors,
              COUNT(DISTINCT CASE WHEN opened_at IS NOT NULL THEN person END) AS opened,
              COUNT(DISTINCT CASE WHEN recovered_at IS NOT NULL THEN person END) AS recovered
       FROM upfiy_funnel_sends WHERE sent_at >= datetime('now', '-30 days') GROUP BY step_id`
    ),
    d1Query("SELECT key, value FROM kv_config WHERE key IN ('FUNNELS_ENABLED', 'RESEND_API_KEY', 'WA_TOKEN', 'WA_PHONE_ID', 'FUNNEL_REPLY_TO', 'FUNNEL_OPTOUT_SECRET')"),
    d1Query("SELECT value FROM kv_config WHERE key = 'PRODUCT_LIST'"),
    d1Query("SELECT DISTINCT product FROM upfiy_funnel_steps WHERE product != ''"),
    d1Query('SELECT product, from_addr FROM upfiy_email_senders'),
    d1Query(
      `SELECT s.id, s.kind, s.product, s.channel, s.status, s.error, s.sent_at, s.recovered_value, s.recovered_at, s.opened_at, s.opens, s.dest, t.delay_min,
              COALESCE(NULLIF(pr.label, ''), s.product) AS product_label
       FROM upfiy_funnel_sends s LEFT JOIN upfiy_funnel_steps t ON t.id = s.step_id LEFT JOIN upfiy_products pr ON pr.name = s.product
       WHERE s.status != 'pulado'${fp.sql.replace('product', 's.product')} ORDER BY s.id DESC LIMIT 80`,
      fp.params
    ),
  ]);
  let products: string[] = [];
  try {
    products = JSON.parse(prodRow[0]?.value || '[]').map((p: any) => p.name);
  } catch {}
  const has = (k: string) => kv.some((r) => r.key === k && r.value);
  const totals = await d1Query(
    `SELECT channel, SUM(status = 'enviado') AS sent, COUNT(DISTINCT CASE WHEN opened_at IS NOT NULL THEN person END) AS opened,
            COUNT(DISTINCT CASE WHEN recovered_at IS NOT NULL THEN person END) AS recovered
     FROM upfiy_funnel_sends WHERE sent_at >= datetime('now', '-30 days')${fp.sql} GROUP BY channel`,
    fp.params
  );
  const revenue = await d1Query(
    `SELECT COALESCE(SUM(v), 0) AS v FROM (SELECT person, MAX(recovered_value) AS v FROM upfiy_funnel_sends
      WHERE recovered_at IS NOT NULL AND sent_at >= datetime('now', '-30 days')${fp.sql} GROUP BY person)`,
    fp.params
  );
  return NextResponse.json({
    enabled: kv.find((r) => r.key === 'FUNNELS_ENABLED')?.value === '1',
    connections: { resend: has('RESEND_API_KEY'), whatsapp: has('WA_TOKEN') && has('WA_PHONE_ID') },
    // Endereço de resposta dos e-mails e se o link de descadastro já pode ser montado
    // (segredo FUNNEL_OPTOUT_SECRET: sem ele o monitor não manda e-mail de marketing).
    replyTo: kv.find((r) => r.key === 'FUNNEL_REPLY_TO')?.value || '',
    optoutReady: has('FUNNEL_OPTOUT_SECRET'),
    products, customized: custom.map((c) => c.product), senders,
    steps: steps.map((s) => ({ ...s, stats: stats.find((x) => Number(x.step_id) === Number(s.id)) || null })),
    inherits: product !== '' && steps.length === 0,
    totals, revenue: Number(revenue[0]?.v || 0),
    // Quem recebeu aparece mascarado (jo***@gmail.com · final 1234): o painel mostra o suficiente para reconhecer, não o contato inteiro.
    recent: recent.map((r) => ({ ...r, dest: mascarar(r.dest) })),
  });
}

// POST { action } — salvar passos de um produto/tipo, ligar/desligar, remetente, copiar padrão.
export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const product = String(b.product ?? '');

  if (b.action === 'toggle') {
    await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('FUNNELS_ENABLED', ?, CURRENT_TIMESTAMP)", [b.enabled ? '1' : '0']);
    return NextResponse.json({ ok: true });
  }
  if (b.action === 'sender') {
    const from = String(b.from || '').trim();
    if (!from) await d1Query('DELETE FROM upfiy_email_senders WHERE product = ?', [product]);
    else if (!/^[^<>@]*<[^@\s]+@[^@\s]+\.[^@\s]+>$|^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(from)) return NextResponse.json({ error: 'Formato: Nome <contato@seudominio.com>' }, { status: 400 });
    else await d1Query('INSERT OR REPLACE INTO upfiy_email_senders (product, from_addr) VALUES (?, ?)', [product, from]);
    return NextResponse.json({ ok: true });
  }
  if (b.action === 'reply_to') {
    // Endereço real que recebe as respostas (reply_to no Resend). Vazio = apaga.
    const to = String(b.reply_to || '').trim();
    if (to && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return NextResponse.json({ error: 'E-mail de resposta inválido' }, { status: 400 });
    if (!to) await d1Query("DELETE FROM kv_config WHERE key = 'FUNNEL_REPLY_TO'");
    else await d1Query("INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('FUNNEL_REPLY_TO', ?, CURRENT_TIMESTAMP)", [to]);
    return NextResponse.json({ ok: true });
  }
  if (b.action === 'copy_default') {
    await d1Query('DELETE FROM upfiy_funnel_steps WHERE product = ?', [product]);
    await d1Query(
      `INSERT INTO upfiy_funnel_steps (product, kind, position, delay_min, channel, enabled, subject_pt, subject_es, body_pt, body_es, wa_template_pt, wa_template_es, wa_status_pt, wa_status_es)
       SELECT ?, kind, position, delay_min, channel, enabled, subject_pt, subject_es, body_pt, body_es, wa_template_pt, wa_template_es, wa_status_pt, wa_status_es
       FROM upfiy_funnel_steps WHERE product = ''`,
      [product]
    );
    return NextResponse.json({ ok: true });
  }
  if (b.action === 'reset_product') {
    if (product) await d1Query('DELETE FROM upfiy_funnel_steps WHERE product = ?', [product]);
    return NextResponse.json({ ok: true });
  }
  if (b.action === 'save_step') {
    const s = b.step || {};
    if (!KINDS.includes(s.kind) || !['email', 'whatsapp'].includes(s.channel)) return NextResponse.json({ error: 'Passo inválido' }, { status: 400 });
    const delay = Math.min(10080, Math.max(1, Math.trunc(Number(s.delay_min) || 10)));
    const t = (v: any, n: number) => (v == null ? null : String(v).slice(0, n));
    if (s.id) {
      const cur = (await d1Query('SELECT body_pt, body_es FROM upfiy_funnel_steps WHERE id = ?', [s.id]))[0];
      // Texto do WhatsApp mudou → o modelo aprovado não vale mais.
      const resetPt = s.channel === 'whatsapp' && cur && cur.body_pt !== s.body_pt;
      const resetEs = s.channel === 'whatsapp' && cur && cur.body_es !== s.body_es;
      await d1Query(
        `UPDATE upfiy_funnel_steps SET delay_min = ?, channel = ?, enabled = ?, subject_pt = ?, subject_es = ?, body_pt = ?, body_es = ?,
                wa_template_pt = CASE WHEN ? THEN NULL ELSE wa_template_pt END, wa_status_pt = CASE WHEN ? THEN NULL ELSE wa_status_pt END,
                wa_template_es = CASE WHEN ? THEN NULL ELSE wa_template_es END, wa_status_es = CASE WHEN ? THEN NULL ELSE wa_status_es END,
                updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [delay, s.channel, s.enabled ? 1 : 0, t(s.subject_pt, 200), t(s.subject_es, 200), t(s.body_pt, 1000), t(s.body_es, 1000),
          resetPt ? 1 : 0, resetPt ? 1 : 0, resetEs ? 1 : 0, resetEs ? 1 : 0, s.id]
      );
    } else {
      await d1Query(
        `INSERT INTO upfiy_funnel_steps (product, kind, delay_min, channel, enabled, subject_pt, subject_es, body_pt, body_es) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [product, s.kind, delay, s.channel, s.enabled === false ? 0 : 1, t(s.subject_pt, 200), t(s.subject_es, 200), t(s.body_pt, 1000), t(s.body_es, 1000)]
      );
    }
    return NextResponse.json({ ok: true });
  }
  if (b.action === 'delete_step') {
    await d1Query('DELETE FROM upfiy_funnel_steps WHERE id = ?', [Number(b.id)]);
    return NextResponse.json({ ok: true });
  }
  return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 });
}
