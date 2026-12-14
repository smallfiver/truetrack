'use client';

import { useState } from 'react';
import { CalendarRange } from 'lucide-react';

/**
 * Botão "Escolher datas" para as telas que filtram por botões (Hoje / 7 dias / …).
 *
 * Entra ao lado dos botões que a tela já tem e devolve o período no mesmo
 * formato que elas usam na URL — assim nenhuma tela precisa mudar a forma de
 * chamar a API:
 *
 *   modo "range":  "custom&from=2026-09-01&to=2026-09-10"   (vai em ?range=…)
 *   modo "sufixo": "&from=2026-09-01&to=2026-09-10"         (vai depois de ?days=…)
 *
 * Quem lê do outro lado é lib/periodo.ts, que olha from/to antes de tudo.
 */

const hojeIso = () => new Date().toISOString().slice(0, 10);
const brCurto = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

export function lerDatas(valor: string): { from: string; to: string } | null {
  const m = /from=(\d{4}-\d{2}-\d{2})&to=(\d{4}-\d{2}-\d{2})/.exec(valor || '');
  return m ? { from: m[1], to: m[2] } : null;
}

export function BotaoDatas({
  valor,
  onChange,
  modo = 'range',
  maxDias,
}: {
  valor: string;
  onChange: (v: string) => void;
  modo?: 'range' | 'sufixo';
  /** Algumas telas só aguentam janelas curtas (o banco de eventos é grande demais). */
  maxDias?: number;
}) {
  const atual = lerDatas(valor);
  const [aberto, setAberto] = useState(false);
  const [de, setDe] = useState(atual?.from || hojeIso());
  const [ate, setAte] = useState(atual?.to || hojeIso());
  const [aviso, setAviso] = useState<string | null>(null);

  const aplicar = () => {
    if (!de || !ate) return;
    const [ini, fim] = de <= ate ? [de, ate] : [ate, de];
    const dias = Math.round((new Date(fim).getTime() - new Date(ini).getTime()) / 86400000) + 1;
    if (maxDias && dias > maxDias) return setAviso(`Esta tela mostra no máximo ${maxDias} dias por vez.`);
    setAviso(null); setAberto(false);
    onChange(modo === 'range' ? `custom&from=${ini}&to=${fim}` : `&from=${ini}&to=${fim}`);
  };

  return (
    <div className="relative">
      <button
        onClick={() => setAberto((v) => !v)}
        className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer flex items-center gap-1.5 ${
          atual ? 'bg-[#E4E6EB]/15 border-[#E4E6EB]/40 text-[#E4E6EB]' : 'border-white/10 text-zinc-400 hover:text-zinc-200'
        }`}
      >
        <CalendarRange className="w-3.5 h-3.5" />
        {atual ? `${brCurto(atual.from)} → ${brCurto(atual.to)}` : 'Escolher datas'}
      </button>

      {aberto && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setAberto(false)} />
          <div className="absolute left-0 top-full mt-2 z-40 bg-[#283046] border border-white/10 rounded-xl p-4 shadow-2xl space-y-3 w-72">
            <p className="text-xs text-zinc-400">Escolha o começo e o fim do período.</p>
            <div className="flex items-center gap-2">
              <label className="text-xs text-zinc-400 w-8">De</label>
              <input type="date" max={hojeIso()} value={de} onChange={(e) => setDe(e.target.value)}
                className="bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none flex-1" />
            </div>
            <div className="flex items-center gap-2">
              <label className="text-xs text-zinc-400 w-8">Até</label>
              <input type="date" max={hojeIso()} value={ate} onChange={(e) => setAte(e.target.value)}
                className="bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none flex-1" />
            </div>
            {aviso && <p className="text-[11px] text-amber-300">{aviso}</p>}
            <div className="flex items-center gap-2">
              <button onClick={aplicar} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold cursor-pointer">Aplicar</button>
              <button onClick={() => setAberto(false)} className="text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
