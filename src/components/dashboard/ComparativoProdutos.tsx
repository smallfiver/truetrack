'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, card } from '@/lib/ui';

type Linha = {
  name: string; label: string; kind: string; cadastrado: boolean; ativo: boolean;
  vendas: number; receita: number; vendasAnt: number; receitaAnt: number; ticket: number;
  reembolsoN: number; reembolsoV: number; chargebackN: number; reembolsoPct: number | null;
  pix: number; abandono: number; recusado: number; gasto: number; roas: number | null; lucro: number;
  plataformas: string[]; ultimaVenda: string | null; diasSemVenda: number | null;
};
type Geral = {
  periodo: { startDate: string; endDate: string; days: number };
  produtos: Linha[];
  total: Omit<Linha, 'name' | 'label' | 'kind' | 'cadastrado' | 'ativo' | 'plataformas' | 'ultimaVenda' | 'diasSemVenda'>;
  naoCadastrados: { nome: string; vendas: number; receita: number }[];
};

const TIPO: Record<string, string> = { order_bump: 'bump', upsell: 'upsell', downsell: 'downsell' };
const pct = (v: number | null) => (v == null ? '—' : `${v.toFixed(1).replace('.', ',')}%`);
const delta = (a: number, b: number) => (b > 0 ? ((a - b) / b) * 100 : null);

function Variacao({ atual, anterior }: { atual: number; anterior: number }) {
  const v = delta(atual, anterior);
  if (v == null) return null;
  return <span className={`block text-[10px] ${v >= 0 ? 'text-[#28C76F]' : 'text-red-400'}`}>{v >= 0 ? '▲' : '▼'} {Math.abs(v).toFixed(0)}%</span>;
}

function quando(l: Linha) {
  if (l.diasSemVenda == null) return <span className="text-zinc-600">nunca</span>;
  if (l.diasSemVenda <= 0) return <span className="text-[#E4E6EB]">hoje</span>;
  return <span className={l.diasSemVenda >= 3 && l.ativo ? 'text-amber-300' : 'text-zinc-400'}>há {l.diasSemVenda}d</span>;
}

