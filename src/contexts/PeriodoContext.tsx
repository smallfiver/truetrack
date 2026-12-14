'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

// Período ÚNICO do painel. Antes cada tela guardava o seu num useState e o TopBar só salvava no
// localStorage na hora de trocar: quem estava montado não ficava sabendo, e 13 telas tinham
// botõezinhos próprios (7/14/30) que ignoravam o de cima. Agora é um só: trocou aqui, tudo reage.
//
// Formato do valor (o mesmo que as telas já mandam em `?range=`):
//   'today' | 'yesterday' | '7d' | '30d' | '60d' | '90d' | 'custom&from=AAAA-MM-DD&to=AAAA-MM-DD'
// A API (lib/periodo.ts) lê from/to antes de olhar o range, então 'custom&from=…' funciona direto.

export const OPCOES_PERIODO = [
  { value: 'today', label: 'Hoje' },
  { value: 'yesterday', label: 'Ontem' },
  { value: '7d', label: 'Últimos 7 dias' },
  { value: '30d', label: 'Últimos 30 dias' },
  { value: '60d', label: 'Últimos 60 dias' },
  { value: '90d', label: 'Últimos 90 dias' },
];
export const CHAVE_PERIODO = 'upfiy_periodo_topo';
const PADRAO = '30d';

export function lerCustom(valor: string): { from: string; to: string } | null {
  const m = /^custom&from=(\d{4}-\d{2}-\d{2})&to=(\d{4}-\d{2}-\d{2})$/.exec(valor || '');
  return m ? { from: m[1], to: m[2] } : null;
}
export const periodoValido = (v: string) => !!lerCustom(v) || OPCOES_PERIODO.some((o) => o.value === v);

const brCurto = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);
/** Texto curto pra mostrar na tela: "Hoje", "Últimos 7 dias", "01/09 → 10/09". */
export function rotuloPeriodo(v: string): string {
  const c = lerCustom(v);
  if (c) return `${brCurto(c.from)} → ${brCurto(c.to)}`;
  return OPCOES_PERIODO.find((o) => o.value === v)?.label || v;
}
/** Quantos dias o período cobre (pra textos tipo "nos últimos N dias"). */
export function diasDoPeriodo(v: string): number {
  const c = lerCustom(v);
  if (c) return Math.max(1, Math.round((Date.parse(c.to) - Date.parse(c.from)) / 86_400_000) + 1);
  if (v === 'today' || v === 'yesterday') return 1;
  const n = parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : 30;
}

/** Valor salvo, pra usar como valor INICIAL (evita buscar em 30d e de novo no período salvo). */
export function periodoInicial(padrao = PADRAO): string {
  if (typeof window === 'undefined') return padrao;
  try {
    const salvo = localStorage.getItem(CHAVE_PERIODO);
    if (salvo && periodoValido(salvo)) return salvo;
  } catch { /* localStorage bloqueado */ }
  return padrao;
}

type Ctx = { periodo: string; setPeriodo: (v: string) => void };
const PeriodoCtx = createContext<Ctx | null>(null);

export function PeriodoProvider({ children }: { children: React.ReactNode }) {
  const [periodo, setPeriodoState] = useState<string>(() => periodoInicial());
  const setPeriodo = useCallback((v: string) => {
    if (!periodoValido(v)) return;
    setPeriodoState(v);
    try { localStorage.setItem(CHAVE_PERIODO, v); } catch { /* ignora */ }
  }, []);
  // Outra aba do navegador trocou o período: acompanha.
  useEffect(() => {
    const ao = (e: StorageEvent) => { if (e.key === CHAVE_PERIODO && e.newValue && periodoValido(e.newValue)) setPeriodoState(e.newValue); };
    window.addEventListener('storage', ao);
    return () => window.removeEventListener('storage', ao);
  }, []);
  const valor = useMemo(() => ({ periodo, setPeriodo }), [periodo, setPeriodo]);
  return <PeriodoCtx.Provider value={valor}>{children}</PeriodoCtx.Provider>;
}

/**
 * Período global. `query` já vem pronto pra colar na URL: `range=7d` ou `range=custom&from=…&to=…`.
 * Fora do provider (tela sem layout do dashboard) cai num estado local, pra não quebrar.
 */
export function usePeriodo() {
  const ctx = useContext(PeriodoCtx);
  const [local, setLocal] = useState<string>(() => periodoInicial());
  const periodo = ctx ? ctx.periodo : local;
  const setPeriodo = ctx ? ctx.setPeriodo : setLocal;
  return { periodo, setPeriodo, query: `range=${periodo}`, dias: diasDoPeriodo(periodo), rotulo: rotuloPeriodo(periodo) };
}
