/**
 * "Novo teste": clona uma campanha Demand Gen que já roda (o molde) trocando só os vídeos.
 * Copia orçamento (ou o informado), lance, idioma/local, canais do grupo, público/idade/gênero e os
 * textos do primeiro anúncio; cria um anúncio por vídeo (assim cada criativo é medido separado).
 * Tudo numa chamada só (googleAds:mutate com ids temporários) — ou cria tudo, ou não cria nada.
 */
import { gaqlForAccount, mutateGoogleAds } from './google-ads-d1';
import { comSck, utmSourceAnuncio } from './utm-template';

export type Modelo = {
  customerId: string; campaignId: string; nome: string;
  orcamentoDia: number; bidding: string; targetCpaMicros: string | null;
  trackingUrlTemplate: string | null; finalUrlSuffix: string | null; geoType: string | null; euPolitical: string | null; upgradedTargeting: boolean | null;
  // AD_SCHEDULE: `recurso` guarda "DIA|hora início|min início|hora fim|min fim" (ex.: "MONDAY|5|ZERO|24|ZERO").
  criteriosCampanha: { tipo: 'LANGUAGE' | 'LOCATION' | 'DEVICE' | 'CARRIER' | 'AD_SCHEDULE'; recurso: string; negativo: boolean; bidModifier?: number | null }[];
  grupo: { nome: string; canais: Record<string, boolean>; otimizado: boolean | null; audienciaAgrupada: boolean | null; audiencias: any[]; criterios: any[] } | null;
  anuncio: {
    finalUrls: string[]; trackingUrlTemplate: string | null; headlines: any[]; longHeadlines: any[]; descriptions: any[];
    logoImages: any[]; businessName: any; callToActions: any[]; ctas: { asset: string; acao: string | null }[]; logos: { asset: string; url: string | null; nome: string | null }[]; breadcrumb1?: string; breadcrumb2?: string; videos: { asset: string; youtubeId?: string; titulo?: string }[];
  } | null;
};

const micros = (v: unknown) => Number(v || 0) / 1_000_000;

