'use client';

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ReferenceLine,
} from 'recharts';
import { formatCurrency, formatDate } from '@/lib/utils';

interface DataPoint {
  date: string;
  revenue: number;
  spend: number;
  profit: number;
}

// Marca de "alguma coisa mudou neste dia" (regra valendo, ação da IA, verba realocada, campanha nova).
// Vem de /api/dashboard/marcas, agrupada por dia. Aparece como linha vertical + lista no tooltip.
export interface Marca { date: string; itens: { tipo: string; texto: string }[] }

interface RevenueChartProps {
  data: DataPoint[];
  loading?: boolean;
  marcas?: Marca[];
}

const COR_MARCA: Record<string, string> = { regra: '#F59E0B', ia: '#E4E6EB', verba: '#A78BFA', campanha: '#60A5FA' };

function CustomTooltip({ active, payload, label, marcas }: any) {
  if (!active || !payload?.length) return null;
  const m: Marca | undefined = (marcas as Marca[] | undefined)?.find((x) => x.date === label);
  return (
    <div className="bg-[#283046] border border-white/10 rounded-xl p-3 shadow-xl max-w-xs">
      <p className="text-xs text-zinc-400 mb-2">{label}</p>
      {payload.map((entry: any) => (
        <div key={entry.dataKey} className="flex items-center gap-2 text-sm">
          <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: entry.color }} />
          <span className="text-zinc-400 text-xs capitalize">{entry.name}:</span>
          <span className="text-zinc-200 font-medium text-xs tabular-nums">
            {formatCurrency(entry.value)}
          </span>
        </div>
      ))}
      {m && m.itens.length > 0 && (
        <div className="mt-2 pt-2 border-t border-white/10 space-y-1">
          <p className="text-[10px] uppercase tracking-wider text-zinc-500">O que mudou neste dia</p>
          {m.itens.slice(0, 5).map((it, i) => (
            <p key={i} className="text-[11px] text-zinc-300 flex gap-1.5"><span className="mt-1.5 w-1.5 h-1.5 rounded-full shrink-0" style={{ background: COR_MARCA[it.tipo] || '#94A3B8' }} />{it.texto}</p>
          ))}
          {m.itens.length > 5 && <p className="text-[10px] text-zinc-500">+{m.itens.length - 5} mudança(s)</p>}
        </div>
      )}
    </div>
  );
}

function SkeletonChart() {
  return (
    <div className="h-72 flex items-end gap-2 px-2 animate-pulse">
      {Array.from({ length: 14 }).map((_, i) => (
        <div
          key={i}
          className="flex-1 bg-white/5 rounded-sm"
          style={{ height: `${30 + Math.random() * 60}%` }}
        />
      ))}
    </div>
  );
}

export function RevenueChart({ data, loading = false, marcas = [] }: RevenueChartProps) {
  if (loading) return <SkeletonChart />;
  const datas = new Set(data.map((d) => d.date));
  const visiveis = marcas.filter((m) => datas.has(m.date));

  return (
    <>
    <ResponsiveContainer width="100%" height={280}>
      <AreaChart data={data} margin={{ top: 5, right: 10, left: -10, bottom: 0 }}>
        <defs>
          <linearGradient id="gradRevenue" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#E4E6EB" stopOpacity={0.25} />
            <stop offset="95%" stopColor="#E4E6EB" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="gradSpend" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#3B82F6" stopOpacity={0.2} />
            <stop offset="95%" stopColor="#3B82F6" stopOpacity={0} />
          </linearGradient>
          <linearGradient id="gradProfit" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#8B5CF6" stopOpacity={0.2} />
            <stop offset="95%" stopColor="#8B5CF6" stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" vertical={false} />
        <XAxis
          dataKey="date"
          tick={{ fill: '#64748B', fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(val) => {
            try {
              return new Date(val).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
            } catch {
              return val;
            }
          }}
        />
        <YAxis
          tick={{ fill: '#64748B', fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          tickFormatter={(val) =>
            val >= 1000 ? `R$${(val / 1000).toFixed(0)}k` : `R$${val}`
          }
        />
        <Tooltip content={<CustomTooltip marcas={visiveis} />} />
        {visiveis.map((m) => (
          <ReferenceLine key={m.date} x={m.date} stroke={COR_MARCA[m.itens[0]?.tipo] || '#94A3B8'} strokeDasharray="4 3" strokeOpacity={0.7}
            label={{ value: m.itens.length > 1 ? `${m.itens.length}` : '•', position: 'top', fill: COR_MARCA[m.itens[0]?.tipo] || '#94A3B8', fontSize: 10 }} />
        ))}
        <Legend
          iconType="circle"
          iconSize={8}
          formatter={(val) => (
            <span style={{ color: '#94A3B8', fontSize: '12px' }}>
              {val === 'revenue' ? 'Faturamento' : val === 'spend' ? 'Investimento' : 'Lucro'}
            </span>
          )}
        />
        <Area
          type="monotone"
          dataKey="revenue"
          name="revenue"
          stroke="#E4E6EB"
          strokeWidth={2}
          fill="url(#gradRevenue)"
          dot={false}
          activeDot={{ r: 4, strokeWidth: 0 }}
        />
        <Area
          type="monotone"
          dataKey="spend"
          name="spend"
          stroke="#3B82F6"
          strokeWidth={2}
          fill="url(#gradSpend)"
          dot={false}
          activeDot={{ r: 4, strokeWidth: 0 }}
        />
        <Area
          type="monotone"
          dataKey="profit"
          name="profit"
          stroke="#8B5CF6"
          strokeWidth={2}
          fill="url(#gradProfit)"
          dot={false}
          activeDot={{ r: 4, strokeWidth: 0 }}
        />
      </AreaChart>
    </ResponsiveContainer>
    {visiveis.length > 0 && (
      <p className="text-[10px] text-zinc-500 mt-1 flex flex-wrap gap-x-3 gap-y-1">
        <span>Linhas tracejadas = o que mudou naquele dia (passe o mouse):</span>
        {Object.entries({ regra: 'regra', ia: 'IA', verba: 'verba realocada', campanha: 'campanha nova' }).map(([k, l]) => (
          <span key={k} className="inline-flex items-center gap-1"><span className="w-2 h-2 rounded-full" style={{ background: COR_MARCA[k] }} />{l}</span>
        ))}
      </p>
    )}
    </>
  );
}
