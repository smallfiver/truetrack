'use client';

import { formatNumber, formatPercent } from '@/lib/utils';

interface FunnelStep {
  label: string;
  sublabel: string;
  value: number;
  color: string;
}

interface ConversionFunnelProps {
  impressions: number;
  clicks: number;
  initiations: number;
  checkouts: number;
  sales: number;
  loading?: boolean;
}

export function ConversionFunnel({
  impressions,
  clicks,
  initiations,
  checkouts,
  sales,
  loading = false,
}: ConversionFunnelProps) {
  const steps: FunnelStep[] = [
    { label: 'Impressões', sublabel: 'Total de visualizações do anúncio', value: impressions, color: '#3B82F6' },
    { label: 'Cliques', sublabel: `CTR: ${impressions > 0 ? formatPercent((clicks / impressions) * 100) : '—'}`, value: clicks, color: '#8B5CF6' },
    { label: 'Iniciações (IC)', sublabel: `${clicks > 0 ? formatPercent((initiations / clicks) * 100) : '—'} dos cliques`, value: initiations, color: '#F59E0B' },
    { label: 'Checkouts', sublabel: `${initiations > 0 ? formatPercent((checkouts / initiations) * 100) : '—'} das iniciações`, value: checkouts, color: '#EC4899' },
    { label: 'Vendas', sublabel: `Conv: ${checkouts > 0 ? formatPercent((sales / checkouts) * 100) : '—'}`, value: sales, color: '#E4E6EB' },
  ];

  const maxValue = steps[0].value || 1;

  if (loading) {
    return (
      <div className="space-y-2.5 animate-pulse">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3">
            <div className="w-24 h-3 bg-white/5 rounded" />
            <div className="flex-1 h-6 bg-white/5 rounded-lg" style={{ maxWidth: `${100 - i * 15}%` }} />
            <div className="w-16 h-3 bg-white/5 rounded" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {steps.map((step, i) => {
        const pct = Math.max((step.value / maxValue) * 100, step.value > 0 ? 4 : 0);
        const dropPct = i > 0 && steps[i - 1].value > 0
          ? ((steps[i - 1].value - step.value) / steps[i - 1].value) * 100
          : null;

        return (
          <div key={step.label}>
            {/* Drop indicator */}
            {dropPct !== null && dropPct > 0 && (
              <div className="flex items-center gap-2 pl-24 mb-1">
                <div className="w-px h-3 bg-white/10 ml-2" />
                <span className="text-[10px] text-zinc-600">↓ {formatPercent(dropPct, 0)} saíram</span>
              </div>
            )}

            <div className="flex items-center gap-3">
              {/* Label */}
              <div className="w-24 flex-shrink-0 text-right">
                <p className="text-xs font-medium text-zinc-400 truncate">{step.label}</p>
              </div>

              {/* Bar */}
              <div className="flex-1 relative h-8">
                <div className="absolute inset-0 bg-white/3 rounded-lg" />
                <div
                  className="absolute left-0 top-0 h-full rounded-lg transition-all duration-700 flex items-center"
                  style={{ width: `${pct}%`, background: step.color, opacity: 0.85 }}
                >
                  {pct > 20 && (
                    <span className="ml-2 text-xs font-semibold text-white/90 tabular-nums">
                      {formatNumber(step.value)}
                    </span>
                  )}
                </div>
                {pct <= 20 && step.value > 0 && (
                  <span className="absolute left-2 top-1/2 -translate-y-1/2 text-xs font-semibold text-zinc-300 tabular-nums">
                    {formatNumber(step.value)}
                  </span>
                )}
              </div>

              {/* Sublabel */}
              <div className="w-28 flex-shrink-0">
                <p className="text-[10px] text-zinc-500">{step.sublabel}</p>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