export async function lerModelo(acc: any, campaignId: string): Promise<Modelo> {
  const cid = acc.customerId;
  const [camp] = await gaqlForAccount(acc, `SELECT campaign.name, campaign.status, campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign.maximize_conversions.target_cpa_micros, campaign.target_cpa.target_cpa_micros, campaign.tracking_url_template, campaign.final_url_suffix, campaign.geo_target_type_setting.positive_geo_target_type, campaign.contains_eu_political_advertising, campaign.demand_gen_campaign_settings.upgraded_targeting, campaign_budget.amount_micros FROM campaign WHERE campaign.id = ${Number(campaignId)}`);
  if (!camp) throw new Error('Campanha-modelo não encontrada nesta conta.');
  if (camp.campaign.advertisingChannelType !== 'DEMAND_GEN') throw new Error('Por enquanto o Novo teste só clona campanhas Demand Gen.');

  const [crit, grupos, critGrupo, ads] = await Promise.all([
    gaqlForAccount(acc, `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.location.geo_target_constant, campaign_criterion.language.language_constant FROM campaign_criterion WHERE campaign.id = ${Number(campaignId)} AND campaign_criterion.type IN ('LANGUAGE','LOCATION')`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group.name, ad_group.status, ad_group.optimized_targeting_enabled, ad_group.audience_setting.use_audience_grouped, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.youtube_in_stream, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.youtube_in_feed, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.youtube_shorts, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.discover, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.gmail, ad_group.demand_gen_ad_group_settings.channel_controls.selected_channels.display FROM ad_group WHERE campaign.id = ${Number(campaignId)} AND ad_group.status = 'ENABLED' ORDER BY ad_group.id LIMIT 1`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group_criterion.type, ad_group_criterion.negative, ad_group_criterion.audience.audience, ad_group_criterion.user_list.user_list, ad_group_criterion.age_range.type, ad_group_criterion.gender.type, ad_group_criterion.parental_status.type, ad_group_criterion.income_range.type, ad_group_criterion.location.geo_target_constant, ad_group_criterion.language.language_constant FROM ad_group_criterion WHERE campaign.id = ${Number(campaignId)} AND ad_group_criterion.status != 'REMOVED' AND ad_group_criterion.type IN ('AGE_RANGE','GENDER','PARENTAL_STATUS','INCOME_RANGE','AUDIENCE','USER_LIST','LOCATION','LANGUAGE')`),
    gaqlForAccount(acc, `SELECT ad_group.id, ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.final_urls, ad_group_ad.ad.tracking_url_template, ad_group_ad.ad.demand_gen_video_responsive_ad.headlines, ad_group_ad.ad.demand_gen_video_responsive_ad.long_headlines, ad_group_ad.ad.demand_gen_video_responsive_ad.descriptions, ad_group_ad.ad.demand_gen_video_responsive_ad.videos, ad_group_ad.ad.demand_gen_video_responsive_ad.logo_images, ad_group_ad.ad.demand_gen_video_responsive_ad.business_name, ad_group_ad.ad.demand_gen_video_responsive_ad.call_to_actions, ad_group_ad.ad.demand_gen_video_responsive_ad.breadcrumb1, ad_group_ad.ad.demand_gen_video_responsive_ad.breadcrumb2 FROM ad_group_ad WHERE campaign.id = ${Number(campaignId)} AND ad_group_ad.status = 'ENABLED' AND ad_group_ad.ad.type = 'DEMAND_GEN_VIDEO_RESPONSIVE_AD' LIMIT 5`),
  ]);
  // Dispositivo (Smartphones, Computadores, Tablets, TV): no Demand Gen fica na CAMPANHA, como critério DEVICE com ajuste de lance
  // (0 = excluído; ex.: só Smartphones = DESKTOP, TABLET e CONNECTED_TV com 0 e MOBILE sem ajuste). Lido à parte: um erro aqui nunca derruba a cópia.
  const critDev: any[] = await gaqlForAccount(acc, `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.device.type, campaign_criterion.bid_modifier FROM campaign_criterion WHERE campaign.id = ${Number(campaignId)} AND campaign_criterion.type = 'DEVICE'`).catch(() => [] as any[]);
  // Redes (Wi-Fi / operadoras): critério CARRIER da campanha. "Wi-Fi" é carrierConstants/79999. Lido à parte, como o dispositivo.
  const critCar: any[] = await gaqlForAccount(acc, `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.carrier.carrier_constant FROM campaign_criterion WHERE campaign.id = ${Number(campaignId)} AND campaign_criterion.type = 'CARRIER'`).catch(() => [] as any[]);
  // Programação de anúncios (dias e horários): um critério por dia da semana.
  const critAg: any[] = await gaqlForAccount(acc, `SELECT campaign_criterion.type, campaign_criterion.negative, campaign_criterion.bid_modifier, campaign_criterion.ad_schedule.day_of_week, campaign_criterion.ad_schedule.start_hour, campaign_criterion.ad_schedule.start_minute, campaign_criterion.ad_schedule.end_hour, campaign_criterion.ad_schedule.end_minute FROM campaign_criterion WHERE campaign.id = ${Number(campaignId)} AND campaign_criterion.type = 'AD_SCHEDULE'`).catch(() => [] as any[]);
  const g = grupos[0];
  // Com "público agrupado" a segmentação (idade, gênero, renda, interesses…) mora dentro de objetos Público (audience) da conta: lê o que tem dentro.
  const refsAud: string[] = g ? critGrupo.filter((r: any) => r.adGroup.id === g.adGroup.id && r.adGroupCriterion.type === 'AUDIENCE').map((r: any) => r.adGroupCriterion.audience?.audience).filter(Boolean) : [];
  const audiencias: any[] = refsAud.length
    ? await gaqlForAccount(acc, `SELECT audience.resource_name, audience.name, audience.description, audience.dimensions, audience.exclusion_dimension FROM audience WHERE audience.resource_name IN (${refsAud.map((a) => `'${a}'`).join(',')})`).catch((e: any) => [{ erro: String(e?.message || e) }])
    : [];
  const ad = ads.find((a) => !g || a.adGroup.id === g.adGroup.id) || ads[0];
  const d = ad?.adGroupAd?.ad?.demandGenVideoResponsiveAd;
  const assetsVideo: string[] = (d?.videos || []).map((v: any) => v.asset);
  const titulos = assetsVideo.length ? await gaqlForAccount(acc, `SELECT asset.resource_name, asset.youtube_video_asset.youtube_video_id, asset.youtube_video_asset.youtube_video_title FROM asset WHERE asset.resource_name IN (${assetsVideo.map((a) => `'${a}'`).join(',')})`) : [];
  // Chamada para ação é um asset da conta ("Saiba mais" etc.): lê qual é a ação pra poder recriar em outra conta.
  const refsCta: string[] = (d?.callToActions || []).map((x: any) => x.asset).filter(Boolean);
  const ctaRows: any[] = refsCta.length ? await gaqlForAccount(acc, `SELECT asset.resource_name, asset.call_to_action_asset.call_to_action FROM asset WHERE asset.resource_name IN (${refsCta.map((x) => `'${x}'`).join(',')})`).catch(() => []) : [];
  // Logo é uma imagem da conta: guarda o endereço da imagem pra poder baixar e reenviar quando a cópia for para outra conta.
  const refsLogo: string[] = (d?.logoImages || []).map((x: any) => x.asset).filter(Boolean);
  const logoRows: any[] = refsLogo.length ? await gaqlForAccount(acc, `SELECT asset.resource_name, asset.name, asset.image_asset.full_size.url FROM asset WHERE asset.resource_name IN (${refsLogo.map((x) => `'${x}'`).join(',')})`).catch(() => []) : [];
  const c = camp.campaign;
  return {
    customerId: cid, campaignId, nome: c.name,
    orcamentoDia: micros(camp.campaignBudget?.amountMicros), bidding: c.biddingStrategyType,
    targetCpaMicros: c.maximizeConversions?.targetCpaMicros || c.targetCpa?.targetCpaMicros || null,
    trackingUrlTemplate: c.trackingUrlTemplate || null, finalUrlSuffix: c.finalUrlSuffix || null,
    geoType: c.geoTargetTypeSetting?.positiveGeoTargetType || null, euPolitical: c.containsEuPoliticalAdvertising || null,
    upgradedTargeting: c.demandGenCampaignSettings?.upgradedTargeting ?? null,
    criteriosCampanha: [
      ...crit.map((r) => ({ tipo: r.campaignCriterion.type, recurso: r.campaignCriterion.location?.geoTargetConstant || r.campaignCriterion.language?.languageConstant, negativo: !!r.campaignCriterion.negative })).filter((x) => x.recurso),
      ...critDev.map((r: any) => ({ tipo: 'DEVICE' as const, recurso: r.campaignCriterion.device?.type, negativo: !!r.campaignCriterion.negative, bidModifier: r.campaignCriterion.bidModifier ?? null })).filter((x: any) => x.recurso),
      ...critCar.map((r: any) => ({ tipo: 'CARRIER' as const, recurso: r.campaignCriterion.carrier?.carrierConstant, negativo: !!r.campaignCriterion.negative })).filter((x: any) => x.recurso),
      ...critAg.map((r: any) => { const s = r.campaignCriterion.adSchedule || {}; return { tipo: 'AD_SCHEDULE' as const, recurso: s.dayOfWeek ? `${s.dayOfWeek}|${s.startHour ?? 0}|${s.startMinute || 'ZERO'}|${s.endHour ?? 0}|${s.endMinute || 'ZERO'}` : '', negativo: !!r.campaignCriterion.negative, bidModifier: r.campaignCriterion.bidModifier ?? null }; }).filter((x: any) => x.recurso),
    ],
    grupo: g ? { nome: g.adGroup.name, canais: g.adGroup.demandGenAdGroupSettings?.channelControls?.selectedChannels || {}, otimizado: g.adGroup.optimizedTargetingEnabled ?? null, audienciaAgrupada: g.adGroup.audienceSetting?.useAudienceGrouped ?? null, audiencias: audiencias.map((r: any) => r.audience || r), criterios: critGrupo.filter((r) => r.adGroup.id === g.adGroup.id).map((r) => r.adGroupCriterion) } : null,
    anuncio: d ? {
      finalUrls: ad.adGroupAd.ad.finalUrls || [], trackingUrlTemplate: ad.adGroupAd.ad.trackingUrlTemplate || null,
      headlines: d.headlines || [], longHeadlines: d.longHeadlines || [], descriptions: d.descriptions || [], logoImages: d.logoImages || [],
      businessName: d.businessName || null, callToActions: d.callToActions || [], logos: refsLogo.map((x) => { const r = logoRows.find((y: any) => y.asset?.resourceName === x); return { asset: x, url: r?.asset?.imageAsset?.fullSize?.url || null, nome: r?.asset?.name || null }; }), ctas: refsCta.map((x) => ({ asset: x, acao: ctaRows.find((r: any) => r.asset?.resourceName === x)?.asset?.callToActionAsset?.callToAction || null })), breadcrumb1: d.breadcrumb1, breadcrumb2: d.breadcrumb2,
      videos: assetsVideo.map((a) => { const t = titulos.find((x) => x.asset.resourceName === a); return { asset: a, youtubeId: t?.asset?.youtubeVideoAsset?.youtubeVideoId, titulo: t?.asset?.youtubeVideoAsset?.youtubeVideoTitle }; }),
    } : null,
  };
}

