import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { lerProduto } from '@/lib/produtos';

// AVISOS DE VENDA DE UM PRODUTO — o que as plataformas de pagamento mandaram (webhook)
// sobre ESTE produto, e só ele. Nada do geral.
//
// Serve para o gestor responder, olhando um produto só:
//   - a venda dele está chegando? de qual plataforma, e quando foi a última?
//   - a plataforma está mandando TODOS os tipos de aviso (pix, recusa, abandono,
//     reembolso, chargeback) ou só a compra aprovada?
//   - o que aconteceu com as últimas pessoas que tentaram comprar?
//
// Sem e-mail, telefone ou documento: só o primeiro nome, como nas outras telas.

const TIPOS = ['purchase', 'pix_generated', 'abandoned_checkout', 'payment_refused', 'refund', 'chargeback', 'canceled'] as const;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const produto = lerProduto(sp);
  if (!produto) return NextResponse.json({ error: 'Informe o produto (product_id).' }, { status: 400 });
  const per = lerPeriodo(sp, 30);
  const tipo = sp.get('tipo') || '';
  const limite = Math.min(100, Math.max(10, Number(sp.get('limit')) || 40));
  const filtroTipo = (TIPOS as readonly string[]).includes(tipo) ? tipo : '';

  try {
    const [contadores, plataformas, feed] = await Promise.all([
      d1Query(
        `SELECT event_name AS ev, COUNT(*) AS n, COALESCE(SUM(__BRL__), 0) AS v FROM purchases
         WHERE product_name = ? AND created_at BETWEEN ? AND ? GROUP BY event_name`,
        [produto, per.desdeUtc, per.ateUtc]
      ),
      d1Query(
        `SELECT LOWER(platform) AS p, COUNT(*) AS n, MAX(created_at) AS ultimo,
                MAX(CASE WHEN event_name = 'purchase' THEN created_at END) AS ultima_venda,
                GROUP_CONCAT(DISTINCT event_name) AS eventos
         FROM purchases WHERE product_name = ? AND created_at BETWEEN ? AND ? GROUP BY LOWER(platform)`,
        [produto, per.desdeUtc, per.ateUtc]
      ),
      d1Query(
        `SELECT p.id, p.created_at, LOWER(p.platform) AS plat, p.event_name AS ev, COALESCE(p.purchase_type, 'front') AS tipo,
                __BRL_P__ AS valor_brl, p.value AS valor, p.currency AS moeda, p.payment_method AS forma,
                COALESCE(NULLIF(p.geo_country, ''), NULLIF(p.customer_country, '')) AS pais,
                p.first_name AS nome, p.transaction_id AS tx, p.utm_campaign AS camp,
                (SELECT m.name FROM upfiy_campaign_meta m WHERE m.campaign_id = p.utm_campaign LIMIT 1) AS campanha
         FROM purchases p WHERE p.product_name = ? AND p.created_at BETWEEN ? AND ?${filtroTipo ? ' AND p.event_name = ?' : ''}
         ORDER BY p.id DESC LIMIT ?`,
        filtroTipo ? [produto, per.desdeUtc, per.ateUtc, filtroTipo, limite] : [produto, per.desdeUtc, per.ateUtc, limite]
      ),
    ]);

    const cont = new Map(contadores.map((c) => [String(c.ev), { n: Number(c.n) || 0, v: Number(c.v) || 0 }]));
    const reembolsoN = (cont.get('refund')?.n || 0) + (cont.get('chargeback')?.n || 0) + (cont.get('chargedback')?.n || 0);
    const reembolsoV = (cont.get('refund')?.v || 0) + (cont.get('chargeback')?.v || 0) + (cont.get('chargedback')?.v || 0);

    return NextResponse.json({
      produto,
      periodo: { startDate: per.startDate, endDate: per.endDate, days: per.days },
      contadores: TIPOS.map((t) => {
        if (t === 'refund') return { tipo: t, n: cont.get('refund')?.n || 0, v: cont.get('refund')?.v || 0 };
        if (t === 'chargeback') {
          return { tipo: t, n: (cont.get('chargeback')?.n || 0) + (cont.get('chargedback')?.n || 0), v: (cont.get('chargeback')?.v || 0) + (cont.get('chargedback')?.v || 0) };
        }
        return { tipo: t, n: cont.get(t)?.n || 0, v: cont.get(t)?.v || 0 };
      }),
      reembolso: { n: reembolsoN, v: reembolsoV },
      plataformas: plataformas.map((p) => {
        const recebidos = String(p.eventos || '').split(',').filter(Boolean).map((e) => (e === 'chargedback' ? 'chargeback' : e));
        return {
          plataforma: String(p.p), eventos: Number(p.n) || 0, ultimo: p.ultimo ? String(p.ultimo) : null,
          ultimaVenda: p.ultima_venda ? String(p.ultima_venda) : null,
          recebidos,
          // Só uma dica: pode faltar porque não aconteceu (produto novo, sem reembolso ainda) OU porque o
          // evento não foi marcado no cadastro do webhook. A tela diz as duas coisas.
          naoVistos: TIPOS.filter((t) => !recebidos.includes(t)),
        };
      }),
      feed: feed.map((f) => ({
        id: Number(f.id), quando: String(f.created_at), plataforma: String(f.plat || ''), evento: String(f.ev), etapa: String(f.tipo),
        valorBrl: Number(f.valor_brl) || 0, valor: Number(f.valor) || 0, moeda: String(f.moeda || 'BRL'),
        forma: f.forma ? String(f.forma) : null, pais: f.pais ? String(f.pais) : null, nome: f.nome ? String(f.nome) : null,
        transacao: f.tx ? String(f.tx) : null, campanha: f.campanha ? String(f.campanha) : (f.camp ? `campanha ${f.camp}` : null),
      })),
      filtro: filtroTipo || null,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
