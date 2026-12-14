import { d1Query } from '@/lib/d1';
import { metricasTikTok } from '@/lib/tiktok-leitura';
import type { VendaUnica } from '@/lib/vendas-unificadas';

// Filtros do cartão "Resumo" (iguais aos da UTMify): Conta de Anúncio, Fonte de Tráfego, Plataforma (de pagamento) e Tipo de venda.
// Sem nenhum filtro, nada muda nas contas do Resumo. Com filtro:
//   • vendas: só as que passam (conta/fonte/plataforma olham a venda inteira pelo item principal; tipo olha cada item);
//   • gasto: Conta = só o gasto daquela conta; Fonte Google = só Google, TikTok = só TikTok, Meta e "Sem campanha" = zero
//     (o TrueTrack não lê gasto da Meta); Plataforma e Tipo de venda não dividem o gasto (o anúncio não sabe a plataforma).
// Fonte de uma venda (mesma regra no SQL e no JS):
//   tiktok = campanha de conta TikTok ou utm_source com "tiktok"; meta = utm_source do Facebook/Instagram/Meta (e campanha que não
//   é do Google); sem = sem utm_campaign; google = o resto (campanha do Google, conectada ou não).
export type Fonte = 'google' | 'tiktok' | 'meta' | 'sem';
export type FiltrosResumo = { conta: string | null; fonte: Fonte | null; plataforma: string | null; tipo: string | null };
export const FONTES: Fonte[] = ['google', 'tiktok', 'meta', 'sem'];
export const TIPOS = ['front', 'bump', 'upsell', 'downsell'] as const;

const limpo = (v: string | null) => { const t = (v ?? '').trim(); return t && t !== 'todas' && t !== 'qualquer' ? t : null; };
export function lerFiltros(sp: URLSearchParams): FiltrosResumo {
  const fonte = limpo(sp.get('fonte'));
  return {
    conta: limpo(sp.get('conta')),
    fonte: fonte && (FONTES as string[]).includes(fonte) ? (fonte as Fonte) : null,
    plataforma: limpo(sp.get('plataforma_venda'))?.toLowerCase() ?? null,
    tipo: limpo(sp.get('tipo')),
  };
}
export const temFiltro = (f: FiltrosResumo) => !!(f.conta || f.fonte || f.plataforma || f.tipo);
export const chaveFiltros = (f: FiltrosResumo) => `${f.conta ?? ''}|${f.fonte ?? ''}|${f.plataforma ?? ''}|${f.tipo ?? ''}`;

const SRC = "lower(COALESCE(utm_source, ''))";
const CAMP_GOOGLE = "SELECT campaign_id FROM upfiy_campaign_meta";
const CAMP_TIKTOK = "SELECT campaign_id FROM upfiy_tiktok_entities WHERE level = 'campaign'";
const SQL_TIKTOK = `(COALESCE(utm_campaign, '') IN (${CAMP_TIKTOK}) OR ${SRC} LIKE '%tiktok%')`;
const SQL_META = `(NOT ${SQL_TIKTOK} AND COALESCE(utm_campaign, '') NOT IN (${CAMP_GOOGLE}) AND (${SRC} LIKE '%facebook%' OR ${SRC} LIKE 'fb%' OR ${SRC} LIKE '%instagram%' OR ${SRC} = 'ig' OR ${SRC} LIKE '%meta%'))`;
const SQL_SEM = `(COALESCE(utm_campaign, '') = '' AND NOT ${SQL_TIKTOK} AND NOT ${SQL_META})`;
const SQL_GOOGLE = `(NOT ${SQL_TIKTOK} AND NOT ${SQL_META} AND NOT ${SQL_SEM})`;
const SQL_FONTE: Record<Fonte, string> = { google: SQL_GOOGLE, tiktok: SQL_TIKTOK, meta: SQL_META, sem: SQL_SEM };

/** Pedaço de WHERE (começa com " AND") para linhas de `purchases`. `comTipo` = false quando o tipo é tratado item a item. */
export function sqlFiltros(f: FiltrosResumo, comTipo = true): { sql: string; params: string[] } {
  let sql = '';
  const params: string[] = [];
  if (f.conta) { sql += ` AND utm_campaign IN (SELECT campaign_id FROM upfiy_campaign_meta WHERE customer_id = ? UNION SELECT campaign_id FROM upfiy_tiktok_entities WHERE level = 'campaign' AND advertiser_id = ?)`; params.push(f.conta, f.conta); }
  if (f.fonte) sql += ` AND ${SQL_FONTE[f.fonte]}`;
  if (f.plataforma) { sql += " AND lower(COALESCE(platform, '')) = ?"; params.push(f.plataforma); }
  if (comTipo && f.tipo) { sql += " AND COALESCE(purchase_type, 'front') = ?"; params.push(f.tipo); }
  return { sql, params };
}

