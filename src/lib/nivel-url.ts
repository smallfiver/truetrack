// Nível das telas de campanha guardado na URL (?level=advertiser|campaign|adgroup|ad), igual à UTMify:
// recarregar a página ou mandar o link abre na mesma aba (Contas, Campanhas, Grupos, Anúncios).

export type NivelUrl = 'advertiser' | 'campaign' | 'adgroup' | 'ad';

/** Converte o ?level= no nível interno da tela; valor ausente ou estranho cai no padrão. */
export function lerNivel<T extends string>(mapa: Record<NivelUrl, T>, valor: string | null | undefined, padrao: T): T {
  return valor && Object.prototype.hasOwnProperty.call(mapa, valor) ? mapa[valor as NivelUrl] : padrao;
}

/** Caminho inverso: nível interno → valor do ?level=. */
export function nivelParaUrl<T extends string>(mapa: Record<NivelUrl, T>, nivel: T): NivelUrl {
  return (Object.keys(mapa) as NivelUrl[]).find((k) => mapa[k] === nivel) ?? 'campaign';
}

/** Lê o ?level= da barra de endereço (só no navegador). */
export function levelDaUrl(): string | null {
  return typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('level');
}

/** Troca o ?level= sem recarregar a página (o App Router aceita history.replaceState). */
export function gravarNivelNaUrl(level: NivelUrl) {
  if (typeof window === 'undefined') return;
  const u = new URL(window.location.href);
  u.searchParams.set('level', level);
  window.history.replaceState(window.history.state, '', u);
}

/** Roda uma ação por item, um de cada vez (as rotas de ação mudam um objeto por chamada), e junta as falhas. */
export async function emLote<T>(itens: T[], acao: (item: T) => Promise<void>): Promise<{ ok: number; falhas: { item: T; erro: string }[] }> {
  const falhas: { item: T; erro: string }[] = [];
  for (const item of itens) {
    try { await acao(item); } catch (e) { falhas.push({ item, erro: e instanceof Error ? e.message : String(e) }); }
  }
  return { ok: itens.length - falhas.length, falhas };
}

/** "Fixar" das ações em massa (UTMify): as linhas fixadas sobem para o topo, mantendo a ordem atual dentro de cada bloco. */
export function fixadasPrimeiro<T>(itens: T[], fixadas: string[], chave: (item: T) => string): T[] {
  if (!fixadas.length) return itens;
  const f = new Set(fixadas);
  return [...itens.filter((x) => f.has(chave(x))), ...itens.filter((x) => !f.has(chave(x)))];
}

/** Liga/desliga o fixar de um grupo de ids: se todos já estão fixados, solta; senão fixa os que faltam. */
export function alternarFixadas(fixadas: string[], ids: string[]): string[] {
  return ids.every((id) => fixadas.includes(id)) ? fixadas.filter((id) => !ids.includes(id)) : [...fixadas, ...ids.filter((id) => !fixadas.includes(id))];
}
