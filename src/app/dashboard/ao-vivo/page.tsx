'use client';

import { useEffect, useRef, useState } from 'react';
import { Users } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';
import { brl, inp } from '@/lib/ui';
import { cartao, CabecalhoCartao, th, td, theadCls } from '@/components/dashboard/PecasUtmify';

type Funnel = {
  visitors: number; clicked_buy: number; reached_checkout: number; abandoned: number; pix_generated: number; card_refused: number;
  purchases: number; order_bump: number; upsell: number; downsell: number; revenue: number; refunds: number;
};
type Live = {
  online_now: number;
  funnel: Funnel;
  pages: { hostname: string; visitors: number; clicked_buy: number; purchases: number; revenue: number }[];
  feed: { at: string; kind: string; step?: string; host: string | null; detail: string }[];
  at: string;
};

const num = (v: number) => Math.round(v || 0).toLocaleString('pt-BR');
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : '—');
const hhmm = (utc: string) => new Date(utc.replace(' ', 'T') + 'Z').toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

const KIND: Record<string, { l: string; c: string; i: string }> = {
  landing: { l: 'entrou na página', c: 'text-[#b4b7bd]', i: '•' },
  initiate_checkout: { l: 'clicou em comprar', c: 'text-[#00CFE8]', i: '•' },
  abandoned_checkout: { l: 'abandonou o checkout', c: 'text-[#FF9F43]', i: '•' },
  pix_generated: { l: 'gerou Pix', c: 'text-[#FF9F43]', i: '•' },
  payment_refused: { l: 'cartão recusado', c: 'text-[#EA5455]', i: '•' },
  purchase: { l: 'COMPROU', c: 'text-[#28C76F] font-semibold', i: '•' },
  canceled: { l: 'cancelou', c: 'text-[#EA5455]', i: '•' },
  refund: { l: 'reembolso', c: 'text-[#EA5455]', i: '•' },
};
const STEP: Record<string, string> = { order_bump: 'order bump', upsell: 'upsell', downsell: 'downsell' };

export default function AoVivoPage() {
  return <AoVivoConteudo />;
}

