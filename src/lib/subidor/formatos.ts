/**
 * Modelos de campanha que o time sobe no Google Ads (Demand Gen). Puro: sem banco, sem Google.
 * Cada formato vira a "estrutura" (grupos × anúncios) que o motor de Duplicar campanha já aceita (lib/ajustes-copia.ts).
 */
export type Formato = 'igual' | '1-1-N' | 'megazord' | 'teste_qualificacao' | 'validacao' | 'livre';
export type EstruturaPedida = { grupos: { de: number; nome: string; anuncios: { de: number; link: string; nome?: string }[] }[] };

export const FORMATOS: Record<Formato, { nome: string; quando: string; precisa: string[]; lance: string }> = {
  'igual': {
    nome: 'Cópia igual', quando: 'Repetir uma campanha que já vende em outra conta (mesmos grupos e anúncios).',
    precisa: ['campanha modelo', 'contas de destino', 'orçamento (padrão: igual ao modelo)'], lance: 'igual ao modelo, ou MAX/CPA',
  },
  '1-1-N': {
    nome: 'Padrão 1-1-N (1 campanha, 1 grupo, N anúncios)', quando: 'Subida padrão: 1-1-1 com o campeão, 1-1-5 MAX, 1-1-13 etc. Um anúncio por vídeo.',
    precisa: ['campanha modelo', 'contas', 'vídeos (link | nome)', 'orçamento', 'MAX ou CPA (+ CPA alvo)'], lance: 'MAX (padrão do time) ou CPA',
  },
  'megazord': {
    nome: 'Megazord (1 campanha × vários grupos × 2 anúncios)', quando: 'Muitos criativos numa campanha só: ex. 10 grupos × 2 anúncios = 20 vídeos (PF499 FR, R$147 MAX).',
    precisa: ['campanha modelo', 'contas', 'vídeos (2 por grupo)', 'anúncios por grupo (padrão 2)', 'orçamento'], lance: 'MAX',
  },
  'teste_qualificacao': {
    nome: 'Teste de qualificação', quando: 'Lote de 10, 20 ou 30 criativos novos dividido entre as contas para ver quais passam.',
    precisa: ['campanha modelo', 'contas', 'vídeos (divididos entre as contas)', 'orçamento por conta'], lance: 'MAX',
  },
  'livre': {
    nome: 'Livre (do jeito de quem sobe)', quando: 'Qualquer estrutura: você diz os grupos e os anúncios de cada um (até 20 grupos × 30 anúncios).',
    precisa: ['campanha modelo', 'contas', 'estrutura: grupos com nome e lista de vídeos'], lance: 'MAX ou CPA',
  },
  'validacao': {
    nome: 'Validação', quando: 'Isolar 1 ou 2 criativos suspeitos por conta para descobrir qual derruba a conta.',
    precisa: ['campanha modelo', 'contas', 'vídeos (1 ou 2 por conta)', 'orçamento'], lance: 'MAX',
  },
};

const LINK = /(?:youtu\.be\/|v=|shorts\/|embed\/)([\w-]{11})|^([\w-]{11})$/;
export function lerVideo(linha: string): { link: string; nome?: string } | null {
  const [lk, nome] = String(linha).split(/\s*[|;]\s*/);
  return LINK.test((lk || '').trim()) ? { link: lk.trim(), nome: nome?.trim().slice(0, 60) || undefined } : null;
}

/** Divide os vídeos entre as contas, em blocos seguidos (conta 1 pega os primeiros). */
export function dividir<T>(lista: T[], partes: number): T[][] {
  const base = Math.floor(lista.length / partes), resto = lista.length % partes;
  const out: T[][] = [];
  for (let i = 0, k = 0; i < partes; i++) { const n = base + (i < resto ? 1 : 0); out.push(lista.slice(k, k + n)); k += n; }
  return out;
}

/** Estrutura de grupos para uma conta. null = formato "igual" (copia como está). */
export function estruturaDoFormato(formato: Formato, videos: string[], anunciosPorGrupo = 2): EstruturaPedida | null {
  if (formato === 'igual' || formato === 'livre') return null;
  const vs = videos.map(lerVideo);
  const ruim = vs.findIndex((v) => !v);
  if (ruim >= 0) throw new Error(`Link de vídeo inválido: "${videos[ruim]}". Use o link do YouTube (pode ter " | nome").`);
  const ok = vs as { link: string; nome?: string }[];
  if (!ok.length) throw new Error('Este formato precisa dos links dos vídeos.');
  const anuncio = (v: { link: string; nome?: string }, j: number) => ({ de: 0, link: v.link, nome: v.nome || `V${String(j + 1).padStart(2, '0')}` });
  if (formato === 'megazord') {
    const porGrupo = Math.max(1, Math.min(30, Math.round(anunciosPorGrupo)));
    const grupos = [];
    for (let i = 0; i < ok.length; i += porGrupo) grupos.push({ de: 0, nome: `G${String(grupos.length + 1).padStart(2, '0')}`, anuncios: ok.slice(i, i + porGrupo).map((v, j) => anuncio(v, i + j)) });
    if (grupos.length > 20) throw new Error('Megazord: no máximo 20 grupos por campanha.');
    return { grupos };
  }
  if (ok.length > 30) throw new Error('No máximo 30 anúncios num grupo.');
  return { grupos: [{ de: 0, nome: 'G01', anuncios: ok.map(anuncio) }] };
}

/** Vídeos de cada conta: teste e validação dividem o lote; os outros repetem o lote em todas. */
export function videosPorConta(formato: Formato, videos: string[], contas: number): string[][] {
  if (formato === 'teste_qualificacao' || formato === 'validacao') {
    if (videos.length < contas) throw new Error(`Faltam vídeos: ${videos.length} vídeo(s) para ${contas} conta(s).`);
    const partes = dividir(videos, contas);
    if (formato === 'validacao' && partes.some((p) => p.length > 2)) throw new Error('Validação isola no máximo 2 vídeos por conta: use mais contas ou menos vídeos.');
    return partes;
  }
  return Array.from({ length: contas }, () => videos);
}
