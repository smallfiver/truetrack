'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { TrendingDown, Pause, RefreshCw } from 'lucide-react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl0, card } from '@/lib/ui';

// "Quem está puxando seu ROI pra baixo" — ranking do pior pro melhor (dados de /api/dashboard/sugadores).
// O objetivo é o gestor bater o olho e saber ONDE agir: qual oferta/campanha tira lucro, quanto do
// prejuízo é dela, e o que acontece com o ROAS geral se ela sair. Pausar é 1 clique (com confirmação
// na própria linha — window.confirm some depois que o navegador bloqueia o diálogo).

type Linha = {
  id: string; nome: string; detalhe: string; gasto: number; receita: number; lucro: number; roas: number;
  roas_sem: number | null; parte_prejuizo: number; veredito?: string; porque?: string; pode_pausar?: boolean;
};
type Dados = {
  totais: { gasto: number; receita: number; lucro: number; roas: number; prejuizo_das_perdedoras: number };
  piores_campanhas: Linha[];
  piores_ofertas: Linha[];
  cenario: { campanhas: string[]; roas_atual: number; roas_sem_top3: number | null; lucro_extra_sem_top3: number };
};

const x = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(2).replace('.', ',')}x`);

export function SugadoresDeRoi({ compacto = false }: { compacto?: boolean }) {
  const { periodo, rotulo } = usePeriodo(); // período global do painel
  const [modo, setModo] = useState<'ofertas' | 'campanhas'>('ofertas');
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [confirmando, setConfirmando] = useState<string | null>(null);
  const [pausando, setPausando] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const carregar = useCallback(() => {
    setCarregando(true); setErro(null);
    fetchAuthJson<Dados>(`/api/dashboard/sugadores?range=${periodo}`)
      .then(setD)
      .catch((e) => setErro(String(e?.message || e)))
      .finally(() => setCarregando(false));
  }, [periodo]);
  useEffect(() => { carregar(); }, [carregar]);

  const pausar = async (l: Linha) => {
    if (confirmando !== l.id) { setConfirmando(l.id); return; }
    setConfirmando(null); setPausando(l.id); setMsg(null);
    const r = await fetchAuth('/api/google-ads/campaigns/bulk-status', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids: [l.id], status: 'PAUSED' }),
    });
    const j = await r.json().catch(() => ({}));
    setPausando(null);
    setMsg(r.ok && j.ok ? `"${l.nome}" pausada no Google Ads.` : `Não consegui pausar: ${j.failed?.[0]?.error || j.error || 'erro no Google Ads'}`);
    if (r.ok && j.ok) carregar();
  };

  const linhas = d ? (modo === 'ofertas' ? d.piores_ofertas : d.piores_campanhas) : [];
  const visiveis = compacto ? linhas.slice(0, 5) : linhas;
  const c = d?.cenario;

  return (
    <div className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <TrendingDown className="w-4 h-4 text-red-400" />
        <h3 className="text-sm font-semibold text-zinc-100">Quem está puxando seu ROI pra baixo</h3>
        <div className="ml-auto flex items-center gap-1">
          <span className="text-[11px] text-zinc-500 mr-1">{rotulo}</span>
          <button onClick={carregar} title="Atualizar" className="p-1.5 rounded-md border border-white/10 text-zinc-400 hover:text-white cursor-pointer">
            <RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {erro && <p className="text-xs text-red-400">{erro}</p>}
      {!d && !erro && <p className="text-xs text-zinc-500">Calculando…</p>}

      {d && (
        <>
          {/* A frase que o gestor precisa ler primeiro */}
          {c && c.campanhas.length > 0 && c.roas_sem_top3 != null ? (
            <div className="rounded-lg border border-red-500/20 bg-red-500/5 px-4 py-3 text-sm text-zinc-200">
              Pausando {c.campanhas.length === 1 ? 'a pior campanha' : `as ${c.campanhas.length} piores campanhas`}, seu ROAS vai de{' '}
              <b className="text-red-300">{x(c.roas_atual)}</b> para <b className="text-[#28C76F]">{x(c.roas_sem_top3)}</b> e o lucro do período sobe{' '}
              <b className="text-[#28C76F]">{brl0(c.lucro_extra_sem_top3)}</b>.
              <span className="block text-[11px] text-zinc-500 mt-1">{c.campanhas.join(' · ')}</span>
            </div>
          ) : (
            <div className="rounded-lg border border-[#E4E6EB]/20 bg-[#E4E6EB]/5 px-4 py-3 text-sm text-zinc-200">
              Nenhuma campanha rodando com prejuízo relevante no período. ROAS geral {x(d.totais.roas)}.
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 text-[11px] text-zinc-400">
            <span>Gasto {brl0(d.totais.gasto)} · Receita ligada a campanha {brl0(d.totais.receita)} · Lucro <b className={d.totais.lucro >= 0 ? 'text-[#28C76F]' : 'text-red-400'}>{brl0(d.totais.lucro)}</b></span>
            <div className="ml-auto flex rounded-lg border border-white/10 overflow-hidden">
              {(['ofertas', 'campanhas'] as const).map((m) => (
                <button key={m} onClick={() => setModo(m)} className={`px-3 py-1 cursor-pointer ${modo === m ? 'bg-white/10 text-zinc-100' : 'text-zinc-400'}`}>
                  Por {m === 'ofertas' ? 'oferta' : 'campanha'}
                </button>
              ))}
            </div>
          </div>

          {msg && <p className="text-xs text-zinc-300">{msg}</p>}

          {visiveis.length === 0 ? (
            <p className="text-xs text-zinc-500">Nenhuma {modo === 'ofertas' ? 'oferta' : 'campanha'} com prejuízo no período (mínimo R$ 50 de gasto pra entrar).</p>
          ) : (
            <>
              {/* Mobile: cards empilhados — a tabela de 7 colunas não cabe na tela e ficava
                  cortando texto e número no meio, só com um scroll horizontal escondido. */}
              <div className="md:hidden space-y-2">
                {visiveis.map((l) => (
                  <div key={l.id} className="rounded-lg border border-white/8 bg-white/[0.02] p-3" title={l.porque || undefined}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-zinc-200 text-sm truncate">{l.nome}</p>
                        <p className="text-[10px] text-zinc-500 truncate">{l.detalhe}</p>
                      </div>
                      <span className="text-red-400 font-semibold tabular-nums text-sm shrink-0">{brl0(l.lucro)}</span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 mt-2.5 text-[11px]">
                      <div>
                        <p className="text-zinc-500">Gasto</p>
                        <p className="text-zinc-300 tabular-nums">{brl0(l.gasto)}</p>
                      </div>
                      <div>
                        <p className="text-zinc-500">Receita</p>
                        <p className="text-zinc-300 tabular-nums">{brl0(l.receita)}</p>
                      </div>
                      <div>
                        <p className="text-zinc-500">ROAS</p>
                        <p className="text-zinc-300 tabular-nums">{x(l.roas)}</p>
                      </div>
                    </div>

                    <p className="mt-2 text-[10px] text-zinc-500">
                      ROAS geral sem ela <b className="text-[#28C76F]">{x(l.roas_sem)}</b> · {l.parte_prejuizo.toFixed(0)}% do prejuízo
                    </p>

                    {modo === 'campanhas' && (
                      l.pode_pausar ? (
                        confirmando === l.id ? (
                          <div className="flex items-center gap-2 mt-2.5">
                            <button onClick={() => pausar(l)} className="flex-1 px-2 py-1.5 rounded bg-red-500/80 text-white text-xs cursor-pointer">confirmar pausa</button>
                            <button onClick={() => setConfirmando(null)} className="px-2 py-1.5 text-xs text-zinc-400 cursor-pointer">não</button>
                          </div>
                        ) : (
                          <button onClick={() => pausar(l)} disabled={pausando === l.id}
                            className="w-full mt-2.5 inline-flex items-center justify-center gap-1 px-2 py-1.5 rounded border border-white/10 text-xs text-zinc-300 hover:text-red-300 hover:border-red-500/30 cursor-pointer disabled:opacity-40">
                            <Pause className="w-3 h-3" /> {pausando === l.id ? 'pausando…' : 'Pausar'}
                          </button>
                        )
                      ) : <p className="mt-2.5 text-[10px] text-zinc-600">pausada</p>
                    )}
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-zinc-500">
                  <tr className="border-b border-white/5">
                    <th className="text-left font-medium py-2 pr-3">{modo === 'ofertas' ? 'Oferta' : 'Campanha'}</th>
                    <th className="text-right font-medium py-2 px-2">Gasto</th>
                    <th className="text-right font-medium py-2 px-2">Receita</th>
                    <th className="text-right font-medium py-2 px-2">Lucro</th>
                    <th className="text-right font-medium py-2 px-2">ROAS</th>
                    <th className="text-right font-medium py-2 px-2" title="Quanto o ROAS de toda a operação seria sem ela">ROAS geral sem ela</th>
                    <th className="text-right font-medium py-2 px-2" title="Parte do prejuízo total que é dela">% do prejuízo</th>
                    {modo === 'campanhas' && <th className="py-2 pl-2" />}
                  </tr>
                </thead>
                <tbody>
                  {visiveis.map((l) => (
                    <tr key={l.id} className="border-b border-white/[0.03]" title={l.porque || undefined}>
                      <td className="py-2 pr-3 max-w-[280px]">
                        <p className="text-zinc-200 truncate">{l.nome}</p>
                        <p className="text-[10px] text-zinc-500 truncate">{l.detalhe}</p>
                      </td>
                      <td className="text-right px-2 text-zinc-300 tabular-nums">{brl0(l.gasto)}</td>
                      <td className="text-right px-2 text-zinc-300 tabular-nums">{brl0(l.receita)}</td>
                      <td className="text-right px-2 text-red-400 font-semibold tabular-nums">{brl0(l.lucro)}</td>
                      <td className="text-right px-2 text-zinc-300 tabular-nums">{x(l.roas)}</td>
                      <td className="text-right px-2 tabular-nums text-[#28C76F]">{x(l.roas_sem)}</td>
                      <td className="text-right px-2 text-zinc-400 tabular-nums">{l.parte_prejuizo.toFixed(0)}%</td>
                      {modo === 'campanhas' && (
                        <td className="pl-2 text-right whitespace-nowrap">
                          {l.pode_pausar ? (
                            confirmando === l.id ? (
                              <span className="inline-flex items-center gap-1.5">
                                <button onClick={() => pausar(l)} className="px-2 py-1 rounded bg-red-500/80 text-white text-[11px] cursor-pointer">confirmar</button>
                                <button onClick={() => setConfirmando(null)} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer">não</button>
                              </span>
                            ) : (
                              <button onClick={() => pausar(l)} disabled={pausando === l.id}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-white/10 text-[11px] text-zinc-300 hover:text-red-300 hover:border-red-500/30 cursor-pointer disabled:opacity-40">
                                <Pause className="w-3 h-3" /> {pausando === l.id ? 'pausando…' : 'Pausar'}
                              </button>
                            )
                          ) : <span className="text-[10px] text-zinc-600">pausada</span>}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </>
          )}
          <div className="flex flex-wrap items-center gap-3 text-[10px] text-zinc-500">
            <span>Lucro aqui = receita que chegou com o número da campanha − gasto em anúncio (antes de taxa e imposto).</span>
            <Link href="/dashboard/geral/google" className="ml-auto text-[#E4E6EB] hover:underline text-[11px]">Ver todas as campanhas →</Link>
          </div>
        </>
      )}
    </div>
  );
}