/** Aceita ID puro, youtu.be/ID, youtube.com/watch?v=ID, /shorts/ID. */
export function youtubeId(s: string): string | null {
  const t = s.trim();
  const m = t.match(/(?:v=|youtu\.be\/|shorts\/|embed\/)([A-Za-z0-9_-]{11})/) || t.match(/^([A-Za-z0-9_-]{11})$/);
  return m ? m[1] : null;
}

/**
 * Prepara um molde lido na conta A pra ser criado na conta B. O que é recurso da conta de origem não
 * existe na outra e derrubaria a criação inteira (googleAds:mutate é atômico): públicos e listas de
 * remarketing (ad_group_criterion AUDIENCE/USER_LIST) e o logo (asset de imagem). Vídeo vai porque
 * criarTeste cria o asset de novo pelo ID do YouTube; país, idioma, idade, gênero e canais são globais.
 * Devolve o molde limpo e a lista do que ficou de fora, pra avisar quem está duplicando.
 */
export function modeloParaOutraConta(m: Modelo): { modelo: Modelo; avisos: string[] } {
  const avisos: string[] = [];
  const grupo = m.grupo ? { ...m.grupo, criterios: [...m.grupo.criterios] } : null;
  if (grupo) {
    // Público (audience) com idade/gênero/interesses é recriado na conta nova por criarTeste; só listas de remarketing e públicos personalizados ficam de fora.
    const presos = grupo.criterios.filter((k) => k.type === 'USER_LIST' || (k.type === 'AUDIENCE' && !grupo.audiencias.length));
    if (presos.length) avisos.push(`${presos.length} público(s)/lista(s) de remarketing não vão (são da conta de origem) — adicione na conta nova`);
    grupo.criterios = grupo.criterios.filter((k) => k.type !== 'AUDIENCE' && k.type !== 'USER_LIST');
  }
  const anuncio = m.anuncio ? { ...m.anuncio } : null;
  // O logo (imagem da conta de origem) é baixado e reenviado por criarTeste; por isso não sai mais do molde.
  return { modelo: { ...m, grupo, anuncio }, avisos };
}

