// Montagem de links das abas UTMs (Gerar UTMs orgânicas) e Testes das Integrações, no formato da UTMify.
// Sem rede e sem banco: só junta a URL com os parâmetros. Teste: npx tsx scripts/teste-utm-organica.ts

export const CAMPOS_UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;
export type CampoUtm = (typeof CAMPOS_UTM)[number];
export type ParamExtra = { nome: string; valor: string };

/** Junta a URL com os parâmetros (vazios ficam de fora). Parâmetro já presente na URL é trocado, não duplicado. */
export function juntarParametros(url: string, params: [string, string][]): string {
  const base = url.trim();
  if (!base) return '';
  const [semHash, hash = ''] = base.split('#', 2);
  const [caminho, busca = ''] = semHash.split('?', 2);
  const novos = params.map(([k, v]) => [k.trim(), v.trim()] as const).filter(([k, v]) => k && v);
  const trocados = new Set(novos.map(([k]) => k));
  const antigos = busca.split('&').filter((p) => p && !trocados.has(decodeURIComponent(p.split('=')[0])));
  const partes = [...antigos, ...novos.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)];
  return caminho + (partes.length ? `?${partes.join('&')}` : '') + (hash ? `#${hash}` : '');
}

/** "Gerar URL" das UTMs orgânicas. Devolve '' sem URL ou sem utm_source (obrigatório, como na UTMify). */
export function montarUrlOrganica(url: string, utms: Partial<Record<CampoUtm, string>>, extras: ParamExtra[] = []): string {
  if (!url.trim() || !utms.utm_source?.trim()) return '';
  return juntarParametros(url, [...CAMPOS_UTM.map((k) => [k, utms[k] || ''] as [string, string]), ...extras.map((e) => [e.nome, e.valor] as [string, string])]);
}

/** Link da aba Testes: a página com UTMs de teste, para seguir o funil e conferir a visita/venda no painel. */
export function montarLinkDeTeste(url: string, fonte: string): string {
  if (!/^https?:\/\//i.test(url.trim())) return '';
  return juntarParametros(url, [['utm_source', fonte || 'teste'], ['utm_medium', 'teste'], ['utm_campaign', 'teste-truetrack']]);
}
