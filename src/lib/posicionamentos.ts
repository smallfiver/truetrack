import { d1Query } from './d1';
import { cacheOuBusca, cacheEsquecer } from './cache';
import { criarResolvedorDeProduto, gaqlForAccount, listLiveAccounts, mutateGoogleAds } from './google-ads-d1';

/**
 * "Onde o anúncio apareceu": canais do YouTube, vídeos, apps e sites em que cada campanha gastou.
 *
 * O que a API do Google Ads (v25) entrega para Demand Gen, conferido em conta real (PF200, 10/10/2026):
 *   - group_placement_view  -> o CANAL do YouTube / o site / o app (agrupado). Tipos: YOUTUBE_CHANNEL, WEBSITE, MOBILE_APPLICATION.
 *   - detail_placement_view -> o VÍDEO do YouTube / a página / o app (detalhado). Tipos: YOUTUBE_VIDEO, WEBSITE, MOBILE_APPLICATION...
 *   Métricas que vieram: impressões, cliques, custo, CTR, CPC médio, conversões e valor de conversão (as da conta do Google,
 *   não as nossas). Vem por grupo de anúncios e campanha; segmentável por dia.
 *
 * Venda por posicionamento NÃO existe: o {placement} do modelo de UTM chega vazio em Demand Gen (utm_term = "::" em 330 de 401
 * vendas de 30 dias; "youtube.com::" em 29, que é só o domínio). Por isso a tela mostra gasto/cliques/impressões/CTR e as
 * conversões que o Google registra na conta, e deixa claro que venda por canal não dá.
 *
 * Exclusão: com validateOnly o Google ACEITOU, em campanha Demand Gen, o critério negativo na campanha (campaignCriterion
 * negative, canal e site), no grupo (adGroupCriterion negative), na conta (customerNegativeCriterion) e a lista de exclusão
 * (sharedSet NEGATIVE_PLACEMENTS ligada à campanha). O painel usa dois níveis: a campanha (padrão) e a conta inteira.
 *
 * Cota: 2 consultas por conta por período, guardadas por 24 h (pensado para 1 leitura por dia por conta).
 */

export type TipoPosicionamento = 'YOUTUBE_CHANNEL' | 'YOUTUBE_VIDEO' | 'WEBSITE' | 'MOBILE_APPLICATION' | 'MOBILE_APP_CATEGORY' | 'GOOGLE_PRODUCTS' | string;

export const TIPO_PT: Record<string, string> = {
  YOUTUBE_CHANNEL: 'Canal do YouTube',
  YOUTUBE_VIDEO: 'Vídeo do YouTube',
  WEBSITE: 'Site',
  MOBILE_APPLICATION: 'App',
  MOBILE_APP_CATEGORY: 'Categoria de app',
  GOOGLE_PRODUCTS: 'Produto do Google',
};

export type Posicionamento = {
  /** `${customerId}|${campaignId}|${tipo}|${id}` */
  chave: string;
  customerId: string;
  conta: string;
  campaignId: string;
  campanha: string;
  tipoCampanha: string;
  produto: string | null;
  /** Grupos de anúncios em que apareceu (o Google devolve por grupo; aqui somamos por campanha). */
  adGroupIds: string[];
  tipo: TipoPosicionamento;
  /** Id do canal (UC...), do vídeo, pacote do app ou domínio do site. */
  id: string;
  nome: string;
  url: string;
  /** Vídeo: canal dono (só na visão detalhada). */
  canalDoVideo: string | null;
  gasto: number;
  cliques: number;
  impressoes: number;
  ctr: number;
  cpc: number | null;
  /** Conversões e valor que o GOOGLE registra na conta (ação de conversão da conta), não a venda do rastreamento. */
  conversoesGoogle: number;
  valorConversoesGoogle: number;
  /** Já tem exclusão registrada pelo painel (conta ou esta campanha). */
  excluido: boolean;
};

