/**
 * SUBIDOR — leitura (só banco, zero operação do Google, exceto `estruturaDaCampanha`).
 * Um motor para os dois lados: a ferramenta /subir e o conector MCP (/api/mcp).
 */
import { d1Query } from '../d1';
import { cacheOuBusca } from '../cache';
import { carregarVendas, limitesBrt } from '../vendas-unificadas';
import { caida, diaBrt, type ContaControle } from '../contas-controle';
import { montarListaDeContas, TTL_CONTAS_MS } from '../contas-controle-dados';
import { findConnectedAccount } from '../google-ads-d1';
import { lerModeloCompleto } from '../google-ads-copia';

export type Periodo = { gasto: number; vendas: number; faturamento: number; lucro: number; roi: number | null };
export type ResultadoConta = { customerId: string; hoje: Periodo; d7: Periodo; d30: Periodo };
export type StatusSubida = 'rodando' | 'livre' | 'suspensa' | 'sem_login';
export type ContaSubida = {
  customerId: string; numero: string; nome: string; status: StatusSubida; email: string | null; grupo: string | null;
  ofertas: string[]; gestor: string | null; campAtivas: number; temTagNativa: boolean | null;
  dominios: string[]; problemas: string[]; resultado: ResultadoConta;
};

const vazio = (): Periodo => ({ gasto: 0, vendas: 0, faturamento: 0, lucro: 0, roi: null });
const utc = (t: number) => new Date(t).toISOString().slice(0, 19).replace('T', ' ');

/**
 * Gasto, vendas, faturamento líquido, lucro e ROI por conta (hoje, 7 e 30 dias). Venda entra na conta pela campanha (utm_campaign).
 * shortcut: gasto na moeda da conta (o monitor grava sem converter); conta em USD sai com lucro errado. Converter quando houver cotação no banco.
 */
async function montarResultado(): Promise<ResultadoConta[]> {
  const agora = Date.now();
  const hoje = diaBrt(agora), d7 = diaBrt(agora, 6), d30 = diaBrt(agora, 29);
  const { desdeUtc, ateUtc } = limitesBrt(d30, hoje);
  const [gastos, camps, vendas] = await Promise.all([
    d1Query(
      `SELECT customer_id, SUM(CASE WHEN date = ? THEN cost ELSE 0 END) AS hoje,
              SUM(CASE WHEN date >= ? THEN cost ELSE 0 END) AS d7, SUM(cost) AS d30
       FROM upfiy_campaign_daily WHERE date >= ? GROUP BY customer_id`, [hoje, d7, d30]),
    d1Query('SELECT campaign_id, customer_id FROM upfiy_campaign_meta'),
    carregarVendas(desdeUtc, ateUtc),
  ]);
  const contaDaCamp = new Map(camps.map((c) => [String(c.campaign_id), String(c.customer_id)]));
  const res = new Map<string, ResultadoConta>();
  const pega = (cid: string) => res.get(cid) || res.set(cid, { customerId: cid, hoje: vazio(), d7: vazio(), d30: vazio() }).get(cid)!;
  for (const g of gastos) {
    const r = pega(String(g.customer_id));
    r.hoje.gasto = Number(g.hoje) || 0; r.d7.gasto = Number(g.d7) || 0; r.d30.gasto = Number(g.d30) || 0;
  }
  for (const v of vendas) {
    const cid = v.campanha ? contaDaCamp.get(v.campanha) : undefined;
    if (!cid) continue;
    const r = pega(cid);
    const per = [r.d30, ...(v.dia >= d7 ? [r.d7] : []), ...(v.dia === hoje ? [r.hoje] : [])];
    for (const p of per) { p.vendas += 1; p.faturamento += v.liquido; }
  }
  for (const r of res.values()) for (const p of [r.hoje, r.d7, r.d30]) {
    p.lucro = p.faturamento - p.gasto;
    p.roi = p.gasto > 0 ? p.faturamento / p.gasto : null;
  }
  return [...res.values()];
}

export const resultadoPorConta = () => cacheOuBusca('subidor:resultado', 60_000, montarResultado);

