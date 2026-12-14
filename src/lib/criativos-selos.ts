// SELOS DOS CRIATIVOS (tela Criativos). Só conta, sem banco e sem Google: roda no navegador e no teste
// (scripts/teste-criativos-selos.ts). Nenhuma regra nova de dinheiro: cada selo copia uma regra que já existe.
//
//   🥇🥈🥉 Campeão  = os 3 primeiros COM LUCRO de cada oferta, na ordem vendas → faturamento → gasto.
//                    Mesma conta do ranking do grupo MAQUINA DE CRIATIVOS (vigia, textos_criativos_ranking).
//   🟢 Promissor   = vendeu e deu lucro (faturamento ≥ gasto), mas não está no pódio. É o "🟢 lucro" do vigia.
//   🔴 Prejuízo    = vendeu, mas o gasto passou o faturamento. É o "🔴 prejuízo" do vigia.
//   ⛔ Sem venda   = 0 venda e gasto ≥ R$ 30 (período de 1 dia), R$ 100 (até 7 dias) ou R$ 300 (mais).
//                    Mínimos do "pior criativo" decididos em 22/10 (decisoes.md).
//   📉 Cansando    = CTR (ou taxa de view) dos 3 últimos dias fechados abaixo de 65% dos 7 dias antes,
//                    com ≥ 5.000 impressões recentes, ≥ 10.000 antes e ≥ R$ 60 gastos nos 3 dias.
//                    Mesma regra do aviso "criativo perdendo força" do vigia (check_sinais_midia), aplicada ao criativo.
// Criativo sem vídeo (conta não conectada, venda sem gasto conhecido) não ganha selo de dinheiro, como no vigia.

/** Um dia do criativo: [gasto, impressões, cliques, vendas, faturamento, views]. */
export type DiaCriativo = number[];

export type CriativoSelavel = {
  key: string;
  videoId: string | null;
  sales: number;
  revenue: number;
  cost: number;
  products: string[];
  dias?: Record<string, DiaCriativo>;
};

export type Selo = 'campeao' | 'promissor' | 'prejuizo' | 'sem_venda' | 'cansando';
export type InfoSelo = { selos: Selo[]; medalha: 1 | 2 | 3 | null; porque: string };
export type Janela = { gasto: number; vendas: number; fat: number; impr: number; cliques: number; roas: number | null };

const SEM_PRODUTO = 'Sem produto';
const reais = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const vezes = (v: number) => v.toFixed(2).replace('.', ',') + 'x';
const pct1 = (v: number) => (v * 100).toFixed(1).replace('.', ',') + '%';

/** "AAAA-MM-DD" + n dias (n negativo volta). */
export const somaDias = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);

/** Ordem do ranking do vigia: mais vendas, depois mais faturamento, depois mais gasto. */
export const ordemVigia = (a: CriativoSelavel, b: CriativoSelavel) => b.sales - a.sales || b.revenue - a.revenue || b.cost - a.cost;

export const deuLucro = (c: CriativoSelavel) => c.sales > 0 && c.revenue >= c.cost;

/** Gasto mínimo para marcar "sem venda" (decisão 22/10: R$ 30 no dia, R$ 100 na semana, R$ 300 no mês). */
export const gastoMinimoSemVenda = (diasPeriodo: number) => (diasPeriodo <= 1 ? 30 : diasPeriodo <= 7 ? 100 : 300);

/** Pódio por oferta: chave → 1, 2 ou 3. Criativo em duas ofertas fica com a melhor posição. */
export function medalhas(lista: CriativoSelavel[]): Map<string, 1 | 2 | 3> {
  const porOferta = new Map<string, CriativoSelavel[]>();
  for (const c of lista) {
    if (!c.videoId || !deuLucro(c)) continue;
    for (const p of c.products.length ? c.products : [SEM_PRODUTO]) porOferta.set(p, [...(porOferta.get(p) || []), c]);
  }
  const saida = new Map<string, 1 | 2 | 3>();
  for (const grupo of porOferta.values()) {
    [...grupo].sort(ordemVigia).slice(0, 3).forEach((c, i) => {
      const pos = (i + 1) as 1 | 2 | 3;
      if (!saida.has(c.key) || pos < saida.get(c.key)!) saida.set(c.key, pos);
    });
  }
  return saida;
}

