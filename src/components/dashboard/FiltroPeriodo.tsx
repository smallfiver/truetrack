'use client';

import { useEffect, useState } from 'react';
import { CalendarRange, Check } from 'lucide-react';

// Filtro de período único para o painel inteiro.
//
// Antes cada tela tinha o seu: umas com 7/30/90, outras presas em 7 dias, e
// nenhuma deixava escolher uma data específica ("quero ver só a semana do
// lançamento"). Aqui tem os atalhos de sempre MAIS período personalizado, e a
// escolha fica guardada — trocar de tela não perde o filtro.

export type Periodo = { days: number; from?: string; to?: string; label: string };

const CHAVE = 'upfiy_periodo';
const ATALHOS: { dias: number; rotulo: string }[] = [
  { dias: 1, rotulo: 'Hoje' },
  { dias: 7, rotulo: '7 dias' },
  { dias: 30, rotulo: '30 dias' },
  { dias: 90, rotulo: '90 dias' },
];

const hoje = () => new Date().toISOString().slice(0, 10);
const diasEntre = (de: string, ate: string) =>
  Math.max(1, Math.round((new Date(ate).getTime() - new Date(de).getTime()) / 86400000) + 1);
const brDate = (iso: string) => iso.split('-').reverse().join('/');

export function periodoSalvo(padraoDias = 30): Periodo {
  try {
    const cru = localStorage.getItem(CHAVE);
    if (cru) {
      const p = JSON.parse(cru) as Periodo;
      if (p && Number(p.days) > 0) return p;
    }
  } catch { /* localStorage bloqueado */ }
  return { days: padraoDias, label: `${padraoDias} dias` };
}

/** Vira querystring pronta para a API: ?days=30 ou ?from=...&to=... */
export function comoQuery(p: Periodo) {
  return p.from && p.to ? `from=${p.from}&to=${p.to}` : `days=${p.days}`;
}

export function FiltroPeriodo({
  valor,
  onChange,
  padraoDias = 30,
}: {
  valor: Periodo;
  onChange: (p: Periodo) => void;
  padraoDias?: number;
}) {
  const [aberto, setAberto] = useState(false);
  const [de, setDe] = useState(valor.from || hoje());
  const [ate, setAte] = useState(valor.to || hoje());

  useEffect(() => {
    try { localStorage.setItem(CHAVE, JSON.stringify(valor)); } catch { /* ignora */ }
  }, [valor]);

  const escolherAtalho = (dias: number, rotulo: string) => {
    setAberto(false);
    onChange({ days: dias, label: rotulo });
  };

  const aplicarPersonalizado = () => {
    if (!de || !ate) return;
    const [inicio, fim] = de <= ate ? [de, ate] : [ate, de];
    setAberto(false);
    onChange({ days: diasEntre(inicio, fim), from: inicio, to: fim, label: `${brDate(inicio)} → ${brDate(fim)}` });
  };

  const personalizado = !!(valor.from && valor.to);

  return (
    <div className="relative flex flex-wrap items-center gap-1.5">
      {ATALHOS.map((a) => {
        const ativo = !personalizado && valor.days === a.dias;
        return (
          <button
            key={a.dias}
            onClick={() => escolherAtalho(a.dias, a.rotulo)}
            className={`px-3 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${
              ativo ? 'bg-[#005AE3] text-white font-semibold' : 'bg-white/5 text-zinc-300 hover:bg-white/10'
            }`}
          >
            {a.rotulo}
          </button>
        );
      })}

      <button
        onClick={() => setAberto((v) => !v)}
        className={`px-3 py-1.5 rounded-lg text-xs cursor-pointer flex items-center gap-1.5 transition-colors ${
          personalizado ? 'bg-[#005AE3] text-white font-semibold' : 'bg-white/5 text-zinc-300 hover:bg-white/10'
        }`}
      >
        <CalendarRange className="w-3.5 h-3.5" />
        {personalizado ? valor.label : 'Escolher datas'}
      </button>

      {aberto && (
        <>
          {/* clique fora fecha */}
          <div className="fixed inset-0 z-10" onClick={() => setAberto(false)} />
          <div className="absolute top-full left-0 mt-2 z-20 bg-[#283046] border border-white/10 rounded-xl p-4 shadow-2xl space-y-3 min-w-[19rem]">
            <p className="text-xs text-zinc-400">Escolha o começo e o fim do período.</p>
            <div className="flex items-center gap-2">
              <label className="text-xs text-zinc-400 w-8">De</label>
              <input type="date" max={hoje()} value={de} onChange={(e) => setDe(e.target.value)}
                className="bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none flex-1" />
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-zinc-400 w-8">Até</label>
              <input type="date" max={hoje()} value={ate} onChange={(e) => setAte(e.target.value)}
                className="bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none flex-1" />
            </div>
            <div className="flex items-center gap-2 pt-1">
              <button onClick={aplicarPersonalizado}
                className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold cursor-pointer flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> Aplicar
              </button>
              {personalizado && (
                <button onClick={() => escolherAtalho(padraoDias, `${padraoDias} dias`)}
                  className="text-xs text-zinc-400 hover:text-white cursor-pointer">voltar ao padrão</button>
              )}
              <span className="ml-auto text-[11px] text-zinc-500">{diasEntre(de, ate)} dia(s)</span>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
