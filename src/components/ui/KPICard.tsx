'use client';

import { TrendingUp, TrendingDown, Minus, Info } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useState } from 'react';

interface KPICardProps {
  title: string;
  value: string;
  subtitle?: string;
  change?: number;
  changeLabel?: string;
  icon?: React.ReactNode;
  iconColor?: string;
  loading?: boolean;
  highlight?: boolean;
  tooltip?: string;
}

export function KPICard({
  title,
  value,
  subtitle,
  change,
  changeLabel,
  icon,
  iconColor = 'text-[#E4E6EB]',
  loading = false,
  highlight = false,
  tooltip,
}: KPICardProps) {
  const [showTooltip, setShowTooltip] = useState(false);
  const isPositive = change !== undefined && change > 0;
  const isNegative = change !== undefined && change < 0;
  const isNeutral = change !== undefined && change === 0;

  if (loading) {
    return (
      <div className="bg-[#283046] rounded-[6px] p-5 shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] animate-pulse">
        <div className="h-4 bg-white/10 rounded w-1/2 mb-4" />
        <div className="h-8 bg-white/10 rounded w-3/4 mb-2" />
        <div className="h-3 bg-white/10 rounded w-1/3" />
      </div>
    );
  }

  return (
    <div
      className={cn(
        // UTMify (cartões do Resumo): .card #283046, raio 6px, sombra 0 4px 24px, sem borda
        'bg-[#283046] rounded-[6px] p-5 shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] cursor-default',
        highlight && 'ring-1 ring-[#005AE3]/40'
      )}
    >
      <div className="flex items-start justify-between mb-3">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-semibold text-zinc-100">{title}</span>
          {tooltip && (
            <div className="relative">
              <button
                onMouseEnter={() => setShowTooltip(true)}
                onMouseLeave={() => setShowTooltip(false)}
                onFocus={() => setShowTooltip(true)}
                onBlur={() => setShowTooltip(false)}
                className="text-zinc-300 hover:text-zinc-100 transition-colors cursor-help"
                aria-label={`Informação sobre ${title}`}
              >
                <Info className="w-3.5 h-3.5" />
              </button>
              {showTooltip && (
                <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 w-48 bg-black/90 rounded-[4px] p-[11px] text-xs font-semibold text-white z-50 pointer-events-none">
                  {tooltip}
                  <div className="absolute top-full left-1/2 -translate-x-1/2 border-4 border-transparent border-t-black/90" />
                </div>
              )}
            </div>
          )}
        </div>
        {icon && (
          <span className={cn('w-9 h-9 flex items-center justify-center rounded-lg bg-white/5', iconColor)}>
            {icon}
          </span>
        )}
      </div>

      <div className="mb-2">
        <span className="text-2xl font-semibold text-zinc-100 tabular-nums">{value}</span>
        {subtitle && (
          <span className="ml-2 text-sm text-zinc-300">{subtitle}</span>
        )}
      </div>

      {change !== undefined && (
        <div className="flex items-center gap-1.5">
          {isPositive && (
            <>
              <TrendingUp className="w-3.5 h-3.5 text-green-400" />
              <span className="text-xs font-medium text-green-400">+{Math.abs(change).toFixed(1)}%</span>
            </>
          )}
          {isNegative && (
            <>
              <TrendingDown className="w-3.5 h-3.5 text-red-400" />
              <span className="text-xs font-medium text-red-400">-{Math.abs(change).toFixed(1)}%</span>
            </>
          )}
          {isNeutral && (
            <>
              <Minus className="w-3.5 h-3.5 text-zinc-500" />
              <span className="text-xs font-medium text-zinc-500">0%</span>
            </>
          )}
          {changeLabel && (
            <span className="text-xs text-zinc-500">{changeLabel}</span>
          )}
        </div>
      )}
    </div>
  );
}
