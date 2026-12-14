import { askJson } from '@/lib/ai';
import { gaqlForAccount } from '@/lib/google-ads-d1';
import type { ModeloCompleto } from '@/lib/google-ads-copia';
import type { Mercado } from '@/lib/mercados';
import { aplicarLocais } from '@/lib/ajustes-copia';
export { CARRIER_WIFI } from '@/lib/ajustes-copia';

// CLONAR PARA OUTRO MERCADO: troca o país e o idioma da campanha (criteriosCampanha) e, se pedido, traduz os textos dos anúncios com a IA.
// Mantém o sentido e as promessas do texto original (não inventa nem tira alegação), respeita os limites do Google Ads
// (título 30, título longo 90, descrição 90, nome da empresa 25) e avisa quando precisou encurtar. Vídeos e imagens NÃO são trocados.
const LIMITE = { headlines: 30, longHeadlines: 90, descriptions: 90, businessName: 25 } as const;
type Campo = keyof typeof LIMITE;

/** Confere no Google que o id é um PAÍS (e não uma cidade/região por engano) antes de criar qualquer coisa. */
export async function conferirPais(acc: any, mercado: Mercado) {
  const r: any[] = await gaqlForAccount(acc, `SELECT geo_target_constant.id, geo_target_constant.name, geo_target_constant.target_type FROM geo_target_constant WHERE geo_target_constant.id = ${Number(mercado.geo)}`).catch(() => []);
  const g = r[0]?.geoTargetConstant;
  if (!g) throw new Error(`O Google não reconheceu o país ${mercado.rotulo} (id ${mercado.geo}).`);
  if (String(g.targetType).toLowerCase() !== 'country') throw new Error(`O id ${mercado.geo} não é um país no Google (${g.name}).`);
  return String(g.name);
}

/** Troca país e idioma. Exclusões de local da original (negativas) saem: eram do mercado antigo. */
export function trocarMercado(m: ModeloCompleto, mercado: Mercado) {
  aplicarLocais(m, { paises: [mercado.geo], excluir: [], idiomas: [mercado.idioma] });
}

const textoDe = (v: any): string => (typeof v === 'string' ? v : String(v?.text ?? ''));
const comTexto = (v: any, t: string) => (typeof v === 'string' ? t : { ...v, text: t });
const corta = (t: string, max: number) => (t.length <= max ? t : (t.slice(0, max).replace(/\s+\S*$/, '') || t.slice(0, max)).trim());

