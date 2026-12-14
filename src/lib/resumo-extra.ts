import { d1Query } from '@/lib/d1';
import { lerPeriodo } from '@/lib/periodo';
import { taxasDasPlataformas, sqlFracaoDaTaxa, impostoSobreVendaPct } from '@/lib/taxas-plataforma';
import { CONTAS_HISTORICO_SQL, criarResolvedorDeProduto } from '@/lib/google-ads-d1';
import { lerFiltros, sqlFiltros } from '@/lib/filtros-resumo';

// Blocos do Resumo que a UTMify tem e o TrueTrack não tinha (raio-X do PD15 em 09/11/2026, referencia-utmify-layout.md §8):
// vendas por pagamento/produto/fonte/posicionamento/país, taxa de aprovação, vendas por hora e dia da semana, lucro por hora
// e os cartões de reembolso, chargeback, ARPU, imposto, custo e despesas. Uma rota só, para o período e (opcional) o produto.
// Horas e dias em Brasília (UTC−3). Valores em reais (__BRL__). Venda = linha 'purchase' (bump/upsell contam como item).

export type Fatia = { chave: string; n: number; v: number };
export const METODOS = ['pix', 'cartao', 'boleto', 'outros'] as const;
export type Metodo = (typeof METODOS)[number];

/** Forma de pagamento como a UTMify agrupa: Pix, Cartão, Boleto, Outros (Google Pay, carteiras, sem informação). */
export function metodoDe(raw: unknown): Metodo {
  const m = String(raw ?? '').toLowerCase();
  if (m.includes('pix')) return 'pix';
  if (m.includes('boleto') || m.includes('billet') || m.includes('ticket')) return 'boleto';
  // stripe_link = cartão pago pelo link do Stripe (PerfectPay internacional). PayPal, Google Pay e Apple Pay ficam em "Outros".
  if (m.includes('credit') || m.includes('card') || m.includes('cartao') || m.includes('cartão') || m === 'stripe_link' || ['master', 'visa', 'elo', 'amex', 'hipercard'].includes(m)) return 'cartao';
  return 'outros';
}

/** Posicionamento = parte do utm_term antes de "::" (padrão {placement}::{keyword}); TikTok manda "TikTok". */
export function posicionamentoDe(term: unknown): string | null {
  const t = String(term ?? '').split('::')[0].trim();
  return t && t !== 'null' ? t : null;
}

/** Soma por chave e ordena pelo valor (maior primeiro). Chave vazia vira "(sem informação)". */
export function agrupar(linhas: { chave: string | null; v: number }[]): Fatia[] {
  const m = new Map<string, Fatia>();
  for (const l of linhas) {
    const k = l.chave || '(sem informação)';
    const f = m.get(k) || { chave: k, n: 0, v: 0 };
    f.n += 1; f.v += l.v; m.set(k, f);
  }
  return [...m.values()].sort((a, b) => b.v - a.v || b.n - a.n);
}

/** País, estado e cidade de uma venda: usa a visita (geo_*) quando tem país; senão o comprador (customer_*). Não mistura as duas
 *  fontes num mesmo local, a não ser para completar estado/cidade quando o país do comprador é o mesmo da visita. */
export type LinhaGeo = Record<string, unknown>;
const txt = (x: unknown) => { const t = String(x ?? '').trim(); return t && t !== 'null' ? t : null; };
export function localDe(e: LinhaGeo): { pais: string | null; estado: string | null; cidade: string | null } {
  const gp = txt(e.geo_country)?.toUpperCase() ?? null;
  const cp = txt(e.customer_country)?.toUpperCase() ?? null;
  if (gp) {
    const mesmo = cp === gp;
    return { pais: gp, estado: txt(e.geo_region) ?? (mesmo ? txt(e.customer_state) : null), cidade: txt(e.geo_city) ?? (mesmo ? txt(e.customer_city) : null) };
  }
  return { pais: cp, estado: cp ? txt(e.customer_state) : null, cidade: cp ? txt(e.customer_city) : null };
}

