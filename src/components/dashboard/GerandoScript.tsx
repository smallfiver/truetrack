'use client';

import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Circle, Loader2, XCircle, Clock } from 'lucide-react';
import { post } from '@/lib/ui';

// Tela de carregamento do "Gerar script" (GTM + GA4). O servidor manda cada etapa ao vivo (SSE) conforme o
// gerador avança — assim o gestor vê que está andando, e vê quando o Google pede pausa por cota (a principal
// causa da demora), em vez de encarar um botão parado por 3 minutos.

const ETAPAS: { id: string; rotulo: string }[] = [
  { id: 'preparando', rotulo: 'Preparando o produto' },
  { id: 'ga4', rotulo: 'Criando a propriedade GA4' },
  { id: 'ga4_ok', rotulo: 'GA4 pronto (públicos e dimensões)' },
  { id: 'gtm', rotulo: 'Criando o container GTM' },
  { id: 'gtm_base', rotulo: 'Variáveis e acionadores' },
  { id: 'tags', rotulo: 'Tags de funil e retenção da VSL' },
  { id: 'pastas', rotulo: 'Organizando em pastas' },
  { id: 'publicando', rotulo: 'Publicando o container' },
  { id: 'publicado', rotulo: 'Publicado' },
];

type Fim = { gtm: string; ga4: string };
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export function GerandoScript({ produto, onFechar }: { produto: string; onFechar: (gerou: boolean) => void }) {
  const [atual, setAtual] = useState(0); // índice da etapa em andamento
  const [segundos, setSegundos] = useState(0);
  const [espera, setEspera] = useState(0); // contagem regressiva da pausa do Google
  const [fim, setFim] = useState<Fim | null>(null);
  const [erro, setErro] = useState<{ erro: string; log: string } | null>(null);
  const [verLog, setVerLog] = useState(false);
  const iniciou = useRef(false);

  const terminou = !!fim || !!erro;

  useEffect(() => {
    if (terminou) return;
    const t = setInterval(() => {
      setSegundos((s) => s + 1);
      setEspera((e) => (e > 0 ? e - 1 : 0));
    }, 1000);
    return () => clearInterval(t);
  }, [terminou]);

  useEffect(() => {
    if (iniciou.current) return; // StrictMode monta 2x em dev: gera uma vez só
    iniciou.current = true;
    (async () => {
      try {
        const res = await post('/api/products/gerar-script', { product: produto, stream: true });
        if (!res.ok || !res.body) {
          const j = await res.json().catch(() => ({}));
          setErro({ erro: j.error || 'Não consegui iniciar a geração.', log: j.log || '' });
          return;
        }
        const leitor = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        let fechou = false; // chegou "fim" ou "erro"
        for (;;) {
          const { value, done } = await leitor.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          const blocos = buf.split('\n\n');
          buf = blocos.pop() || '';
          for (const b of blocos) {
            const linha = b.split('\n').find((l) => l.startsWith('data: '));
            if (!linha) continue;
            let ev: any;
            try { ev = JSON.parse(linha.slice(6)); } catch { continue; }
            if (ev.tipo === 'etapa') {
              const i = ETAPAS.findIndex((e) => e.id === ev.etapa);
              if (i >= 0) setAtual((a) => Math.max(a, i));
              setEspera(0);
            } else if (ev.tipo === 'espera') {
              setEspera(Number(ev.segundos) || 65);
            } else if (ev.tipo === 'fim') {
              fechou = true;
              setAtual(ETAPAS.length);
              setFim({ gtm: ev.gtm, ga4: ev.ga4 });
            } else if (ev.tipo === 'erro') {
              fechou = true;
              setErro({ erro: ev.erro || 'O gerador falhou.', log: ev.log || '' });
            }
          }
        }
        if (!fechou) setErro({ erro: 'A conexão fechou antes do fim. O script pode ter sido criado mesmo assim — recarregue a página em 1 minuto.', log: '' });
      } catch (e) {
        setErro({ erro: `A conexão caiu no meio: ${(e as Error)?.message || e}. O script pode ter sido criado mesmo assim — recarregue a página em 1 minuto.`, log: '' });
      }
    })();
  }, [produto]);

  // Stream acabou sem "fim" nem "erro" (servidor reiniciou, proxy cortou).
  useEffect(() => {
    if (!terminou && segundos > 280) setErro({ erro: 'Passou do tempo limite (4 min). Recarregue a página: se o script tiver sido criado, ele aparece.', log: '' });
  }, [segundos, terminou]);

  return (
    <>
      <div className="fixed inset-0 bg-black/60 z-50" />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-2xl bg-[#161D31] border border-white/10 shadow-2xl p-6 space-y-5">
          <div>
            <h3 className="text-base font-semibold text-zinc-100">
              {fim ? 'Script pronto' : erro ? 'Não deu certo' : 'Gerando o script do produto'}
            </h3>
            {!terminou && (
              <p className="text-xs text-zinc-400 mt-1 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" /> {mmss(segundos)} de ~3 min · não feche esta página
              </p>
            )}
          </div>

          {espera > 0 && !terminou && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
              O Google pediu uma pausa (limite de uso da API). Continuando em {espera}s — é normal, não precisa fazer nada.
            </div>
          )}

          <ol className="space-y-2.5">
            {ETAPAS.map((e, i) => {
              const feita = i < atual || !!fim;
              const agora = i === atual && !terminou;
              const falhou = i === atual && !!erro;
              return (
                <li key={e.id} className="flex items-center gap-2.5 text-sm">
                  {feita ? <CheckCircle2 className="w-4 h-4 text-[#28C76F] shrink-0" />
                    : falhou ? <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                    : agora ? <Loader2 className="w-4 h-4 text-[#E4E6EB] animate-spin shrink-0" />
                    : <Circle className="w-4 h-4 text-zinc-600 shrink-0" />}
                  <span className={feita ? 'text-zinc-300' : agora ? 'text-zinc-100 font-medium' : falhou ? 'text-red-300' : 'text-zinc-500'}>{e.rotulo}</span>
                </li>
              );
            })}
          </ol>

          {fim && (
            <div className="rounded-lg border border-[#E4E6EB]/30 bg-[#E4E6EB]/5 px-3 py-2 text-xs text-zinc-200">
              GTM <b>{fim.gtm}</b> e GA4 <b>{fim.ga4}</b> criados e publicados. O snippet aparece na tela em seguida.
            </div>
          )}

          {erro && (
            <div className="space-y-2">
              <p className="text-xs text-red-300">{erro.erro}</p>
              {erro.log && (
                <>
                  <button onClick={() => setVerLog((v) => !v)} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer">{verLog ? 'esconder detalhes' : 'ver detalhes'}</button>
                  {verLog && <pre className="max-h-40 overflow-auto rounded bg-black/40 p-2 text-[10px] text-zinc-400 whitespace-pre-wrap">{erro.log}</pre>}
                </>
              )}
            </div>
          )}

          {terminou && (
            <button onClick={() => onFechar(!!fim)} className="w-full py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer">
              {fim ? 'Ver o script' : 'Fechar'}
            </button>
          )}
        </div>
      </div>
    </>
  );
}
