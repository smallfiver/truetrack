'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { fetchAuthJson } from '@/lib/auth';
import type { Frescor } from '@/lib/frescor';
import { INTERVALOS, useAutoAtualizar } from '@/lib/useAutoAtualizar';

// Leitura de /api/frescor compartilhada: a linha do topo (IdadeDoDado) e as etiquetas "gasto de há X"
// espalhadas pela tela leem do MESMO lugar. Uma busca por filtro, não uma por etiqueta.

/** `desvio` = relógio do navegador − relógio do banco, medido na chegada. Serve para contar a idade pelo relógio do banco. */
export type LeituraFrescor = { dados: Frescor; desvio: number };

type Entrada = { leitura: LeituraFrescor | null; ouvintes: Set<() => void>; emVoo: Promise<void> | null };
const loja = new Map<string, Entrada>();
const entrada = (qs: string): Entrada => {
  let e = loja.get(qs);
  if (!e) { e = { leitura: null, ouvintes: new Set(), emVoo: null }; loja.set(qs, e); }
  return e;
};

/** Busca (uma por vez por filtro) e avisa quem está ouvindo. Rejeita se falhar: quem chama decide o que fazer. */
function buscar(qs: string): Promise<void> {
  const e = entrada(qs);
  if (e.emVoo) return e.emVoo;
  e.emVoo = fetchAuthJson<Frescor>(`/api/frescor${qs}`)
    .then((dados) => {
      const banco = Date.parse(dados.agora);
      e.leitura = { dados, desvio: Number.isFinite(banco) ? Date.now() - banco : 0 };
      e.ouvintes.forEach((f) => f());
    })
    .finally(() => { e.emVoo = null; });
  return e.emVoo;
}

const semServidor = () => null;

/**
 * Idade de cada fonte de dado. `produto`/`conta` olham só as contas daquele produto ou daquela conta.
 * `atualizar`: este componente é quem refaz a leitura de tempos em tempos (só a linha do topo liga isso).
 */
export function useFrescor(filtro: { produto?: string | null; conta?: string | null } = {}, atualizar = false) {
  const p = new URLSearchParams();
  if (filtro.produto) p.set('product_id', filtro.produto);
  if (filtro.conta) p.set('conta', filtro.conta);
  const qs = p.toString() ? `?${p.toString()}` : '';

  const assinar = useCallback((f: () => void) => {
    const e = entrada(qs);
    e.ouvintes.add(f);
    return () => { e.ouvintes.delete(f); };
  }, [qs]);
  const leitura = useSyncExternalStore(assinar, () => entrada(qs).leitura, semServidor);

  const carregar = useCallback(() => buscar(qs), [qs]);
  // Primeira leitura (se outra parte da tela já buscou, aproveita a dela).
  useEffect(() => {
    if (!entrada(qs).leitura) buscar(qs).catch(() => { /* a linha mostra "…" e tenta de novo sozinha */ });
  }, [qs]);
  const auto = useAutoAtualizar(carregar, { intervalo: INTERVALOS.frescor, pausado: !atualizar, sempre: true });

  return { leitura, falhas: auto.falhas };
}

/** Um relógio que anda sozinho: faz o "há 7 min" virar "há 8 min" sem ninguém recarregar nada. */
export function useAgora(aCada = 10_000): number {
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), aCada);
    return () => clearInterval(t);
  }, [aCada]);
  return agora;
}