const fmt = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');
/**
 * Aplica os filtros às vendas únicas: a venda fica se o item principal passa em conta/fonte/plataforma (bump e upsell herdam a campanha
 * dele); com Tipo de venda, só os itens daquele tipo ficam e receita/líquido/quantidade passam a ser só deles.
 */
export async function filtrarVendas(vendas: VendaUnica[], f: FiltrosResumo, desdeUtc: string, ateUtc: string): Promise<VendaUnica[]> {
  if (!temFiltro(f) || vendas.length === 0) return vendas;
  let ok: Set<number> | null = null;
  const { sql, params } = sqlFiltros(f, false);
  if (sql) {
    const desde = Date.parse(desdeUtc.replace(' ', 'T') + 'Z') - 2 * 86_400_000; // folga para o principal de um extra que veio depois
    const rows = await d1Query(`SELECT id FROM purchases WHERE event_name = 'purchase' AND created_at BETWEEN ? AND ?${sql}`, [fmt(desde), ateUtc, ...params]);
    ok = new Set(rows.map((r) => Number(r.id)));
  }
  const out: VendaUnica[] = [];
  for (const v of vendas) {
    if (ok && !ok.has(v.id)) continue;
    if (!f.tipo) { out.push(v); continue; }
    const itens = v.itens.filter((i) => i.tipo === f.tipo);
    if (!itens.length) continue;
    const todos = itens.length === v.itens.length;
    out.push({ ...v, itens, receita: todos ? v.receita : itens.reduce((a, i) => a + i.valor, 0), liquido: todos ? v.liquido : itens.reduce((a, i) => a + i.liquido, 0), qtdItens: todos ? v.qtdItens : itens.length });
  }
  return out;
}

/** Contas do Google que entram no gasto com o filtro (null = todas, sem mexer). */
export function filtrarContasGoogle<T extends { customerId: string }>(contas: T[], f: FiltrosResumo, contasTikTok: Set<string>): T[] {
  if (f.fonte && f.fonte !== 'google') return [];
  if (f.conta) return contasTikTok.has(f.conta) ? [] : contas.filter((c) => c.customerId === f.conta);
  return contas;
}
/** O gasto do TikTok entra com este filtro? (Conta do Google ou Fonte que não é TikTok tiram.) */
export const tiktokEntra = (f: FiltrosResumo, contasTikTok: Set<string>) => (!f.fonte || f.fonte === 'tiktok') && (!f.conta || contasTikTok.has(f.conta));

export async function idsContasTikTok(): Promise<Set<string>> {
  const rows = await d1Query('SELECT id FROM upfiy_tiktok_accounts').catch(() => [] as Record<string, unknown>[]);
  return new Set(rows.map((r) => String(r.id)));
}

/** Gasto do TikTok por dia (reais), só da conta pedida (ou de todas). Mesma leitura do gastoTikTokPorDia. */
export async function gastoTikTokFiltrado(produto: string | null, inicio: string, fim: string, conta: string | null): Promise<Record<string, number>> {
  const m = await metricasTikTok(produto, inicio, fim, 'campanha');
  const out: Record<string, number> = {};
  for (const l of m.linhas) {
    if (conta && l.accountId !== conta) continue;
    for (const [d, v] of Object.entries(l.porDiaBrl)) out[d] = (out[d] ?? 0) + v;
  }
  return out;
}

/** Opções dos selects do cartão Resumo: contas de anúncio (Google e TikTok) e plataformas de pagamento que já mandaram venda. */
export async function opcoesFiltros() {
  const [google, tiktok, plataformas] = await Promise.all([
    d1Query('SELECT customer_id AS id, label FROM google_ads_accounts ORDER BY label').catch(() => [] as Record<string, unknown>[]),
    d1Query('SELECT id, name FROM upfiy_tiktok_accounts ORDER BY name').catch(() => [] as Record<string, unknown>[]),
    // Leve: só os últimos 90 dias de compras, agrupado pela coluna platform.
    d1Query("SELECT lower(platform) AS p FROM purchases WHERE event_name = 'purchase' AND created_at > datetime('now', '-90 days') AND COALESCE(platform, '') <> '' GROUP BY lower(platform) ORDER BY COUNT(*) DESC").catch(() => [] as Record<string, unknown>[]),
  ]);
  return {
    contas: [
      ...google.map((r) => ({ id: String(r.id), nome: String(r.label || r.id), fonte: 'google' as const })),
      ...tiktok.map((r) => ({ id: String(r.id), nome: String(r.name || r.id), fonte: 'tiktok' as const })),
    ],
    plataformas: plataformas.map((r) => String(r.p)),
  };
}
