'use client';

import { Info } from 'lucide-react';
import { useModoResumo } from './modoResumo';

// Medidas lidas da UTMify em 09/11/2026 (REA, DASH GERAL e PD15): cartão #283046, cantos 6px, sombra 0 4px 24px rgba(34,41,47,.24),
// padding 21/21/7; título 14px peso 500 #d0d2d6; valor 24px peso 600; ⓘ de 15px na cor do título. Verde #2C9231 e vermelho #EE4542
// (as classes text-successful/text-error de lá) pintam o TÍTULO, o ⓘ e o VALOR juntos.
export const COR_BOM = '#2C9231';
export const COR_RUIM = '#EE4542';
export const caixaUtmify = 'bg-[#283046] rounded-[6px] shadow-[0_4px_24px_0_rgba(34,41,47,0.24)]';
// Grade de widgets da UTMify (gridstack de 12 colunas): coluna = 80,75px menos 20px de vão, linha = 114,5px menos 20px de vão.
export const gradeUtmify = 'grid grid-cols-1 gap-5 lg:grid-cols-12 lg:auto-rows-[minmax(94.5px,auto)]';
/** Posição fixa na grade (só do lg para cima; no celular tudo vira uma coluna, como lá). [coluna, linha, largura, altura], base 0. */
export type Pos = [number, number, number, number];
export type Span = { w: number; h: number };
export const posClasse = 'lg:[grid-column:var(--gc)] lg:[grid-row:var(--gr)]';
export const posEstilo = (p?: Pos, auto?: Span): React.CSSProperties | undefined => {
  if (p) return { '--gc': `${p[0] + 1} / span ${p[2]}`, '--gr': `${p[1] + 1} / span ${p[3]}` } as React.CSSProperties;
  if (auto) return { '--gc': `span ${auto.w}`, '--gr': `span ${auto.h}` } as React.CSSProperties;
  return undefined;
};

/** Dinheiro como a UTMify escreve: "R$ 781,95" e "R$ -24,80" (o sinal fica depois do R$). */
export const moedaU = (v: number) => `R$ ${v < 0 ? '-' : ''}${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Percentual como a UTMify escreve: ponto e uma casa ("38.7%", "-19.3%"). */
export const pctU = (v: number) => `${v.toFixed(1)}%`;

export function Dica({ texto, cor }: { texto?: string; cor?: string }) {
  if (!texto) return null;
  return <span title={texto} className="shrink-0 cursor-help mt-[1px]" style={{ color: cor ?? '#b4b7bd' }}><Info className="w-[15px] h-[15px]" strokeWidth={2} /></span>;
}

// Cartão de métrica compartilhado entre o Resumo geral e o de cada produto.
// tone 'dinamico' = verde quando bom, vermelho quando ruim (título, ⓘ e valor). 'neutro' = fato puro, nunca muda de cor.
export function HeroCard({
  title, value, tone = 'neutro', bom = true, children, dica, className = '', pos, auto,
}: {
  title: string; value: string; tone?: 'dinamico' | 'neutro'; bom?: boolean; children?: React.ReactNode; dica?: string; className?: string; pos?: Pos; auto?: Span;
}) {
  const cor = tone === 'dinamico' ? (bom ? COR_BOM : COR_RUIM) : undefined;
  const { ocultar } = useModoResumo(); // olho do topo: esconde os valores
  return (
    <div className={`${caixaUtmify} ${posClasse} px-[21px] pt-[21px] pb-[7px] ${className}`} style={posEstilo(pos, auto)}>
      <div className="flex justify-between gap-2">
        <h6 className="text-[14px] font-medium leading-[16.8px] mb-[7px]" style={{ color: cor ?? '#d0d2d6' }}>{title}</h6>
        <Dica texto={dica} cor={cor} />
      </div>
      <p className={`text-[24px] font-semibold leading-[28.8px] mb-[14px] tabular-nums whitespace-nowrap ${ocultar ? 'blur-[7px] select-none' : ''}`} style={{ color: cor ?? '#d0d2d6' }}>{value}</p>
      {/* empty:hidden — filho que não desenha nada (ex.: etiqueta "gasto de há X" fora de hora) não deixa um vão no cartão */}
      {children && <div className="-mt-[10px] mb-[7px] empty:hidden">{children}</div>}
    </div>
  );
}
