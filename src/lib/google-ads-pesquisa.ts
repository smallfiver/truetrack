/**
 * Duplicar campanha de PESQUISA (Search): lê a estrutura na conta de origem (campanha, local/idioma, palavras negativas,
 * grupos, palavras-chave e anúncios responsivos de pesquisa) e recria tudo na conta de destino, numa chamada só
 * (googleAds:mutate com ids temporários: cria tudo ou não cria nada). Tudo é texto, então funciona entre contas diferentes.
 *
 * Fica de fora (e a resposta avisa): listas de palavras negativas compartilhadas, estratégia de lances de portfólio (vira
 * "Maximizar conversões"), agenda de anúncios, dispositivos, raio de local, públicos e extensões de anúncio (são da conta de origem).
 */
import { gaqlForAccount, mutateGoogleAds } from './google-ads-d1';
import { utmSlug } from './utm-template';
import { lanceEfetivoPesquisa } from './corpo-campanha';

export type ModeloPesquisa = {
  customerId: string; campaignId: string; nome: string; orcamentoDia: number; bidding: string;
  targetCpaMicros: string | null; targetRoas: number | null; cpcTetoMicros: string | null; enhancedCpc: boolean | null; portfolio: boolean;
  rede: { google: boolean | null; parceiros: boolean | null; display: boolean | null };
  trackingUrlTemplate: string | null; finalUrlSuffix: string | null; geoPositivo: string | null; geoNegativo: string | null; euPolitical: string | null;
  criterios: { tipo: 'LANGUAGE' | 'LOCATION' | 'KEYWORD'; recurso?: string; texto?: string; match?: string; negativo: boolean }[];
  grupos: {
    nome: string; cpcMicros: string | null;
    palavras: { texto: string; match: string; negativo: boolean; cpcMicros: string | null }[];
    anuncios: { finalUrls: string[]; trackingUrlTemplate: string | null; path1?: string; path2?: string; headlines: { text: string; pinnedField?: string }[]; descriptions: { text: string; pinnedField?: string }[] }[];
  }[];
  ignorado: string[];
};

const micros = (v: unknown) => Number(v || 0) / 1_000_000;
const LIMITE_GRUPOS = 20;

/** Tipo da campanha no Google (SEARCH, DEMAND_GEN, PERFORMANCE_MAX, VIDEO, DISPLAY, SHOPPING…). */
export async function tipoDaCampanha(acc: any, campaignId: string): Promise<string> {
  const [r] = await gaqlForAccount(acc, `SELECT campaign.advertising_channel_type FROM campaign WHERE campaign.id = ${Number(campaignId)}`);
  if (!r) throw new Error('Campanha não encontrada na conta de origem.');
  return String(r.campaign.advertisingChannelType);
}

const fixo = (lista: any[]) => (lista || []).map((h: any) => ({ text: String(h.text), ...(h.pinnedField && h.pinnedField !== 'UNSPECIFIED' ? { pinnedField: String(h.pinnedField) } : {}) }));

