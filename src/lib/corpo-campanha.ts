/**
 * "Corpo" da campanha: tudo que a duplicação copia, em linhas legíveis, por seção. Serve para duas coisas:
 *   1. PRÉVIA — mostrar a campanha por dentro ANTES de criar a cópia;
 *   2. CONFERÊNCIA — depois de criar, reler a campanha nova e comparar com o que era para ser criado.
 * A conferência ignora o que muda de propósito (nome, orçamento digitado e o utm_source do modelo de rastreamento).
 */
import type { ModeloPesquisa } from './google-ads-pesquisa';
import type { Modelo } from './google-ads-teste';
import type { ModeloCompleto } from './google-ads-copia';
import { nomePais, nomeIdioma } from './locais-google';

export type Corpo = { secoes: { titulo: string; linhas: string[] }[] };

const DISPOSITIVO: Record<string, string> = { MOBILE: 'Smartphones', DESKTOP: 'Computadores', TABLET: 'Tablets', CONNECTED_TV: 'TVs' };
const DIA: Record<string, string> = { MONDAY: 'seg', TUESDAY: 'ter', WEDNESDAY: 'qua', THURSDAY: 'qui', FRIDAY: 'sex', SATURDAY: 'sáb', SUNDAY: 'dom' };
const MINUTO: Record<string, string> = { ZERO: '00', FIFTEEN: '15', THIRTY: '30', FORTY_FIVE: '45' };
/** Um critério da campanha em português (local, idioma, dispositivo, rede, horário). */
function linhaCriterio(c: Modelo['criteriosCampanha'][number]): string {
  const neg = c.negativo ? 'EXCLUÍDO ' : '';
  if (c.tipo === 'LOCATION') return `${neg}local: ${nomePais(c.recurso)}`;
  if (c.tipo === 'LANGUAGE') return `${neg}idioma: ${nomeIdioma(c.recurso)}`;
  if (c.tipo === 'DEVICE') return `dispositivo: ${DISPOSITIVO[c.recurso] || c.recurso}${c.bidModifier === 0 ? ' (excluído)' : c.bidModifier != null && c.bidModifier !== 1 ? ` (lance x${c.bidModifier})` : ''}`;
  if (c.tipo === 'CARRIER') return `${neg}rede: ${c.recurso === 'carrierConstants/79999' ? 'Wi-Fi' : c.recurso}`;
  const [d, hi, mi, hf, mf] = c.recurso.split('|');
  return `horário: ${DIA[d] || d} ${String(hi).padStart(2, '0')}:${MINUTO[mi] || '00'}–${String(hf).padStart(2, '0')}:${MINUTO[mf] || '00'}`;
}

const reais = (n: number) => 'R$ ' + n.toFixed(2).replace('.', ',');
const microsReais = (m: string | null | undefined) => (m ? reais(Number(m) / 1_000_000) : '—');
const sn = (v: boolean | null) => (v == null ? '—' : v ? 'sim' : 'não');
const semUtmSource = (t: string | null | undefined) => (t ? t.replace(/utm_source=[^&]*/, 'utm_source=…') : '—');
const MATCH: Record<string, string> = { EXACT: 'exata', PHRASE: 'frase', BROAD: 'ampla' };
const palavra = (texto: string, match: string, negativo: boolean) => `${negativo ? 'NEGATIVA ' : ''}[${MATCH[match] || match.toLowerCase()}] ${texto}`;

const BIDDING_CONHECIDOS = new Set(['TARGET_CPA', 'MAXIMIZE_CONVERSIONS', 'MAXIMIZE_CONVERSION_VALUE', 'TARGET_ROAS', 'TARGET_SPEND', 'MANUAL_CPC']);
/** O tipo de lance que a cópia realmente usa: portfólio ou tipo desconhecido viram "Maximizar conversões". */
export const lanceEfetivoPesquisa = (m: ModeloPesquisa) => (m.portfolio || !BIDDING_CONHECIDOS.has(m.bidding) ? 'MAXIMIZE_CONVERSIONS' : m.bidding);

