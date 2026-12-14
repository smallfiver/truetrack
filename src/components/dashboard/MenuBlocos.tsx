'use client';

import { useEffect, useState } from 'react';
import { ChevronDown, LayoutGrid } from 'lucide-react';

// Ligar/desligar blocos de uma tela (Criativos, Escala), guardado no navegador. Igual à gaveta "Métricas Disponíveis"
// da UTMify, só que em menu curto: cada tela tem 2 ou 3 blocos.
export type Bloco = { id: string; rotulo: string };

export function useBlocos(chave: string, todos: Bloco[]) {
  const [ligados, setLigados] = useState<string[]>(todos.map((b) => b.id));
  useEffect(() => {
    try {
      const v = localStorage.getItem(`blocos:${chave}`);
      if (v) setLigados((JSON.parse(v) as string[]).filter((id) => todos.some((b) => b.id === id)));
    } catch { /* sem armazenamento: fica tudo ligado */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);
  const trocar = (id: string) => setLigados((atual) => {
    const novo = atual.includes(id) ? atual.filter((x) => x !== id) : [...atual, id];
    try { localStorage.setItem(`blocos:${chave}`, JSON.stringify(novo)); } catch { /* só nesta visita */ }
    return novo;
  });
  return { ligados, tem: (id: string) => ligados.includes(id), trocar };
}

export function MenuBlocos({ todos, ligados, onTrocar }: { todos: Bloco[]; ligados: string[]; onTrocar: (id: string) => void }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setAberto(!aberto)} aria-expanded={aberto}
        className="h-9 px-3 flex items-center gap-1.5 rounded-[5px] bg-[#343d55] text-[13px] text-[#b4b7bd] hover:text-white cursor-pointer">
        <LayoutGrid className="w-4 h-4" /> Blocos <ChevronDown className="w-3.5 h-3.5" />
      </button>
      {aberto && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setAberto(false)} />
          <div className="absolute right-0 top-11 z-30 min-w-[240px] bg-[#283046] rounded-md shadow-[0_5px_25px_rgba(34,41,47,0.5)] py-2">
            {todos.map((b) => (
              <label key={b.id} className="flex items-center gap-2.5 px-4 py-2 text-[14px] text-[#d0d2d6] hover:bg-[#005AE3]/10 cursor-pointer">
                <input type="checkbox" checked={ligados.includes(b.id)} onChange={() => onTrocar(b.id)} className="w-4 h-4 accent-[#005AE3] cursor-pointer" />
                {b.rotulo}
              </label>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
