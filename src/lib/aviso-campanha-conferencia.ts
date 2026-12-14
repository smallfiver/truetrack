import { gaqlForAccount } from '@/lib/google-ads-d1';

/**
 * Conferência da campanha RECÉM-CRIADA para o aviso do WhatsApp: relê no Google o que realmente nasceu
 * (lance e alvo, UTMs por anúncio, domínio da página, marcação automática, status dos anúncios).
 * Só lê. Se algo falhar, devolve o que conseguiu: o aviso nunca deixa de sair por causa disto.
 */
export type ConferenciaCampanha = {
  lance?: string;                 // ex.: "Maximizar conversões · CPA alvo R$ 40"
  dominio?: string;               // ex.: "meusite.com"
  paginaAbre?: boolean | null;    // null = não deu para testar
  paginaGtm?: boolean | null;
  anuncios: number;
  semUtm: number;                 // anúncios sem utm_campaign={campaignid}
  marcacaoAuto?: boolean;         // gclid ligado na conta
  status: Record<string, number>; // APPROVED, DISAPPROVED, UNKNOWN…
};

const LANCES: Record<string, string> = {
  MAXIMIZE_CONVERSIONS: 'Maximizar conversões',
  MAXIMIZE_CONVERSION_VALUE: 'Maximizar valor de conversão',
  TARGET_CPA: 'CPA desejado',
  TARGET_ROAS: 'ROAS desejado',
  TARGET_SPEND: 'Maximizar cliques',
  MANUAL_CPC: 'CPC manual',
  TARGET_IMPRESSION_SHARE: 'Parcela de impressões',
};

const brl = (micros: number) => `R$ ${(micros / 1_000_000).toFixed(2).replace('.', ',')}`;

export function dominioDe(url: string): string {
  try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; }
}

/** Abre a página como celular e vê se carrega e se tem GTM (mesmo teste do monitor da VPS). */
async function testarPagina(url: string): Promise<{ abre: boolean; gtm: boolean }> {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 13) Mobile' }, signal: ctl.signal, redirect: 'follow' });
    clearTimeout(t);
    const html = (await r.text()).slice(0, 600_000);
    return { abre: r.ok, gtm: html.includes('googletagmanager.com') || html.includes('GTM-') };
  } catch {
    return { abre: false, gtm: false };
  }
}

export async function conferirCampanhaNova(destino: any, campaignId: string): Promise<ConferenciaCampanha> {
  const out: ConferenciaCampanha = { anuncios: 0, semUtm: 0, status: {} };
  const id = String(campaignId).replace(/\D/g, '');
  if (!id) return out;

  let upper = '';
  try {
    const c = await gaqlForAccount(destino,
      'SELECT campaign.bidding_strategy_type, campaign.maximize_conversions.target_cpa_micros, campaign.target_cpa.target_cpa_micros, ' +
      'campaign.maximize_conversion_value.target_roas, campaign.target_roas.target_roas, campaign.tracking_url_template, campaign.final_url_suffix, ' +
      'customer.tracking_url_template, customer.final_url_suffix, customer.auto_tagging_enabled ' +
      `FROM campaign WHERE campaign.id = ${id}`);
    const camp = c?.[0]?.campaign || {}, cust = c?.[0]?.customer || {};
    const tipo = String(camp.biddingStrategyType || '');
    let lance = LANCES[tipo] || tipo.replace(/_/g, ' ').toLowerCase();
    const cpa = Number(camp.maximizeConversions?.targetCpaMicros || camp.targetCpa?.targetCpaMicros || 0);
    const roas = Number(camp.maximizeConversionValue?.targetRoas || camp.targetRoas?.targetRoas || 0);
    if (cpa > 0) lance += ` · CPA alvo ${brl(cpa)}`;
    if (roas > 0) lance += ` · ROAS alvo ${roas.toFixed(2).replace('.', ',')}`;
    if (tipo) out.lance = lance;
    out.marcacaoAuto = !!cust.autoTaggingEnabled;
    upper = [camp.trackingUrlTemplate, camp.finalUrlSuffix, cust.trackingUrlTemplate, cust.finalUrlSuffix].filter(Boolean).join(' ');
  } catch { /* segue sem lance */ }

  const urls = new Set<string>();
  try {
    const ads = await gaqlForAccount(destino,
      'SELECT ad_group_ad.ad.final_urls, ad_group_ad.ad.tracking_url_template, ad_group_ad.ad.final_url_suffix, ' +
      'ad_group.tracking_url_template, ad_group.final_url_suffix, ad_group_ad.policy_summary.approval_status ' +
      `FROM ad_group_ad WHERE campaign.id = ${id} AND ad_group_ad.status != 'REMOVED'`);
    for (const a of ads || []) {
      const ad = a.adGroupAd?.ad || {}, ag = a.adGroup || {};
      const tpl = [ad.trackingUrlTemplate, ad.finalUrlSuffix, ag.trackingUrlTemplate, ag.finalUrlSuffix, upper].filter(Boolean).join(' ');
      out.anuncios++;
      if (!tpl.includes('utm_campaign={campaignid}')) out.semUtm++;
      for (const u of ad.finalUrls || []) urls.add(String(u));
      const st = String(a.adGroupAd?.policySummary?.approvalStatus || 'UNKNOWN');
      out.status[st] = (out.status[st] || 0) + 1;
    }
  } catch { /* segue sem anúncios */ }

  const primeira = [...urls][0];
  if (primeira) {
    out.dominio = dominioDe(primeira);
    const p = await testarPagina(primeira);
    out.paginaAbre = p.abre;
    out.paginaGtm = p.gtm;
  } else {
    out.paginaAbre = null; out.paginaGtm = null;
  }
  return out;
}