export function corpoPesquisa(m: ModeloPesquisa): Corpo {
  const lance = lanceEfetivoPesquisa(m);
  const alvo = lance === 'TARGET_CPA' || lance === 'MAXIMIZE_CONVERSIONS' ? m.targetCpaMicros : lance === 'TARGET_SPEND' ? m.cpcTetoMicros : null;
  const roas = lance === 'TARGET_ROAS' || lance === 'MAXIMIZE_CONVERSION_VALUE' ? m.targetRoas : null;
  const secoes: Corpo['secoes'] = [
    {
      titulo: 'Campanha',
      linhas: [
        `Nome: ${m.nome}`, `Orçamento por dia: ${reais(m.orcamentoDia)}`,
        `Estratégia de lance: ${lance}${alvo ? ` (${lance === 'TARGET_SPEND' ? 'teto de CPC' : 'CPA alvo'} ${microsReais(alvo)})` : ''}${roas ? ` (ROAS alvo ${roas})` : ''}`,
        `Redes: Pesquisa Google ${sn(m.rede.google)} · parceiros de pesquisa ${sn(m.rede.parceiros)} · Display ${sn(m.rede.display)}`,
        `Tipo de local: ${m.geoPositivo || '—'}`, `Modelo de rastreamento: ${semUtmSource(m.trackingUrlTemplate)}`, `Sufixo da URL final: ${m.finalUrlSuffix || '—'}`,
      ],
    },
    {
      titulo: 'Local e idioma',
      linhas: m.criterios.filter((c) => c.tipo !== 'KEYWORD').map((c) => `${c.negativo ? 'EXCLUÍDO ' : ''}${c.tipo === 'LOCATION' ? 'local' : 'idioma'}: ${c.recurso}`),
    },
    { titulo: 'Palavras negativas da campanha', linhas: m.criterios.filter((c) => c.tipo === 'KEYWORD').map((c) => palavra(String(c.texto), String(c.match), true)) },
  ];
  m.grupos.forEach((g, i) => {
    secoes.push({ titulo: `Grupo ${i + 1} — ${g.nome}`, linhas: [`Lance do grupo (CPC): ${microsReais(g.cpcMicros)}`, `Palavras-chave: ${g.palavras.length} · Anúncios: ${g.anuncios.length}`] });
    secoes.push({ titulo: `Grupo ${i + 1} — palavras-chave`, linhas: g.palavras.map((p) => palavra(p.texto, p.match, p.negativo) + (p.cpcMicros ? ` · lance ${microsReais(p.cpcMicros)}` : '')) });
    g.anuncios.forEach((a, j) => {
      const fx = (x: { text: string; pinnedField?: string }) => x.text + (x.pinnedField ? ` (fixo: ${x.pinnedField})` : '');
      secoes.push({
        titulo: `Grupo ${i + 1} — anúncio ${j + 1}`,
        linhas: [
          `URL final: ${a.finalUrls.join(', ') || '—'}`, `Caminho: ${[a.path1, a.path2].filter(Boolean).join(' / ') || '—'}`, `Rastreamento do anúncio: ${semUtmSource(a.trackingUrlTemplate)}`,
          ...a.headlines.map((h) => 'Título: ' + fx(h)), ...a.descriptions.map((d) => 'Descrição: ' + fx(d)),
        ],
      });
    });
  });
  return { secoes };
}