export type FatiaGeo = Fatia & { pais: string; estado?: string };
/** Vendas por estado e por cidade, cada uma presa ao seu país (a mesma "Cidade X" em dois países não se mistura). */
export function agruparGeo(linhas: { pais: string | null; estado: string | null; cidade: string | null; v: number }[]) {
  const est = new Map<string, FatiaGeo>(), cid = new Map<string, FatiaGeo>();
  for (const l of linhas) {
    if (!l.pais) continue;
    const ke = `${l.pais}|${l.estado ?? ''}`;
    const fe = est.get(ke) || { pais: l.pais, chave: l.estado || '(sem estado)', n: 0, v: 0 };
    fe.n += 1; fe.v += l.v; est.set(ke, fe);
    const kc = `${l.pais}|${l.estado ?? ''}|${l.cidade ?? ''}`;
    const fc = cid.get(kc) || { pais: l.pais, estado: l.estado || undefined, chave: l.cidade || '(sem cidade)', n: 0, v: 0 };
    fc.n += 1; fc.v += l.v; cid.set(kc, fc);
  }
  const ord = (a: Fatia, b: Fatia) => b.n - a.n || b.v - a.v;
  return { porEstado: [...est.values()].sort(ord), porCidade: [...cid.values()].sort(ord) };
}

const horaBrt = (utc: string) => (new Date(utc.replace(' ', 'T') + 'Z').getUTCHours() + 21) % 24;
const diaSemanaBrt = (utc: string) => new Date(Date.parse(utc.replace(' ', 'T') + 'Z') - 3 * 3600_000).getUTCDay();