export async function lerModeloPesquisa(acc: any, campaignId: string): Promise<ModeloPesquisa> {
  const id = Number(campaignId);
  const [camp] = await gaqlForAccount(acc, `SELECT campaign.name, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign.bidding_strategy, campaign.maximize_conversions.target_cpa_micros, campaign.target_cpa.target_cpa_micros, campaign.maximize_conversion_value.target_roas, campaign.target_roas.target_roas, campaign.manual_cpc.enhanced_cpc_enabled, campaign.target_spend.cpc_bid_ceiling_micros, campaign.network_settings.target_google_search, campaign.network_settings.target_search_network, campaign.network_settings.target_content_network, campaign.tracking_url_template, campaign.final_url_suffix, campaign.geo_target_type_setting.positive_geo_target_type, campaign.geo_target_type_setting.negative_geo_target_type, campaign.contains_eu_political_advertising, campaign_budget.amount_micros FROM campaign WHERE campaign.id = ${id}`);
  if (!camp) throw new Error('Campanha-modelo não encontrada nesta conta.');
  if (camp.campaign.advertisingChannelType !== 'SEARCH') throw new Error('Esta função lê só campanhas de Pesquisa.');

  const [crit, outros, grupos, palavras, anuncios] = await Promise.all([
    gaqlForAccount(acc, `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.location.geo_target_constant, campaign_criterion.language.language_constant, campaign_criterion.keyword.text, campaign_criterion.keyword.match_type FROM campaign_criterion WHERE campaign.id = ${id} AND campaign_criterion.type IN ('LANGUAGE','LOCATION','KEYWORD') AND campaign_criterion.status != 'REMOVED'`),
    gaqlForAccount(acc, `SELECT campaign_criterion.type FROM campaign_criterion WHERE campaign.id = ${id} AND campaign_criterion.type NOT IN ('LANGUAGE','LOCATION','KEYWORD') AND campaign_criterion.status != 'REMOVED'`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group.name, ad_group.cpc_bid_micros FROM ad_group WHERE campaign.id = ${id} AND ad_group.status = 'ENABLED' ORDER BY ad_group.id LIMIT ${LIMITE_GRUPOS + 1}`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group_criterion.keyword.text, ad_group_criterion.keyword.match_type, ad_group_criterion.negative, ad_group_criterion.cpc_bid_micros FROM ad_group_criterion WHERE campaign.id = ${id} AND ad_group_criterion.type = 'KEYWORD' AND ad_group_criterion.status = 'ENABLED' LIMIT 3000`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group_ad.ad.final_urls, ad_group_ad.ad.tracking_url_template, ad_group_ad.ad.responsive_search_ad.headlines, ad_group_ad.ad.responsive_search_ad.descriptions, ad_group_ad.ad.responsive_search_ad.path1, ad_group_ad.ad.responsive_search_ad.path2 FROM ad_group_ad WHERE campaign.id = ${id} AND ad_group_ad.status = 'ENABLED' AND ad_group_ad.ad.type = 'RESPONSIVE_SEARCH_AD' LIMIT 300`),
  ]);

  const c = camp.campaign;
  const ignorado: string[] = [];
  const portfolio = !!c.biddingStrategy;
  if (portfolio) ignorado.push('a campanha usa uma estratégia de lances de portfólio (compartilhada): a nova usa "Maximizar conversões" — ajuste o lance depois');
  const tiposFora = [...new Set(outros.map((o: any) => String(o.campaignCriterion.type)))];
  if (tiposFora.length) ignorado.push(`não copiados: ${tiposFora.map((t) => t.toLowerCase().replace(/_/g, ' ')).join(', ')} (agenda, dispositivo, raio, público…)`);
  if (grupos.length > LIMITE_GRUPOS) ignorado.push(`só os ${LIMITE_GRUPOS} primeiros grupos de anúncios foram copiados (a campanha tem mais)`);

  const gs = grupos.slice(0, LIMITE_GRUPOS).map((g: any) => ({
    nome: String(g.adGroup.name), cpcMicros: g.adGroup.cpcBidMicros ? String(g.adGroup.cpcBidMicros) : null,
    palavras: palavras.filter((p: any) => p.adGroup.id === g.adGroup.id).map((p: any) => ({
      texto: String(p.adGroupCriterion.keyword.text), match: String(p.adGroupCriterion.keyword.matchType), negativo: !!p.adGroupCriterion.negative,
      cpcMicros: !p.adGroupCriterion.negative && p.adGroupCriterion.cpcBidMicros ? String(p.adGroupCriterion.cpcBidMicros) : null,
    })),
    anuncios: anuncios.filter((a: any) => a.adGroup.id === g.adGroup.id).map((a: any) => {
      const r = a.adGroupAd.ad.responsiveSearchAd || {};
      return { finalUrls: a.adGroupAd.ad.finalUrls || [], trackingUrlTemplate: a.adGroupAd.ad.trackingUrlTemplate || null, path1: r.path1 || undefined, path2: r.path2 || undefined, headlines: fixo(r.headlines), descriptions: fixo(r.descriptions) };
    }),
  }));
  if (!gs.some((g) => g.anuncios.length)) throw new Error('Essa campanha de Pesquisa não tem anúncio responsivo de pesquisa ativo pra duplicar.');

  return {
    customerId: acc.customerId, campaignId: String(campaignId), nome: c.name, orcamentoDia: micros(camp.campaignBudget?.amountMicros), bidding: c.biddingStrategyType,
    targetCpaMicros: c.maximizeConversions?.targetCpaMicros || c.targetCpa?.targetCpaMicros || null,
    targetRoas: c.maximizeConversionValue?.targetRoas ?? c.targetRoas?.targetRoas ?? null,
    cpcTetoMicros: c.targetSpend?.cpcBidCeilingMicros || null, enhancedCpc: c.manualCpc?.enhancedCpcEnabled ?? null, portfolio,
    rede: { google: c.networkSettings?.targetGoogleSearch ?? null, parceiros: c.networkSettings?.targetSearchNetwork ?? null, display: c.networkSettings?.targetContentNetwork ?? null },
    trackingUrlTemplate: c.trackingUrlTemplate || null, finalUrlSuffix: c.finalUrlSuffix || null,
    geoPositivo: c.geoTargetTypeSetting?.positiveGeoTargetType || null, geoNegativo: c.geoTargetTypeSetting?.negativeGeoTargetType || null,
    euPolitical: c.containsEuPoliticalAdvertising || null,
    criterios: crit.map((r: any) => {
      const k = r.campaignCriterion;
      if (k.type === 'KEYWORD') return { tipo: 'KEYWORD' as const, texto: String(k.keyword?.text), match: String(k.keyword?.matchType), negativo: !!k.negative };
      return { tipo: k.type as 'LANGUAGE' | 'LOCATION', recurso: k.location?.geoTargetConstant || k.language?.languageConstant, negativo: !!k.negative };
    }).filter((x: any) => x.recurso || x.texto),
    grupos: gs, ignorado,
  };
}

export type PedidoPesquisa = { nome: string; orcamentoDia: number; ativar: boolean };

/** Cria a campanha de Pesquisa na conta de destino. Com validateOnly o Google só confere a criação (nada é criado). */
export async function criarPesquisa(acc: any, m: ModeloPesquisa, p: PedidoPesquisa, opts: { validateOnly?: boolean } = {}): Promise<{ campaignId: string; grupos: number; anuncios: number; palavras: number; avisos: string[] }> {
  const cid = acc.customerId;
  const avisos = [...m.ignorado];
  const T = { budget: `customers/${cid}/campaignBudgets/-1`, camp: `customers/${cid}/campaigns/-2` };
  const ops: any[] = [];
  ops.push({ campaignBudgetOperation: { create: { resourceName: T.budget, name: `${p.nome} — orçamento`, amountMicros: String(Math.round(p.orcamentoDia * 1_000_000)), deliveryMethod: 'STANDARD', explicitlyShared: false } } });

  const campanha: any = {
    resourceName: T.camp, name: p.nome, status: p.ativar ? 'ENABLED' : 'PAUSED', advertisingChannelType: 'SEARCH', campaignBudget: T.budget,
    trackingUrlTemplate: m.trackingUrlTemplate ? m.trackingUrlTemplate.replace(/utm_source=[^&]*/, `utm_source=${utmSlug(p.nome)}`) : undefined,
    finalUrlSuffix: m.finalUrlSuffix || undefined,
    containsEuPoliticalAdvertising: m.euPolitical || 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
  };
  if (m.rede.google != null || m.rede.parceiros != null || m.rede.display != null) {
    campanha.networkSettings = {
      ...(m.rede.google != null ? { targetGoogleSearch: m.rede.google } : {}),
      ...(m.rede.parceiros != null ? { targetSearchNetwork: m.rede.parceiros } : {}),
      ...(m.rede.display != null ? { targetContentNetwork: m.rede.display } : {}),
    };
  }
  if (m.geoPositivo || m.geoNegativo) campanha.geoTargetTypeSetting = { ...(m.geoPositivo ? { positiveGeoTargetType: m.geoPositivo } : {}), ...(m.geoNegativo ? { negativeGeoTargetType: m.geoNegativo } : {}) };

  // Lance: copia a estratégia própria da campanha; portfólio ou tipo desconhecido vira "Maximizar conversões" (avisado).
  const b = lanceEfetivoPesquisa(m);
  if (!m.portfolio && b !== m.bidding) avisos.push(`estratégia de lance "${m.bidding}" não é copiada: a nova usa "Maximizar conversões"`);
  if (b === 'TARGET_CPA') campanha.targetCpa = { targetCpaMicros: m.targetCpaMicros };
  else if (b === 'MAXIMIZE_CONVERSIONS') campanha.maximizeConversions = m.targetCpaMicros ? { targetCpaMicros: m.targetCpaMicros } : {};
  else if (b === 'MAXIMIZE_CONVERSION_VALUE') campanha.maximizeConversionValue = m.targetRoas ? { targetRoas: m.targetRoas } : {};
  else if (b === 'TARGET_ROAS') campanha.targetRoas = { targetRoas: m.targetRoas };
  else if (b === 'TARGET_SPEND') campanha.targetSpend = m.cpcTetoMicros ? { cpcBidCeilingMicros: m.cpcTetoMicros } : {};
  else if (b === 'MANUAL_CPC') campanha.manualCpc = { enhancedCpcEnabled: !!m.enhancedCpc };
  else campanha.maximizeConversions = {};
  ops.push({ campaignOperation: { create: campanha } });

  for (const k of m.criterios) {
    if (k.tipo === 'KEYWORD') ops.push({ campaignCriterionOperation: { create: { campaign: T.camp, negative: k.negativo, keyword: { text: k.texto, matchType: k.match } } } });
    else ops.push({ campaignCriterionOperation: { create: { campaign: T.camp, negative: k.negativo, ...(k.tipo === 'LOCATION' ? { location: { geoTargetConstant: k.recurso } } : { language: { languageConstant: k.recurso } }) } } });
  }

  let nAnuncios = 0, nPalavras = 0;
  m.grupos.forEach((g, i) => {
    const G = `customers/${cid}/adGroups/${-(10 + i)}`;
    ops.push({ adGroupOperation: { create: { resourceName: G, campaign: T.camp, name: g.nome, status: 'ENABLED', type: 'SEARCH_STANDARD', ...(g.cpcMicros ? { cpcBidMicros: g.cpcMicros } : {}) } } });
    for (const w of g.palavras) {
      ops.push({ adGroupCriterionOperation: { create: { adGroup: G, status: 'ENABLED', negative: w.negativo, keyword: { text: w.texto, matchType: w.match }, ...(w.cpcMicros ? { cpcBidMicros: w.cpcMicros } : {}) } } });
      nPalavras++;
    }
    for (const a of g.anuncios) {
      const tpl = a.trackingUrlTemplate ? a.trackingUrlTemplate.replace(/utm_source=[^&]*/, `utm_source=${utmSlug(p.nome)}`) : undefined;
      ops.push({
        adGroupAdOperation: { create: { adGroup: G, status: 'ENABLED', ad: { finalUrls: a.finalUrls, trackingUrlTemplate: tpl, responsiveSearchAd: { headlines: a.headlines, descriptions: a.descriptions, ...(a.path1 ? { path1: a.path1 } : {}), ...(a.path2 ? { path2: a.path2 } : {}) } } } },
      });
      nAnuncios++;
    }
  });

  const data = await mutateGoogleAds(acc, ops, { validateOnly: !!opts.validateOnly });
  const campRes = (data?.mutateOperationResponses || []).find((r: any) => r.campaignResult)?.campaignResult?.resourceName || '';
  return { campaignId: campRes.split('/').pop() || '', grupos: m.grupos.length, anuncios: nAnuncios, palavras: nPalavras, avisos };
}
