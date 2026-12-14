import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { garantirColunasAbertura } from '@/lib/funil-aberturas';

// SITUAÇÃO DAS VENDAS (Dash Geral): o que ainda não virou venda, o que voltou e o que o funil de recuperação trouxe.
//   pendentes   = Pix gerado e ainda não pago (a mesma pessoa não tem compra aprovada depois do Pix), em valor e quantidade.
//   reembolsos  = reembolso e chargeback do período (valor devolvido).
//   recuperadas = pessoas que receberam mensagem do funil (e-mail ou WhatsApp) e compraram depois, com o valor da compra.
// Tudo no período escolhido (fuso de Brasília). Com `product_id` = só aquele produto.

/**
 * Pix gerado sem compra aprovada depois (mesmo e-mail ou mesmo telefone). Feito em memória: o "NOT EXISTS" no D1
 * levava 4–7 s (compara texto sem índice); com duas consultas simples fica em ~1 s.
 */
async function pixPendentes(desdeUtc: string, ateUtc: string, produto: string | null): Promise<{ n: number; valor: number }> {
  const pp = produto ? ' AND product_name = ?' : '';
  const ex = produto ? [produto] : [];
  const [pix, compras] = await Promise.all([
    d1Query(
      `SELECT created_at AS t, lower(COALESCE(customer_email, '')) AS em, COALESCE(customer_phone, '') AS ph, __BRL__ AS v
       FROM purchases WHERE event_name = 'pix_generated' AND created_at BETWEEN ? AND ?${pp}`, [desdeUtc, ateUtc, ...ex]),
    // Compra de QUALQUER produto conta: quem pagou outro produto da mesma jornada não está "pendente".
    d1Query(
      `SELECT created_at AS t, lower(COALESCE(customer_email, '')) AS em, COALESCE(customer_phone, '') AS ph
       FROM purchases WHERE event_name = 'purchase' AND created_at >= ?`, [desdeUtc]),
  ]);
  const porEmail = new Map<string, string>(), porFone = new Map<string, string>();
  for (const c of compras) {
    const t = String(c.t), em = String(c.em), ph = String(c.ph);
    if (em && (!porEmail.has(em) || porEmail.get(em)! < t)) porEmail.set(em, t);   // última compra de cada e-mail
    if (ph && (!porFone.has(ph) || porFone.get(ph)! < t)) porFone.set(ph, t);
  }
  let n = 0, valor = 0;
  for (const p of pix) {
    const t = String(p.t), em = String(p.em), ph = String(p.ph);
    const pago = (em && (porEmail.get(em) ?? '') >= t) || (ph && (porFone.get(ph) ?? '') >= t);
    if (!pago) { n++; valor += Number(p.v) || 0; }
  }
  return { n, valor };
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const per = lerPeriodo(sp, 30);
  const produto = sp.get('product_id') || null;
  const pp = produto ? ' AND product_name = ?' : '';
  const extra = produto ? [produto] : [];
  const base = [per.desdeUtc, per.ateUtc];
  try {
    await garantirColunasAbertura();
    const [pend, devol, rec, envios, pelo] = await Promise.all([
      pixPendentes(per.desdeUtc, per.ateUtc, produto),
      d1Query(
        `SELECT event_name AS ev, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v FROM purchases
         WHERE event_name IN ('refund', 'chargeback', 'chargedback') AND created_at BETWEEN ? AND ?${pp} GROUP BY event_name`,
        [...base, ...extra]),
      d1Query(
        `SELECT channel, COUNT(DISTINCT person) AS pessoas, COALESCE(SUM(v), 0) AS valor FROM (
           SELECT channel, person, MAX(recovered_value) AS v FROM upfiy_funnel_sends
           WHERE recovered_at IS NOT NULL AND recovered_at BETWEEN ? AND ?${produto ? ' AND product = ?' : ''} GROUP BY channel, person) GROUP BY channel`,
        [...base, ...extra]),
      d1Query(
        `SELECT channel, SUM(status = 'enviado') AS enviados, COUNT(DISTINCT CASE WHEN opened_at IS NOT NULL THEN person END) AS abriram
         FROM upfiy_funnel_sends WHERE sent_at BETWEEN ? AND ?${produto ? ' AND product = ?' : ''} GROUP BY channel`,
        [...base, ...extra]),
      // Compra confirmada pelo link da mensagem: o vigia marca o link com utm_term = rec_<canal>_<tipo>.
      d1Query(
        `SELECT CASE WHEN substr(utm_term, 1, 10) = 'rec_email_' THEN 'email' ELSE 'whatsapp' END AS channel, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v
         FROM purchases WHERE event_name = 'purchase' AND substr(utm_term, 1, 4) = 'rec_' AND created_at BETWEEN ? AND ?${pp} GROUP BY 1`,
        [...base, ...extra]),
    ]);
    const canal = (c: string) => {
      const r = rec.find((x) => String(x.channel) === c), e = envios.find((x) => String(x.channel) === c);
      const p = pelo.find((x) => String(x.channel) === c);
      return { pelolink: { n: Number(p?.n) || 0, valor: Number(p?.v) || 0 }, enviados: Number(e?.enviados) || 0, abriram: Number(e?.abriram) || 0, pessoas: Number(r?.pessoas) || 0, valor: Number(r?.valor) || 0 };
    };
    const get = (ev: string[]) => devol.filter((d) => ev.includes(String(d.ev))).reduce((a, d) => ({ n: a.n + Number(d.n), v: a.v + Number(d.v) }), { n: 0, v: 0 });
    return NextResponse.json({
      periodo: { startDate: per.startDate, endDate: per.endDate },
      pendentes: pend,
      reembolsadas: get(['refund']),
      chargeback: get(['chargeback', 'chargedback']),
      recuperadas: { email: canal('email'), whatsapp: canal('whatsapp') },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
