'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// ATUALIZAÇÃO AUTOMÁTICA DAS TELAS — um gancho só, com as mesmas regras em todo lugar:
//   1. só roda com a aba VISÍVEL; ao voltar para a aba, recarrega se já passou do intervalo;
//   2. nunca dispara por cima de uma carga que ainda não terminou (o intervalo conta do FIM da carga anterior);
//   3. não pisca: quem recarrega é uma função "silenciosa" da tela, que troca o dado sem voltar ao "carregando";
//   4. espera a pessoa parar: não recarrega com janela/painel/menu aberto, com alguém digitando num campo,
//      nem logo depois de um movimento do mouse (a linha não muda de lugar embaixo do cursor) ou de um clique
//      (a ação que o clique disparou, como pausar uma campanha, termina antes de a lista ser trocada);
//   5. deu erro: fica o dado antigo, a espera dobra a cada falha (recuo) e a tela é avisada (`falhas`).
//
// REGRA DE COTA: só entra aqui rota que lê do banco (D1). Rota que consulta Google Ads, GA4, VTurb ou IA a cada
// chamada NÃO pode ser recarregada sozinha: o Google Ads dá 15 mil operações por dia para TODAS as contas.

/** De quanto em quanto tempo cada tipo de tela busca de novo. Valores conservadores, num lugar só. */
export const INTERVALOS = {
  /** Telas leves de vendas (lista de vendas rastreadas, eventos de venda do produto): 30 s. */
  leve: 30_000,
  /** Telas pesadas, com várias consultas por carga (resumo, painel do produto, campanhas, lucro real): 60 s. */
  pesada: 60_000,
  /** A linha "idade do dado" no topo (rota /api/frescor: leve, com cache de 20 s): 60 s. */
  frescor: 60_000,
} as const;

/** Com erro seguido, a espera dobra até este teto. */
const RECUO_MAXIMO = 10 * 60_000;
/** De quanto em quanto tempo o gancho confere se já é hora (não busca nada, só olha o relógio). */
const CONFERE_A_CADA = 5_000;
/** Depois de mexer o mouse ou rolar a tela, espera isto parado antes de trocar o dado na tela. */
const ESPERA_PARADO = 3_000;
/** Depois de um clique ou de uma tecla, espera mais: dá tempo de a ação pedida (salvar, pausar) terminar. */
const ESPERA_CLIQUE = 10_000;
/** Com um campo de texto em foco, considera "digitando" se houve tecla neste tempo. */
const ESPERA_DIGITANDO = 20_000;
/** Carga que não volta nunca (rede travada) deixa de segurar a fila depois disto. */
const CARGA_PRESA = 2 * 60_000;
/** O que conta como "tem algo aberto por cima da tela": as janelas, gavetas e menus do painel usam um fundo `fixed inset-0`. */
const SELETOR_ABERTO = '.fixed.inset-0, [aria-modal="true"]';

// ── o que a pessoa está fazendo agora (um ouvinte só para a página inteira) ──
let ultimoGesto = 0;
let ultimoClique = 0;
let ultimaTecla = 0;
let ouvindo = false;
function ouvirGestos() {
  if (ouvindo || typeof window === 'undefined') return;
  ouvindo = true;
  const gesto = () => { ultimoGesto = Date.now(); };
  const clique = () => { ultimoClique = Date.now(); };
  const tecla = () => { ultimoClique = Date.now(); ultimaTecla = Date.now(); };
  const op = { passive: true, capture: true } as const;
  window.addEventListener('pointermove', gesto, op);
  window.addEventListener('wheel', gesto, op);
  window.addEventListener('touchstart', gesto, op);
  window.addEventListener('pointerdown', clique, op);
  window.addEventListener('keydown', tecla, op);
}

