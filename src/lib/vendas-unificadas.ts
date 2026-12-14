import { d1Query } from '@/lib/d1';
import { taxasDasPlataformas, sqlFracaoDaTaxa } from '@/lib/taxas-plataforma';

// VENDA ÚNICA — o cliente que compra o produto principal (front) + order bump + upsell + downsell fez UMA venda só.
//
//   venda   = 1 grupo: o front e tudo que o mesmo cliente comprou junto dele.
//   receita = soma de todos os itens do grupo (já em reais).
//   produto = o do front; campanha/UTM = as do front (bump/upsell herdam).
//
// Como o extra acha o seu front: 1º pelo mesmo order_id; senão pelo mesmo cliente (e-mail) com um front
// até 24 h antes (ou 5 min depois, o webhook às vezes chega fora de ordem). Extra sem front nenhum
// (ex.: pedido da Kirvano que veio com o nome do bump) vira uma venda sozinha — senão sumia da contagem.
// Linhas repetidas (mesmo transaction_id + produto) contam uma vez só.
//
// Feito no código, sem coluna nova: purchases tem poucas linhas por mês (~700) e assim vale para qualquer
// período, inclusive o passado, sem mexer no banco nem no Worker.

const JANELA_EXTRA_MS = 24 * 3600_000;
const TOLERANCIA_ANTES_MS = 5 * 60_000;

export type ItemVenda = { id: number; produto: string | null; tipo: string; valor: number; liquido: number };
export type VendaUnica = {
  id: number;                 // id do front (ou do extra que virou venda sozinha)
  at: string;                 // created_at UTC do front
  dia: string;                // dia em Brasília (yyyy-MM-dd)
  produto: string | null;
  campanha: string | null;
  utmSource: string | null;
  receita: number;            // bruto (valor pago) em reais
  qtdItens: number;           // itens aprovados como a UTMify conta: cada produto do pedido (a Kirvano manda bump/upsell no mesmo aviso)
  liquido: number;            // comissão do aviso em reais (o "faturamento" da UTMify): receita − taxa da plataforma
  itens: ItemVenda[];
  sozinha: boolean;           // não achou front: o próprio extra virou a venda
  inferido?: boolean;         // o produto (funil) veio da campanha, não do que a plataforma mandou
};

const ms = (utc: string) => Date.parse(utc.replace(' ', 'T') + 'Z');
const fmtUtc = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
export const diaBrt = (utc: string) => new Date(ms(utc) - 3 * 3600_000).toISOString().slice(0, 10);

/** Limites UTC de um intervalo de dias de Brasília (00:00 BRT = 03:00 UTC). */
export function limitesBrt(startDate: string, endDate: string) {
  const fim = new Date(Date.parse(endDate + 'T00:00:00Z') + 24 * 3600_000).toISOString().slice(0, 10);
  return { desdeUtc: `${startDate} 03:00:00`, ateUtc: `${fim} 02:59:59` };
}

type Linha = { id: number; created_at: string; produto: string | null; tipo: string; camp: string | null; src: string | null; order: string | null; buyer: string | null; brl: number; liq: number; qtd: number; t: number };

/** Junta as linhas de compra em vendas únicas. Só devolve as vendas cujo front caiu dentro do período. */
export function agruparVendas(linhas: Linha[], desdeUtc: string, ateUtc: string): VendaUnica[] {
  type G = { head: Linha; extras: Linha[]; sozinha: boolean };
  const grupos: G[] = [];
  const porOrder = new Map<string, G>();
  const porBuyer = new Map<string, G[]>();
  const fronts = linhas.filter((l) => l.tipo === 'front');
  const extras = linhas.filter((l) => l.tipo !== 'front');

  const registrar = (g: G) => {
    grupos.push(g);
    if (g.head.order) porOrder.set(g.head.order, g);
    if (g.head.buyer) { const l = porBuyer.get(g.head.buyer) || []; l.push(g); porBuyer.set(g.head.buyer, l); }
  };
  for (const f of fronts) registrar({ head: f, extras: [], sozinha: false });

  for (const e of extras) {
    let g = e.order ? porOrder.get(e.order) : undefined;
    if (!g && e.buyer) {
      let melhor: G | undefined;
      for (const c of porBuyer.get(e.buyer) || []) {
        const d = e.t - c.head.t;
        if (d < -TOLERANCIA_ANTES_MS || d > JANELA_EXTRA_MS) continue;
        if (!melhor || Math.abs(e.t - c.head.t) < Math.abs(e.t - melhor.head.t)) melhor = c;
      }
      g = melhor;
    }
    if (g) {
      g.extras.push(e);
      if (e.order && !g.head.order) porOrder.set(e.order, g);
    } else {
      // Sem front: vira venda sozinha (e ainda pode juntar extras seguintes do mesmo pedido).
      const novo: G = { head: e, extras: [], sozinha: true };
      registrar(novo);
    }
  }

  // Pedido "sozinho" (a Kirvano mandou o pedido inteiro com o nome do bump e o front não foi gravado): a venda é do funil
  // da campanha dela. O funil da campanha é o produto principal que MAIS vendeu por ela — assim o bump não vira "produto
  // próprio" nem some do dash do funil. Sem campanha conhecida, mantém o produto que veio.
  const donoDaCampanha = new Map<string, string>();
  {
    const cont = new Map<string, Map<string, number>>();
    for (const g of grupos) {
      if (g.sozinha || !g.head.camp || !g.head.produto) continue;
      const m = cont.get(g.head.camp) || new Map<string, number>();
      m.set(g.head.produto, (m.get(g.head.produto) || 0) + 1);
      cont.set(g.head.camp, m);
    }
    for (const [camp, m] of cont) donoDaCampanha.set(camp, [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]);
  }

  const desde = ms(desdeUtc), ate = ms(ateUtc);
  return grupos
    .filter((g) => g.head.t >= desde && g.head.t <= ate)
    .map((g) => {
      const todos = [g.head, ...g.extras];
      const funil = g.sozinha && g.head.camp ? donoDaCampanha.get(g.head.camp) : undefined;
      return {
        id: g.head.id, at: g.head.created_at, dia: diaBrt(g.head.created_at),
        produto: funil || g.head.produto,
        inferido: !!funil && funil !== g.head.produto,
        campanha: g.head.camp || todos.find((x) => x.camp)?.camp || null,
        utmSource: g.head.src || todos.find((x) => x.src)?.src || null,
        receita: todos.reduce((a, x) => a + x.brl, 0),
        liquido: todos.reduce((a, x) => a + x.liq, 0),
        qtdItens: todos.reduce((a, x) => a + x.qtd, 0),
        itens: todos.map((x) => ({ id: x.id, produto: x.produto, tipo: x.tipo, valor: x.brl, liquido: x.liq })),
        sozinha: g.sozinha,
      } as VendaUnica;
    })
    .sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : a.id - b.id));
}

