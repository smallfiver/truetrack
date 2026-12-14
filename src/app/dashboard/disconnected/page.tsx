'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  AlertTriangle,
  RefreshCw,
  Power,
  Package,
  Link2,
  CheckCircle2,
  ExternalLink,
  Loader2,
  Wifi,
  WifiOff,
} from 'lucide-react';
import Link from 'next/link';
import { fetchAuth } from '@/lib/auth';
import { cn } from '@/lib/utils';

// ─── Types ───────────────────────────────────────────────────────────────────
interface AdAccount {
  id: string;
  platform: 'google' | 'meta';
  account_id: string;
  account_name: string;
  enabled: boolean;
  status: string;
  last_synced_at: string | null;
}

interface Campaign {
  id: string;
  name: string;
  status: string;
  platform: string;
  product_id: string | null;
  product_name: string | null;
}

interface Product {
  id: string;
  name: string;
}

// ─── Status badge ─────────────────────────────────────────────────────────────
function StatusBadge({ enabled }: { enabled: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold',
        enabled
          ? 'bg-[#E4E6EB]/15 text-[#E4E6EB]'
          : 'bg-red-500/15 text-red-400'
      )}
    >
      {enabled ? (
        <><Wifi className="w-3 h-3" /> Ativa</>
      ) : (
        <><WifiOff className="w-3 h-3" /> Desabilitada</>
      )}
    </span>
  );
}

// ─── Section header ───────────────────────────────────────────────────────────
function SectionHeader({
  icon,
  title,
  count,
  color,
}: {
  icon: React.ReactNode;
  title: string;
  count: number;
  color: string;
}) {
  return (
    <div className="flex items-center gap-3 mb-4">
      <div className={cn('w-9 h-9 rounded-xl flex items-center justify-center', color)}>
        {icon}
      </div>
      <div>
        <h2 className="text-sm font-semibold text-zinc-100">{title}</h2>
        <p className="text-xs text-zinc-500">{count} item{count !== 1 ? 's' : ''}</p>
      </div>
    </div>
  );
}

