// Modelo de UTM das campanhas (o mesmo de /api/utm-padrao) — compartilhado com "Configurar Google Ads da oferta".
export const UTM_DEFAULT_TEMPLATE =
  '{lpurl}?utm_source={nome}&utm_campaign={campaignid}&utm_medium={adgroupid}&utm_content={creative}&utm_term={placement}::{keyword}&keyword={keyword}&device={device}&network={network}';

// "PF400 - PDG-07 | 28.08.2026 MAX" -> "PF400-PDG-07-28.08.2026-MAX"
export function utmSlug(name: string) {
  return (name || '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[|]/g, ' ').replace(/[^A-Za-z0-9.\-_ ]/g, '')
    .trim().replace(/[\s-]+/g, '-');
}
/**
 * Código da conta no utm_source dos anúncios: "C4-PF10" / "PF10-C5" / "PF-16" / "PRF-10" → "PF10".
 * É o padrão que a equipe já usa nos anúncios ("PF10-EB08-MAX"). Rótulo sem número de PF: o próprio rótulo, limpo.
 */
export function utmCodigoConta(label: string) {
  const m = String(label || '').toUpperCase().match(/PR?F-?\s*(\d+)/);
  return m ? `PF${m[1]}` : utmSlug(String(label || 'CONTA')).toUpperCase();
}
/**
 * utm_source de um anúncio Demand Gen: <código da conta>-<nome do criativo>-MAX, com o nome do criativo como foi enviado
 * (hífens mantidos; espaço vira hífen). Ex.: conta PF12-MASTER + "PDM-01-FB-EXT10" → PF12-PDM-01-FB-EXT10-MAX.
 * Só vale para campanhas criadas daqui pra frente: as que já rodam não são alteradas.
 */
export function utmSourceAnuncio(labelConta: string, nomeAnuncio: string, tipo: "MAX" | "CPA" = "MAX") {
  const anuncio = String(nomeAnuncio || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^A-Za-z0-9-\s]/g, '').trim().replace(/[\s-]+/g, '-').replace(/^-|-$/g, '') || 'AD';
  return `${utmCodigoConta(labelConta)}-${anuncio}-${tipo}`;
}
/** Garante o "&sck=sck" no fim do modelo de rastreamento (padrão da equipe). */
export const comSck = (tpl: string) => (/[?&]sck=/.test(tpl) ? tpl : `${tpl}&sck=sck`);
export const utmBuild = (template: string, campaignName: string) => template.replace(/\{nome\}/g, utmSlug(campaignName));
/** O que uma etiqueta precisa ter pra venda casar com campanha/grupo/anúncio. */
export const utmCompleta = (t: string) => ['utm_campaign={campaignid}', 'utm_medium={adgroupid}', 'utm_content={creative}'].every((k) => t.includes(k));
