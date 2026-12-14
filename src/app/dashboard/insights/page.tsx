'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';

import { useEffect, useState } from 'react';
import { MapPin, Clock, Users, MonitorPlay, ExternalLink } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { Dica } from '@/components/dashboard/PecasUtmify';
import { fetchAuthJson } from '@/lib/auth';
import { brl } from '@/lib/ui';

type Row = { key: string; label: string; impressions: number; clicks: number; cost: number; views: number; sales?: number; revenue?: number };
type Placement = Row & { type: string; url: string; account: string };
type Insights = {
  totals: Record<string, number>;
  network: Row[];
  hour: Row[];
  day_of_week: Row[];
  device: Row[];
  region: Row[];
  age: Row[];
  gender: Row[];
  placements: Placement[];
  accounts: number;
  errors: string[];
  period: { startDate: string; endDate: string; days: number };
};

const num = (v: number) => Math.round(v).toLocaleString('pt-BR');
const pct = (v: number) => `${v.toFixed(1)}%`;
const cpm = (r: Row) => (r.impressions ? (r.cost / r.impressions) * 1000 : 0);
const cpc = (r: Row) => (r.clicks ? r.cost / r.clicks : 0);
const ctr = (r: Row) => (r.impressions ? (r.clicks / r.impressions) * 100 : 0);


// Cabeçalho no padrão UTMify: título 18px e a explicação no ⓘ (o ícone colorido antigo saiu).
function Section({ title, children, hint }: { title: string; icon?: React.ReactNode; children: React.ReactNode; hint?: string }) {
  return (
    <div className="bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] overflow-hidden">
      <div className="px-5 py-4 border-b border-[#3b4253]">
        <h3 className="text-lg font-medium text-[#d0d2d6]">{title}{hint && <Dica texto={hint} />}</h3>
      </div>
      {children}
    </div>
  );
}

