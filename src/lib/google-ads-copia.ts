/**
 * Cópia COMPLETA de uma campanha Demand Gen (vídeo): todos os grupos de anúncios, o público de cada grupo e TODOS os anúncios.
 *
 * O "Novo teste" (google-ads-teste.ts) clona só o primeiro grupo e cria um anúncio por vídeo — serve para testar criativo.
 * Duplicar "igual" precisa do contrário: a campanha inteira como está. Tudo numa chamada só (googleAds:mutate com ids
 * temporários): ou cria tudo, ou não cria nada.
 */
import { gaqlForAccount, mutateGoogleAds } from './google-ads-d1';
import { comSck, utmSourceAnuncio } from './utm-template';
import type { Modelo } from './google-ads-teste';

export type AnuncioCopia = {
  id: string; nome: string; status: string; finalUrls: string[]; trackingUrlTemplate: string | null;
  headlines: any[]; longHeadlines: any[]; descriptions: any[]; businessName: any; breadcrumb1?: string; breadcrumb2?: string;
  logos: { asset: string; url: string | null; nome: string | null }[];
  ctas: { asset: string; acao: string | null }[];
  videos: { asset: string; youtubeId?: string; titulo?: string }[];
  /** "Otimizações" do fim do anúncio (vídeo vertical, vídeo mais curto, prévia/texto da página…): ligado ou desligado em cada tipo. */
  automacoes: { tipo: string; status: string }[];
};
export type GrupoCopia = {
  id: string; nome: string; status: string; canais: Record<string, boolean>; otimizado: boolean | null; audienciaAgrupada: boolean | null;
  audiencias: any[]; criterios: any[]; anuncios: AnuncioCopia[];
};
export type ModeloCompleto = Omit<Modelo, 'grupo' | 'anuncio'> & {
  grupos: GrupoCopia[]; naoCopiados: string[];
  /** A campanha usa uma META PERSONALIZADA própria (Metas → "usar metas específicas da campanha")? null = usa as metas padrão da conta. */
  metaPersonalizada: { nome: string } | null;
};

/** Tipos que a API devolve mas não aceita gravar. */
export const SEM_CONFIGURAR = new Set(['UNKNOWN', 'UNSPECIFIED']);

const micros = (v: unknown) => Number(v || 0) / 1_000_000;
const porId = (a: string, b: string) => (BigInt(a) < BigInt(b) ? -1 : BigInt(a) > BigInt(b) ? 1 : 0);
const lote = <T,>(l: T[], n = 100) => Array.from({ length: Math.ceil(l.length / n) }, (_, i) => l.slice(i * n, i * n + n));
const aspas = (l: string[]) => l.map((x) => `'${x}'`).join(',');