function digitando(): boolean {
  const el = document.activeElement as HTMLElement | null;
  if (!el) return false;
  const campo =
    el.tagName === 'TEXTAREA' || el.isContentEditable ||
    (el.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit', 'range', 'file'].includes((el as HTMLInputElement).type));
  return campo && Date.now() - ultimaTecla < ESPERA_DIGITANDO;
}

// ── pausa pedida por um componente qualquer (janela, gaveta, edição em linha) ──
let pausasPedidas = 0;

/**
 * O jeito simples de dizer "pausado": enquanto `pausar` for verdadeiro, NENHUMA tela recarrega sozinha.
 * Use dentro de uma janela/gaveta/edição que não pode ser atropelada: `usePausarAtualizacao(aberto)`.
 * (Janelas no padrão do painel, com `fixed inset-0`, já pausam sozinhas; isto é para o que foge do padrão.)
 */
export function usePausarAtualizacao(pausar: boolean) {
  useEffect(() => {
    if (!pausar) return;
    pausasPedidas++;
    return () => { pausasPedidas--; };
  }, [pausar]);
}

function telaOcupada(): boolean {
  if (pausasPedidas > 0) return true;
  if (Date.now() - ultimoGesto < ESPERA_PARADO) return true;
  if (Date.now() - ultimoClique < ESPERA_CLIQUE) return true;
  if (digitando()) return true;
  return !!document.querySelector(SELETOR_ABERTO);
}

export type AutoAtualizar = {
  /** Quando o dado da tela foi buscado com sucesso pela última vez (carga da tela ou automática). */
  atualizadoEm: number | null;
  /** Quantas tentativas automáticas seguidas falharam. Zero = tudo certo. */
  falhas: number;
  /** Já era hora de atualizar, mas está esperando a pessoa parar de mexer ou fechar a janela. */
  emPausa: boolean;
  /** A tela chama quando ela mesma carregou com sucesso (abrir, trocar filtro, botão Atualizar): zera o relógio. */
  marcar: () => void;
};

/**
 * Recarrega os dados de uma tela em intervalo.
 *
 * `recarregar` é a carga SILENCIOSA da tela: busca, troca o dado e devolve uma promessa que REJEITA se falhar
 * (não mexe em "carregando", não limpa o que está na tela). Passe com useCallback: quando ela muda
 * (trocou período ou produto), o relógio recomeça, porque a própria tela já está buscando de novo.
 *
 * Opções: `intervalo` (use INTERVALOS), `pausado` (a tela diz que não é hora: seleção em andamento, aba errada…),
 * `sempre` (não espera a pessoa parar: só para leituras que não mexem em nada clicável, como a idade do dado).
 */
export function useAutoAtualizar(
  recarregar: () => Promise<unknown>,
  { intervalo, pausado = false, sempre = false }: { intervalo: number; pausado?: boolean; sempre?: boolean },
): AutoAtualizar {
  const [atualizadoEm, setAtualizadoEm] = useState<number | null>(null);
  const [falhas, setFalhas] = useState(0);
  const [emPausa, setEmPausa] = useState(false);
  const r = useRef({ recarregar, intervalo, pausado, sempre, ultima: 0, falhas: 0, emCurso: 0, vez: 0, emPausa: false });

  const marcar = useCallback(() => {
    const e = r.current;
    e.ultima = Date.now();
    e.falhas = 0;
    setAtualizadoEm(e.ultima);
    setFalhas(0);
  }, []);

  // A carga mudou (outro período, outro produto): o que estava em voo não vale mais e o relógio recomeça.
  useEffect(() => {
    const e = r.current;
    e.recarregar = recarregar;
    e.vez++;
    e.ultima = Date.now();
    e.falhas = 0;
    e.emCurso = 0;
  }, [recarregar]);
  useEffect(() => {
    const e = r.current;
    e.intervalo = intervalo; e.pausado = pausado; e.sempre = sempre;
  }, [intervalo, pausado, sempre]);

  useEffect(() => {
    ouvirGestos();
    const pausa = (v: boolean) => { const e = r.current; if (e.emPausa !== v) { e.emPausa = v; setEmPausa(v); } };
    const tentar = () => {
      const e = r.current;
      if (document.hidden) return;
      if (e.emCurso && Date.now() - e.emCurso < CARGA_PRESA) return;
      const espera = Math.min(e.intervalo * 2 ** e.falhas, RECUO_MAXIMO);
      if (Date.now() - e.ultima < espera) { pausa(false); return; }
      if (e.pausado || (!e.sempre && telaOcupada())) { pausa(true); return; }
      pausa(false);
      const vez = e.vez;
      e.emCurso = Date.now();
      Promise.resolve()
        .then(() => e.recarregar())
        .then(
          () => { if (vez !== e.vez) return; e.falhas = 0; setFalhas(0); setAtualizadoEm(Date.now()); },
          () => { if (vez !== e.vez) return; e.falhas++; setFalhas(e.falhas); },
        )
        .finally(() => { if (vez === e.vez) { e.emCurso = 0; e.ultima = Date.now(); } });
    };
    const relogio = setInterval(tentar, CONFERE_A_CADA);
    const aoVoltar = () => { if (!document.hidden) tentar(); };
    document.addEventListener('visibilitychange', aoVoltar);
    return () => { clearInterval(relogio); document.removeEventListener('visibilitychange', aoVoltar); };
  }, []);

  return { atualizadoEm, falhas, emPausa, marcar };
}
