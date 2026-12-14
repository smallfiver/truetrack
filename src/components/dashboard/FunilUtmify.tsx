'use client';

import { caixaUtmify, Dica, posClasse, posEstilo, type Pos, type Span } from './HeroCard';

// Funil de Conversão no desenho da UTMify (09/11/2026, print do dono): colunas com divisória, rótulo no alto, % no meio e
// o número embaixo; a faixa é uma onda em degradê azul #005AE3 → rosa #BA2C73 (svg-funnel-js da UTMify, lido em 09/11) que ocupa 78%
// da altura e segue o valor de cada etapa. Divisórias #9896dc. Rótulos 16px/700 #d0d2d6; % 20px/700 branco.
// % de cada etapa = valor ÷ etapa anterior (etapa anterior zerada: 100% se esta tem valor, senão 0%) — igual à UTMify.
export type EtapaFunil = { rotulo: string; valor: number };

export function percentuaisFunil(etapas: EtapaFunil[]): number[] {
  return etapas.map((e, i) => {
    if (i === 0) return e.valor > 0 ? 100 : 0;
    const ant = etapas[i - 1].valor;
    if (ant <= 0) return e.valor > 0 ? 100 : 0;
    return (e.valor / ant) * 100;
  });
}

const W = 100; // largura de cada coluna no viewBox
const H = 276; // altura do desenho da UTMify (card de 4 linhas da grade)
const MEIO = H / 2;

export function FunilUtmify({ etapas, titulo = 'Funil de Conversão', dica, pos, auto, className = '' }: { etapas: EtapaFunil[]; titulo?: string; dica?: string; pos?: Pos; auto?: Span; className?: string }) {
  const n = etapas.length;
  const max = Math.max(1, ...etapas.map((e) => e.valor));
  const meia = (v: number) => (v > 0 ? Math.max(4, (v / max) * (H * 0.5)) : 0); // metade da altura da faixa
  // Pontos no início de cada coluna e um extra no fim (a última etapa fica reta), ligados por curvas suaves.
  const pts = [...etapas.map((e, i) => ({ x: i * W, h: meia(e.valor) })), { x: n * W, h: meia(etapas[n - 1]?.valor ?? 0) }];
  let cima = `M ${pts[0].x} ${MEIO - pts[0].h}`;
  let baixo = '';
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    cima += ` C ${a.x + W / 2} ${MEIO - a.h}, ${b.x - W / 2} ${MEIO - b.h}, ${b.x} ${MEIO - b.h}`;
  }
  for (let i = pts.length - 1; i > 0; i--) {
    const a = pts[i], b = pts[i - 1];
    baixo += ` C ${a.x - W / 2} ${MEIO + a.h}, ${b.x + W / 2} ${MEIO + b.h}, ${b.x} ${MEIO + b.h}`;
  }
  const caminho = `${cima} L ${pts[pts.length - 1].x} ${MEIO + pts[pts.length - 1].h}${baixo} Z`;
  const pct = percentuaisFunil(etapas);

  return (
    <div className={`${caixaUtmify} ${posClasse} flex flex-col ${className}`} style={posEstilo(pos, auto)}>
      <div className="flex items-start justify-between gap-2 p-[21px] pb-[10.5px]">
        <h4 className="text-[18px] font-medium leading-[21.6px] text-[#d0d2d6]">{titulo}</h4>
        <Dica texto={dica} />
      </div>
      <div className="relative flex-1 min-h-[354px] mx-[21px] mb-[21px]">
        <svg viewBox={`0 0 ${n * W} ${H}`} preserveAspectRatio="none" className="absolute left-0 right-0 top-1/2 -translate-y-1/2 w-full h-[78%]" aria-hidden="true">
          <defs>
            <linearGradient id="funil-utmify" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0%" stopColor="#005AE3" />
              <stop offset="100%" stopColor="#BA2C73" />
            </linearGradient>
          </defs>
          <path d={caminho} fill="url(#funil-utmify)" stroke="url(#funil-utmify)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
        </svg>
        <div className="absolute inset-0 grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {etapas.map((e, i) => (
            <div key={e.rotulo} className={`flex flex-col items-center justify-between text-center ${i > 0 ? 'border-l border-[#9896dc]' : ''}`}>
              <span className="text-[16px] font-bold leading-[23.2px] text-[#d0d2d6] px-0.5">{e.rotulo}</span>
              <span className="text-[20px] font-bold leading-[29px] text-white tabular-nums">{Math.round(pct[i])}%</span>
              <span className="text-[16px] font-bold leading-[18px] mb-[6px] text-[#d0d2d6] tabular-nums">{e.valor.toLocaleString('pt-BR')}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