function somar(dias: Record<string, DiaCriativo> | undefined, de: string, ate: string): number[] {
  const t = [0, 0, 0, 0, 0, 0];
  for (const [d, v] of Object.entries(dias || {})) if (d >= de && d <= ate) v.forEach((x, i) => { t[i] += Number(x) || 0; });
  return t;
}

const janelaDe = (t: number[]): Janela => ({ gasto: t[0], impr: t[1], cliques: t[2], vendas: t[3], fat: t[4], roas: t[0] > 0 ? t[4] / t[0] : null });

/** Hoje, ontem e 7 dias (hoje e os 6 antes), lidos da série diária. */
export function janelas(dias: Record<string, DiaCriativo> | undefined, hoje: string): { hoje: Janela; ontem: Janela; d7: Janela } {
  const ontem = somaDias(hoje, -1);
  return { hoje: janelaDe(somar(dias, hoje, hoje)), ontem: janelaDe(somar(dias, ontem, ontem)), d7: janelaDe(somar(dias, somaDias(hoje, -6), hoje)) };
}

/** Fadiga do vigia: 3 últimos dias fechados contra os 7 antes. Devolve o texto "CTR 2,1% → 1,2%" ou null. */
export function fadiga(dias: Record<string, DiaCriativo> | undefined, hoje: string): string | null {
  if (!dias) return null;
  const [rc, ri, rcl, , , rv] = somar(dias, somaDias(hoje, -3), somaDias(hoje, -1));
  const [, bi, bcl, , , bv] = somar(dias, somaDias(hoje, -10), somaDias(hoje, -4));
  if (ri < 5000 || bi < 10000 || rc < 60) return null;
  const ctrR = rcl / ri, ctrB = bcl / bi;
  if (ctrB > 0 && ctrR < ctrB * 0.65) return `CTR ${pct1(ctrB)} → ${pct1(ctrR)}`;
  if (bv > 0 && rv / ri < (bv / bi) * 0.65) return `taxa de view ${Math.round((bv / bi) * 100)}% → ${Math.round((rv / ri) * 100)}%`;
  return null;
}

/** Selos e o porquê em uma linha, por criativo. */
export function selar(lista: CriativoSelavel[], opts: { diasPeriodo: number; hoje: string }): Map<string, InfoSelo> {
  const podio = medalhas(lista);
  const minimo = gastoMinimoSemVenda(opts.diasPeriodo);
  const saida = new Map<string, InfoSelo>();
  for (const c of lista) {
    const selos: Selo[] = [];
    const motivos: string[] = [];
    const medalha = podio.get(c.key) ?? null;
    const roas = c.cost > 0 ? vezes(c.revenue / c.cost) : null;
    if (!c.videoId) {
      motivos.push(c.cost > 0 ? 'sem vídeo identificado' : 'sem gasto conhecido (conta não conectada)');
    } else if (medalha) {
      selos.push('campeao');
      motivos.push(`${medalha}º com lucro da oferta · ${c.sales} venda(s)${roas ? `, ROAS ${roas}` : ''}`);
    } else if (deuLucro(c)) {
      selos.push('promissor');
      motivos.push(`${c.sales} venda(s) com lucro${roas ? `, ROAS ${roas}` : ''}`);
    } else if (c.sales > 0) {
      selos.push('prejuizo');
      motivos.push(`vendeu ${c.sales}, mas gastou ${reais(c.cost)} para faturar ${reais(c.revenue)}`);
    } else if (c.cost >= minimo) {
      selos.push('sem_venda');
      motivos.push(`gastou ${reais(c.cost)} sem venda (limite ${reais(minimo)} para ${opts.diasPeriodo} dia(s))`);
    }
    const cansou = c.videoId ? fadiga(c.dias, opts.hoje) : null;
    if (cansou) { selos.push('cansando'); motivos.push(`${cansou} (3 dias × 7 antes)`); }
    saida.set(c.key, { selos, medalha, porque: motivos.join(' · ') });
  }
  return saida;
}