/** Traduz todos os textos dos anúncios para o idioma do mercado. Devolve os avisos (o que foi encurtado, etc.). */
export async function traduzirTextos(m: ModeloCompleto, mercado: Mercado): Promise<string[]> {
  type Item = { chave: string; texto: string; max: number };
  const itens = new Map<string, Item>();
  const ver = (campo: Campo, v: any) => { const texto = textoDe(v).trim(); if (texto) itens.set(`${LIMITE[campo]}|${texto}`, { chave: `${LIMITE[campo]}|${texto}`, texto, max: LIMITE[campo] }); };
  for (const g of m.grupos) for (const a of g.anuncios) {
    a.headlines.forEach((x) => ver('headlines', x)); a.longHeadlines.forEach((x) => ver('longHeadlines', x)); a.descriptions.forEach((x) => ver('descriptions', x));
    if (a.businessName) ver('businessName', a.businessName);
  }
  const lista = [...itens.values()];
  if (!lista.length) return ['Não encontrei textos de anúncio para traduzir.'];

  const traduzido = new Map<string, string>();
  for (let i = 0; i < lista.length; i += 50) {
    const lote = lista.slice(i, i + 50);
    const r = await askJson<{ t: string[] }>(
      `Você traduz textos de anúncios do Google Ads de resposta direta para ${mercado.idiomaNome} (mercado: ${mercado.rotulo}). Regras: mantenha o SENTIDO, o tom e as promessas do original; não invente nem remova nenhuma alegação; escreva como um redator nativo, natural, sem tradução literal; cada tradução PRECISA ter no máximo "max" caracteres (conte os caracteres). Responda só com JSON: {"t": ["tradução 1", "tradução 2", ...]} na MESMA ordem e quantidade da entrada.`,
      JSON.stringify(lote.map((x) => ({ max: x.max, texto: x.texto }))), 4000
    );
    if (!Array.isArray(r.t) || r.t.length !== lote.length) throw new Error('A IA devolveu a tradução incompleta. Tente de novo.');
    lote.forEach((x, k) => traduzido.set(x.chave, String(r.t[k] ?? '').trim()));
  }

  let encurtados = 0, vazios = 0;
  const trad = (campo: Campo, v: any) => {
    const original = textoDe(v).trim();
    if (!original) return v;
    let t = traduzido.get(`${LIMITE[campo]}|${original}`) || '';
    if (!t) { vazios++; return v; }
    if (t.length > LIMITE[campo]) { t = corta(t, LIMITE[campo]); encurtados++; }
    return comTexto(v, t);
  };
  for (const g of m.grupos) for (const a of g.anuncios) {
    a.headlines = a.headlines.map((x) => trad('headlines', x));
    a.longHeadlines = a.longHeadlines.map((x) => trad('longHeadlines', x));
    a.descriptions = a.descriptions.map((x) => trad('descriptions', x));
    if (a.businessName) a.businessName = trad('businessName', a.businessName);
  }
  const avisos = [`Textos traduzidos para ${mercado.idiomaNome} pela IA (${lista.length} texto(s) únicos): leia antes de ativar.`];
  if (encurtados) avisos.push(`${encurtados} tradução(ões) passaram do limite do Google e foram encurtadas: confira se ainda fazem sentido.`);
  if (vazios) avisos.push(`${vazios} texto(s) ficaram no idioma original (a IA não devolveu tradução).`);
  avisos.push('Os vídeos e as imagens continuam os mesmos: se estiverem falados em outro idioma, troque os vídeos antes de ativar.');
  return avisos;
}

/**
 * Varia os textos dos anúncios UM POUCO, no MESMO idioma — não traduz, não reescreve do zero. Pensado para
 * subir a mesma oferta em outra conta sem repetir o anúncio 100% idêntico. Mantém a promessa, o mecanismo
 * e o tom do original; segue as diretrizes do Google Ads (nada agressivo, nada que o original já não dizia).
 */
export async function variarTextos(m: ModeloCompleto): Promise<string[]> {
  type Item = { chave: string; texto: string; max: number };
  const itens = new Map<string, Item>();
  const ver = (campo: Campo, v: any) => { const texto = textoDe(v).trim(); if (texto) itens.set(`${LIMITE[campo]}|${texto}`, { chave: `${LIMITE[campo]}|${texto}`, texto, max: LIMITE[campo] }); };
  for (const g of m.grupos) for (const a of g.anuncios) {
    a.headlines.forEach((x) => ver('headlines', x)); a.longHeadlines.forEach((x) => ver('longHeadlines', x));
    if (a.businessName) ver('businessName', a.businessName);
  }
  const lista = [...itens.values()];
  if (!lista.length) return ['Não encontrei título/nome de anúncio para variar.'];

  const variado = new Map<string, string>();
  for (let i = 0; i < lista.length; i += 50) {
    const lote = lista.slice(i, i + 50);
    const r = await askJson<{ t: string[] }>(
      `Você varia LEVEMENTE textos de anúncio do Google Ads (mesma oferta, conta diferente, para não repetir o anúncio 100% idêntico). Regras: NÃO traduza, NÃO mude o idioma; mantenha a MESMA promessa, o MESMO mecanismo e o MESMO tom do original — troque só algumas palavras ou a ordem, como outro redator escrevendo a mesma ideia; nunca invente alegação nova nem deixe mais agressivo (siga as diretrizes de anúncio do Google: sem promessa de resultado garantido, sem exagero); cada texto PRECISA ter no máximo "max" caracteres. Responda só com JSON: {"t": ["variação 1", "variação 2", ...]} na MESMA ordem e quantidade da entrada.`,
      JSON.stringify(lote.map((x) => ({ max: x.max, texto: x.texto }))), 4000
    );
    if (!Array.isArray(r.t) || r.t.length !== lote.length) throw new Error('A IA devolveu a variação incompleta. Tente de novo.');
    lote.forEach((x, k) => variado.set(x.chave, String(r.t[k] ?? '').trim()));
  }

  let encurtados = 0, vazios = 0;
  const var1 = (campo: Campo, v: any) => {
    const original = textoDe(v).trim();
    if (!original) return v;
    let t = variado.get(`${LIMITE[campo]}|${original}`) || '';
    if (!t) { vazios++; return v; }
    if (t.length > LIMITE[campo]) { t = corta(t, LIMITE[campo]); encurtados++; }
    return comTexto(v, t);
  };
  for (const g of m.grupos) for (const a of g.anuncios) {
    a.headlines = a.headlines.map((x) => var1('headlines', x));
    a.longHeadlines = a.longHeadlines.map((x) => var1('longHeadlines', x));
    if (a.businessName) a.businessName = var1('businessName', a.businessName);
  }
  const avisos = [`Título e nome da empresa variados pela IA (${lista.length} texto(s) únicos, mesmo idioma): leia antes de ativar.`];
  if (encurtados) avisos.push(`${encurtados} variação(ões) passaram do limite do Google e foram encurtadas.`);
  if (vazios) avisos.push(`${vazios} texto(s) ficaram como o original (a IA não devolveu variação).`);
  return avisos;
}

