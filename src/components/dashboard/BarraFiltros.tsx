'use client';

import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { cn } from '@/lib/utils';
import { btnPrimario } from '@/lib/ui';
import { OPCOES_PERIODO as OPCOES, lerCustom, rotuloPeriodo, usePeriodo } from '@/contexts/PeriodoContext';

// Barra de filtros no padrão UTMify: cada filtro é uma caixa com o rótulo em cima, e à direita
// "Atualizado há X · Atualizar". O período é o GLOBAL do painel (o mesmo do topo): se a tela não
// passar periodo/onPeriodo, a barra lê e escreve direto no contexto.

export function CaixaFiltro({ rotulo, children, className }: { rotulo: string; children: React.ReactNode; className?: string }) {
  return (
    <label className={cn('flex flex-col gap-1 min-w-[150px]', className)}>
      <span className="text-[12px] font-medium text-zinc-100 whitespace-nowrap">{rotulo}</span>
      {children}
    </label>
  );
}

// UTMify .form-select / select2: 38px, raio 5px, #283046, borda #404656, texto #b4b7bd, foco azul
export const caixaInput = 'h-[38px] px-3.5 rounded-[5px] bg-[#283046] border border-[#404656] text-sm text-zinc-300 focus:outline-none focus:border-[#005AE3]';

function haQuanto(ts: number, agora: number) {
  const s = Math.max(0, Math.round((agora - ts) / 1000));
  if (s < 60) return 'agora';
  const m = Math.round(s / 60);
  if (m < 60) return `há ${m} min`;
  return `há ${Math.round(m / 60)} h`;
}

export function Atualizado({ em, carregando, onAtualizar }: { em: number | null; carregando?: boolean; onAtualizar: () => void }) {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 30_000); return () => clearInterval(t); }, []);
  return (
    // UTMify: "Atualizado há X" em #b4b7bd + botão azul cheio "Atualizar" (~140px)
    <div className="flex items-center gap-6 text-sm text-zinc-300 self-end h-[38px]">
      <span>{carregando ? 'Atualizando…' : em ? `Atualizado ${haQuanto(em, agora)}` : ''}</span>
      <button onClick={onAtualizar} disabled={carregando} className={cn(btnPrimario, 'min-w-[140px]')}>
        {carregando && <RefreshCw className="w-3.5 h-3.5 animate-spin" />} Atualizar
      </button>
    </div>
  );
}

/** Select compacto do período GLOBAL — pra telas que não têm a barra inteira. */
export function SeletorPeriodo({ className }: { className?: string }) {
  const { periodo, setPeriodo } = usePeriodo();
  const custom = !!lerCustom(periodo);
  return (
    <select value={custom ? 'custom' : periodo} onChange={(e) => e.target.value !== 'custom' && setPeriodo(e.target.value)} aria-label="Período" className={cn(caixaInput, 'cursor-pointer', className)}>
      {OPCOES.map((o) => <option key={o.value} value={o.value} className="bg-[#283046]">{o.label}</option>)}
      {custom && <option value="custom" className="bg-[#283046]">{rotuloPeriodo(periodo)} (mude no topo)</option>}
    </select>
  );
}

export function BarraFiltros({ periodo: periodoProp, onPeriodo, produto, atualizadoEm, carregando, onAtualizar, children }: {
  periodo?: string; onPeriodo?: (v: string) => void; produto?: string;
  atualizadoEm: number | null; carregando?: boolean; onAtualizar: () => void; children?: React.ReactNode;
}) {
  const global = usePeriodo();
  const periodo = periodoProp ?? global.periodo;
  const trocar = (v: string) => { global.setPeriodo(v); onPeriodo?.(v); };
  const custom = !!lerCustom(periodo);
  return (
    <div className="flex flex-wrap items-end gap-x-7 gap-y-3">
      <CaixaFiltro rotulo="Período">
        <select value={custom ? 'custom' : periodo} onChange={(e) => e.target.value !== 'custom' && trocar(e.target.value)} className={caixaInput + ' cursor-pointer'}>
          {OPCOES.map((o) => <option key={o.value} value={o.value} className="bg-[#283046]">{o.label}</option>)}
          {custom && <option value="custom" className="bg-[#283046]">{rotuloPeriodo(periodo)} (mude no topo)</option>}
        </select>
      </CaixaFiltro>
      {produto && (
        <CaixaFiltro rotulo="Produto">
          <div className={caixaInput + ' flex items-center max-w-[260px]'} title="Este dashboard é só deste produto"><span className="truncate">{produto}</span></div>
        </CaixaFiltro>
      )}
      {children}
      <div className="ml-auto"><Atualizado em={atualizadoEm} carregando={carregando} onAtualizar={onAtualizar} /></div>
    </div>
  );
}