// `produtoFixo`: embutido no dash do produto — só as páginas e vendas dele, sem TopBar.
export function AoVivoConteudo({ produtoFixo }: { produtoFixo?: string }) {
  const [d, setD] = useState<Live | null>(null);
  const [host, setHost] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const load = () =>
      fetchAuthJson<Live>(`/api/live?${host ? `host=${encodeURIComponent(host)}&` : ''}${produtoFixo ? `product_id=${encodeURIComponent(produtoFixo)}` : ''}`)
        .then((x) => { setD(x); setErr(null); })
        .catch((e) => setErr(e.message));
    load();
    timer.current = setInterval(load, 15000);
    return () => { if (timer.current) clearInterval(timer.current); };
  }, [host, produtoFixo]);

  const f = d?.funnel;
  const steps = f
    ? [
        { l: 'Visitaram a página', v: f.visitors, base: f.visitors },
        { l: 'Clicaram em comprar', v: f.clicked_buy, base: f.visitors },
        { l: 'Chegaram no checkout', v: f.reached_checkout, base: f.clicked_buy, hint: 'preencheram os dados (abandono, Pix, cartão ou compra)' },
        { l: 'Compraram (principal)', v: f.purchases, base: f.reached_checkout },
        { l: '+ Order bump', v: f.order_bump, base: f.purchases },
        { l: '+ Upsell', v: f.upsell, base: f.purchases },
        { l: '+ Downsell', v: f.downsell, base: f.purchases },
      ]
    : [];
  const max = Math.max(f?.visitors || 0, 1);

  return (
    <div className="flex flex-col min-h-full">
      {!produtoFixo && <TopBar title="Ao Vivo" subtitle="O funil de hoje acontecendo agora: página → checkout → compra → upsell" showDateFilter={false} />}
      <div className={`flex-1 space-y-6 ${produtoFixo ? '' : 'p-4 sm:p-6'}`}>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex items-center gap-2 text-sm text-[#d0d2d6]">
            <span className="relative flex w-2.5 h-2.5"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#005AE3] opacity-60" /><span className="relative inline-flex rounded-full w-2.5 h-2.5 bg-[#005AE3]" /></span>
            <Users className="w-4 h-4" /> <b>{d ? num(d.online_now) : '…'}</b> nas páginas agora <span className="text-[#676d7d] text-[13px]">(últimos 5 min)</span>
          </span>
          <select value={host} onChange={(e) => setHost(e.target.value)} aria-label="Página" className={`${inp} sm:ml-auto w-full sm:w-auto h-[38px]`}>
            <option value="">{produtoFixo ? 'Todas as páginas do produto' : 'Todas as páginas'}</option>
            {(d?.pages ?? []).map((p) => <option key={p.hostname} value={p.hostname}>{p.hostname}</option>)}
          </select>
          <span className="text-[13px] text-[#676d7d]">{d ? `atualizado ${new Date(d.at).toLocaleTimeString('pt-BR')}` : ''} · atualiza a cada 15s</span>
        </div>
        {err && <div className="text-sm text-[#EA5455]">{err}</div>}

        {f && (
          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <section className={`xl:col-span-2 ${cartao}`}>
              <CabecalhoCartao titulo="Funil de hoje" dica="Cada barra mostra quantas pessoas chegaram naquela etapa hoje; o % é sobre a etapa anterior.">
                <span className="text-[17px] text-[#28C76F] font-medium">{brl(f.revenue)}</span>
              </CabecalhoCartao>
              <div className="p-5 space-y-3">
                {steps.map((s) => (
                  <div key={s.l}>
                    <div className="flex justify-between gap-3 text-sm mb-1">
                      <span className="text-[#b4b7bd]" title={s.hint}>{s.l}</span>
                      <span className="text-[#d0d2d6] whitespace-nowrap">{num(s.v)} <span className="text-[#676d7d]">({pct(s.v, s.base)})</span></span>
                    </div>
                    <div className="h-2.5 rounded-full bg-[#343d55] overflow-hidden">
                      <div className="h-full bg-[#005AE3] transition-all duration-700" style={{ width: `${Math.max(0.5, (s.v / max) * 100)}%` }} />
                    </div>
                  </div>
                ))}
                <div className="flex flex-wrap gap-x-4 gap-y-1 pt-3 text-[13px] text-[#b4b7bd] border-t border-[#3b4253]">
                  <span>Abandonaram o checkout: <b className="text-[#FF9F43]">{num(f.abandoned)}</b></span>
                  <span>Pix gerado: <b className="text-[#FF9F43]">{num(f.pix_generated)}</b></span>
                  <span>Cartão recusado: <b className="text-[#EA5455]">{num(f.card_refused)}</b></span>
                  <span>Cancel./reembolso: <b className="text-[#EA5455]">{num(f.refunds)}</b></span>
                </div>
                {f.upsell + f.downsell === 0 && f.purchases > 0 && (
                  <p className="text-[13px] text-[#676d7d]">Upsell/downsell aparecem aqui quando os produtos de upsell estiverem cadastrados no rastreamento.</p>
                )}
              </div>
            </section>

            <section className={`${cartao} overflow-hidden`}>
              <CabecalhoCartao titulo="Acontecendo agora" dica="Últimos eventos de hoje, do mais novo para o mais antigo." />
              <div className="max-h-[420px] overflow-y-auto divide-y divide-[#3b4253]">
                {d.feed.length === 0 ? <p className="text-sm text-[#676d7d] p-5">Nada ainda hoje.</p> : d.feed.map((e, i) => {
                  const k = KIND[e.kind] || { l: e.kind, c: 'text-[#b4b7bd]', i: '•' };
                  return (
                    <div key={i} className="px-5 py-2.5 text-[13px]">
                      <span className="text-[#676d7d] mr-2">{hhmm(e.at)}</span>
                      <span className={k.c}>{k.i} {k.l}{e.step && STEP[e.step] ? ` (${STEP[e.step]})` : ''}</span>
                      <p className="text-[#676d7d] truncate">{[e.host, e.detail].filter(Boolean).join(' · ')}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className={`xl:col-span-3 ${cartao} overflow-hidden`}>
              <CabecalhoCartao titulo="Páginas de hoje" dica="Clique numa página para filtrar o funil por ela." />
              <div className="overflow-x-auto">
                <table className="w-full text-sm text-[#b4b7bd]">
                  <thead className={theadCls}>
                    <tr>
                      <th className={`${th} text-left`}>Página</th>
                      <th className={`${th} text-right`}>Visitas</th>
                      <th className={`${th} text-right`}>Clicou comprar</th>
                      <th className={`${th} text-right`}>Compras</th>
                      <th className={`${th} text-right`}>Faturamento</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.pages.map((p) => (
                      <tr key={p.hostname} onClick={() => setHost(p.hostname)} className="border-t border-[#3b4253] hover:bg-[#343d55]/40 cursor-pointer">
                        <td className={`${td} text-[#d0d2d6]`}>{p.hostname}</td>
                        <td className={`${td} text-right`}>{num(p.visitors)}</td>
                        <td className={`${td} text-right`}>{num(p.clicked_buy)} <span className="text-[#676d7d]">({pct(p.clicked_buy, p.visitors)})</span></td>
                        <td className={`${td} text-right text-[#d0d2d6] font-semibold`}>{p.purchases}</td>
                        <td className={`${td} text-right text-[#28C76F]`}>{brl(p.revenue)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
