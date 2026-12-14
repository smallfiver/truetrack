'use client';

import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, ArrowDown, ArrowUp, AlertTriangle, Info } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { card } from '@/lib/ui';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { useProduct } from '@/contexts/ProductContext';
import type { PaginasResposta, LinhaPagina } from '@/lib/paginas';

// LUCRO POR PÁGINA DE DESTINO: qual página recebe o dinheiro do anúncio e devolve lucro (ver src/lib/paginas.ts).
const brl = (v: number | null | undefined) => (v == null ? '—' : (v < 0 ? '−' : '') + 'R$ ' + Math.abs(Math.round(v)).toLocaleString('pt-BR'));
const num = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('pt-BR'));
const roasTxt = (v: number | null) => (v == null || !isFinite(v) ? '—' : v.toFixed(2).replace('.', ',') + 'x');
const pct = (v: number | null) => (v == null ? '—' : v.toFixed(1).replace('.', ',') + '%');
const brl2 = (v: number | null) => (v == null ? '—' : 'R$ ' + v.toFixed(2).replace('.', ','));

type Col = { k: keyof LinhaPagina; t: string; ajuda?: string; f: (l: LinhaPagina) => string };
const COLS: Col[] = [
  { k: 'gasto', t: 'Gasto', f: (l) => brl(l.gasto) },
  { k: 'visitas', t: 'Visitas', ajuda: 'Visitas vindas de anúncio (rastreamento do site)', f: (l) => num(l.visitas) },
  { k: 'checkouts', t: 'Checkouts', ajuda: 'Quem clicou para comprar', f: (l) => num(l.checkouts) },
  { k: 'vendas', t: 'Vendas', ajuda: 'Vendas reais, ligadas à campanha da página', f: (l) => num(l.vendas) },
  { k: 'conversaoPct', t: 'Conversão', ajuda: 'Vendas ÷ visitas', f: (l) => pct(l.conversaoPct) },
  { k: 'receita', t: 'Faturamento', f: (l) => brl(l.receita) },
  { k: 'lucro', t: 'Lucro', ajuda: 'Faturamento − gasto − taxa da plataforma − imposto', f: (l) => brl(l.lucro) },
  { k: 'roas', t: 'ROAS', f: (l) => roasTxt(l.roas) },
  { k: 'custoPorVisita', t: 'Custo/visita', f: (l) => brl2(l.custoPorVisita) },
  { k: 'custoPorVenda', t: 'Custo/venda', f: (l) => brl(l.custoPorVenda) },
];

export function PaginasConteudo({ produtoFixo = null }: { produtoFixo?: string | null }) {
  const { periodo } = usePeriodo();
  const { activeProductId } = useProduct();
  const prod = produtoFixo ?? activeProductId;
  const [d, setD] = useState<PaginasResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [ord, setOrd] = useState<{ k: keyof LinhaPagina; desc: boolean }>({ k: 'gasto', desc: true });

  const carregar = (atualizar = false) => {
    setCarregando(true); setErro(null);
    fetchAuthJson<PaginasResposta>(`/api/dashboard/paginas?range=${periodo}${prod ? '&product_id=' + encodeURIComponent(prod) : ''}${atualizar ? '&atualizar=1' : ''}`)
      .then(setD).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  };
  useEffect(() => { carregar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [periodo, prod]);

  const linhas = useMemo(() => {
    if (!d) return [];
    const base = d.linhas.filter((l) => l.gasto > 0 || l.vendas > 0);
    return [...base].sort((a, b) => {
      const x = (a[ord.k] as number | null) ?? -Infinity, y = (b[ord.k] as number | null) ?? -Infinity;
      return ord.desc ? y - x : x - y;
    });
  }, [d, ord]);

  const trocar = (k: keyof LinhaPagina) => setOrd((o) => ({ k, desc: o.k === k ? !o.desc : true }));
  const seta = (k: keyof LinhaPagina) => ord.k !== k ? null : ord.desc ? <ArrowDown className="inline w-3 h-3" /> : <ArrowUp className="inline w-3 h-3" />;

  return (
    <div className="space-y-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-base font-semibold text-zinc-100">Lucro por página de destino</h2>
        <button onClick={() => carregar(true)} disabled={carregando} className="ml-auto inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 text-xs text-zinc-300 cursor-pointer disabled:opacity-50">
          <RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} /> Atualizar
        </button>
      </div>
      {erro && <div className={`${card} text-sm text-red-300 flex items-center gap-2`}><AlertTriangle className="w-4 h-4" />{erro}</div>}
      {!d && !erro && <div className={`${card} text-sm text-zinc-500`}>Carregando…</div>}
      {d && (
        <>
          <div className={`${card} !p-0 overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-[10px] uppercase tracking-wide text-zinc-500">
                  <tr className="border-b border-white/6">
                    <th className="text-left font-medium px-4 py-2">Página</th>
                    <th className="text-right font-medium px-2 py-2">Campanhas</th>
                    {COLS.map((c) => (
                      <th key={c.k} title={c.ajuda} onClick={() => trocar(c.k)} className="text-right font-medium px-2 py-2 cursor-pointer hover:text-zinc-300 whitespace-nowrap">{c.t} {seta(c.k)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/[0.04]">
                  {linhas.length === 0 && <tr><td colSpan={COLS.length + 2} className="px-4 py-6 text-center text-zinc-500">Sem gasto nem venda de campanha neste período.</td></tr>}
                  {linhas.map((l) => (
                    <tr key={l.pagina} className="hover:bg-white/[0.02]">
                      <td className="px-4 py-2 text-zinc-200 whitespace-nowrap">{l.pagina}{l.amostraPequena && <span title="Pouca venda e pouco gasto: não tire conclusão" className="ml-1 text-amber-300">•</span>}</td>
                      <td className="px-2 py-2 text-right tabular-nums text-zinc-400">{l.campanhas}</td>
                      {COLS.map((c) => (
                        <td key={c.k} className={`px-2 py-2 text-right tabular-nums ${c.k === 'lucro' ? (l.lucro >= 0 ? 'text-[#28C76F] font-semibold' : 'text-red-400 font-semibold') : 'text-zinc-300'}`}>{c.f(l)}</td>
                      ))}
                    </tr>
                  ))}
                  {linhas.length > 0 && (
                    <tr className="border-t border-white/10 bg-white/[0.02] font-semibold">
                      <td className="px-4 py-2 text-zinc-100">Total</td>
                      <td className="px-2 py-2 text-right tabular-nums text-zinc-300">{d.total.campanhas}</td>
                      {COLS.map((c) => (
                        <td key={c.k} className={`px-2 py-2 text-right tabular-nums ${c.k === 'lucro' ? (d.total.lucro >= 0 ? 'text-[#28C76F]' : 'text-red-400') : 'text-zinc-200'}`}>{c.f(d.total)}</td>
                      ))}
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
          <div className="space-y-1">
            {d.avisos.map((a, i) => (<p key={i} className="text-[11px] text-zinc-500 flex gap-1.5"><Info className="w-3.5 h-3.5 shrink-0 mt-px" />{a}</p>))}
          </div>
        </>
      )}
    </div>
  );
}