export async function resumoExtra(sp: URLSearchParams) {
  const produto = sp.get('product_id') || null;
  const { startDate, endDate, desdeUtc, ateUtc, days } = lerPeriodo(sp, 1);
  // Filtros do cartão Resumo (conta, fonte, plataforma, tipo de venda): sem nenhum, a consulta é a mesma de antes.
  const filtros = lerFiltros(sp);
  const ff = sqlFiltros(filtros);
  const fp = (produto ? ' AND product_name = ?' : '') + ff.sql;
  const pp = [...(produto ? [produto] : []), ...ff.params];
  // Gasto por hora (só Google): Conta filtra a conta; Fonte que não é Google zera.
  const gastoFora = !!filtros.fonte && filtros.fonte !== 'google';
  const gc = filtros.conta ? ' AND customer_id = ?' : '';
  const fracaoTaxa = sqlFracaoDaTaxa(await taxasDasPlataformas());
  const impostoPct = await impostoSobreVendaPct();

  const [eventos, gastoHora, despesas, resolvedor] = await Promise.all([
    d1Query(
      // A PerfectPay manda payment_method_enum_key = "none" (o Worker grava isso); a forma real vem em payment_type_enum_key.
      `SELECT event_name, created_at,
              COALESCE(NULLIF(lower(payment_method), 'none'), json_extract(raw_payload, '$.payment_type_enum_key'), payment_method) AS payment_method, product_name, utm_source, utm_term, utm_campaign, customer_email,
              geo_country, geo_region, geo_city, customer_country, customer_state, customer_city, __BRL__ AS v, __BRL__ * ${fracaoTaxa} AS taxa
       FROM purchases WHERE event_name IN ('purchase', 'payment_refused', 'pix_generated', 'refund', 'chargeback', 'chargedback', 'canceled')
         AND created_at BETWEEN ? AND ?${fp}`,
      [desdeUtc, ateUtc, ...pp]
    ),
    d1Query(
      `SELECT customer_id, campaign_id, date, hour, cost FROM upfiy_campaign_hourly
       WHERE date BETWEEN ? AND ? AND customer_id IN (${CONTAS_HISTORICO_SQL})${gc}`,
      [startDate, endDate, ...(filtros.conta ? [filtros.conta] : [])]
    ).then((r) => (gastoFora ? [] : r)).catch(() => [] as any[]),
    produto ? Promise.resolve([] as any[]) : d1Query("SELECT type, category, value, date FROM upfiy_expenses WHERE type = 'recorrente' OR date BETWEEN ? AND ?", [startDate, endDate]).catch(() => [] as any[]),
    produto ? criarResolvedorDeProduto() : Promise.resolve(null),
  ]);

  const compras = eventos.filter((e) => e.event_name === 'purchase');
  const locais = compras.map((e) => ({ ...localDe(e), v: Number(e.v) || 0 }));
  const v = (e: Record<string, unknown>) => Number(e.v) || 0;
  const bruto = compras.reduce((a, e) => a + v(e), 0);

  // Taxa de aprovação por forma de pagamento: aprovadas ÷ (aprovadas + recusadas). Pix: pagas ÷ Pix gerados.
  const aprovacao = METODOS.filter((m) => m !== 'outros').map((m) => {
    const ok = compras.filter((e) => metodoDe(e.payment_method) === m).length;
    const negadas = eventos.filter((e) => (m === 'pix' ? e.event_name === 'pix_generated' && metodoDe(e.payment_method) === 'pix' : e.event_name === 'payment_refused' && metodoDe(e.payment_method) === m)).length;
    const base = m === 'pix' ? Math.max(negadas, ok) : ok + negadas;
    return { metodo: m, aprovadas: ok, tentativas: base, taxa: base > 0 ? (ok / base) * 100 : null };
  });

  const porHora = Array.from({ length: 24 }, (_, h) => ({ hora: h, n: 0, v: 0, gasto: 0 }));
  const porDiaSemana = Array.from({ length: 7 }, (_, d) => ({ dia: d, n: 0, v: 0 }));
  for (const e of compras) {
    const h = porHora[horaBrt(String(e.created_at))]; h.n += 1; h.v += v(e);
    const d = porDiaSemana[diaSemanaBrt(String(e.created_at))]; d.n += 1; d.v += v(e);
  }
  // shortcut: a hora do upfiy_campaign_hourly é a do fuso da conta do Google (as contas do dono são de Brasília); conta em outro fuso desloca as horas.
  for (const g of gastoHora) {
    if (produto && resolvedor!.produtoDe(String(g.customer_id), String(g.campaign_id)) !== produto) continue;
    const h = porHora[Number(g.hour)];
    if (h) h.gasto += Number(g.cost) || 0;
  }
  let acFat = 0, acGasto = 0;
  const lucroPorHora = porHora.map((h) => { acFat += h.v; acGasto += h.gasto; return { hora: h.hora, faturamento: acFat, gasto: acGasto, lucro: acFat - acGasto }; });

  const soma = (nomes: string[]) => eventos.filter((e) => nomes.includes(String(e.event_name))).reduce((a, e) => a + v(e), 0);
  const conta = (nomes: string[]) => eventos.filter((e) => nomes.includes(String(e.event_name))).length;
  const reembolsadas = soma(['refund']), chargeback = soma(['chargeback', 'chargedback']), canceladas = soma(['canceled']);
  const clientes = new Set(compras.map((e) => String(e.customer_email || '').toLowerCase()).filter(Boolean)).size;
  let despesasV = 0;
  for (const e of despesas) {
    if (/^an[uú]ncio/i.test(String(e.category || ''))) continue; // "Anúncios" entra como gasto, não como despesa
    despesasV += e.type === 'recorrente' ? ((Number(e.value) || 0) * days) / 30 : Number(e.value) || 0;
  }

  return {
    pagamento: METODOS.map((m) => { const f = compras.filter((e) => metodoDe(e.payment_method) === m); return { chave: m, n: f.length, v: f.reduce((a, e) => a + v(e), 0) }; }),
    porProduto: agrupar(compras.map((e) => ({ chave: e.product_name ? String(e.product_name) : null, v: v(e) }))),
    porFonte: agrupar(compras.map((e) => ({ chave: e.utm_source ? String(e.utm_source) : null, v: v(e) }))),
    porPosicionamento: agrupar(compras.map((e) => ({ chave: posicionamentoDe(e.utm_term), v: v(e) }))),
    porPais: agrupar(locais.map((l) => ({ chave: l.pais, v: l.v }))),
    ...agruparGeo(locais),
    aprovacao, porHora, porDiaSemana, lucroPorHora,
    cartoes: {
      bruto, vendas: compras.length,
      reembolsadas, chargeback, devolvidas: canceladas,
      reembolsoPct: compras.length ? (conta(['refund']) / compras.length) * 100 : 0,
      chargebackPct: compras.length ? (conta(['chargeback', 'chargedback']) / compras.length) * 100 : 0,
      arpu: clientes ? bruto / clientes : 0,
      imposto: (bruto * impostoPct) / 100,
      taxas: compras.reduce((a, e) => a + (Number(e.taxa) || 0), 0),
      despesas: produto ? null : despesasV,
    },
  };
}
