// SUGESTÃO DA FILA DO DIA (tela Escala): escalar · segurar · cortar · corrigir, com o porquê em uma linha.
// Só conta, sem banco (teste: scripts/teste-escala-sugestao.ts). Nenhum valor novo de dinheiro: os gatilhos são os da
// Fila do dia (src/lib/fila-do-dia.ts, 3 últimos dias fechados) e a única trava extra é o ponto de empate, ROAS real 1,0
// (o "lucro" do vigia = faturamento ≥ gasto). A trava só REBAIXA a sugestão (escalar → segurar, cortar → segurar), nunca sobe.
//
//   escalar        Google: ROAS ≥ 1,20, ≥ 5 conversões e orçamento de ontem ≥ 90% usado.
//                  → ESCALAR (~20%)… mas se a venda real dos 3 dias dá ROAS < 1,0 → SEGURAR (o Google conta mais do que vendeu).
//   sem_vender     ≥ R$ 150 em 3 dias e 0 conversão no Google.
//                  → CORTAR… mas se houve venda real nesses dias → SEGURAR (provável tag/conversão quebrada).
//   campanha_ruim  ≥ R$ 300 em 3 dias e ROAS do Google < 0,80.
//                  → SEGURAR (reduzir/revisar, sem pôr mais verba). Se a venda real der ROAS ≥ 1,0, o porquê avisa a diferença.
//   outros         (conta caiu, reprovado, sem produto, erro, conta nova) → CORRIGIR, com o detalhe da fila.

export type Acao = 'escalar' | 'segurar' | 'cortar' | 'corrigir';
export type ItemParaSugerir = {
  tipo: string; gasto: number; detalhe: string;
  vendasReais?: number; fatReal?: number; roasGoogle?: number | null; convGoogle?: number;
};

const reais = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const vezes = (v: number) => v.toFixed(2).replace('.', ',') + 'x';
const EMPATE = 1;

export function roasReal(i: ItemParaSugerir): number | null {
  return i.fatReal != null && i.gasto > 0 ? i.fatReal / i.gasto : null;
}

export function sugerir(i: ItemParaSugerir): { acao: Acao; porque: string } {
  const real = roasReal(i);
  const vendas = i.vendasReais ?? 0;
  const g = i.roasGoogle != null ? vezes(i.roasGoogle) : '—';
  if (i.tipo === 'escalar') {
    if (real != null && real < EMPATE) {
      return { acao: 'segurar', porque: `Google mostra ROAS ${g}, mas a venda real dá ${vezes(real)} em 3 dias: confira o rastreio antes de escalar.` };
    }
    return { acao: 'escalar', porque: `ROAS ${real != null ? `real ${vezes(real)}` : `Google ${g}`} em 3 dias e o orçamento está limitando: subir ~20%.` };
  }
  if (i.tipo === 'sem_vender') {
    if (vendas > 0) {
      return { acao: 'segurar', porque: `Google não contou conversão, mas houve ${vendas} venda(s) real(is)${real != null ? ` (ROAS ${vezes(real)})` : ''}: confira a tag antes de pausar.` };
    }
    return { acao: 'cortar', porque: `Gastou ${reais(i.gasto)} em 3 dias sem nenhuma venda: pausar ou revisar.` };
  }
  if (i.tipo === 'campanha_ruim') {
    if (real != null && real >= EMPATE) {
      return { acao: 'segurar', porque: `Google mostra ROAS ${g}, mas a venda real dá ${vezes(real)}: não corte antes de conferir o rastreio.` };
    }
    return { acao: 'segurar', porque: `ROAS ${real != null ? `real ${vezes(real)}` : `Google ${g}`} em 3 dias com ${reais(i.gasto)} gastos: reduzir ou revisar, sem pôr mais verba.` };
  }
  return { acao: 'corrigir', porque: i.detalhe };
}