/** Público (audience) em português: idade, gênero, renda, situação parental e segmentos. */
function descreverPublico(a: any): string {
  if (a.erro) return 'não consegui ler: ' + a.erro;
  const partes: string[] = [];
  for (const d of a.dimensions || []) {
    if (d.age) partes.push('idade ' + (d.age.ageRanges || []).map((r: any) => `${r.minAge ?? ''}${r.maxAge ? '–' + r.maxAge : '+'}`).join(', ') + (d.age.includeUndetermined ? ' (+ desconhecida)' : ''));
    else if (d.gender) partes.push('gênero ' + (d.gender.genders || []).slice().sort().join(', ') + (d.gender.includeUndetermined ? ' (+ desconhecido)' : ''));
    else if (d.parentalStatus) partes.push('situação parental ' + (d.parentalStatus.parentalStatuses || []).slice().sort().join(', '));
    else if (d.householdIncome) partes.push('renda ' + (d.householdIncome.incomeRanges || []).slice().sort().join(', '));
    else if (d.audienceSegments) partes.push(`${(d.audienceSegments.segments || []).length} segmento(s)`);
    else partes.push(JSON.stringify(d).slice(0, 120));
  }
  if (a.exclusionDimension) partes.push('com exclusões');
  return partes.join(' · ') || 'vazio';
}

export function corpoDemandGen(m: Modelo, totalAnuncios?: number): Corpo {
  const g = m.grupo;
  const a = m.anuncio;
  const cri = (t: string) => (g?.criterios || []).filter((k: any) => k.type === t);
  const txt = (l: any[]) => (l || []).map((x: any) => String(x.text ?? x)).filter(Boolean);
  const secoes: Corpo['secoes'] = [
    {
      titulo: 'Campanha',
      linhas: [
        `Nome: ${m.nome}`, `Orçamento por dia: ${reais(m.orcamentoDia)}`,
        `Estratégia de lance: ${m.bidding}${m.targetCpaMicros ? ` (CPA alvo ${microsReais(m.targetCpaMicros)})` : ''}`,
        `Tipo de local: ${m.geoType || '—'}`, `Segmentação ampliada: ${sn(m.upgradedTargeting)}`,
        `Modelo de rastreamento: ${semUtmSource(m.trackingUrlTemplate)}`, `Sufixo da URL final: ${m.finalUrlSuffix || '—'}`,
      ],
    },
    { titulo: 'Local, idioma e segmentação da campanha', linhas: m.criteriosCampanha.map(linhaCriterio) },
    {
      titulo: 'Grupo de anúncios',
      linhas: [
        `Nome: ${g?.nome || '—'}`, `Canais: ${Object.entries(g?.canais || {}).filter(([, v]) => v).map(([k]) => k).join(', ') || '—'}`, `Segmentação otimizada: ${sn(g?.otimizado ?? null)}`, `Público agrupado: ${sn(g?.audienciaAgrupada ?? null)}`,
        ...(g?.audienciaAgrupada ? [] : [
          ...cri('AGE_RANGE').map((k: any) => `${k.negative ? 'EXCLUÍDA ' : ''}idade: ${k.ageRange?.type}`), ...cri('GENDER').map((k: any) => `${k.negative ? 'EXCLUÍDO ' : ''}gênero: ${k.gender?.type}`),
          ...cri('PARENTAL_STATUS').map((k: any) => `${k.negative ? 'EXCLUÍDO ' : ''}situação parental: ${k.parentalStatus?.type}`), ...cri('INCOME_RANGE').map((k: any) => `${k.negative ? 'EXCLUÍDA ' : ''}renda: ${k.incomeRange?.type}`),
        ]),
        ...cri('LOCATION').map((k: any) => `${k.negative ? 'EXCLUÍDO ' : ''}local: ${nomePais(k.location?.geoTargetConstant)}`), ...cri('LANGUAGE').map((k: any) => `idioma: ${nomeIdioma(k.language?.languageConstant)}`),
        ...(cri('AUDIENCE').length + cri('USER_LIST').length ? [`Públicos/listas: ${cri('AUDIENCE').length + cri('USER_LIST').length}`] : []),
        ...((g?.audiencias || []) as any[]).map((a) => `Público "${String(a.name || '?').replace(/ — .*$/, '')}": ${descreverPublico(a)}`),
      ],
    },
    {
      titulo: 'Anúncio',
      linhas: a ? [
        `URL final: ${a.finalUrls.join(', ') || '—'}`, `Nome da empresa: ${a.businessName?.text || a.businessName || '—'}`,
        `Chamada para ação: ${(a.ctas || []).map((c) => c.acao || '?').join(', ') || '—'}`,
        `Logo: ${a.logoImages?.length ? a.logoImages.length + ' imagem(ns)' : 'nenhuma'}`,
        ...txt(a.headlines).map((t) => 'Título: ' + t), ...txt(a.longHeadlines).map((t) => 'Título longo: ' + t), ...txt(a.descriptions).map((t) => 'Descrição: ' + t),
        ...(totalAnuncios == null ? a.videos.map((v) => `Vídeo: ${v.titulo || v.youtubeId || v.asset}${v.youtubeId ? ` (youtube.com/watch?v=${v.youtubeId})` : ''}`) : [`Anúncios de vídeo: ${totalAnuncios}`]),
      ] : ['Sem anúncio de vídeo'],
    },
  ];
  return { secoes };
}