export type ResultadoPosicionamentos = {
  itens: Posicionamento[];
  campanhas: { customerId: string; campaignId: string; nome: string; conta: string; produto: string | null; gasto: number }[];
  contas: { customerId: string; label: string; lida: boolean }[];
  erros: string[];
  /** Sempre false: a API não liga a venda ao posicionamento em Demand Gen. Fica explícito para a tela avisar. */
  vendaPorPosicionamento: false;
  lidoEm: string;
};

const DATA = /^\d{4}-\d{2}-\d{2}$/;
const TTL_CACHE_MS = 24 * 3600_000;
const METRICAS = 'metrics.impressions, metrics.clicks, metrics.cost_micros, metrics.conversions, metrics.conversions_value';
const LIMITE_POR_CONSULTA = 500;

type Bruto = Omit<Posicionamento, 'chave' | 'conta' | 'produto' | 'excluido' | 'ctr' | 'cpc'> & { adGroups: Set<string> };

function somar(mapa: Map<string, Bruto>, customerId: string, r: any, view: 'groupPlacementView' | 'detailPlacementView') {
  const v = r[view];
  if (!v?.placementType) return;
  const tipo = String(v.placementType);
  // No agrupado, canal e vídeo sobem como canal; o detalhado traz o vídeo. Site e app aparecem nos dois: fica o agrupado (domínio/app).
  if (view === 'detailPlacementView' && tipo !== 'YOUTUBE_VIDEO') return;
  const id = String(v.placement || v.targetUrl || v.displayName || '');
  if (!id) return;
  const campaignId = String(r.campaign?.id || '');
  const chave = `${customerId}|${campaignId}|${tipo}|${id}`;
  const cur = mapa.get(chave) || {
    customerId, campaignId, campanha: String(r.campaign?.name || campaignId), tipoCampanha: String(r.campaign?.advertisingChannelType || ''),
    adGroups: new Set<string>(), adGroupIds: [], tipo, id, nome: String(v.displayName || v.targetUrl || id), url: String(v.targetUrl || ''),
    canalDoVideo: view === 'detailPlacementView' ? (String(v.groupPlacementTargetUrl || '').split('/channel/')[1] || null) : null,
    gasto: 0, cliques: 0, impressoes: 0, conversoesGoogle: 0, valorConversoesGoogle: 0,
  };
  if (r.adGroup?.id) cur.adGroups.add(String(r.adGroup.id));
  cur.gasto += Number(r.metrics?.costMicros || 0) / 1_000_000;
  cur.cliques += Number(r.metrics?.clicks || 0);
  cur.impressoes += Number(r.metrics?.impressions || 0);
  cur.conversoesGoogle += Number(r.metrics?.conversions || 0);
  cur.valorConversoesGoogle += Number(r.metrics?.conversionsValue || 0);
  mapa.set(chave, cur);
}

/** As 2 consultas de UMA conta (agrupado + detalhado), sem cache. Erro sobe para quem chamou. */
async function lerContaNoGoogle(acc: any, inicio: string, fim: string): Promise<Bruto[]> {
  const W = `segments.date BETWEEN '${inicio}' AND '${fim}' AND metrics.cost_micros > 0`;
  const campos = 'campaign.id, campaign.name, campaign.advertising_channel_type, ad_group.id';
  const [grupo, detalhe] = await Promise.all([
    gaqlForAccount(acc, `SELECT ${campos}, group_placement_view.placement, group_placement_view.placement_type, group_placement_view.display_name,
      group_placement_view.target_url, ${METRICAS} FROM group_placement_view WHERE ${W} ORDER BY metrics.cost_micros DESC LIMIT ${LIMITE_POR_CONSULTA}`),
    gaqlForAccount(acc, `SELECT ${campos}, detail_placement_view.placement, detail_placement_view.placement_type, detail_placement_view.display_name,
      detail_placement_view.target_url, detail_placement_view.group_placement_target_url, ${METRICAS} FROM detail_placement_view WHERE ${W}
      ORDER BY metrics.cost_micros DESC LIMIT ${LIMITE_POR_CONSULTA}`),
  ]);
  const mapa = new Map<string, Bruto>();
  for (const r of grupo) somar(mapa, String(acc.customerId), r, 'groupPlacementView');
  for (const r of detalhe) somar(mapa, String(acc.customerId), r, 'detailPlacementView');
  return Array.from(mapa.values());
}