function DimTable({ rows, withSales = true, first = 'Nome' }: { rows: Row[]; withSales?: boolean; first?: string }) {
  const visible = rows.filter((r) => r.impressions > 0 || r.cost > 0 || (r.sales ?? 0) > 0);
  if (!visible.length) return <p className="text-xs text-[#676d7d] px-5 py-4">Sem entrega no período.</p>;
  const maxCost = Math.max(...visible.map((r) => r.cost), 1);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-[#676d7d] border-b border-[#3b4253]">
            <th className="text-left font-semibold px-5 py-2">{first}</th>
            <th className="text-right font-semibold px-3 py-2">Investido</th>
            <th className="text-right font-semibold px-3 py-2">Impr.</th>
            <th className="text-right font-semibold px-3 py-2">CPM</th>
            <th className="text-right font-semibold px-3 py-2">CPC</th>
            <th className="text-right font-semibold px-3 py-2">CTR</th>
            {withSales && <th className="text-right font-semibold px-3 py-2">Vendas</th>}
            {withSales && <th className="text-right font-semibold px-5 py-2">Custo/venda</th>}
          </tr>
        </thead>
        <tbody>
          {visible.map((r) => (
            <tr key={r.key} className="border-b border-[#3b4253] hover:bg-[#343d55]/40">
              <td className="px-5 py-2 text-[#d0d2d6]">
                <div className="min-w-[120px]">
                  {r.label}
                  <div className="h-1 mt-1 rounded-full bg-[#343d55] overflow-hidden">
                    <div className="h-full bg-[#005AE3]/60" style={{ width: `${(r.cost / maxCost) * 100}%` }} />
                  </div>
                </div>
              </td>
              <td className="text-right px-3 py-2 text-[#d0d2d6]">{brl(r.cost)}</td>
              <td className="text-right px-3 py-2 text-[#b4b7bd]">{num(r.impressions)}</td>
              <td className="text-right px-3 py-2 text-[#b4b7bd]">{brl(cpm(r))}</td>
              <td className="text-right px-3 py-2 text-[#b4b7bd]">{brl(cpc(r))}</td>
              <td className="text-right px-3 py-2 text-[#b4b7bd]">{pct(ctr(r))}</td>
              {withSales && <td className="text-right px-3 py-2 text-[#d0d2d6]">{r.sales ?? 0}</td>}
              {withSales && (
                <td className={`text-right px-5 py-2 ${r.sales ? 'text-[#E4E6EB]' : 'text-[#676d7d]'}`}>
                  {r.sales ? brl(r.cost / r.sales) : '—'}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function InsightsPage() {
  const { periodo: range } = usePeriodo(); // período global do painel
  const [data, setData] = useState<Insights | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setData(null);
    setError(null);
    fetchAuthJson<Insights>(`/api/google-ads/insights?range=${range}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [range]);

  const t = data?.totals ?? {};
  const kpis = [
    { l: 'Investido', v: brl(t.cost ?? 0) },
    { l: 'Impressões', v: num(t.impressions ?? 0) },
    { l: 'CPM', v: brl(t.cpm ?? 0) },
    { l: 'CPC', v: brl(t.cpc ?? 0) },
    { l: 'CTR', v: pct(t.ctr ?? 0) },
    { l: 'Taxa de visualização', v: pct(t.view_rate ?? 0), hint: 'visualizações ÷ impressões' },
    { l: 'Retenção do gancho', v: pct(t.hook_rate ?? 0), hint: 'assistiram 25% do vídeo' },
    { l: 'Assistiram até o fim', v: pct(t.complete_rate ?? 0) },
    { l: 'Vendas (reais)', v: num(t.sales ?? 0), strong: true },
    { l: 'Custo por venda', v: t.sales ? brl(t.cpa) : '—', strong: true },
    { l: 'ROAS', v: `${(t.roas ?? 0).toFixed(2)}x`, strong: true },
  ];

  return (
    <div className="flex flex-col min-h-full">
      <TopBar
        title="Entrega & Insights"
        subtitle="Onde, quando e pra quem o Google Ads entregou — com as vendas reais do rastreamento"
      />

      <div className="flex-1 p-4 md:p-6 space-y-5">
        <div className="flex flex-wrap gap-2">
          <SeletorPeriodo />
        </div>

        {error && <div className="text-sm text-[#EA5455]">{error}</div>}
        {!data && !error && <div className="text-sm text-[#676d7d]">Consultando o Google Ads…</div>}

        {data && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {kpis.map((k) => (
                <div key={k.l} className={`rounded-md p-3.5 border ${k.strong ? 'bg-[#005AE3]/10 border-[#005AE3]/30' : 'bg-[#283046] border-transparent shadow-[0_4px_24px_0_rgba(34,41,47,0.24)]'}`}>
                  <p className="text-[13px] text-[#b4b7bd]" title={k.hint}>{k.l}{k.hint && <Dica texto={k.hint} />}</p>
                  <p className="text-lg font-bold text-[#d0d2d6] mt-1">{k.v}</p>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-[#676d7d] -mt-2">
              {data.accounts} conta(s) conectada(s). Vendas = vendas aprovadas do rastreamento vindas das campanhas dessas contas.
              {data.errors.length > 0 && <span className="text-[#FF9F43]"> Erros: {data.errors.join('; ')}</span>}
            </p>

            <h2 className="text-lg font-medium text-[#d0d2d6] pt-2">Onde foi entregue</h2>
            <Section title="Por rede" icon={<MapPin className="w-4 h-4 text-[#00CFE8]" />}>
              <DimTable rows={data.network} withSales={false} first="Rede" />
            </Section>
            <Section
              title="Canais e vídeos do YouTube (e sites)"
              icon={<MonitorPlay className="w-4 h-4 text-[#EA5455]" />}
              hint="onde o seu anúncio apareceu"
            >
              {data.placements.length === 0 ? (
                <p className="text-xs text-[#676d7d] px-5 py-4">Sem posicionamentos no período.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="text-[#676d7d] border-b border-[#3b4253]">
                        <th className="text-left font-semibold px-5 py-2">Onde</th>
                        <th className="text-left font-semibold px-3 py-2">Tipo</th>
                        <th className="text-left font-semibold px-3 py-2">Conta</th>
                        <th className="text-right font-semibold px-3 py-2">Investido</th>
                        <th className="text-right font-semibold px-3 py-2">Impr.</th>
                        <th className="text-right font-semibold px-3 py-2">CPM</th>
                        <th className="text-right font-semibold px-5 py-2">CTR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.placements.map((p) => (
                        <tr key={p.key} className="border-b border-[#3b4253] hover:bg-[#343d55]/40">
                          <td className="px-5 py-2 text-[#d0d2d6] max-w-[280px] truncate">
                            {p.url ? (
                              <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-[#005AE3] flex items-center gap-1 min-w-0">
                                <span className="truncate">{p.label}</span>
                                <ExternalLink className="w-3 h-3 flex-shrink-0" />
                              </a>
                            ) : (
                              p.label
                            )}
                          </td>
                          <td className="px-3 py-2 text-[#b4b7bd] whitespace-nowrap">{p.type}</td>
                          <td className="px-3 py-2 text-[#b4b7bd] whitespace-nowrap">{p.account}</td>
                          <td className="text-right px-3 py-2 text-[#d0d2d6]">{brl(p.cost)}</td>
                          <td className="text-right px-3 py-2 text-[#b4b7bd]">{num(p.impressions)}</td>
                          <td className="text-right px-3 py-2 text-[#b4b7bd]">{brl(cpm(p))}</td>
                          <td className="text-right px-5 py-2 text-[#b4b7bd]">{pct(ctr(p))}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Section>

            <h2 className="text-lg font-medium text-[#d0d2d6] pt-2">Quando foi entregue</h2>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <Section title="Por hora do dia" icon={<Clock className="w-4 h-4 text-[#FF9F43]" />} hint="vendas = hora da compra">
                <DimTable rows={data.hour} first="Hora" />
              </Section>
              <Section title="Por dia da semana" icon={<Clock className="w-4 h-4 text-[#FF9F43]" />}>
                <DimTable rows={data.day_of_week} first="Dia" />
              </Section>
            </div>

            <h2 className="text-lg font-medium text-[#d0d2d6] pt-2">Pra quem foi entregue</h2>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <Section title="Idade" icon={<Users className="w-4 h-4 text-violet-400" />}>
                <DimTable rows={data.age} withSales={false} first="Idade" />
              </Section>
              <Section title="Sexo" icon={<Users className="w-4 h-4 text-violet-400" />}>
                <DimTable rows={data.gender} withSales={false} first="Sexo" />
              </Section>
              <Section title="Aparelho" icon={<Users className="w-4 h-4 text-violet-400" />}>
                <DimTable rows={data.device} first="Aparelho" />
              </Section>
              <Section title="Estado" icon={<MapPin className="w-4 h-4 text-violet-400" />}>
                <DimTable rows={data.region} first="Estado" />
              </Section>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