export type TextosLivres = { titulos?: string[]; titulos_longos?: string[]; descricoes?: string[]; empresa?: string };
/** Textos escritos por quem sobe (Subidor/MCP): trocam os da original em TODOS os anúncios. Campo vazio = fica o da original. */
export function aplicarTextosLivres(m: ModeloCompleto, t: TextosLivres | null | undefined): string[] {
  if (!t || typeof t !== 'object') return [];
  const lista = (v: unknown, campo: Campo) => {
    const l = (Array.isArray(v) ? v : []).map((x) => String(x || '').trim()).filter(Boolean).slice(0, 5);
    const longo = l.find((x) => x.length > LIMITE[campo]);
    if (longo) throw new Error(`Texto passa do limite do Google (${LIMITE[campo]} caracteres): "${longo}"`);
    return l;
  };
  const tit = lista(t.titulos, 'headlines'), lon = lista(t.titulos_longos, 'longHeadlines'), des = lista(t.descricoes, 'descriptions');
  const emp = String(t.empresa || '').trim();
  if (emp.length > LIMITE.businessName) throw new Error(`Nome da empresa passa de ${LIMITE.businessName} caracteres.`);
  if (!tit.length && !lon.length && !des.length && !emp) return [];
  const como = (modelo: unknown[], textos: string[]) => textos.map((x) => comTexto(modelo[0] ?? { text: '' }, x));
  for (const g of m.grupos) for (const a of g.anuncios) {
    if (tit.length) a.headlines = como(a.headlines, tit);
    if (lon.length) a.longHeadlines = como(a.longHeadlines, lon);
    if (des.length) a.descriptions = como(a.descriptions, des);
    if (emp) a.businessName = comTexto(a.businessName ?? { text: '' }, emp);
  }
  return [`Textos escritos na subida: ${[tit.length && `${tit.length} título(s)`, lon.length && `${lon.length} título(s) longo(s)`, des.length && `${des.length} descrição(ões)`, emp && `empresa "${emp}"`].filter(Boolean).join(', ')}.`];
}

/** Logo por link (https, imagem até 5 MB) → base64 para o criarCopiaCompleta. */
export async function logoDoLink(url: string): Promise<string> {
  if (!/^https:\/\//i.test(url)) throw new Error('O link do logo precisa começar com https://');
  const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!r.ok) throw new Error(`Não consegui baixar o logo (${r.status}).`);
  if (!/^image\//.test(r.headers.get('content-type') || '')) throw new Error('O link do logo não é uma imagem.');
  const buf = Buffer.from(await r.arrayBuffer());
  if (buf.length > 5 * 1024 * 1024) throw new Error('Logo maior que 5 MB.');
  return buf.toString('base64');
}