const chaveCache = (customerId: string, inicio: string, fim: string) => `posicionamentos:${customerId}:${inicio}:${fim}`;

/**
 * Posicionamentos de UMA conta no período, guardados por 24 h (2 operações da cota por conta por dia).
 * `forcar` ignora o que está guardado (botão Atualizar).
 */
export async function lerPosicionamentosDaConta(acc: any, inicio: string, fim: string, forcar = false): Promise<Bruto[]> {
  if (!DATA.test(inicio) || !DATA.test(fim)) throw new Error('Data inválida.');
  const k = chaveCache(String(acc.customerId), inicio, fim);
  if (forcar) cacheEsquecer(k);
  return cacheOuBusca(k, TTL_CACHE_MS, () => lerContaNoGoogle(acc, inicio, fim));
}

/** Pares (conta|posicionamento) e (conta|campanha|posicionamento) já excluídos pelo painel (tabela upfiy_exclusions). */
async function exclusoesRegistradas(): Promise<Set<string>> {
  const rows = await d1Query('SELECT customer_id, placement, reason FROM upfiy_exclusions').catch(() => [] as any[]);
  const set = new Set<string>();
  for (const r of rows) {
    const camp = /campanha (\d+)/.exec(String(r.reason || ''))?.[1];
    set.add(camp ? `${r.customer_id}|${camp}|${r.placement}` : `${r.customer_id}|*|${r.placement}`);
  }
  return set;
}

/**
 * Posicionamentos de todas as contas ao vivo (ou só as pedidas), por campanha, no período.
 * Conta que não dá para ler (ex.: conectada pelo 2º projeto OAuth sem credencial neste servidor) vira linha em `erros`.
 */
export async function lerPosicionamentos(
  inicio: string,
  fim: string,
  opts: { contas?: string[]; produto?: string | null; forcar?: boolean; paralelo?: number } = {}
): Promise<ResultadoPosicionamentos> {
  if (!DATA.test(inicio) || !DATA.test(fim)) throw new Error('Data inválida.');
  const todas = await listLiveAccounts();
  const pedidas = opts.contas?.length ? new Set(opts.contas.map((c) => c.replace(/\D/g, ''))) : null;
  const contas = todas.filter((a) => !pedidas || pedidas.has(String(a.customerId)));
  const [{ produtoDe }, excluidos] = await Promise.all([criarResolvedorDeProduto(), exclusoesRegistradas()]);

  const erros: string[] = [];
  const lidas = new Set<string>();
  const brutos: Bruto[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.max(1, opts.paralelo ?? 4) }, async () => {
    while (i < contas.length) {
      const acc: any = contas[i++];
      try {
        brutos.push(...(await lerPosicionamentosDaConta(acc, inicio, fim, opts.forcar)));
        lidas.add(String(acc.customerId));
      } catch (e: any) {
        erros.push(`${acc.label}: ${String(e?.message || e).slice(0, 140)}`);
      }
    }
  }));

  const rotulo = new Map(contas.map((a) => [String(a.customerId), String(a.label || a.customerId)]));
  const itens: Posicionamento[] = [];
  for (const b of brutos) {
    const produto = produtoDe(b.customerId, b.campaignId);
    if (opts.produto && produto !== opts.produto) continue;
    const { adGroups, ...resto } = b;
    itens.push({
      ...resto,
      chave: `${b.customerId}|${b.campaignId}|${b.tipo}|${b.id}`,
      conta: rotulo.get(b.customerId) || b.customerId,
      produto,
      adGroupIds: Array.from(adGroups),
      ctr: b.impressoes ? (b.cliques / b.impressoes) * 100 : 0,
      cpc: b.cliques ? b.gasto / b.cliques : null,
      excluido: excluidos.has(`${b.customerId}|*|${b.id}`) || excluidos.has(`${b.customerId}|${b.campaignId}|${b.id}`),
    });
  }
  itens.sort((a, b) => b.gasto - a.gasto);

  const campanhas = new Map<string, ResultadoPosicionamentos['campanhas'][number]>();
  for (const p of itens) {
    const k = `${p.customerId}|${p.campaignId}`;
    const c = campanhas.get(k) || { customerId: p.customerId, campaignId: p.campaignId, nome: p.campanha, conta: p.conta, produto: p.produto, gasto: 0 };
    c.gasto += p.gasto;
    campanhas.set(k, c);
  }

  return {
    itens,
    campanhas: Array.from(campanhas.values()).sort((a, b) => b.gasto - a.gasto),
    contas: contas.map((a) => ({ customerId: String(a.customerId), label: String(a.label || a.customerId), lida: lidas.has(String(a.customerId)) })),
    erros,
    vendaPorPosicionamento: false,
    lidoEm: new Date().toISOString(),
  };
}

