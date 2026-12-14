import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, lerProduto } from '@/lib/produtos';

// LTV por oferta — quanto um comprador desta oferta gasta com você em 30/60/90 dias, contando TUDO
// que ele comprou depois (bump, upsell, outro produto), já descontando reembolso/chargeback.
//
// Comprador = e-mail (hash quando tem). Coorte = quem fez a PRIMEIRA compra desta oferta no período.
// "LTV 30d" só olha compradores que já têm 30 dias de vida (senão o número cai só por ser recente).
// Muda quanto você pode pagar por venda: CPA máximo = LTV × margem que você aceita.

const BUYER = "COALESCE(NULLIF(email_hash, ''), NULLIF(customer_email, ''))";

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = await acharProduto(lerProduto(sp) || sp.get('product'));
  if (!produto) return NextResponse.json({ error: 'Produto não encontrado.' }, { status: 404 });
  const dias = Math.min(365, Math.max(30, Number(sp.get('days')) || 90));

  try {
    // 1) Coorte: primeira compra (front) desta oferta por comprador, nos últimos N dias.
    const coorte = await d1Query(
      `SELECT ${BUYER} AS buyer, MIN(created_at) AS primeira
       FROM purchases WHERE event_name = 'purchase' AND product_name = ? AND COALESCE(purchase_type, 'front') = 'front'
         AND ${BUYER} IS NOT NULL AND created_at >= datetime('now', ?)
       GROUP BY buyer`, [produto.name, `-${dias} days`]);
    if (!coorte.length) return NextResponse.json({ produto: produto.label, dias, compradores: 0, vazio: true });

    // 2) Tudo que esses compradores gastaram (qualquer produto) e devolveram, com o tempo desde a primeira compra.
    const buyers = coorte.map((c) => String(c.buyer));
    const primeira = new Map(coorte.map((c) => [String(c.buyer), String(c.primeira)]));
    const lotes: any[] = [];
    for (let i = 0; i < buyers.length; i += 80) { // D1: até ~100 parâmetros por consulta
      const parte = buyers.slice(i, i + 80);
      lotes.push(...await d1Query(
        `SELECT ${BUYER} AS buyer, event_name, product_name, COALESCE(purchase_type, 'front') AS tipo, created_at, __BRL__ AS v, COALESCE(order_id, transaction_id) AS pedido
         FROM purchases WHERE event_name IN ('purchase', 'refund', 'chargeback') AND ${BUYER} IN (${parte.map(() => '?').join(',')})`, parte));
    }

    const agora = Date.now();
    const dia = 86400_000;
    type Acc = { r30: number; r60: number; r90: number; total: number; refund: number; pedidos: Set<string>; extras: number; outros: number; vivo30: boolean; vivo60: boolean; vivo90: boolean };
    const porBuyer = new Map<string, Acc>();
    for (const b of buyers) {
      const t0 = new Date(String(primeira.get(b)).replace(' ', 'T') + 'Z').getTime();
      const idade = (agora - t0) / dia;
      porBuyer.set(b, { r30: 0, r60: 0, r90: 0, total: 0, refund: 0, pedidos: new Set(), extras: 0, outros: 0, vivo30: idade >= 30, vivo60: idade >= 60, vivo90: idade >= 90 });
    }
    for (const l of lotes) {
      const b = String(l.buyer); const a = porBuyer.get(b); if (!a) continue;
      const t0 = new Date(String(primeira.get(b)).replace(' ', 'T') + 'Z').getTime();
      const t = new Date(String(l.created_at).replace(' ', 'T') + 'Z').getTime();
      const dd = (t - t0) / dia;
      if (dd < -0.01) continue; // compra ANTES da primeira desta oferta: não é efeito dela
      const v = Number(l.v) || 0;
      if (l.event_name === 'purchase') {
        a.total += v; if (dd <= 30) a.r30 += v; if (dd <= 60) a.r60 += v; if (dd <= 90) a.r90 += v;
        if (l.pedido) a.pedidos.add(String(l.pedido));
        if (l.tipo !== 'front') a.extras += v;
        else if (String(l.product_name) !== produto.name) a.outros += v;
      } else {
        a.refund += v; if (dd <= 30) a.r30 -= v; if (dd <= 60) a.r60 -= v; if (dd <= 90) a.r90 -= v; a.total -= v;
      }
    }

    const n = buyers.length;
    const media = (f: (a: Acc) => number, vivo: (a: Acc) => boolean) => {
      const vivos = [...porBuyer.values()].filter(vivo);
      return { valor: vivos.length ? vivos.reduce((s, a) => s + f(a), 0) / vivos.length : null, base: vivos.length };
    };
    const ltv30 = media((a) => a.r30, (a) => a.vivo30);
    const ltv60 = media((a) => a.r60, (a) => a.vivo60);
    const ltv90 = media((a) => a.r90, (a) => a.vivo90);
    const todos = [...porBuyer.values()];
    const ticketPrimeira = todos.length ? todos.reduce((s, a) => s + Math.min(a.total, a.r30 > 0 ? a.r30 : a.total), 0) / todos.length : 0;
    const recompra = todos.filter((a) => a.pedidos.size > 1).length;
    const comExtras = todos.filter((a) => a.extras > 0).length;
    const comOutros = todos.filter((a) => a.outros > 0).length;
    const refundTotal = todos.reduce((s, a) => s + a.refund, 0);
    const brutoTotal = todos.reduce((s, a) => s + a.total + a.refund, 0);

    // 3) Referência: ticket médio da primeira compra (front) desta oferta, direto do banco.
    const tk = await d1Query(
      `SELECT AVG(__BRL__) AS t FROM purchases WHERE event_name = 'purchase' AND product_name = ? AND COALESCE(purchase_type, 'front') = 'front' AND created_at >= datetime('now', ?)`,
      [produto.name, `-${dias} days`]);
    const ticket = Number(tk[0]?.t) || ticketPrimeira;

    return NextResponse.json({
      produto: produto.label, dias, compradores: n,
      ticket_primeira_compra: ticket,
      ltv: { d30: ltv30, d60: ltv60, d90: ltv90 },
      multiplicador_90: ltv90.valor && ticket ? ltv90.valor / ticket : null,
      recompra_pct: n ? (recompra / n) * 100 : 0,
      com_bump_upsell_pct: n ? (comExtras / n) * 100 : 0,
      comprou_outro_produto_pct: n ? (comOutros / n) * 100 : 0,
      reembolso_pct: brutoTotal > 0 ? (refundTotal / brutoTotal) * 100 : 0,
      cpa_maximo: { margem_30: ltv90.valor ? ltv90.valor * 0.7 : null, margem_50: ltv90.valor ? ltv90.valor * 0.5 : null },
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
