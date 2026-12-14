/**
 * Ajustes que a tela de duplicar/testar pede em cima do molde lido (sem tocar no Google):
 *   - LOCAL E IDIOMA escolhidos no painel (países, países excluídos, idiomas);
 *   - ESTRUTURA: quais grupos vão, grupos a mais (cópia de um que existe) e os anúncios de cada grupo (tirar, trocar o vídeo, adicionar).
 * O molde ajustado é o que vira a campanha E o que serve de "esperado" na conferência.
 */
import type { ModeloCompleto, GrupoCopia, AnuncioCopia } from './google-ads-copia';
import { youtubeId } from './google-ads-teste';
import { PAISES, IDIOMAS, BRASIL } from './locais-google';

/** "Wi-Fi" na segmentação de Redes do Google Ads (critério CARRIER). */
export const CARRIER_WIFI = 'carrierConstants/79999';
/** Programação padrão da oferta do Brasil: todos os dias, 05:00 a 00:00 (um critério por dia). */
const DIAS = ['MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY', 'SUNDAY'];
const AGENDA_BR = DIAS.map((d) => ({ tipo: 'AD_SCHEDULE' as const, recurso: `${d}|5|ZERO|24|ZERO`, negativo: false }));

export type Locais = { paises: string[]; excluir: string[]; idiomas: string[] };

/** Lê e confere o pedido de local/idioma da tela. null = manter igual à original. */
export function lerLocais(v: any): Locais | null {
  if (!v || typeof v !== 'object') return null;
  const ids = (l: unknown) => [...new Set((Array.isArray(l) ? l : []).map((x) => String(x).replace(/\D/g, '')).filter(Boolean))];
  const paises = ids(v.paises), excluir = ids(v.excluir).filter((x) => !paises.includes(x)), idiomas = ids(v.idiomas);
  // mundo: true = mundo todo por presença, só com as exclusões (padrão do espanhol; usado pelo Subidor/MCP).
  if (!paises.length && v.mundo !== true) throw new Error('Escolha pelo menos um país em "Local e idioma" (ou volte para "igual à original").');
  if (paises.length + excluir.length > 60) throw new Error('No máximo 60 países por campanha.');
  const ruimP = [...paises, ...excluir].find((x) => !PAISES.some((p) => p.id === x));
  if (ruimP) throw new Error(`País desconhecido (id ${ruimP}).`);
  const ruimI = idiomas.find((x) => !IDIOMAS.some((p) => p.id === x));
  if (ruimI) throw new Error(`Idioma desconhecido (id ${ruimI}).`);
  return { paises, excluir, idiomas };
}

/**
 * Troca local e idioma do molde. Entra no MESMO lugar da original: no grupo de anúncios (Demand Gen com "segmentação ampliada")
 * ou na campanha. Sem idioma escolhido = todos os idiomas.
 * Oferta só do BRASIL: Wi-Fi e programação 05:00–00:00 (as da original, se tiver; senão o padrão). Qualquer outro destino não leva
 * nenhuma das duas restrições.
 */
export function aplicarLocais(m: ModeloCompleto, l: Locais) {
  const antes = m.criteriosCampanha;
  const br = l.paises.length === 1 && l.paises[0] === BRASIL;
  const carrierOriginal = antes.filter((c) => c.tipo === 'CARRIER');
  const agendaOriginal = antes.filter((c) => c.tipo === 'AD_SCHEDULE');
  const noGrupo = m.upgradedTargeting === true || m.grupos.some((g) => g.criterios.some((k: any) => k.type === 'LOCATION' || k.type === 'LANGUAGE'));
  for (const g of m.grupos) {
    g.criterios = g.criterios.filter((k: any) => k.type !== 'LOCATION' && k.type !== 'LANGUAGE');
    if (noGrupo) g.criterios.push(
      ...l.paises.map((p) => ({ type: 'LOCATION', negative: false, location: { geoTargetConstant: `geoTargetConstants/${p}` } })),
      ...l.excluir.map((p) => ({ type: 'LOCATION', negative: true, location: { geoTargetConstant: `geoTargetConstants/${p}` } })),
      ...l.idiomas.map((i) => ({ type: 'LANGUAGE', negative: false, language: { languageConstant: `languageConstants/${i}` } })),
    );
  }
  m.criteriosCampanha = [
    // Dispositivo (ex.: só Smartphones) não depende do mercado: continua como na original.
    ...antes.filter((c) => c.tipo === 'DEVICE'),
    ...(noGrupo ? [] : [
      ...l.paises.map((p) => ({ tipo: 'LOCATION' as const, recurso: `geoTargetConstants/${p}`, negativo: false })),
      ...l.excluir.map((p) => ({ tipo: 'LOCATION' as const, recurso: `geoTargetConstants/${p}`, negativo: true })),
      ...l.idiomas.map((i) => ({ tipo: 'LANGUAGE' as const, recurso: `languageConstants/${i}`, negativo: false })),
    ]),
    ...(br ? (carrierOriginal.length ? carrierOriginal : [{ tipo: 'CARRIER' as const, recurso: CARRIER_WIFI, negativo: false }]) : []),
    ...(br ? (agendaOriginal.length ? agendaOriginal : AGENDA_BR) : []),
  ];
}