export type PedidoTeste = { nome: string; orcamentoDia: number; videos: { id: string; rotulo: string }[]; ativar: boolean; targetCpa?: number | null };

export async function criarTeste(acc: any, m: Modelo, p: PedidoTeste, opts: { validateOnly?: boolean } = {}): Promise<{ campaignId: string; resourceName: string; anuncios: number; avisos: string[] }> {
  if (!m.anuncio) throw new Error('A campanha-modelo não tem anúncio de vídeo Demand Gen pra copiar os textos.');
  if (!p.videos.length) throw new Error('Informe pelo menos um vídeo.');
  const cid = acc.customerId;
  const T = { budget: `customers/${cid}/campaignBudgets/-1`, camp: `customers/${cid}/campaigns/-2`, grupo: `customers/${cid}/adGroups/-3` };
  const status = p.ativar ? 'ENABLED' : 'PAUSED';
  const ops: any[] = [];

  ops.push({ campaignBudgetOperation: { create: { resourceName: T.budget, name: `${p.nome} — orçamento`, amountMicros: String(Math.round(p.orcamentoDia * 1_000_000)), deliveryMethod: 'STANDARD', explicitlyShared: false } } });

  const campanha: any = {
    resourceName: T.camp, name: p.nome, status, advertisingChannelType: 'DEMAND_GEN', campaignBudget: T.budget,
    trackingUrlTemplate: m.trackingUrlTemplate || undefined, finalUrlSuffix: m.finalUrlSuffix || undefined,
    containsEuPoliticalAdvertising: m.euPolitical || 'DOES_NOT_CONTAIN_EU_POLITICAL_ADVERTISING',
  };
  if (m.geoType) campanha.geoTargetTypeSetting = { positiveGeoTargetType: m.geoType };
  if (m.upgradedTargeting != null) campanha.demandGenCampaignSettings = { upgradedTargeting: m.upgradedTargeting };
  const cpaMicros = p.targetCpa ? String(Math.round(p.targetCpa * 1_000_000)) : m.targetCpaMicros;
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

  const grupo: any = { resourceName: T.grupo, campaign: T.camp, name: m.grupo?.nome || 'Grupo de anúncios 1', status: 'ENABLED' };
  if (m.grupo && Object.keys(m.grupo.canais).length) grupo.demandGenAdGroupSettings = { channelControls: { selectedChannels: m.grupo.canais } };
  if (m.grupo?.otimizado != null) grupo.optimizedTargetingEnabled = m.grupo.otimizado;
  // "Público agrupado": a segmentação (idade, gênero, renda…) mora dentro de objetos Público da conta, e o Google NÃO aceita idade/gênero
  // criados soltos nesse modo ("Audience segment attachment is not allowed…"). Por isso a cópia recria o Público (mesmas dimensões) na conta
  // de destino e o anexa ao grupo; os critérios soltos que aparecem na leitura são só o espelho dele e não são criados.
  const agrupado = !!m.grupo?.audienciaAgrupada;
  if (m.grupo?.audienciaAgrupada != null) grupo.audienceSetting = { useAudienceGrouped: m.grupo.audienciaAgrupada };
  const avisos: string[] = [];
  ops.push({ adGroupOperation: { create: grupo } });

  for (const k of m.grupo?.criterios || []) {
    if (agrupado && ['AGE_RANGE', 'GENDER', 'PARENTAL_STATUS', 'INCOME_RANGE'].includes(k.type)) continue; // espelho do Público
    if (k.type === 'AUDIENCE' && m.grupo?.audiencias?.length) continue; // tratado abaixo, pelo objeto Público
    const base: any = { adGroup: T.grupo, negative: !!k.negative };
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

  // Públicos do grupo: na mesma conta anexa o mesmo objeto; em outra conta recria com as mesmas dimensões (menos listas/públicos personalizados).
  const mesmaConta = String(cid) === String(m.customerId);
  (m.grupo?.audiencias || []).forEach((aud: any, i: number) => {
    if (!aud || aud.erro) { avisos.push('não consegui ler um público do grupo original' + (aud?.erro ? ': ' + aud.erro : '')); return; }
    if (mesmaConta && aud.resourceName) { ops.push({ adGroupCriterionOperation: { create: { adGroup: T.grupo, audience: { audience: aud.resourceName } } } }); return; }
    const dims: any[] = [];
    let cortados = 0;
    for (const d of aud.dimensions || []) {
      if (d.audienceSegments) {
        const todos = d.audienceSegments.segments || [];
        const ok = todos.filter((sg: any) => !(sg.userList || sg.customAudience || sg.combinedAudience));
        cortados += todos.length - ok.length;
        if (ok.length) dims.push({ audienceSegments: { segments: ok } });
      } else dims.push(d);
    }
    if (cortados) avisos.push(`${cortados} segmento(s) do público "${aud.name}" (listas de remarketing/públicos personalizados) não vão: são da conta de origem`);
    if (!dims.length) { avisos.push(`o público "${aud.name}" ficaria vazio na conta nova e não foi criado`); return; }
    const res = `customers/${cid}/audiences/${-(50 + i)}`;
    ops.push({ audienceOperation: { create: { resourceName: res, name: `${aud.name} — ${p.nome}`.slice(0, 120), ...(aud.description ? { description: aud.description } : {}), dimensions: dims, ...(aud.exclusionDimension ? { exclusionDimension: aud.exclusionDimension } : {}) } } });
    ops.push({ adGroupCriterionOperation: { create: { adGroup: T.grupo, audience: { audience: res } } } });
  });

  const a = m.anuncio;
  // Logo: na mesma conta reaproveita a imagem; em outra conta baixa a imagem da origem e envia de novo (o anúncio exige pelo menos 1 logo).
  let logosAd: any[] = a.logoImages;
  if (!mesmaConta && a.logoImages?.length) {
    const novos: any[] = [];
    for (const [j, lg] of (a.logos || []).entries()) {
      if (!lg.url) throw new Error('Não consegui o endereço da imagem do logo na conta de origem para copiar.');
      const resp = await fetch(lg.url);
      if (!resp.ok) throw new Error(`Não consegui baixar o logo da conta de origem (HTTP ${resp.status}).`);
      const dados = Buffer.from(await resp.arrayBuffer()).toString('base64');
      const res = `customers/${cid}/assets/${-(40 + j)}`;
      ops.push({ assetOperation: { create: { resourceName: res, name: (lg.nome || `Logo ${j + 1}`).slice(0, 120), imageAsset: { data: dados } } } });
      novos.push({ asset: res });
    }
    logosAd = novos;
  }
  // Chamada para ação: na mesma conta reaproveita o asset; em outra conta recria com o mesmo texto de ação (ex.: LEARN_MORE).
  let ctasAd: any[] | undefined = a.callToActions?.length ? a.callToActions : undefined;
  if (!mesmaConta && a.callToActions?.length) {
    const novos: any[] = [];
    (a.ctas || []).forEach((cta, j) => {
      if (!cta.acao) { avisos.push('não consegui ler a chamada para ação do anúncio original: o anúncio novo fica sem ela'); return; }
      const res = `customers/${cid}/assets/${-(30 + j)}`;
      ops.push({ assetOperation: { create: { resourceName: res, callToActionAsset: { callToAction: cta.acao } } } });
      novos.push({ asset: res });
    });
    ctasAd = novos.length ? novos : undefined;
  }
  p.videos.forEach((v, i) => {
    const asset = `customers/${cid}/assets/${-(10 + i)}`;
    ops.push({ assetOperation: { create: { resourceName: asset, name: v.rotulo, youtubeVideoAsset: { youtubeVideoId: v.id } } } });
    // O utm_source do anúncio identifica o criativo (igual ao padrão que já roda): <campanha>-<criativo>-max
    const tpl = a.trackingUrlTemplate ? comSck(a.trackingUrlTemplate.replace(/utm_source=[^&]*/, `utm_source=${utmSourceAnuncio(acc.label || cid, v.rotulo)}`)) : undefined;
    const ad: any = {
      name: v.rotulo, finalUrls: a.finalUrls, trackingUrlTemplate: tpl,
      demandGenVideoResponsiveAd: {
        headlines: a.headlines, longHeadlines: a.longHeadlines, descriptions: a.descriptions, videos: [{ asset }],
        logoImages: logosAd, businessName: a.businessName || undefined, callToActions: ctasAd,
        breadcrumb1: a.breadcrumb1 || undefined, breadcrumb2: a.breadcrumb2 || undefined,
      },
    };
    ops.push({ adGroupAdOperation: { create: { adGroup: T.grupo, status: 'ENABLED', ad } } });
  });

  const data = await mutateGoogleAds(acc, ops, { validateOnly: !!opts.validateOnly });
  const campRes = (data?.mutateOperationResponses || []).find((r: any) => r.campaignResult)?.campaignResult?.resourceName || '';
  return { campaignId: campRes.split('/').pop() || '', resourceName: campRes, anuncios: p.videos.length, avisos };
}
