'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  DollarSign,
  TrendingUp,
  Percent,
  BarChart2,
  ShoppingCart,
  Package,
} from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { GerenciarProdutos } from '@/components/dashboard/GerenciarProdutos';
import { ComparativoProdutos } from '@/components/dashboard/ComparativoProdutos';
import { KPICard } from '@/components/ui/KPICard';
import { formatCurrency, formatNumber, formatPercent, formatROAS } from '@/lib/utils';
import { fetchAuth } from '@/lib/auth';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ProductAnalytics {
  id: string;
  name: string;
  short_label: string;
  spend: number;
  revenue: number;
  net_profit: number;
  roas: number;
  conversions: number;
  clicks: number;
  impressions: number;
  cpa: number;
  tax_amount: number;
  margin: number;
}

// ─── Helper: scale badge ──────────────────────────────────────────────────────

function ScaleBadge({ roas }: { roas: number }) {
  if (roas >= 2.5) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-[#E4E6EB]/15 text-[#E4E6EB] border border-[#E4E6EB]/25">
        Escalar
      </span>
    );
  }
  if (roas >= 1.5) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-500/12 text-amber-400 border border-amber-500/25">
        Otimizar
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-semibold rounded-full bg-red-500/12 text-red-400 border border-red-500/25">
      Revisar
    </span>
  );
}

// ─── Product Card ─────────────────────────────────────────────────────────────

function ProductCard({ product }: { product: ProductAnalytics }) {
  return (
    <Link
      href={`/dashboard/products/${encodeURIComponent(product.id)}`}
      className="block bg-[#283046] border border-white/8 rounded-2xl p-5 hover:border-white/16 hover:bg-[#243349] transition-all duration-200 cursor-pointer"
    >
      {/* Header */}
      <div className="flex items-start justify-between mb-4">
        <div className="flex-1 min-w-0">
          <h3 className="text-base font-semibold text-zinc-100 truncate">{product.name}</h3>
          {product.short_label && (
            <span className="inline-block mt-1 px-2 py-0.5 text-xs rounded-md bg-white/8 text-zinc-400 border border-white/8">
              {product.short_label}
            </span>
          )}
        </div>
        <ScaleBadge roas={product.roas} />
      </div>

      {/* Revenue (big) */}
      <div className="mb-4">
        <p className="text-xs text-zinc-500 mb-1">Faturamento</p>
        <p className="text-2xl font-bold text-zinc-100 tabular-nums">
          {formatCurrency(product.revenue)}
        </p>
      </div>

      {/* Profit + Margin */}
      <div className="flex items-center gap-3 mb-4">
        <div className="flex-1">
          <p className="text-xs text-zinc-500 mb-1">Lucro Líquido</p>
          <p
            className={`text-lg font-bold tabular-nums ${
              product.net_profit >= 0 ? 'text-[#28C76F]' : 'text-red-400'
            }`}
          >
            {formatCurrency(product.net_profit)}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-zinc-500 mb-1">Margem</p>
          <p
            className={`text-lg font-bold tabular-nums ${
              product.margin >= 0 ? 'text-[#28C76F]' : 'text-red-400'
            }`}
          >
            {formatPercent(product.margin, 1)}
          </p>
        </div>
      </div>

      {/* Bottom stats row */}
      <div className="grid grid-cols-3 gap-3 pt-4 border-t border-white/6">
        <div>
          <p className="text-xs text-zinc-600 mb-0.5">ROAS</p>
          <p
            className={`text-sm font-semibold tabular-nums ${
              product.roas >= 2.5
                ? 'text-[#E4E6EB]'
                : product.roas >= 1.5
                ? 'text-amber-400'
                : 'text-red-400'
            }`}
          >
            {formatROAS(product.roas)}
          </p>
        </div>
        <div>
          <p className="text-xs text-zinc-600 mb-0.5">Investimento</p>
          <p className="text-sm font-semibold text-zinc-300 tabular-nums">
            {formatCurrency(product.spend)}
          </p>
        </div>
        <div>
          <p className="text-xs text-zinc-600 mb-0.5">Conversões</p>
          <p className="text-sm font-semibold text-zinc-300 tabular-nums">
            {formatNumber(product.conversions)}
          </p>
        </div>
      </div>
    </Link>
  );
}

// ─── Skeleton Card ────────────────────────────────────────────────────────────