/** Local e idioma que o molde tem hoje (na campanha ou nos grupos), para a tela mostrar e começar a edição do ponto certo. */
export function locaisDoModelo(m: ModeloCompleto): Locais & { ondeFica: 'campanha' | 'grupo' } {
  const id = (r: string) => String(r || '').split('/').pop() || '';
  const camp = m.criteriosCampanha.filter((c) => c.tipo === 'LOCATION' || c.tipo === 'LANGUAGE');
  const grupo = (m.grupos[0]?.criterios || []).filter((k: any) => k.type === 'LOCATION' || k.type === 'LANGUAGE');
  if (!camp.length && grupo.length) return {
    ondeFica: 'grupo',
    paises: grupo.filter((k: any) => k.type === 'LOCATION' && !k.negative).map((k: any) => id(k.location?.geoTargetConstant)),
    excluir: grupo.filter((k: any) => k.type === 'LOCATION' && k.negative).map((k: any) => id(k.location?.geoTargetConstant)),
    idiomas: grupo.filter((k: any) => k.type === 'LANGUAGE').map((k: any) => id(k.language?.languageConstant)),
  };
  return {
    ondeFica: 'campanha',
    paises: camp.filter((c) => c.tipo === 'LOCATION' && !c.negativo).map((c) => id(c.recurso)),
    excluir: camp.filter((c) => c.tipo === 'LOCATION' && c.negativo).map((c) => id(c.recurso)),
    idiomas: camp.filter((c) => c.tipo === 'LANGUAGE').map((c) => id(c.recurso)),
  };
}

/** A campanha por grupos e anúncios, para a tela montar a lista editável. `de` = posição no molde lido. */
export function estruturaDoModelo(m: ModeloCompleto) {
  return m.grupos.map((g, gi) => ({
    de: gi, nome: g.nome, status: g.status,
    anuncios: g.anuncios.map((a, ai) => ({ de: ai, nome: a.nome, status: a.status, videoId: a.videos.find((v) => v.youtubeId)?.youtubeId || '', nVideos: a.videos.length })),
  }));
}

export type PedidoEstrutura = { grupos: { de: number; nome?: string; anuncios: { de?: number; link: string; nome?: string }[] }[] };

/**
 * Monta os grupos e anúncios pedidos na tela.
 *   - grupo: cópia do grupo `de` do molde (mesmo público, canais e segmentação). O mesmo `de` pode aparecer mais de uma vez = grupo a mais.
 *   - anúncio: textos, logo, chamada e página do anúncio `de` daquele grupo (ou do primeiro anúncio do grupo); o vídeo é o `link`.
 *     Mesmo vídeo e mesma posição da original = o anúncio vai idêntico (inclusive pausado, se estava).
 */
export function aplicarEstrutura(m: ModeloCompleto, p: PedidoEstrutura): { modelo: ModeloCompleto; avisos: string[] } {
  const pedidos = Array.isArray(p?.grupos) ? p.grupos : [];
  if (!pedidos.length) throw new Error('A campanha precisa de pelo menos um grupo de anúncios.');
  if (pedidos.length > 20) throw new Error('No máximo 20 grupos de anúncios por campanha.');
  const reserva = m.grupos.flatMap((g) => g.anuncios)[0];
  const nomes = new Set<string>();
  const usados = new Set<string>();
  let total = 0;
  const grupos: GrupoCopia[] = pedidos.map((pg, i) => {
    const base = m.grupos[Number(pg.de)];
    if (!base) throw new Error(`Grupo ${i + 1}: o grupo de origem não existe na campanha original.`);
    // O Google não aceita dois grupos com o mesmo nome na campanha.
    let nome = String(pg.nome || base.nome || `Grupo de anúncios ${i + 1}`).trim().slice(0, 200) || `Grupo de anúncios ${i + 1}`;
    for (let k = 2; nomes.has(nome.toLowerCase()); k++) nome = `${String(pg.nome || base.nome).trim().slice(0, 190)} (${k})`;
    nomes.add(nome.toLowerCase());
    const lista = Array.isArray(pg.anuncios) ? pg.anuncios : [];
    if (!lista.length) throw new Error(`O grupo "${nome}" ficou sem anúncio: adicione pelo menos um vídeo ou tire o grupo.`);
    if (lista.length > 30) throw new Error(`O grupo "${nome}" tem mais de 30 anúncios.`);
    const anuncios: AnuncioCopia[] = lista.map((pa, j) => {
      const modeloAd = base.anuncios[Number(pa.de ?? 0)] || base.anuncios[0] || reserva;
      if (!modeloAd) throw new Error('A campanha original não tem anúncio de vídeo para servir de molde.');
      const vid = youtubeId(String(pa.link || ''));
      if (!vid) throw new Error(`Grupo "${nome}", anúncio ${j + 1}: link de vídeo inválido ("${String(pa.link || '').slice(0, 60)}"). Use o link do YouTube.`);
      const original = modeloAd.videos.find((v) => v.youtubeId)?.youtubeId === vid;
      const chave = `${i}:${pa.de ?? 0}:${vid}`;
      const intacto = original && pa.de != null && base.anuncios[Number(pa.de)] === modeloAd && !usados.has(chave) && (!pa.nome || pa.nome.trim() === modeloAd.nome);
      usados.add(chave);
      total++;
      if (intacto) return { ...modeloAd };
      const nomeAd = String(pa.nome || '').trim().slice(0, 60) || (original ? modeloAd.nome : `V${j + 1}`);
      return { ...modeloAd, id: `novo-${i}-${j}`, nome: nomeAd, status: 'ENABLED', videos: original ? modeloAd.videos : [{ asset: '', youtubeId: vid, titulo: nomeAd }] };
    });
    return { ...base, id: `grupo-${i}`, nome, criterios: [...base.criterios], anuncios };
  });
  if (total > 150) throw new Error('No máximo 150 anúncios por campanha.');
  const avisos: string[] = [];
  const repetidos = pedidos.length - new Set(pedidos.map((g) => Number(g.de))).size;
  if (repetidos > 0) avisos.push(`${repetidos} grupo(s) a mais nasceram como cópia de um grupo da original (mesmo público e segmentação): ajuste o público no Google Ads se quiser diferenciar.`);
  return { modelo: { ...m, grupos }, avisos };
}