export async function lerModeloCompleto(acc: any, campaignId: string): Promise<ModeloCompleto> {
  const cid = acc.customerId;
  const id = Number(campaignId);
  const [camp] = await gaqlForAccount(acc, `SELECT campaign.name, campaign.status, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign.maximize_conversions.target_cpa_micros, campaign.target_cpa.target_cpa_micros, campaign.tracking_url_template, campaign.final_url_suffix, campaign.geo_target_type_setting.positive_geo_target_type, campaign.contains_eu_political_advertising, campaign.demand_gen_campaign_settings.upgraded_targeting, campaign_budget.amount_micros FROM campaign WHERE campaign.id = ${id}`);
  if (!camp) throw new Error('Campanha-modelo não encontrada nesta conta.');
  if (camp.campaign.advertisingChannelType !== 'DEMAND_GEN') throw new Error('A cópia completa só serve para campanhas Demand Gen.');

  const [crit, grupos, critGrupo, ads] = await Promise.all([
    gaqlForAccount(acc, `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.location.geo_target_constant, campaign_criterion.language.language_constant FROM campaign_criterion WHERE campaign.id = ${id} AND campaign_criterion.type IN ('LANGUAGE','LOCATION')`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group.name, ad_group.status, ad_group.optimized_targeting_enabled, ad_group.audience_setting.use_audience_grouped, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.youtube_in_stream, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.youtube_in_feed, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.youtube_shorts, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.discover, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.gmail, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.display FROM ad_group WHERE campaign.id = ${id} AND ad_group.status != 'REMOVED'`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group_criterion.type, ad_group_criterion.negative, ad_group_criterion.audience.audience, ad_group_criterion.user_list.user_list, ad_group_criterion.age_range.type, ad_group_criterion.gender.type, ad_group_criterion.parental_status.type, ad_group_criterion.income_range.type, ad_group_criterion.location.geo_target_constant, ad_group_criterion.language.language_constant FROM ad_group_criterion WHERE campaign.id = ${id} AND ad_group_criterion.status != 'REMOVED' AND ad_group_criterion.type IN ('AGE_RANGE','GENDER','PARENTAL_STATUS','INCOME_RANGE','AUDIENCE','USER_LIST','LOCATION','LANGUAGE')`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group_ad.status, ad_group_ad.ad_group_ad_asset_automation_settings, ad_group_ad.ad.id, ad_group_ad.ad.type, ad_group_ad.ad.name, ad_group_ad.ad.final_urls, ad_group_ad.ad.tracking_url_template, ad_group_ad.ad.demand_gen_video_responsive_ad.headlines, ad_group_ad.ad.demand_gen_video_responsive_ad.long_headlines, ad_group_ad.ad.demand_gen_video_responsive_ad.descriptions, ad_group_ad.ad.demand_gen_video_responsive_ad.videos, ad_group_ad.ad.demand_gen_video_responsive_ad.logo_images, ad_group_ad.ad.demand_gen_video_responsive_ad.business_name, ad_group_ad.ad.demand_gen_video_responsive_ad.call_to_actions, ad_group_ad.ad.demand_gen_video_responsive_ad.breadcrumb1, ad_group_ad.ad.demand_gen_video_responsive_ad.breadcrumb2 FROM ad_group_ad WHERE campaign.id = ${id} AND ad_group_ad.status != 'REMOVED'`),
  ]);

  // Dispositivo (Smartphones, Computadores, Tablets, TV): no Demand Gen fica na CAMPANHA, como critério DEVICE com ajuste de lance
  // (0 = excluído; ex.: só Smartphones = DESKTOP, TABLET e CONNECTED_TV com 0 e MOBILE sem ajuste). Lido à parte: um erro aqui nunca derruba a cópia.
  const critDev: any[] = await gaqlForAccount(acc, `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.device.type, campaign_criterion.bid_modifier FROM campaign_criterion WHERE campaign.id = ${id} AND campaign_criterion.type = 'DEVICE'`).catch(() => [] as any[]);
  // Programação de anúncios (dias e horários): um critério por dia da semana.
  const critAg: any[] = await gaqlForAccount(acc, `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.bid_modifier, campaign_criterion.ad_schedule.day_of_week, campaign_criterion.ad_schedule.start_hour, campaign_criterion.ad_schedule.start_minute, campaign_criterion.ad_schedule.end_hour, campaign_criterion.ad_schedule.end_minute FROM campaign_criterion WHERE campaign.id = ${id} AND campaign_criterion.type = 'AD_SCHEDULE'`).catch(() => [] as any[]);
  // Redes (Wi-Fi / operadoras): critério CARRIER da campanha. "Wi-Fi" é carrierConstants/79999.
  const critCar: any[] = await gaqlForAccount(acc, `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.carrier.carrier_constant FROM campaign_criterion WHERE campaign.id = ${id} AND campaign_criterion.type = 'CARRIER'`).catch(() => [] as any[]);

  const naoCopiados: string[] = [];
  const tiposOutros = new Map<string, number>();
  const adsVideo = ads.filter((a: any) => {
    if (a.adGroupAd.ad.type === 'DEMAND_GEN_VIDEO_RESPONSIVE_AD') return true;
    tiposOutros.set(a.adGroupAd.ad.type, (tiposOutros.get(a.adGroupAd.ad.type) || 0) + 1);
    return false;
  });
  for (const [t, n] of tiposOutros) naoCopiados.push(`${n} anúncio(s) do tipo ${t} não são copiados (só vídeo Demand Gen)`);

  // Assets usados pelos anúncios: vídeo (ID do YouTube), chamada para ação e logo (imagem).
  const dd = (a: any) => a.adGroupAd.ad.demandGenVideoResponsiveAd || {};
  const refsVideo = [...new Set(adsVideo.flatMap((a: any) => (dd(a).videos || []).map((v: any) => v.asset)).filter(Boolean))] as string[];
  const refsCta = [...new Set(adsVideo.flatMap((a: any) => (dd(a).callToActions || []).map((v: any) => v.asset)).filter(Boolean))] as string[];
  const refsLogo = [...new Set(adsVideo.flatMap((a: any) => (dd(a).logoImages || []).map((v: any) => v.asset)).filter(Boolean))] as string[];
  const buscar = async (refs: string[], campos: string) => {
    const out: any[] = [];
    for (const l of lote(refs)) out.push(...(await gaqlForAccount(acc, `SELECT asset.resource_name, ${campos} FROM asset WHERE asset.resource_name IN (${aspas(l)})`).catch(() => [])));
    return out;
  };
  const [videoRows, ctaRows, logoRows] = await Promise.all([
    buscar(refsVideo, 'asset.youtube_video_asset.youtube_video_id, asset.youtube_video_asset.youtube_video_title'),
    buscar(refsCta, 'asset.call_to_action_asset.call_to_action'),
    buscar(refsLogo, 'asset.name, asset.image_asset.full_size.url'),
  ]);
  const rowDe = (rows: any[], ref: string) => rows.find((r: any) => r.asset?.resourceName === ref)?.asset;

  // Públicos (objetos "audience") de todos os grupos.
  const refsAud = [...new Set(critGrupo.filter((r: any) => r.adGroupCriterion.type === 'AUDIENCE').map((r: any) => r.adGroupCriterion.audience?.audience).filter(Boolean))] as string[];
  const audRows: any[] = [];
  for (const l of lote(refsAud)) {
    audRows.push(...(await gaqlForAccount(acc, `SELECT audience.resource_name, audience.name, audience.description, audience.dimensions, audience.exclusion_dimension FROM audience WHERE audience.resource_name IN (${aspas(l)})`).catch((e: any) => [{ erro: String(e?.message || e) }])));
  }

  // Meta de conversão da campanha: nível CAMPANHA com meta personalizada, ou as metas padrão da conta (nível CLIENTE).
  const cfgRows: any[] = await gaqlForAccount(acc, `SELECT conversion_goal_campaign_config.goal_config_level, conversion_goal_campaign_config.custom_conversion_goal FROM conversion_goal_campaign_config WHERE campaign.id = ${id}`).catch(() => []);
  const cfg = cfgRows[0]?.conversionGoalCampaignConfig;
  let metaPersonalizada: { nome: string } | null = null;
  if (cfg?.goalConfigLevel === 'CAMPAIGN' && cfg.customConversionGoal) {
    const r: any[] = await gaqlForAccount(acc, `SELECT custom_conversion_goal.name FROM custom_conversion_goal WHERE custom_conversion_goal.resource_name = '${cfg.customConversionGoal}'`).catch(() => []);
    metaPersonalizada = { nome: r[0]?.customConversionGoal?.name || 'meta personalizada' };
  }

  const c = camp.campaign;
  const listaGrupos: GrupoCopia[] = [...grupos].sort((a: any, b: any) => porId(String(a.adGroup.id), String(b.adGroup.id))).map((g: any) => {
    const gid = String(g.adGroup.id);
    const criterios = critGrupo.filter((r: any) => String(r.adGroup.id) === gid).map((r: any) => r.adGroupCriterion);
    const refs = criterios.filter((k: any) => k.type === 'AUDIENCE').map((k: any) => k.audience?.audience).filter(Boolean);
    const audiencias = refs.map((ref: string) => { const r = audRows.find((x: any) => x.audience?.resourceName === ref); return r ? (r.audience || r) : { erro: 'não achei o público ' + ref }; });
    const anuncios: AnuncioCopia[] = adsVideo.filter((a: any) => String(a.adGroup.id) === gid)
      .sort((a: any, b: any) => porId(String(a.adGroupAd.ad.id), String(b.adGroupAd.ad.id)))
      .map((a: any) => {
        const d = dd(a);
        return {
          id: String(a.adGroupAd.ad.id), nome: a.adGroupAd.ad.name || '', status: a.adGroupAd.status,
          finalUrls: a.adGroupAd.ad.finalUrls || [], trackingUrlTemplate: a.adGroupAd.ad.trackingUrlTemplate || null,
          headlines: d.headlines || [], longHeadlines: d.longHeadlines || [], descriptions: d.descriptions || [], businessName: d.businessName || null,
          breadcrumb1: d.breadcrumb1, breadcrumb2: d.breadcrumb2,
          logos: (d.logoImages || []).map((x: any) => { const r = rowDe(logoRows, x.asset); return { asset: x.asset, url: r?.imageAsset?.fullSize?.url || null, nome: r?.name || null }; }),
          ctas: (d.callToActions || []).map((x: any) => ({ asset: x.asset, acao: rowDe(ctaRows, x.asset)?.callToActionAsset?.callToAction || null })),
          videos: (d.videos || []).map((v: any) => { const r = rowDe(videoRows, v.asset); return { asset: v.asset, youtubeId: r?.youtubeVideoAsset?.youtubeVideoId, titulo: r?.youtubeVideoAsset?.youtubeVideoTitle }; }),
          automacoes: (a.adGroupAd.adGroupAdAssetAutomationSettings || []).map((x: any) => ({ tipo: String(x.assetAutomationType), status: String(x.assetAutomationStatus) })),
        };
      });
    return {
      id: gid, nome: g.adGroup.name, status: g.adGroup.status, canais: g.adGroup.demandGenAdGroupSettings?.channelControls?.selectedChannels || {},
      otimizado: g.adGroup.optimizedTargetingEnabled ?? null, audienciaAgrupada: g.adGroup.audienceSetting?.useAudienceGrouped ?? null, audiencias, criterios, anuncios,
    };
  });

  return {
    customerId: cid, campaignId, nome: c.name,
    orcamentoDia: micros(camp.campaignBudget?.amountMicros), bidding: c.biddingStrategyType,
    targetCpaMicros: c.maximizeConversions?.targetCpaMicros || c.targetCpa?.targetCpaMicros || null,
    trackingUrlTemplate: c.trackingUrlTemplate || null, finalUrlSuffix: c.finalUrlSuffix || null,
    geoType: c.geoTargetTypeSetting?.positiveGeoTargetType || null, euPolitical: c.containsEuPoliticalAdvertising || null,
    upgradedTargeting: c.demandGenCampaignSettings?.upgradedTargeting ?? null,
    criteriosCampanha: [
      ...crit.map((r: any) => ({ tipo: r.campaignCriterion.type, recurso: r.campaignCriterion.location?.geoTargetConstant || r.campaignCriterion.language?.languageConstant, negativo: !!r.campaignCriterion.negative })).filter((x: any) => x.recurso),
      ...critDev.map((r: any) => ({ tipo: 'DEVICE' as const, recurso: r.campaignCriterion.device?.type, negativo: !!r.campaignCriterion.negative, bidModifier: r.campaignCriterion.bidModifier ?? null })).filter((x: any) => x.recurso),
      ...critCar.map((r: any) => ({ tipo: 'CARRIER' as const, recurso: r.campaignCriterion.carrier?.carrierConstant, negativo: !!r.campaignCriterion.negative })).filter((x: any) => x.recurso),
      ...critAg.map((r: any) => { const s = r.campaignCriterion.adSchedule || {}; return { tipo: 'AD_SCHEDULE' as const, recurso: s.dayOfWeek ? `${s.dayOfWeek}|${s.startHour ?? 0}|${s.startMinute || 'ZERO'}|${s.endHour ?? 0}|${s.endMinute || 'ZERO'}` : '', negativo: !!r.campaignCriterion.negative, bidModifier: r.campaignCriterion.bidModifier ?? null }; }).filter((x: any) => x.recurso),
    ],
    grupos: listaGrupos, naoCopiados, metaPersonalizada,
  };
}

/**
 * Cria (ou reaproveita) na conta uma META PERSONALIZADA só com a ação da TAG TrueTrack e a seleciona na campanha (nível "campanha").
 * É assim que a campanha otimiza pela nossa TAG mesmo que a conta tenha outra ação de compra principal. Não mexe em nenhuma outra campanha.
 */
export async function aplicarMetaPersonalizada(acc: any, campaignId: string, nomeMeta: string, acaoId: string, opts: { validateOnly?: boolean } = {}): Promise<{ meta: string; criada: boolean }> {
  const cid = acc.customerId;
  const acaoRn = `customers/${cid}/conversionActions/${acaoId}`;
  const existentes: any[] = await gaqlForAccount(acc, `SELECT custom_conversion_goal.resource_name, custom_conversion_goal.name, custom_conversion_goal.conversion_actions FROM custom_conversion_goal WHERE custom_conversion_goal.status = 'ENABLED'`).catch(() => []);
  const goals = existentes.map((r) => r.customConversionGoal);
  const igual = goals.find((g) => (g.conversionActions || []).length === 1 && g.conversionActions[0] === acaoRn);
  const ops: any[] = [];
  let rn: string = igual?.resourceName;
  let nome = igual?.name || nomeMeta;
  if (!rn) {
    const nomes = new Set(goals.map((g) => g.name));
    nome = nomeMeta;
    for (let k = 2; nomes.has(nome); k++) nome = `${nomeMeta} ${k}`;
    rn = `customers/${cid}/customConversionGoals/-70`;
    ops.push({ customConversionGoalOperation: { create: { resourceName: rn, name: nome, conversionActions: [acaoRn], status: 'ENABLED' } } });
  }
  ops.push({ conversionGoalCampaignConfigOperation: { update: { resourceName: `customers/${cid}/conversionGoalCampaignConfigs/${campaignId}`, goalConfigLevel: 'CAMPAIGN', customConversionGoal: rn }, updateMask: 'goal_config_level,custom_conversion_goal' } });
  await mutateGoogleAds(acc, ops, { validateOnly: !!opts.validateOnly });
  return { meta: nome, criada: !igual };
}

/** Todos os vídeos da campanha, na ordem (grupo → anúncio → vídeo): é a lista que a tela mostra e que pode ser trocada. */
export function videosDaCampanha(m: ModeloCompleto): { id: string; titulo: string; grupo: string; anuncio: string }[] {
  return m.grupos.flatMap((g) => g.anuncios.flatMap((a) => a.videos.filter((v) => v.youtubeId).map((v) => ({ id: v.youtubeId as string, titulo: v.titulo || a.nome, grupo: g.nome, anuncio: a.nome }))));
}

export type AjustesCopia = { urlFinal?: string | null; videos?: { id: string; rotulo?: string }[] | null };

/**
 * Prepara a cópia para a conta de destino (sem mexer no molde lido): o que é recurso da conta de origem e não existe na outra sai
 * (segmentos de público que são listas de remarketing/personalizados) e os ajustes pedidos entram (página de destino nova, vídeos trocados
 * na mesma posição). Devolve o molde pronto e os avisos — é o MESMO molde que vira a campanha e que serve de "esperado" na conferência.
 */
export function prepararCopia(m: ModeloCompleto, mesmaConta: boolean, ajustes: AjustesCopia = {}): { modelo: ModeloCompleto; avisos: string[] } {
  const avisos: string[] = [...m.naoCopiados];
  const desconhecidaLigada = m.grupos.some((g) => g.anuncios.some((a) => a.automacoes.some((x) => SEM_CONFIGURAR.has(x.tipo) && x.status === 'OPTED_IN')));
  if (desconhecidaLigada) avisos.push('Otimização "desconhecida" do fim do anúncio: está ligada na original, mas a API não deixa copiar. Confira no anúncio novo.');
  let pos = 0;
  const grupos = m.grupos.map((g) => {
    let audiencias = g.audiencias;
    let criterios = g.criterios;
    if (!mesmaConta) {
      const presos = g.criterios.filter((k) => k.type === 'USER_LIST' || (k.type === 'AUDIENCE' && !g.audiencias.length));
      if (presos.length) avisos.push(`Grupo "${g.nome}": ${presos.length} público(s)/lista(s) de remarketing não vão (são da conta de origem) — adicione na conta nova`);
      criterios = g.criterios.filter((k) => k.type !== 'AUDIENCE' && k.type !== 'USER_LIST');
      audiencias = g.audiencias.map((aud: any) => {
        if (!aud || aud.erro) return aud;
        let cortados = 0;
        const dims: any[] = [];
        for (const d of aud.dimensions || []) {
          if (d.audienceSegments) {
            const todos = d.audienceSegments.segments || [];
            const ok = todos.filter((sg: any) => !(sg.userList || sg.customAudience || sg.combinedAudience));
            cortados += todos.length - ok.length;
            if (ok.length) dims.push({ audienceSegments: { segments: ok } });
          } else dims.push(d);
        }
        if (cortados) avisos.push(`Grupo "${g.nome}": ${cortados} segmento(s) do público "${aud.name}" (remarketing/personalizados) não vão: são da conta de origem`);
        return { ...aud, dimensions: dims };
      });
    }
    const anuncios = g.anuncios.map((a) => ({
      ...a,
      finalUrls: ajustes.urlFinal ? [ajustes.urlFinal] : a.finalUrls,
      videos: a.videos.map((v) => {
        const novo = ajustes.videos?.[pos++];
        return novo ? { ...v, youtubeId: novo.id, titulo: novo.rotulo || v.titulo } : v;
      }),
    }));
    return { ...g, audiencias, criterios, anuncios };
  });
  return { modelo: { ...m, grupos }, avisos };
}

/**
 * TESTE DE CRIATIVOS em cima da cópia completa: a campanha vem idêntica (todos os grupos, públicos, segmentação, lance, metas) e só os
 * anúncios mudam — em CADA grupo entra um anúncio por vídeo novo, com os textos, logo, chamada e página do primeiro anúncio daquele grupo.
 * (Antes o teste clonava só o primeiro grupo da campanha.)
 */
export function modeloParaTeste(m: ModeloCompleto, videos: { id: string; rotulo: string }[]): ModeloCompleto {
  const reserva = m.grupos.flatMap((g) => g.anuncios)[0];
  const grupos = m.grupos.map((g) => {
    const base = g.anuncios[0] || reserva;
    if (!base) return { ...g, anuncios: [] };
    return { ...g, anuncios: videos.map((v, i) => ({ ...base, id: `teste-${i}`, nome: v.rotulo, status: 'ENABLED', videos: [{ asset: '', youtubeId: v.id, titulo: v.rotulo }] })) };
  });
  return { ...m, grupos };
}

/** acaoTagId: a ação da TAG TrueTrack na conta de destino — com ela e uma meta personalizada na original, a cópia cria e seleciona a meta. */
export type PedidoCopia = { nome: string; orcamentoDia: number; ativar: boolean; acaoTagId?: string | null; tipoLance?: "MAX" | "CPA"; inicio?: string /* "AAAA-MM-DD HH:MM:SS", fuso da conta; só vale na criação */ };

export async function criarCopiaCompleta(acc: any, m: ModeloCompleto, p: PedidoCopia, opts: { validateOnly?: boolean; logoOverrideBase64?: string } = {}): Promise<{ campaignId: string; resourceName: string; grupos: number; anuncios: number; avisos: string[] }> {
  const totalAnuncios = m.grupos.reduce((s, g) => s + g.anuncios.length, 0);
  if (!m.grupos.length || !totalAnuncios) throw new Error('A campanha original não tem anúncio de vídeo Demand Gen para copiar.');
  const cid = acc.customerId;
  const mesmaConta = String(cid) === String(m.customerId);
  const T = { budget: `customers/${cid}/campaignBudgets/-1`, camp: `customers/${cid}/campaigns/-2` };
  const status = p.ativar ? 'ENABLED' : 'PAUSED';
  const ops: any[] = [];
  const avisos: string[] = [];

  ops.push({ campaignBudgetOperation: { create: { resourceName: T.budget, name: `${p.nome} — orçamento`, amountMicros: String(Math.round(p.orcamentoDia * 1_000_000)), deliveryMethod: 'STANDARD', explicitlyShared: false } } });
  const campanha: any = {
    resourceName: T.camp, name: p.nome, status, advertisingChannelType: 'DEMAND_GEN', campaignBudget: T.budget,
    trackingUrlTemplate: m.trackingUrlTemplate || undefined, finalUrlSuffix: m.finalUrlSuffix || undefined,
    containsEuPoliticalAdvertising: m.euPolitical || 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
  };
  if (m.geoType) campanha.geoTargetTypeSetting = { positiveGeoTargetType: m.geoType };
  if (p.inicio) campanha.startDateTime = p.inicio;
  if (m.upgradedTargeting != null) campanha.demandGenCampaignSettings = { upgradedTargeting: m.upgradedTargeting };
  const cpaMicros = m.targetCpaMicros;
  if (m.bidding === 'TARGET_CPA') campanha.targetCpa = { targetCpaMicros: cpaMicros };
  else if (m.bidding === 'MAXIMIZE_CONVERSION_VALUE') campanha.maximizeConversionValue = {};
  else campanha.maximizeConversions = cpaMicros ? { targetCpaMicros: cpaMicros } : {};
  ops.push({ campaignOperation: { create: campanha } });
  for (const c of m.criteriosCampanha) {
    if (c.tipo === 'DEVICE') { ops.push({ campaignCriterionOperation: { create: { campaign: T.camp, negative: c.negativo, device: { type: c.recurso }, ...(c.bidModifier != null ? { bidModifier: c.bidModifier } : {}) } } }); continue; }
    if (c.tipo === 'CARRIER') { ops.push({ campaignCriterionOperation: { create: { campaign: T.camp, negative: c.negativo, carrier: { carrierConstant: c.recurso } } } }); continue; }
    if (c.tipo === 'AD_SCHEDULE') {
      const [dia, hi, mi, hf, mf] = c.recurso.split('|');
      ops.push({ campaignCriterionOperation: { create: { campaign: T.camp, negative: c.negativo, adSchedule: { dayOfWeek: dia, startHour: Number(hi), startMinute: mi, endHour: Number(hf), endMinute: mf }, ...(c.bidModifier != null ? { bidModifier: c.bidModifier } : {}) } } });
      continue;
    }
    ops.push({ campaignCriterionOperation: { create: { campaign: T.camp, negative: c.negativo, ...(c.tipo === 'LOCATION' ? { location: { geoTargetConstant: c.recurso } } : { language: { languageConstant: c.recurso } }) } } });
  }

  // Assets compartilhados entre os anúncios: um por vídeo (ID do YouTube), um por logo, um por ação de chamada.
  let seq = 10;
  const videoRes = new Map<string, string>(), logoRes = new Map<string, string>(), ctaRes = new Map<string, string>();
  const videoAsset = (yid: string, nome: string) => {
    if (!videoRes.has(yid)) {
      const res = `customers/${cid}/assets/${-(seq++)}`;
      ops.push({ assetOperation: { create: { resourceName: res, name: nome.slice(0, 120), youtubeVideoAsset: { youtubeVideoId: yid } } } });
      videoRes.set(yid, res);
    }
    return videoRes.get(yid)!;
  };
  const LOGO_IA = '__logo_ia__'; // chave fixa: o logo gerado é um só, compartilhado por todos os anúncios da cópia
  const logoAsset = async (lg: { asset: string; url: string | null; nome: string | null }, j: number) => {
    if (opts.logoOverrideBase64) {
      if (!logoRes.has(LOGO_IA)) {
        const res = `customers/${cid}/assets/${-(seq++)}`;
        ops.push({ assetOperation: { create: { resourceName: res, name: 'Logo (IA)'.slice(0, 120), imageAsset: { data: opts.logoOverrideBase64 } } } });
        logoRes.set(LOGO_IA, res);
      }
      return logoRes.get(LOGO_IA)!;
    }
    if (mesmaConta) return lg.asset;
    if (!lg.url) throw new Error('Não consegui o endereço da imagem do logo na conta de origem para copiar.');
    if (!logoRes.has(lg.url)) {
      const resp = await fetch(lg.url);
      if (!resp.ok) throw new Error(`Não consegui baixar o logo da conta de origem (HTTP ${resp.status}).`);
      const dados = Buffer.from(await resp.arrayBuffer()).toString('base64');
      const res = `customers/${cid}/assets/${-(seq++)}`;
      ops.push({ assetOperation: { create: { resourceName: res, name: (lg.nome || `Logo ${j + 1}`).slice(0, 120), imageAsset: { data: dados } } } });
      logoRes.set(lg.url, res);
    }
    return logoRes.get(lg.url)!;
  };
  const ctaAsset = (cta: { asset: string; acao: string | null }) => {
    if (mesmaConta) return cta.asset;
    if (!cta.acao) { const av = 'não consegui ler a chamada para ação de um anúncio original: o anúncio novo fica sem ela'; if (!avisos.includes(av)) avisos.push(av); return null; }
    if (!ctaRes.has(cta.acao)) {
      const res = `customers/${cid}/assets/${-(seq++)}`;
      ops.push({ assetOperation: { create: { resourceName: res, callToActionAsset: { callToAction: cta.acao } } } });
      ctaRes.set(cta.acao, res);
    }
    return ctaRes.get(cta.acao)!;
  };

  const nomesAud = new Set<string>();
  let nAnuncios = 0;
  for (const [gi, g] of m.grupos.entries()) {
    const TG = `customers/${cid}/adGroups/${-(100 + gi)}`;
    const grupo: any = { resourceName: TG, campaign: T.camp, name: g.nome || `Grupo de anúncios ${gi + 1}`, status: g.status === 'PAUSED' ? 'PAUSED' : 'ENABLED' };
    if (Object.keys(g.canais).length) grupo.demandGenAdGroupSettings = { channelControls: { selectedChannels: g.canais } };
    if (g.otimizado != null) grupo.optimizedTargetingEnabled = g.otimizado;
    if (g.audienciaAgrupada != null) grupo.audienceSetting = { useAudienceGrouped: g.audienciaAgrupada };
    ops.push({ adGroupOperation: { create: grupo } });

    // "Público agrupado": idade/gênero/renda moram DENTRO do objeto Público; criados soltos, o Google recusa. Só o Público é recriado.
    const agrupado = !!g.audienciaAgrupada;
    for (const k of g.criterios) {
      if (agrupado && ['AGE_RANGE', 'GENDER', 'PARENTAL_STATUS', 'INCOME_RANGE'].includes(k.type)) continue;
      if (k.type === 'AUDIENCE' && g.audiencias.length) continue;
      const base: any = { adGroup: TG, negative: !!k.negative };
      if (k.type === 'AGE_RANGE') base.ageRange = { type: k.ageRange.type };
      else if (k.type === 'GENDER') base.gender = { type: k.gender.type };
      else if (k.type === 'PARENTAL_STATUS') base.parentalStatus = { type: k.parentalStatus.type };
      else if (k.type === 'INCOME_RANGE') base.incomeRange = { type: k.incomeRange.type };
      else if (k.type === 'AUDIENCE') base.audience = { audience: k.audience.audience };
      else if (k.type === 'USER_LIST') base.userList = { userList: k.userList.userList };
      // Demand Gen com "segmentação ampliada": local e idioma ficam no GRUPO de anúncios, não na campanha.
      else if (k.type === 'LOCATION' && k.location?.geoTargetConstant) base.location = { geoTargetConstant: k.location.geoTargetConstant };
      else if (k.type === 'LANGUAGE' && k.language?.languageConstant) base.language = { languageConstant: k.language.languageConstant };
      else continue;
      ops.push({ adGroupCriterionOperation: { create: base } });
    }
    g.audiencias.forEach((aud: any, i: number) => {
      if (!aud || aud.erro) { avisos.push(`Grupo "${g.nome}": não consegui ler um público do grupo original${aud?.erro ? ': ' + aud.erro : ''}`); return; }
      if (mesmaConta && aud.resourceName) { ops.push({ adGroupCriterionOperation: { create: { adGroup: TG, audience: { audience: aud.resourceName } } } }); return; }
      if (!(aud.dimensions || []).length) { avisos.push(`Grupo "${g.nome}": o público "${aud.name}" ficaria vazio na conta nova e não foi criado`); return; }
      const res = `customers/${cid}/audiences/${-(1000 + gi * 20 + i)}`;
      // O Google não aceita dois públicos com o mesmo nome na conta, e grupos diferentes costumam ter públicos com o mesmo nome:
      // o segundo em diante ganha o nome do grupo (e, se ainda repetir, um número).
      let nomeAud = `${String(aud.name).slice(0, 40)} — ${p.nome}`.slice(0, 110); // nome do público cortado: senão o corte de 110 come o nome da campanha e repete
      if (nomesAud.has(nomeAud)) nomeAud = `${aud.name} — ${g.nome} — ${p.nome}`.slice(0, 110);
      for (let k = 2; nomesAud.has(nomeAud); k++) nomeAud = `${aud.name} — ${p.nome}`.slice(0, 100) + ` #${k}`;
      nomesAud.add(nomeAud);
      ops.push({ audienceOperation: { create: { resourceName: res, name: nomeAud, ...(aud.description ? { description: aud.description } : {}), dimensions: aud.dimensions, ...(aud.exclusionDimension ? { exclusionDimension: aud.exclusionDimension } : {}) } } });
      ops.push({ adGroupCriterionOperation: { create: { adGroup: TG, audience: { audience: res } } } });
    });

    for (const a of g.anuncios) {
      const videos = a.videos.filter((v) => v.youtubeId).map((v) => ({ asset: videoAsset(v.youtubeId as string, v.titulo || a.nome || `Vídeo ${v.youtubeId}`) }));
      if (!videos.length) { avisos.push(`Grupo "${g.nome}": o anúncio "${a.nome}" não tem vídeo legível e não foi copiado`); continue; }
      const logosAd: any[] = [];
      for (const [j, lg] of a.logos.entries()) logosAd.push({ asset: await logoAsset(lg, j) });
      const ctasAd = a.ctas.map((c) => ctaAsset(c)).filter(Boolean).map((asset) => ({ asset }));
      // utm_source do anúncio: <código da conta de destino>-<anúncio>-MAX, o mesmo padrão dos anúncios da equipe (PF10-EB08-MAX).
      // O resto do modelo de rastreamento fica igual (campanha, grupo, anúncio e palavra vão pelos IDs).
      const tpl = a.trackingUrlTemplate ? comSck(a.trackingUrlTemplate.replace(/utm_source=[^&]*/, `utm_source=${utmSourceAnuncio(acc.label || cid, a.nome, p.tipoLance)}`)) : undefined;
      // Otimizações do anúncio: o Google liga sozinho (vídeo vertical, mais curto, texto da página) nos anúncios criados pela API.
      // A cópia repete EXATAMENTE o que a original tem em cada tipo que a API deixa configurar (ligado ou desligado).
      const automacoes = a.automacoes.filter((x) => !SEM_CONFIGURAR.has(x.tipo) && (x.status === 'OPTED_IN' || x.status === 'OPTED_OUT'))
        .map((x) => ({ assetAutomationType: x.tipo, assetAutomationStatus: x.status }));
      ops.push({
        adGroupAdOperation: {
          create: {
            adGroup: TG, status: a.status === 'PAUSED' ? 'PAUSED' : 'ENABLED',
            ...(automacoes.length ? { adGroupAdAssetAutomationSettings: automacoes } : {}),
            ad: {
              name: a.nome || undefined, finalUrls: a.finalUrls, trackingUrlTemplate: tpl,
              demandGenVideoResponsiveAd: {
                headlines: a.headlines, longHeadlines: a.longHeadlines, descriptions: a.descriptions, videos,
                logoImages: logosAd, businessName: a.businessName || undefined, callToActions: ctasAd.length ? ctasAd : undefined,
                breadcrumb1: a.breadcrumb1 || undefined, breadcrumb2: a.breadcrumb2 || undefined,
              },
            },
          },
        },
      });
      nAnuncios++;
    }
  }

  const data = await mutateGoogleAds(acc, ops, { validateOnly: !!opts.validateOnly });
  const campRes = (data?.mutateOperationResponses || []).find((r: any) => r.campaignResult)?.campaignResult?.resourceName || '';
  const campaignId = campRes.split('/').pop() || '';
  // Meta personalizada: passo à parte (a configuração de meta só existe depois que a campanha nasce). Se falhar, a campanha já existe:
  // avisa em vez de esconder, e diz onde acertar.
  if (!opts.validateOnly && campaignId && m.metaPersonalizada) {
    if (!p.acaoTagId) avisos.push('A campanha original usa uma meta personalizada, mas esta conta não tem a TAG TrueTrack: a cópia ficou com as metas padrão da conta.');
    else {
      try { await aplicarMetaPersonalizada(acc, campaignId, m.metaPersonalizada.nome, p.acaoTagId); }
      catch (e) { avisos.push('A campanha foi criada, mas não consegui criar/selecionar a meta personalizada com a TAG TrueTrack: ' + (e instanceof Error ? e.message : String(e)) + ' — selecione em Metas da campanha, no Google Ads.'); }
    }
  }
  return { campaignId, resourceName: campRes, grupos: m.grupos.length, anuncios: nAnuncios, avisos };
}
