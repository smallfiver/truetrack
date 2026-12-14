'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';

import { useEffect, useState } from 'react';
import { useProduct } from '@/contexts/ProductContext';
import { Filter, AlertTriangle } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';
import { moeda } from '@/lib/ui';

type Page = {
  hostname: string; visitors: number; checkouts: number; sales: number; revenue: number; pix: number; abandoned: number; refused: number;
  click_rate: number; close_rate: number; conv_rate: number; rpv: number; speed: { score: number | null; lcp: number | null } | null;
  leak: 'checkout' | 'pagina' | null;
};
type Data = { pages: Page[]; totals: { visitors: number; checkouts: number; sales: number; revenue: number }; currency?: string; diasSemDado?: string[] };

const num = (v: number) => Math.round(v || 0).toLocaleString('pt-BR');
const pct = (v: number) => `${(v || 0).toFixed(1)}%`;

function Bar({ v, max }: { v: number; max: number }) {
  return (
    <div className="h-1 mt-1 rounded-full bg-white/5 overflow-hidden">
      <div className="h-full bg-[#005AE3]/60" style={{ width: `${Math.min(100, (v / Math.max(max, 1)) * 100)}%` }} />
    </div>
  );
}

export function FunilConteudo() {
  const { periodo: range } = usePeriodo(); // período global do painel
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  const { pq } = useProduct();
  useEffect(() => {
    setData(null);
    setError(null);
    fetchAuthJson<Data>(`/api/funnel?range=${range}${pq}`).then(setData).catch((e) => setError(e.message));
  }, [range, pq]);

  const t = data?.totals;
  const cur = data?.currency || 'BRL';
  const leaks = (data?.pages ?? []).filter((p) => p.leak);
  const maxV = Math.max(...(data?.pages ?? []).map((p) => p.visitors), 1);

  return (
    <div className="flex flex-col min-h-full">
      <div className="flex-1 p-4 md:p-6 space-y-5">
        <div className="flex flex-wrap gap-2">
          <SeletorPeriodo />
        </div>

        {error && <div className="text-sm text-red-400">{error}</div>}
        {!data && !error && <div className="text-sm text-zinc-500">Carregando…</div>}

        {data && t && (
          <>
            {(data.diasSemDado?.length ?? 0) > 0 && (
              <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-200/90 leading-relaxed">
                <b>Sem dado de visita em {data.diasSemDado!.map((d) => d.slice(8) + '/' + d.slice(5, 7)).join(', ')}.</b> O rastreamento de página gravou pouco ou nada nesses dias
                (o navegador bloqueava o envio; já corrigido) e essas visitas não podem ser recuperadas. Visitantes e cliques deste período aparecem menores do que foram;
                vendas e receita não são afetadas (vêm da plataforma de pagamento).
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {[
                { l: 'Visitantes', v: num(t.visitors) },
                { l: 'Clicaram em comprar', v: `${num(t.checkouts)} · ${pct(t.visitors ? (t.checkouts / t.visitors) * 100 : 0)}` },
                { l: 'Compraram', v: `${num(t.sales)} · ${pct(t.checkouts ? (t.sales / t.checkouts) * 100 : 0)} dos cliques` },
                { l: `${cur} por visitante`, v: moeda(t.visitors ? t.revenue / t.visitors : 0, cur) },
              ].map((k) => (
                <div key={k.l} className="rounded-xl p-3.5 border bg-[#283046] border-white/8">
                  <p className="text-[11px] text-zinc-400">{k.l}</p>
                  <p className="text-lg font-bold text-zinc-100 mt-1">{k.v}</p>
                </div>
              ))}
            </div>

            {leaks.length > 0 && (
              <div className="rounded-xl border border-red-500/20 bg-red-500/5 p-4 space-y-1.5">
                <p className="text-sm font-semibold text-red-300 flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Onde está vazando</p>
                {leaks.slice(0, 6).map((p) => (
                  <p key={p.hostname} className="text-xs text-zinc-300">
                    <b>{p.hostname}</b>:{' '}
                    {p.leak === 'checkout'
                      ? `${num(p.checkouts)} clicaram em comprar e só ${p.sales} compraram (${pct(p.close_rate)}). O problema é no CHECKOUT: preço, moeda, forma de pagamento ou página do checkout.`
                      : `${num(p.visitors)} visitas e só ${pct(p.click_rate)} clicaram em comprar. O problema é na PÁGINA/VSL: oferta, botão ou velocidade.`}
                    {p.speed?.lcp && p.speed.lcp > 5 ? ` Carrega em ${p.speed.lcp}s no celular.` : ''}
                  </p>
                ))}
              </div>
            )}

            <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-white/6 flex items-center gap-2">
                <Filter className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-zinc-100">Páginas</h3>
                <span className="text-[11px] text-zinc-500 ml-auto">visitantes únicos · atualiza de hora em hora</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-zinc-500 border-b border-white/5">
                      <th className="text-left font-medium px-5 py-2">Página</th>
                      <th className="text-right font-medium px-3 py-2">Visitas</th>
                      <th className="text-right font-medium px-3 py-2">Clicou comprar</th>
                      <th className="text-right font-medium px-3 py-2">Pix</th>
                      <th className="text-right font-medium px-3 py-2">Abandonou</th>
                      <th className="text-right font-medium px-3 py-2">Comprou</th>
                      <th className="text-right font-medium px-3 py-2">% dos cliques</th>
                      <th className="text-right font-medium px-3 py-2">{cur}/visita</th>
                      <th className="text-right font-medium px-5 py-2">Velocidade</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.pages.length === 0 && (
                      <tr><td colSpan={9} className="px-5 py-8 text-center text-zinc-500">Nenhuma página com visitas suficientes neste período. Escolha um período maior ou aguarde: a tabela é recalculada de hora em hora com as visitas de hoje.</td></tr>
                    )}
                    {data.pages.map((p) => (
                      <tr key={p.hostname} className={`border-b border-white/[0.03] ${p.leak ? 'bg-red-500/[0.04]' : ''}`}>
                        <td className="px-5 py-2 text-zinc-200">
                          <div className="min-w-[200px]">
                            <a href={`https://${p.hostname}`} target="_blank" rel="noreferrer" className="hover:text-[#E4E6EB]">{p.hostname}</a>
                            <Bar v={p.visitors} max={maxV} />
                          </div>
                        </td>
                        <td className="text-right px-3 py-2 text-zinc-300">{num(p.visitors)}</td>
                        <td className="text-right px-3 py-2 text-zinc-300">{num(p.checkouts)} <span className="text-zinc-500">({pct(p.click_rate)})</span></td>
                        <td className="text-right px-3 py-2 text-zinc-400">{p.pix}</td>
                        <td className="text-right px-3 py-2 text-zinc-400">{p.abandoned}</td>
                        <td className="text-right px-3 py-2 text-zinc-100 font-semibold">{p.sales}</td>
                        <td className={`text-right px-3 py-2 ${p.checkouts >= 30 && p.close_rate < 2 ? 'text-red-400' : 'text-zinc-300'}`}>{pct(p.close_rate)}</td>
                        <td className="text-right px-3 py-2 text-[#E4E6EB]">{moeda(p.rpv, cur)}</td>
                        <td className="text-right px-5 py-2">
                          {p.speed?.score != null ? (
                            <span className={p.speed.score >= 50 ? 'text-[#28C76F]' : p.speed.score >= 35 ? 'text-amber-300' : 'text-red-400'}>
                              {p.speed.score} · {p.speed.lcp}s
                            </span>
                          ) : <span className="text-zinc-600">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="text-[11px] text-zinc-500">
              &quot;Clicou comprar&quot; = clique no botão que leva ao checkout. Velocidade = nota do Google no celular (0–100) e tempo até a página aparecer;
              só aparece para páginas que estão em anúncios ativos.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

// Página de sempre: mesma tela, com TopBar. O conteúdo puro (FunilConteudo) é o que entra embutido em Mais funções do produto.
export default function FunilPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <TopBar filtraProduto title="Funil por Página" subtitle="Visitou → clicou em comprar → Pix/abandono → comprou, em cada página" />
      <div className="flex-1">
        <FunilConteudo />
      </div>
    </div>
  );
}
