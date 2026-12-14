'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';

import { Fragment, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';

type Product = {
  id: string; name: string; users: number; sessions: number; avg_session_sec: number; engagement_rate: number;
  page_views: number; video_users: number; checkout_users: number; purchases: number; abandoned: number;
};
type Data = { products: Product[]; empty: string[]; vendas_reais?: Record<string, number> };
type Detail = { marks: { mark: string; users: number }[]; devices: { device: string; users: number; engagement_rate: number; avg_session_sec: number }[] };
type Demo = { demografia: { dim: 'idade' | 'genero' | 'aparelho'; valor: string; users: number; compradores: number }[] };
const GEN: Record<string, string> = { male: 'Homens', female: 'Mulheres' };

// Quem visita x quem compra, por idade e gênero. Pedido do Bryan: "quem mais converte".
function Demografia({ id, range }: { id: string; range: string }) {
  const [d, setD] = useState<Demo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { setD(null); setErr(null); fetchAuthJson<Demo>(`/api/ga4?range=${range}&property=${id}&demografia=1`).then(setD).catch((e) => setErr(e.message)); }, [id, range]);
  if (err) return <p className="text-xs text-[#EA5455]">{err}</p>;
  if (!d) return <p className="text-xs text-[#676d7d]">Carregando demografia…</p>;
  const grupos: { dim: Demo['demografia'][number]['dim']; titulo: string }[] = [{ dim: 'idade', titulo: 'Por idade' }, { dim: 'genero', titulo: 'Por gênero' }];
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
      {grupos.map((g) => {
        const linhas = d.demografia.filter((x) => x.dim === g.dim);
        const totalU = linhas.reduce((a, x) => a + x.users, 0), totalC = linhas.reduce((a, x) => a + x.compradores, 0);
        return (
          <div key={g.dim}>
            <h4 className="text-[13px] font-semibold text-[#d0d2d6] mb-2">{g.titulo}</h4>
            {linhas.length === 0 ? <p className="text-xs text-[#676d7d]">Sem dados: ligue os &quot;sinais do Google&quot; na propriedade GA4 e aguarde volume.</p> : (
              <table className="w-full text-sm">
                <thead><tr className="text-[#676d7d]"><th className="text-left font-semibold py-1">Faixa</th><th className="text-right font-semibold">Visitantes</th><th className="text-right font-semibold">Compradores</th><th className="text-right font-semibold">Conv.</th></tr></thead>
                <tbody>
                  {linhas.map((x) => {
                    const conv = x.users ? (x.compradores / x.users) * 100 : 0;
                    const media = totalU ? (totalC / totalU) * 100 : 0;
                    return (
                      <tr key={x.valor} className="border-t border-[#3b4253]">
                        <td className="py-1.5 text-[#d0d2d6]">{GEN[x.valor] || x.valor}</td>
                        <td className="text-right text-[#b4b7bd]">{num(x.users)} <span className="text-[#676d7d]">({pct(x.users, totalU)})</span></td>
                        <td className="text-right text-[#d0d2d6] font-semibold">{num(x.compradores)}</td>
                        <td className={`text-right ${x.compradores && conv >= media ? 'text-[#E4E6EB]' : 'text-[#b4b7bd]'}`}>{x.users ? `${conv.toFixed(1)}%` : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>
        );
      })}
    </div>
  );
}

const num = (v: number) => Math.round(v || 0).toLocaleString('pt-BR');
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
const DEV: Record<string, string> = { mobile: 'Celular', desktop: 'Computador', tablet: 'Tablet', 'smart tv': 'TV' };

function DetailBox({ id, range, base }: { id: string; range: string; base: number }) {
  const [d, setD] = useState<Detail | null>(null);
  useEffect(() => { setD(null); fetchAuthJson<Detail>(`/api/ga4?range=${range}&property=${id}`).then(setD).catch(() => setD({ marks: [], devices: [] })); }, [id, range]);
  if (!d) return <p className="text-xs text-[#676d7d] px-5 py-3">Carregando…</p>;
  const max = Math.max(...d.marks.map((m) => m.users), 1);
  return (
    <div className="px-5 py-4 grid grid-cols-1 lg:grid-cols-2 gap-5 bg-[#161D31]/40">
      <div>
        <h4 className="text-[13px] font-semibold text-[#d0d2d6] mb-2">Até onde assistiram a VSL</h4>
        {d.marks.length === 0 ? <p className="text-xs text-[#676d7d]">Sem marcas de vídeo no período.</p> : d.marks.map((m) => (
          <div key={m.mark} className="mb-1.5">
            <div className="flex justify-between text-xs"><span className="text-[#b4b7bd]">{m.mark}</span><span className="text-[#b4b7bd]">{num(m.users)} <span className="text-[#676d7d]">({pct(m.users, base)} dos visitantes)</span></span></div>
            <div className="h-1.5 rounded-full bg-[#343d55] overflow-hidden"><div className="h-full bg-[#005AE3]" style={{ width: `${(m.users / max) * 100}%` }} /></div>
          </div>
        ))}
      </div>
      <div>
        <h4 className="text-[13px] font-semibold text-[#d0d2d6] mb-2">Por aparelho</h4>
        <table className="w-full text-sm">
          <thead><tr className="text-[#676d7d]"><th className="text-left font-semibold py-1">Aparelho</th><th className="text-right font-semibold">Usuários</th><th className="text-right font-semibold">Engajamento</th><th className="text-right font-semibold">Tempo médio</th></tr></thead>
          <tbody>
            {d.devices.map((x) => (
              <tr key={x.device} className="border-t border-[#3b4253]">
                <td className="py-1.5 text-[#d0d2d6]">{DEV[x.device] || x.device}</td>
                <td className="text-right text-[#b4b7bd]">{num(x.users)}</td>
                <td className="text-right text-[#b4b7bd]">{x.engagement_rate.toFixed(0)}%</td>
                <td className="text-right text-[#b4b7bd]">{mmss(x.avg_session_sec)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="lg:col-span-2 border-t border-[#3b4253] pt-4">
        <Demografia id={id} range={range} />
      </div>
    </div>
  );
}

export default function Ga4Page() {
  const { periodo: range } = usePeriodo(); // período global do painel
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => { setD(null); setErr(null); fetchAuthJson<Data>(`/api/ga4?range=${range}`).then(setD).catch((e) => setErr(e.message)); }, [range]);

  return (
    <div className="flex flex-col min-h-full">
      <TopBar title="Analytics por Produto (GA4)" subtitle="Visitantes, engajamento, tempo na página e quanto da VSL assistiram, produto por produto" />
      <div className="flex-1 p-4 md:p-6 space-y-4">
        <div className="flex flex-wrap gap-2">
          <SeletorPeriodo />
        </div>
        {err && <p className="text-sm text-[#EA5455]">{err}</p>}
        {!d && !err && <p className="text-sm text-[#676d7d]">Consultando o Google Analytics (20 propriedades)…</p>}
        {d && (
          <div className="bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] overflow-hidden">
            <div className="px-5 py-4 border-b border-[#3b4253] flex items-center gap-2">
              <h3 className="text-lg font-medium text-[#d0d2d6]">Produtos com tráfego</h3>
              <span className="text-[11px] text-[#676d7d] ml-auto">clique num produto para ver a VSL e os aparelhos</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-[#676d7d] border-b border-[#3b4253]">
                    <th className="text-left font-semibold px-5 py-2">Produto</th>
                    <th className="text-right font-semibold px-3 py-2">Visitantes</th>
                    <th className="text-right font-semibold px-3 py-2">Engajamento</th>
                    <th className="text-right font-semibold px-3 py-2">Tempo médio</th>
                    <th className="text-right font-semibold px-3 py-2">Assistiram VSL</th>
                    <th className="text-right font-semibold px-3 py-2">Clicou comprar</th>
                    <th className="text-right font-semibold px-3 py-2">Abandonou</th>
                    <th className="text-right font-semibold px-3 py-2" title="Compras que o Google Analytics conseguiu ligar a uma visita">Compras (GA4)</th>
                    <th className="text-right font-semibold px-5 py-2" title="Vendas reais do rastreador (produto principal) — é o número que vale">Vendas reais</th>
                  </tr>
                </thead>
                <tbody>
                  {d.products.map((p) => (
                    <Fragment key={p.id}>
                      <tr onClick={() => setOpen(open === p.id ? null : p.id)} className="border-b border-[#3b4253] hover:bg-[#343d55]/40 cursor-pointer">
                        <td className="px-5 py-2 text-[#d0d2d6]"><span className="flex items-center gap-1.5">{open === p.id ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}{p.name}</span></td>
                        <td className="text-right px-3 py-2 text-[#b4b7bd]">{num(p.users)}</td>
                        <td className={`text-right px-3 py-2 ${p.engagement_rate >= 50 ? 'text-[#28C76F]' : 'text-[#FF9F43]'}`}>{p.engagement_rate.toFixed(0)}%</td>
                        <td className="text-right px-3 py-2 text-[#b4b7bd]">{mmss(p.avg_session_sec)}</td>
                        <td className="text-right px-3 py-2 text-[#b4b7bd]">{num(p.video_users)} <span className="text-[#676d7d]">({pct(p.video_users, p.users)})</span></td>
                        <td className="text-right px-3 py-2 text-[#b4b7bd]">{num(p.checkout_users)} <span className="text-[#676d7d]">({pct(p.checkout_users, p.users)})</span></td>
                        <td className="text-right px-3 py-2 text-[#b4b7bd]">{num(p.abandoned)}</td>
                        <td className="text-right px-3 py-2 text-[#b4b7bd]">{num(p.purchases)}</td>
                        <td className="text-right px-5 py-2 text-[#d0d2d6] font-semibold">{num(d.vendas_reais?.[p.name] ?? 0)}</td>
                      </tr>
                      {open === p.id && <tr><td colSpan={9} className="p-0"><DetailBox id={p.id} range={range} base={p.users} /></td></tr>}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-[11px] text-[#FF9F43] px-5 py-2 border-t border-[#3b4253]">O GA4 só conta a compra que conseguiu ligar a uma visita, por isso "Compras (GA4)" costuma ficar abaixo das <b>Vendas reais</b> do rastreador. Para receita, lucro e CPA use as vendas reais; use o GA4 para comportamento (visitas, engajamento, VSL).</p>
            {d.empty.length > 0 && <p className="text-[11px] text-[#676d7d] px-5 py-3">Sem tráfego no período: {d.empty.join(' · ')}</p>}
          </div>
        )}
      </div>
    </div>
  );
}