export function ComparativoProdutos({ dateRange }: { dateRange: string }) {
  const [d, setD] = useState<Geral | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setErr(null);
    fetchAuthJson<Geral>(`/api/products/geral?range=${dateRange}`).then(setD).catch((e) => setErr(String(e?.message || e)));
  }, [dateRange]);

  if (err) return <p className="text-sm text-red-400">{err}</p>;
  if (!d) return <div className={`${card} text-sm text-zinc-400`}>Montando o comparativo…</div>;
  const t = d.total;

  return (
    <section aria-label="Comparativo geral" className={`${card} space-y-3`}>
      <div>
        <h2 className="text-sm font-semibold text-zinc-100">Todos os produtos, lado a lado</h2>
        <p className="text-[11px] text-zinc-500">{d.periodo.startDate} a {d.periodo.endDate} · clique no produto para ver o painel completo dele</p>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { r: 'Faturamento', v: brl(t.receita), s: <Variacao atual={t.receita} anterior={t.receitaAnt} /> },
          { r: 'Vendas', v: String(t.vendas), s: <Variacao atual={t.vendas} anterior={t.vendasAnt} /> },
          { r: 'Reembolso + chargeback', v: brl(t.reembolsoV), s: <span className="text-[10px] text-zinc-500">{t.reembolsoN} pedido(s) · {pct(t.reembolsoPct)} das vendas</span>, cor: t.reembolsoN > 0 ? 'text-red-300' : '' },
          { r: 'Gasto em anúncio', v: brl(t.gasto), s: <span className="text-[10px] text-zinc-500">só contas conectadas</span> },
          { r: 'Sobra', v: brl(t.lucro), s: <span className="text-[10px] text-zinc-500">antes de taxa e imposto</span>, cor: t.lucro >= 0 ? 'text-[#28C76F]' : 'text-red-400' },
        ].map((k) => (
          <div key={k.r} className="rounded-lg bg-[#161D31] border border-white/8 p-3">
            <p className="text-[11px] text-zinc-500">{k.r}</p>
            <p className={`text-lg font-bold tabular-nums ${k.cor || 'text-zinc-100'}`}>{k.v}</p>
            {k.s}
          </div>
        ))}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="text-left text-zinc-500">
              <th className="py-2 pr-3 font-normal">Produto</th>
              <th className="py-2 px-2 font-normal text-right">Vendas</th>
              <th className="py-2 px-2 font-normal text-right">Faturamento</th>
              <th className="py-2 px-2 font-normal text-right">Ticket</th>
              <th className="py-2 px-2 font-normal text-right">Reembolso</th>
              <th className="py-2 px-2 font-normal text-right">Gasto</th>
              <th className="py-2 px-2 font-normal text-right">ROAS</th>
              <th className="py-2 px-2 font-normal text-right">Sobra</th>
              <th className="py-2 px-2 font-normal text-right" title="pix gerado / abandono / recusado">Pix · aband. · recus.</th>
              <th className="py-2 px-2 font-normal">Plataforma</th>
              <th className="py-2 pl-2 font-normal text-right">Última venda</th>
            </tr>
          </thead>
          <tbody>
            {d.produtos.map((l) => (
              <tr key={l.name} className={`border-t border-white/6 ${l.ativo ? '' : 'opacity-60'}`}>
                <td className="py-2 pr-3 max-w-[240px]">
                  {l.cadastrado
                    ? <Link href={`/dashboard/products/${encodeURIComponent(l.name)}`} className="text-zinc-100 hover:text-[#E4E6EB] truncate block">{l.label}</Link>
                    : <span className="text-amber-300 truncate block">{l.label}</span>}
                  <span className="text-[10px] text-zinc-500">
                    {!l.cadastrado ? 'não cadastrado' : !l.ativo ? 'desativado' : TIPO[l.kind] || ''}
                  </span>
                </td>
                <td className="py-2 px-2 text-right tabular-nums text-zinc-200">{l.vendas}<Variacao atual={l.vendas} anterior={l.vendasAnt} /></td>
                <td className="py-2 px-2 text-right tabular-nums text-zinc-200">{brl(l.receita)}<Variacao atual={l.receita} anterior={l.receitaAnt} /></td>
                <td className="py-2 px-2 text-right tabular-nums text-zinc-400">{l.vendas ? brl(l.ticket) : '—'}</td>
                <td className={`py-2 px-2 text-right tabular-nums ${l.reembolsoN ? 'text-red-300' : 'text-zinc-500'}`}>
                  {l.reembolsoN ? `${l.reembolsoN} · ${brl(l.reembolsoV)}` : '—'}
                  {l.reembolsoPct != null && l.reembolsoN > 0 && <span className="block text-[10px] text-zinc-500">{pct(l.reembolsoPct)}</span>}
                </td>
                <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{l.gasto > 0 ? brl(l.gasto) : '—'}</td>
                <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{l.roas == null ? '—' : `${l.roas.toFixed(2).replace('.', ',')}x`}</td>
                <td className={`py-2 px-2 text-right tabular-nums ${l.lucro >= 0 ? 'text-[#28C76F]' : 'text-red-400'}`}>{l.vendas || l.gasto ? brl(l.lucro) : '—'}</td>
                <td className="py-2 px-2 text-right tabular-nums text-zinc-400">{l.pix} · {l.abandono} · {l.recusado}</td>
                <td className="py-2 px-2 text-zinc-400 capitalize">{l.plataformas.join(', ') || '—'}</td>
                <td className="py-2 pl-2 text-right">{quando(l)}</td>
              </tr>
            ))}
            <tr className="border-t-2 border-white/15 font-semibold">
              <td className="py-2 pr-3 text-zinc-100">Total</td>
              <td className="py-2 px-2 text-right tabular-nums text-zinc-100">{t.vendas}</td>
              <td className="py-2 px-2 text-right tabular-nums text-zinc-100">{brl(t.receita)}</td>
              <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{t.vendas ? brl(t.ticket) : '—'}</td>
              <td className="py-2 px-2 text-right tabular-nums text-red-300">{t.reembolsoN ? `${t.reembolsoN} · ${brl(t.reembolsoV)}` : '—'}</td>
              <td className="py-2 px-2 text-right tabular-nums text-zinc-200">{brl(t.gasto)}</td>
              <td className="py-2 px-2 text-right tabular-nums text-zinc-200">{t.roas == null ? '—' : `${t.roas.toFixed(2).replace('.', ',')}x`}</td>
              <td className={`py-2 px-2 text-right tabular-nums ${t.lucro >= 0 ? 'text-[#28C76F]' : 'text-red-400'}`}>{brl(t.lucro)}</td>
              <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{t.pix} · {t.abandono} · {t.recusado}</td>
              <td colSpan={2} />
            </tr>
          </tbody>
        </table>
      </div>

      {d.naoCadastrados.length > 0 && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
          <p className="text-xs text-amber-200 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Vendas de produto que ainda não está cadastrado (entram no total, mas não têm painel)</p>
          {d.naoCadastrados.map((n) => (
            <p key={n.nome} className="text-xs text-zinc-300 mt-1">• {n.nome}: {n.vendas} venda(s), {brl(n.receita)} — cadastre no quadro acima para ter o painel dele</p>
          ))}
        </div>
      )}

      <p className="text-[11px] text-zinc-500">
        Cada venda conta uma vez, no produto que foi vendido (bump e upsell no próprio nome), então a soma é o faturamento real da empresa.
        O painel individual mostra também o que foi vendido junto no mesmo pedido, por isso pode dar maior. Gasto é só das contas do Google conectadas ao painel.
      </p>
    </section>
  );
}
