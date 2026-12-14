import { d1Query } from './d1';

// Vendas e "vendido junto" de um produto — tirado de /api/products/painel para o TikTok usar a MESMA regra.
//   venda         = compra aprovada do PRÓPRIO produto (front)
//   vendido junto = order bump / upsell / downsell do MESMO pedido (mesmo order_id; sem order_id,
//                   mesmo e-mail dentro da janela abaixo)

// Bump/upsell sem order_id casam pelo e-mail dentro desta janela. Upsell de 1-click e
// downsell por e-mail chegam horas depois do front — 30 min perdia venda (reunião 23/09).
export const JANELA_JUNTO_MS = 6 * 3600_000;
export const ms = (sqliteUtc: string) => new Date(String(sqliteUtc).replace(' ', 'T') + 'Z').getTime();

export type Compra = {
  id: number; order_id: string | null; email: string | null; created_at: string; valor: number; pn: string; tipo: string;
  utm_campaign: string | null; utm_source: string | null; utm_content: string | null;
};

// UTM no formato da Utmify/TikTok ("<nome>|<id>"): fica só o id, que é o que as campanhas usam para casar.
const idDaUtm = (u: unknown) => { const s = String(u); return s.includes('|') ? s.slice(s.lastIndexOf('|') + 1).trim() : s; };

export async function compras(desde: string, ate: string): Promise<Compra[]> {
  const rows = await d1Query(
    `SELECT id, order_id, customer_email AS email, created_at, __BRL__ AS valor, product_name AS pn,
            COALESCE(purchase_type, 'front') AS tipo, utm_campaign, utm_source, utm_content
     FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?`,
    [desde, ate]
  );
  return rows.map((r) => ({
    id: Number(r.id), order_id: r.order_id ? String(r.order_id) : null, email: r.email ? String(r.email).toLowerCase() : null,
    created_at: String(r.created_at), valor: Number(r.valor) || 0, pn: String(r.pn || ''), tipo: String(r.tipo), utm_campaign: r.utm_campaign ? idDaUtm(r.utm_campaign) : null,
    utm_source: r.utm_source ? String(r.utm_source) : null,
    // alguns checkouts devolvem "<id do anúncio>::<clique>::" — fica só o id
    utm_content: r.utm_content ? idDaUtm(String(r.utm_content).split('::')[0]) : null,
  }));
}

/** Separa as vendas do produto e o que foi vendido junto no mesmo pedido. */
export function montarFunil(todas: Compra[], produto: string) {
  const fronts = todas.filter((c) => c.pn === produto && c.tipo === 'front');
  const porPedido = new Map<string, Compra>();
  const porEmail = new Map<string, Compra[]>();
  for (const f of fronts) {
    if (f.order_id) porPedido.set(f.order_id, f);
    if (f.email) porEmail.set(f.email, [...(porEmail.get(f.email) || []), f]);
  }
  const junto: (Compra & { pai: number })[] = [];
  for (const c of todas) {
    if (c.tipo === 'front') continue;
    let pai = c.order_id ? porPedido.get(c.order_id) : undefined;
    if (!pai && c.email) pai = (porEmail.get(c.email) || []).find((f) => Math.abs(ms(f.created_at) - ms(c.created_at)) <= JANELA_JUNTO_MS);
    if (pai) junto.push({ ...c, pai: pai.id });
  }
  // produto que é ele mesmo bump/upsell: as "vendas" são as linhas dele, de qualquer tipo
  const proprias = fronts.length ? fronts : todas.filter((c) => c.pn === produto);
  return { vendas: proprias, junto: fronts.length ? junto : [] };
}

/** Vendas reais por chave (utm_campaign ou utm_content): nº de vendas e receita com o vendido junto. */
export function vendasPor(vendas: Compra[], junto: (Compra & { pai: number })[], chave: (c: Compra) => string | null) {
  const out = new Map<string, { n: number; v: number }>();
  const porId = new Map(vendas.map((v) => [v.id, v]));
  for (const v of vendas) {
    const k = chave(v);
    if (!k) continue;
    const cur = out.get(k) || { n: 0, v: 0 };
    cur.n += 1; cur.v += v.valor; out.set(k, cur);
  }
  for (const j of junto) {
    const pai = porId.get(j.pai);
    const k = pai ? chave(pai) : null;
    if (k && out.has(k)) out.get(k)!.v += j.valor;
  }
  return out;
}