// ─── Exclusão ─────────────────────────────────────────────────────────────────

export type PedidoExclusao = {
  tipo: TipoPosicionamento;
  id: string;
  /** 'campanha' = critério negativo só nessa campanha (padrão); 'conta' = vale para todas as campanhas da conta. */
  nivel: 'campanha' | 'conta';
  campaignId?: string;
};

/** Monta o critério do Google a partir do tipo. Nunca exclui youtube.com/google.com inteiros. */
export function criterioDeExclusao(tipo: string, id: string): Record<string, any> {
  if (tipo === 'YOUTUBE_CHANNEL') {
    if (!/^UC[\w-]{20,30}$/.test(id)) throw new Error(`Id de canal inválido: ${id}`);
    return { youtubeChannel: { channelId: id } };
  }
  if (tipo === 'YOUTUBE_VIDEO') {
    if (!/^[\w-]{6,20}$/.test(id)) throw new Error(`Id de vídeo inválido: ${id}`);
    return { youtubeVideo: { videoId: id } };
  }
  if (tipo === 'MOBILE_APPLICATION') return { mobileApplication: { appId: id.replace(/^mobileapp::/, '') } };
  if (tipo === 'WEBSITE') {
    const host = id.replace(/^https?:\/\//, '').split('/')[0].toLowerCase();
    if (/(^|\.)(youtube\.com|google\.com|youtu\.be)$/.test(host)) throw new Error('youtube.com/google.com não podem ser excluídos inteiros');
    return { placement: { url: id } };
  }
  throw new Error(`Tipo de posicionamento sem exclusão: ${tipo}`);
}

/**
 * Exclui um posicionamento na campanha ou na conta. Com `validateOnly` o Google só confere e NÃO grava nada.
 * Devolve o resource name criado ('' quando só validou).
 */
export async function excluirPosicionamento(acc: any, pedido: PedidoExclusao, opts: { validateOnly?: boolean } = {}): Promise<string> {
  const criterio = criterioDeExclusao(String(pedido.tipo), String(pedido.id));
  const cid = String(acc.customerId);
  let operacao: Record<string, any>;
  if (pedido.nivel === 'campanha') {
    if (!/^\d+$/.test(String(pedido.campaignId || ''))) throw new Error('Campanha inválida para a exclusão.');
    operacao = { campaignCriterionOperation: { create: { campaign: `customers/${cid}/campaigns/${pedido.campaignId}`, negative: true, ...criterio } } };
  } else {
    operacao = { customerNegativeCriterionOperation: { create: criterio } };
  }
  const res = await mutateGoogleAds(acc, [operacao], { validateOnly: !!opts.validateOnly });
  const r = res?.mutateOperationResponses?.[0];
  return r?.campaignCriterionResult?.resourceName || r?.customerNegativeCriterionResult?.resourceName || '';
}