/** Corpo da cópia COMPLETA (todos os grupos e todos os anúncios): serve de prévia, de "esperado" e de leitura da campanha nova. */
export function corpoCompleto(m: ModeloCompleto): Corpo {
  const txt = (l: any[]) => (l || []).map((x: any) => String(x.text ?? x)).filter(Boolean);
  const secoes: Corpo['secoes'] = [
    {
      titulo: 'Campanha',
      linhas: [
        `Nome: ${m.nome}`, `Orçamento por dia: ${reais(m.orcamentoDia)}`,
        `Estratégia de lance: ${m.bidding}${m.targetCpaMicros ? ` (CPA alvo ${microsReais(m.targetCpaMicros)})` : ''}`,
        `Tipo de local: ${m.geoType || '—'}`, `Segmentação ampliada: ${sn(m.upgradedTargeting)}`,
        `Modelo de rastreamento: ${semUtmSource(m.trackingUrlTemplate)}`, `Sufixo da URL final: ${m.finalUrlSuffix || '—'}`,
        `Meta de conversão: ${m.metaPersonalizada ? 'meta personalizada da campanha' : 'metas padrão da conta'}`,
        `Grupos de anúncios: ${m.grupos.length} · Anúncios: ${m.grupos.reduce((s, g) => s + g.anuncios.length, 0)}`,
      ],
    },
    { titulo: 'Local, idioma e segmentação da campanha', linhas: m.criteriosCampanha.map(linhaCriterio) },
  ];
  m.grupos.forEach((g, i) => {
    const cri = (t: string) => g.criterios.filter((k: any) => k.type === t);
    secoes.push({
      titulo: `Grupo ${i + 1} — ${g.nome}`,
      linhas: [
        `Situação: ${g.status}`, `Canais: ${Object.entries(g.canais || {}).filter(([, v]) => v).map(([k]) => k).join(', ') || '—'}`,
        `Segmentação otimizada: ${sn(g.otimizado)}`, `Público agrupado: ${sn(g.audienciaAgrupada)}`,
        ...(g.audienciaAgrupada ? [] : [
          ...cri('AGE_RANGE').map((k: any) => `${k.negative ? 'EXCLUÍDA ' : ''}idade: ${k.ageRange?.type}`), ...cri('GENDER').map((k: any) => `${k.negative ? 'EXCLUÍDO ' : ''}gênero: ${k.gender?.type}`),
          ...cri('PARENTAL_STATUS').map((k: any) => `${k.negative ? 'EXCLUÍDO ' : ''}situação parental: ${k.parentalStatus?.type}`), ...cri('INCOME_RANGE').map((k: any) => `${k.negative ? 'EXCLUÍDA ' : ''}renda: ${k.incomeRange?.type}`),
        ]),
        ...cri('LOCATION').map((k: any) => `${k.negative ? 'EXCLUÍDO ' : ''}local: ${nomePais(k.location?.geoTargetConstant)}`), ...cri('LANGUAGE').map((k: any) => `idioma: ${nomeIdioma(k.language?.languageConstant)}`),
        ...(cri('AUDIENCE').length + cri('USER_LIST').length ? [`Públicos/listas: ${cri('AUDIENCE').length + cri('USER_LIST').length}`] : []),
        ...((g.audiencias || []) as any[]).map((a) => `Público "${String(a.name || '?').replace(/ — .*$/, '')}": ${descreverPublico(a)}`),
        `Anúncios: ${g.anuncios.length}`,
      ],
    });
    g.anuncios.forEach((a, j) => {
      secoes.push({
        titulo: `Grupo ${i + 1} — anúncio ${j + 1} (${a.nome || 'sem nome'})`,
        linhas: [
          `Situação: ${a.status}`, `URL final: ${a.finalUrls.join(', ') || '—'}`, `Rastreamento do anúncio: ${semUtmSource(a.trackingUrlTemplate)}`,
          `Nome da empresa: ${a.businessName?.text || a.businessName || '—'}`, `Chamada para ação: ${a.ctas.map((c) => c.acao || '?').join(', ') || '—'}`,
          `Logo: ${a.logos.length ? a.logos.length + ' imagem(ns)' : 'nenhuma'}`,
          // "Otimizações" do fim do anúncio (só os tipos que a API deixa configurar; o tipo "UNKNOWN" não dá para gravar).
          `Otimizações: ${a.automacoes.filter((x) => x.tipo !== 'UNKNOWN' && x.tipo !== 'UNSPECIFIED').sort((p, q) => p.tipo.localeCompare(q.tipo)).map((x) => `${x.tipo}=${x.status === 'OPTED_IN' ? 'ligado' : 'desligado'}`).join(', ') || '—'}`,
          ...txt(a.headlines).map((t) => 'Título: ' + t), ...txt(a.longHeadlines).map((t) => 'Título longo: ' + t), ...txt(a.descriptions).map((t) => 'Descrição: ' + t),
          ...a.videos.map((v) => `Vídeo: ${v.youtubeId ? `youtube.com/watch?v=${v.youtubeId}` : v.titulo || v.asset}`),
        ],
      });
    });
  });
  return { secoes };
}