/** Até 3 domínios (os mais visitados) de cada conta em 7 dias, pelos eventos do site das campanhas dela. */
async function dominiosPorConta(): Promise<Map<string, string[]>> {
  const ate = Date.now(), desde = ate - 7 * 86400_000;
  const [eventos, camps] = await Promise.all([
    // Faixa de id (mesmo truque de lib/paginas.ts): `events` tem milhões de linhas.
    d1Query(
      `SELECT utm_campaign AS camp, hostname AS host, COUNT(*) AS n FROM events
       WHERE id >= (SELECT id FROM events WHERE created_at >= ? ORDER BY created_at LIMIT 1)
         AND utm_campaign IS NOT NULL AND utm_campaign != '' AND hostname IS NOT NULL AND hostname != ''
       GROUP BY utm_campaign, hostname`, [utc(desde)]).catch(() => []),
    d1Query('SELECT campaign_id, customer_id FROM upfiy_campaign_meta'),
  ]);
  const contaDaCamp = new Map(camps.map((c) => [String(c.campaign_id), String(c.customer_id)]));
  const soma = new Map<string, Map<string, number>>();
  for (const e of eventos) {
    const cid = contaDaCamp.get(String(e.camp));
    if (!cid) continue;
    const hosts = soma.get(cid) || soma.set(cid, new Map()).get(cid)!;
    hosts.set(String(e.host), (hosts.get(String(e.host)) || 0) + (Number(e.n) || 0));
  }
  return new Map([...soma].map(([cid, h]) => [cid, [...h].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([host]) => host)]));
}

function statusDe(c: ContaControle): StatusSubida {
  if (caida(c.situacao)) return 'suspensa';
  if (!c.comLogin || c.desativada) return 'sem_login';
  return c.campAtivas > 0 || c.gasto7 > 0 ? 'rodando' : 'livre';
}

/** Todas as contas para o painel de subida: status, oferta, domínio, tag e resultado. */
export async function contasParaSubida(): Promise<ContaSubida[]> {
  const [lista, resultado, dominios] = await Promise.all([
    cacheOuBusca('contas-controle:subidor', TTL_CONTAS_MS, montarListaDeContas),
    resultadoPorConta(),
    cacheOuBusca('subidor:dominios', 10 * 60_000, dominiosPorConta),
  ]);
  const res = new Map(resultado.map((r) => [r.customerId, r]));
  return lista.contas.map((c) => ({
    customerId: c.customerId, numero: c.numero, nome: c.nome, status: statusDe(c), email: c.email,
    grupo: c.papel.grupoNome || null, ofertas: c.produtos, gestor: c.gestor, campAtivas: c.campAtivas,
    temTagNativa: c.temTagNativa, dominios: dominios.get(c.customerId) || [], problemas: c.problemas.map((p) => p.texto),
    resultado: res.get(c.customerId) || { customerId: c.customerId, hoje: vazio(), d7: vazio(), d30: vazio() },
  }));
}

/** Campanhas de uma conta (do banco): nome, status, lance, orçamento e gasto de hoje/7 dias. */
export async function campanhasDaConta(customerId: string) {
  const hoje = diaBrt(), d7 = diaBrt(Date.now(), 6);
  const linhas = await d1Query(
    `SELECT m.campaign_id, m.name, m.status, m.bidding, m.budget,
            COALESCE(SUM(CASE WHEN d.date = ? THEN d.cost END), 0) AS hoje, COALESCE(SUM(CASE WHEN d.date >= ? THEN d.cost END), 0) AS d7
     FROM upfiy_campaign_meta m LEFT JOIN upfiy_campaign_daily d ON d.campaign_id = m.campaign_id AND d.customer_id = m.customer_id
     WHERE m.customer_id = ? GROUP BY m.campaign_id ORDER BY (m.status = 'ENABLED') DESC, d7 DESC`, [hoje, d7, customerId]);
  return linhas.map((l) => ({
    campaignId: String(l.campaign_id), nome: String(l.name || ''), status: String(l.status || ''), lance: String(l.bidding || ''),
    orcamento: Number(l.budget) || 0, gastoHoje: Number(l.hoje) || 0, gasto7: Number(l.d7) || 0,
  }));
}

/** Estrutura completa de uma campanha, lida AO VIVO no Google (custa algumas operações): grupos, anúncios, vídeos, URL, UTM, empresa. */
export async function estruturaDaCampanha(customerId: string, campaignId: string) {
  const acc = await findConnectedAccount(customerId);
  if (!acc) throw new Error('Conta não conectada no TrueTrack.');
  const m = await lerModeloCompleto(acc, campaignId);
  return {
    nome: m.nome, lance: m.bidding, orcamentoDia: m.orcamentoDia, metaPersonalizada: m.metaPersonalizada?.nome || null,
    grupos: m.grupos.map((g) => ({
      nome: g.nome, status: g.status,
      anuncios: g.anuncios.map((a) => ({
        nome: a.nome, status: a.status, urlFinal: a.finalUrls[0] || null, utm: a.trackingUrlTemplate,
        empresa: a.businessName?.text || null, videos: a.videos.map((v) => v.youtubeId || v.asset),
      })),
    })),
  };
}
