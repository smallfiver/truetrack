'use client';

import { useSyncExternalStore } from 'react';

// Estado de tela do Resumo, como os botões do topo da UTMify: olho (esconde os valores, para mostrar a tela a alguém) e lápis
// (modo de edição com a gaveta "Métricas Disponíveis"). O olho fica lembrado neste navegador; a edição, não.
type Modo = { ocultar: boolean; editando: boolean };
let estado: Modo = { ocultar: false, editando: false };
let lido = false;
const ouvintes = new Set<() => void>();
const ler = () => {
  if (!lido && typeof window !== 'undefined') {
    lido = true;
    try { estado = { ...estado, ocultar: localStorage.getItem('truetrack_resumo_ocultar') === '1' }; } catch { /* sem armazenamento */ }
  }
  return estado;
};
const servidor: Modo = { ocultar: false, editando: false };
export function setModoResumo(p: Partial<Modo>) {
  estado = { ...ler(), ...p };
  if (p.ocultar !== undefined) { try { localStorage.setItem('truetrack_resumo_ocultar', p.ocultar ? '1' : '0'); } catch { /* vale só nesta visita */ } }
  ouvintes.forEach((f) => f());
}
export function useModoResumo(): Modo {
  return useSyncExternalStore((f) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; }, ler, () => servidor);
}