/** Vendas únicas do período [desdeUtc, ateUtc]; `produto` filtra pelo produto do FRONT (o extra vai junto). */
export async function carregarVendas(desdeUtc: string, ateUtc: string, opts: { produto?: string | null } = {}): Promise<VendaUnica[]> {
  const fracao = sqlFracaoDaTaxa(await taxasDasPlataformas());
  // Igual UTMify: venda reembolsada/chargeback sai do aprovado (o aviso de reembolso é outra linha; a de compra continua lá).
  const rows = await d1Query(
    `SELECT id, created_at, product_name, COALESCE(purchase_type, 'front') AS tipo, utm_campaign, utm_source, order_id, transaction_id,
            COALESCE(NULLIF(email_hash, ''), NULLIF(customer_email, '')) AS buyer, __BRL__ AS brl, __BRL__ * (1 - ${fracao}) AS liq,
            CASE WHEN lower(COALESCE(platform, '')) = 'kirvano' THEN MAX(1, COALESCE(json_array_length(raw_payload, '$.products'), 1)) ELSE 1 END AS qtd
     FROM purchases p WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?
       AND NOT EXISTS (SELECT 1 FROM purchases r WHERE r.transaction_id = p.transaction_id AND r.event_name IN ('refund', 'chargeback', 'chargedback'))
     ORDER BY created_at, id`,
    [fmtUtc(ms(desdeUtc) - JANELA_EXTRA_MS), ateUtc]);
  const vistos = new Set<string>();
  const linhas: Linha[] = [];
  for (const r of rows) {
    const chave = r.transaction_id ? `${r.transaction_id}|${r.product_name}` : `id:${r.id}`;
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const created = String(r.created_at);
    linhas.push({
      id: Number(r.id), created_at: created, produto: r.product_name ? String(r.product_name) : null, tipo: String(r.tipo || 'front'),
      camp: r.utm_campaign ? String(r.utm_campaign) : null, src: r.utm_source ? String(r.utm_source) : null,
      order: r.order_id ? String(r.order_id) : null, buyer: r.buyer ? String(r.buyer) : null,
      brl: Number(r.brl) || 0, liq: Number(r.liq ?? r.brl) || 0, qtd: Number(r.qtd) || 1, t: ms(created),
    });
  }
  const vendas = agruparVendas(linhas, desdeUtc, ateUtc);
  return opts.produto ? vendas.filter((v) => v.produto === opts.produto) : vendas;
}

/** Soma por campanha e dia — o formato que a tela de Campanhas já usava. */
export function porCampanhaDia(vendas: VendaUnica[]) {
  const m = new Map<string, { utm_campaign: string; dia: string; n: number; revenue: number }>();
  for (const v of vendas) {
    if (!v.campanha) continue;
    const k = `${v.campanha}|${v.dia}`;
    const cur = m.get(k) || { utm_campaign: v.campanha, dia: v.dia, n: 0, revenue: 0 };
    cur.n += 1; cur.revenue += v.receita;
    m.set(k, cur);
  }
  return [...m.values()];
}

export function porCampanha(vendas: VendaUnica[]) {
  const m = new Map<string, { utm_campaign: string; n: number; revenue: number }>();
  for (const v of vendas) {
    if (!v.campanha) continue;
    const cur = m.get(v.campanha) || { utm_campaign: v.campanha, n: 0, revenue: 0 };
    cur.n += 1; cur.revenue += v.receita;
    m.set(v.campanha, cur);
  }
  return [...m.values()];
}