// ─── Main page ────────────────────────────────────────────────────────────────
export default function DisconnectedPage() {
  const [accounts, setAccounts] = useState<AdAccount[]>([]);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [googleRes, metaRes, campaignsRes, productsRes] = await Promise.all([
        fetchAuth('/api/google-ads/accounts'),
        fetchAuth('/api/meta-ads/accounts'),
        fetchAuth('/api/dashboard/campaigns'),
        fetchAuth('/api/products'),
      ]);

      const googleData = googleRes.ok ? await googleRes.json() : { accounts: [] };
      const metaData = metaRes.ok ? await metaRes.json() : { accounts: [] };
      const campaignsData = campaignsRes.ok ? await campaignsRes.json() : { campaigns: [] };
      const productsData = productsRes.ok ? await productsRes.json() : { products: [] };

      const allAccounts: AdAccount[] = [
        ...(googleData.accounts ?? []).map((a: AdAccount) => ({ ...a, platform: 'google' as const })),
        ...(metaData.accounts ?? []).map((a: AdAccount) => ({ ...a, platform: 'meta' as const })),
      ];

      setAccounts(allAccounts);
      setCampaigns(campaignsData.campaigns ?? []);
      setProducts(productsData.products ?? []);
    } catch (err) {
      console.error('[Disconnected] Fetch error:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const toggleAccount = async (account: AdAccount) => {
    setTogglingId(account.id);
    const newEnabled = !account.enabled;
    try {
      const endpoint =
        account.platform === 'google'
          ? '/api/google-ads/accounts'
          : '/api/meta-ads/accounts';
      const res = await fetchAuth(endpoint, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: account.id, enabled: newEnabled }),
      });
      if (res.ok) {
        setAccounts((prev) =>
          prev.map((a) =>
            a.id === account.id
              ? { ...a, enabled: newEnabled, status: newEnabled ? 'Ativa' : 'Desabilitada' }
              : a
          )
        );
      }
    } finally {
      setTogglingId(null);
    }
  };

  // Contas desabilitadas
  const disabledAccounts = accounts.filter((a) => !a.enabled);
  const activeAccounts = accounts.filter((a) => a.enabled);

  // Produtos sem campanhas ativas
  const campaignProductIds = new Set(
    campaigns
      .filter((c) => c.status !== 'REMOVED' && c.product_id)
      .map((c) => c.product_id!)
  );
  const disconnectedProducts = products.filter((p) => !campaignProductIds.has(p.id));

  // Campanhas sem produto vinculado
  const unassignedCampaigns = campaigns.filter(
    (c) => !c.product_id && c.status !== 'REMOVED'
  );

  const totalAlerts =
    disabledAccounts.length + disconnectedProducts.length + unassignedCampaigns.length;

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto">
      {/* Page header */}
      <div className="mb-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-lg md:text-xl font-bold text-zinc-100 flex items-center gap-2">
              <AlertTriangle className="w-5 h-5 text-yellow-400" />
              Alertas & Desconectados
            </h1>
            <p className="text-xs text-zinc-500 mt-1">
              Contas, produtos e campanhas que precisam de atenção
            </p>
          </div>
          <button
            onClick={fetchData}
            disabled={loading}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-zinc-800 text-zinc-300 hover:bg-zinc-700 text-xs font-medium transition-colors"
          >
            <RefreshCw className={cn('w-3.5 h-3.5', loading && 'animate-spin')} />
            Atualizar
          </button>
        </div>

        {/* Summary bar */}
        {!loading && (
          <div className="flex items-center gap-3 mt-4">
            {totalAlerts === 0 ? (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[#E4E6EB]/10 border border-[#E4E6EB]/20 text-[#E4E6EB] text-sm">
                <CheckCircle2 className="w-4 h-4" />
                <span className="font-medium">Tudo conectado e funcionando!</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-yellow-500/10 border border-yellow-500/20 text-yellow-400 text-sm">
                <AlertTriangle className="w-4 h-4" />
                <span className="font-medium">{totalAlerts} item{totalAlerts !== 1 ? 's' : ''} precisam de atenção</span>
              </div>
            )}
          </div>
        )}
      </div>

      {loading ? (
        <div className="flex flex-col items-center justify-center py-20 gap-3">
          <Loader2 className="w-8 h-8 text-[#E4E6EB] animate-spin" />
          <p className="text-sm text-zinc-500">Verificando conexões…</p>
        </div>
      ) : (
        <div className="space-y-8">

          {/* ── 1. Contas desabilitadas ──────────────────────────────────── */}
          <section>
            <SectionHeader
              icon={<Power className="w-4 h-4 text-red-400" />}
              title="Contas desabilitadas"
              count={disabledAccounts.length}
              color="bg-red-500/15"
            />
            {disabledAccounts.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-zinc-500 px-1">
                <CheckCircle2 className="w-4 h-4 text-[#28C76F]" />
                Todas as contas estão ativas
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {disabledAccounts.map((account) => (
                  <div
                    key={account.id}
                    className="flex items-center justify-between p-4 rounded-2xl bg-zinc-800/50 border border-zinc-700/50 gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      {/* Platform icon */}
                      <div className="w-9 h-9 rounded-xl bg-zinc-700/60 flex items-center justify-center flex-shrink-0">
                        {account.platform === 'google' ? (
                          <svg viewBox="0 0 24 24" className="w-5 h-5">
                            <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" fill="#4285F4"/>
                            <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" fill="#34A853"/>
                            <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z" fill="#FBBC05"/>
                            <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z" fill="#EA4335"/>
                          </svg>
                        ) : (
                          <svg viewBox="0 0 24 24" className="w-5 h-5 fill-[#1877F2]">
                            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                          </svg>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-zinc-200 truncate">
                          {account.account_name || account.account_id}
                        </p>
                        <StatusBadge enabled={account.enabled} />
                      </div>
                    </div>
                    <button
                      onClick={() => toggleAccount(account)}
                      disabled={togglingId === account.id}
                      className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E4E6EB]/15 text-[#E4E6EB] hover:bg-[#E4E6EB]/25 text-xs font-semibold transition-colors disabled:opacity-50"
                    >
                      {togglingId === account.id ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Power className="w-3.5 h-3.5" />
                      )}
                      Reativar
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Contas ativas (resumo) */}
            {activeAccounts.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-2">
                {activeAccounts.map((a) => (
                  <span key={a.id} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-zinc-800/40 text-zinc-500 text-xs">
                    <CheckCircle2 className="w-3 h-3 text-[#28C76F]" />
                    {a.account_name || a.account_id}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* ── 2. Produtos sem campanhas vinculadas ─────────────────────── */}
          <section>
            <SectionHeader
              icon={<Package className="w-4 h-4 text-yellow-400" />}
              title="Produtos sem campanhas vinculadas"
              count={disconnectedProducts.length}
              color="bg-yellow-500/15"
            />
            {disconnectedProducts.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-zinc-500 px-1">
                <CheckCircle2 className="w-4 h-4 text-[#28C76F]" />
                Todos os produtos têm campanhas vinculadas
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {disconnectedProducts.map((product) => (
                  <div
                    key={product.id}
                    className="flex items-center justify-between p-4 rounded-2xl bg-zinc-800/50 border border-yellow-500/20 gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-yellow-500/15 flex items-center justify-center flex-shrink-0">
                        <Package className="w-4.5 h-4.5 text-yellow-400" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-zinc-200 truncate">{product.name}</p>
                        <p className="text-[11px] text-zinc-500">Nenhuma campanha ativa</p>
                      </div>
                    </div>
                    <Link
                      href="/dashboard/integrations"
                      className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-yellow-500/15 text-yellow-400 hover:bg-yellow-500/25 text-xs font-semibold transition-colors"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Vincular
                    </Link>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* ── 3. Campanhas sem produto ──────────────────────────────────── */}
          <section>
            <SectionHeader
              icon={<Link2 className="w-4 h-4 text-blue-400" />}
              title="Campanhas sem produto vinculado"
              count={unassignedCampaigns.length}
              color="bg-blue-500/15"
            />
            {unassignedCampaigns.length === 0 ? (
              <div className="flex items-center gap-2 text-sm text-zinc-500 px-1">
                <CheckCircle2 className="w-4 h-4 text-[#28C76F]" />
                Todas as campanhas têm produto vinculado
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {unassignedCampaigns.slice(0, 20).map((campaign) => (
                  <div
                    key={campaign.id}
                    className="flex items-center justify-between p-4 rounded-2xl bg-zinc-800/50 border border-blue-500/20 gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-xl bg-blue-500/15 flex items-center justify-center flex-shrink-0">
                        <Link2 className="w-4 h-4 text-blue-400" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-zinc-200 truncate">{campaign.name}</p>
                        <p className="text-[11px] text-zinc-500 capitalize">{campaign.status?.toLowerCase()}</p>
                      </div>
                    </div>
                    <Link
                      href="/dashboard/google-ads/campaigns"
                      className="flex-shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-500/15 text-blue-400 hover:bg-blue-500/25 text-xs font-semibold transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Ver
                    </Link>
                  </div>
                ))}
                {unassignedCampaigns.length > 20 && (
                  <p className="text-xs text-zinc-500 px-1 col-span-full">
                    + {unassignedCampaigns.length - 20} campanhas. Gerencie em{' '}
                    <Link href="/dashboard/integrations" className="text-[#E4E6EB] underline">
                      Integrações
                    </Link>.
                  </p>
                )}
              </div>
            )}
          </section>

        </div>
      )}
    </div>
  );
}