function SkeletonCard() {
  return (
    <div className="bg-[#283046] border border-white/8 rounded-2xl p-5 animate-pulse">
      <div className="flex items-start justify-between mb-4">
        <div className="flex-1">
          <div className="h-5 bg-white/10 rounded w-2/3 mb-2" />
          <div className="h-4 bg-white/8 rounded w-1/4" />
        </div>
        <div className="h-5 bg-white/8 rounded-full w-16" />
      </div>
      <div className="h-3 bg-white/8 rounded w-1/4 mb-2" />
      <div className="h-8 bg-white/10 rounded w-1/2 mb-4" />
      <div className="flex gap-3 mb-4">
        <div className="flex-1">
          <div className="h-3 bg-white/8 rounded w-1/2 mb-1" />
          <div className="h-6 bg-white/10 rounded w-2/3" />
        </div>
        <div>
          <div className="h-3 bg-white/8 rounded w-1/2 mb-1" />
          <div className="h-6 bg-white/10 rounded w-12" />
        </div>
      </div>
      <div className="h-px bg-white/6 mb-3" />
      <div className="grid grid-cols-3 gap-3">
        {[1, 2, 3].map((i) => (
          <div key={i}>
            <div className="h-3 bg-white/8 rounded w-3/4 mb-1" />
            <div className="h-4 bg-white/10 rounded w-1/2" />
          </div>
        ))}
      </div>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────

export default function ProductsPage() {
  const { periodo: dateRange, setPeriodo: setDateRange } = usePeriodo(); // período global do painel
  const [products, setProducts]     = useState<ProductAnalytics[]>([]);
  const [loading, setLoading]       = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchAuth(`/api/products/analytics?range=${dateRange}`);
      if (res.ok) {
        const data = await res.json();
        setProducts(data.products ?? []);
      }
    } catch (_) {
      // keep previous data
    } finally {
      setLoading(false);
    }
  }, [dateRange]);

  useEffect(() => { load(); }, [load]);

  // ── Summary totals ────────────────────────────────────────────────────────
  const totalRevenue   = products.reduce((a, p) => a + p.revenue, 0);
  const totalProfit    = products.reduce((a, p) => a + p.net_profit, 0);
  const overallMargin  = totalRevenue > 0 ? (totalProfit / totalRevenue) * 100 : 0;

  const summaryKPIs = [
    {
      title: 'Faturamento Total',
      value: formatCurrency(totalRevenue),
      icon: <DollarSign className="w-4.5 h-4.5" />,
      iconColor: 'text-[#E4E6EB]',
      highlight: true,
    },
    {
      title: 'Lucro Líquido Total',
      value: formatCurrency(totalProfit),
      icon: <TrendingUp className="w-4.5 h-4.5" />,
      iconColor: totalProfit >= 0 ? 'text-[#28C76F]' : 'text-red-400',
    },
    {
      title: 'Margem Geral',
      value: formatPercent(overallMargin, 1),
      icon: <Percent className="w-4.5 h-4.5" />,
      iconColor: overallMargin >= 0 ? 'text-[#28C76F]' : 'text-red-400',
    },
  ];

  return (
    <div className="flex flex-col min-h-full">
      <TopBar
        title="Produtos & Lucro Líquido"
        subtitle="Analise a rentabilidade de cada produto"
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
      />

      <div className="flex-1 p-4 md:p-6 space-y-6">
        <GerenciarProdutos />

        <ComparativoProdutos dateRange={dateRange} />

        {/* Summary KPI row */}
        <section aria-label="Resumo geral">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {summaryKPIs.map((kpi) => (
              <KPICard key={kpi.title} {...kpi} loading={loading} />
            ))}
          </div>
        </section>

        {/* Products grid */}
        <section aria-label="Produtos">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-medium text-zinc-500">
              {loading ? 'Carregando...' : `${products.length} produto${products.length !== 1 ? 's' : ''}`}
            </h2>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {Array.from({ length: 3 }).map((_, i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          ) : products.length === 0 ? (
            <div className="bg-[#283046] border border-white/8 rounded-2xl p-12 flex flex-col items-center justify-center text-center">
              <div className="w-14 h-14 rounded-2xl bg-white/5 flex items-center justify-center text-zinc-500 mb-4">
                <Package className="w-7 h-7" />
              </div>
              <h3 className="text-base font-semibold text-zinc-300 mb-2">
                Nenhum produto cadastrado
              </h3>
              <p className="text-sm text-zinc-500 max-w-xs">
                Cadastre o primeiro produto no quadro “Cadastrar e gerenciar produtos”, acima.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} />
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