/** Compara o que era para ser criado com o que o Google realmente tem. Devolve as diferenças (vazio = idêntica). */
export function compararCorpos(esperado: Corpo, real: Corpo): string[] {
  const ignora = (l: string) => /^(Nome|Orçamento por dia):/.test(l);
  const dif: string[] = [];
  const porTitulo = (c: Corpo) => new Map(c.secoes.map((s) => [s.titulo, s.linhas.filter((l) => !ignora(l))] as [string, string[]]));
  const e = porTitulo(esperado), r = porTitulo(real);
  for (const [titulo, linhas] of e) {
    const outras = r.get(titulo);
    if (!outras) { if (linhas.length) dif.push(`Seção "${titulo}": não encontrada na campanha nova`); continue; }
    const setR = new Map<string, number>(), setE = new Map<string, number>();
    for (const l of outras) setR.set(l, (setR.get(l) || 0) + 1);
    for (const l of linhas) setE.set(l, (setE.get(l) || 0) + 1);
    const faltando = linhas.filter((l) => (setR.get(l) || 0) < (setE.get(l) || 0)).filter((l, i, a) => a.indexOf(l) === i);
    const aMais = outras.filter((l) => (setE.get(l) || 0) < (setR.get(l) || 0)).filter((l, i, a) => a.indexOf(l) === i);
    if (faltando.length) dif.push(`"${titulo}": faltou na nova → ${faltando.slice(0, 5).join(' | ')}${faltando.length > 5 ? ` (+${faltando.length - 5})` : ''}`);
    if (aMais.length) dif.push(`"${titulo}": a mais na nova → ${aMais.slice(0, 5).join(' | ')}${aMais.length > 5 ? ` (+${aMais.length - 5})` : ''}`);
  }
  for (const titulo of r.keys()) if (!e.has(titulo) && (r.get(titulo) || []).length) dif.push(`Seção "${titulo}": existe na nova e não era esperada`);
  return dif;
}
