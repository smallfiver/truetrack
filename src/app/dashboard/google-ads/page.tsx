'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';

import { useState, useEffect, useCallback } from 'react';
import {
  Plus, RefreshCw, ExternalLink, ShieldAlert, CheckCircle, AlertTriangle,
  BarChart3, Search, ChevronDown, MoreHorizontal, Pencil, Play, Pause,
  CheckCircle2, XCircle, AlertCircle, SlidersHorizontal, GripVertical, X,
} from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { CampanhasInteligentes } from './CampanhasInteligentes';
import { Button } from '@/components/ui/Button';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { formatCurrency, formatNumber, formatROAS, formatPercent } from '@/lib/utils';
import Link from 'next/link';
import type { GoogleAdsAccount, CampaignStatus, CampaignType } from '@/types';
import { fetchAuth, getSession, getUser, waitForSession } from '@/lib/auth';
import { useToast } from '@/components/ui/Toast';
import { useProduct } from '@/contexts/ProductContext';

// ─── Types ───────────────────────────────────────────────────────────────────

interface CampaignRow {
  id: string;
  account_id: string;
  account_name: string;
  campaign_id: string;
  name: string;
  status: CampaignStatus;
  type: CampaignType;
  budget: number;
  spend: number;
  revenue: number;
  roas: number;
  roi: number;
  sales: number;
  clicks: number;
  impressions: number;
  conversions: number;
  product_id?: string | null;
}

interface AdGroupRow {
  id: string;
  campaign_id: string;
  campaign_name: string;
  ad_group_id: string;
  name: string;
  status: CampaignStatus;
  type: CampaignType;
  spend: number;
  revenue: number;
  roas: number;
  sales: number;
}

type AdStatus = 'ENABLED' | 'PAUSED' | 'DISAPPROVED';

interface AdRow {
  id: string;
  ad_group_id: string;
  ad_group_name: string;
  campaign_name: string;
  ad_id: string;
  headline: string;
  description: string;
  type: string;
  status: AdStatus;
  spend: number;
  revenue: number;
  roas: number;
  sales: number;
}

// ─── Types ─────────────────────────────────────────────────────────────────────

type AccountRow = GoogleAdsAccount & {
  customer_id: string;
  status: 'active' | 'inactive' | 'suspended';
  suspension_reason: string | null;
  last_sync_at: string | null;
  spend_30d: number;
  revenue_30d: number;
  roas_30d: number;
  campaigns_count: number;
  health: 'healthy' | 'warning' | 'suspended';
};


// ─── Helpers ──────────────────────────────────────────────────────────────────

const healthIcons = {
  healthy: <CheckCircle className="w-4 h-4 text-green-400" />,
  warning: <AlertTriangle className="w-4 h-4 text-amber-400" />,
  suspended: <ShieldAlert className="w-4 h-4 text-red-400" />,
};

const typeLabels: Record<CampaignType, string> = {
  SEARCH: 'Search', DISPLAY: 'Display', SHOPPING: 'Shopping',
  VIDEO: 'Video', SMART: 'Smart', PERFORMANCE_MAX: 'P.Max',
};

const typeColors: Record<CampaignType, string> = {
  SEARCH: 'badge-blue', DISPLAY: 'badge-green', SHOPPING: 'badge-yellow',
  VIDEO: 'badge-red', SMART: 'badge-blue', PERFORMANCE_MAX: 'badge-blue',
};

const adStatusIcon: Record<AdStatus, React.ReactNode> = {
  ENABLED: <CheckCircle2 className="w-3.5 h-3.5 text-green-400" />,
  PAUSED: <AlertCircle className="w-3.5 h-3.5 text-amber-400" />,
  DISAPPROVED: <XCircle className="w-3.5 h-3.5 text-red-400" />,
};

function RoasCell({ roas }: { roas: number }) {
  if (roas === 0) return <span className="text-zinc-500">—</span>;
  const color = roas >= 3 ? 'text-[#28C76F]' : roas >= 2 ? 'text-amber-400' : 'text-red-400';
  return <span className={`font-semibold tabular-nums ${color}`}>{formatROAS(roas)}</span>;
}

// ─── iOS-style status toggle ──────────────────────────────────────────────────

function StatusToggle({
  status,
  onChange,
  disabled,
}: {
  status: CampaignStatus;
  onChange?: (next: CampaignStatus) => void;
  disabled?: boolean;
}) {
  const enabled = status === 'ENABLED';
  return (
    <button
      role="switch"
      aria-checked={enabled}
      disabled={disabled}
      onClick={() => onChange?.(enabled ? 'PAUSED' : 'ENABLED')}
      title={enabled ? 'Ativo – clique para pausar' : 'Pausado – clique para ativar'}
      className={`
        relative inline-flex h-[22px] w-[40px] flex-shrink-0 items-center rounded-full
        transition-all duration-300 ease-in-out focus:outline-none
        disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer
        ${enabled
          ? 'bg-[#005AE3] shadow-[0_0_8px_rgba(0,90,227,0.4)]'
          : 'bg-zinc-600/70'}
      `}
    >
      <span
        className={`
          pointer-events-none inline-block h-[16px] w-[16px] rounded-full bg-white
          shadow-md transform transition-transform duration-300 ease-in-out
          ${enabled ? 'translate-x-[21px]' : 'translate-x-[3px]'}
        `}
      />
    </button>
  );
}

// ─── Budget edit modal ────────────────────────────────────────────────────────

function BudgetModal({
  campaign,
  onClose,
  onSave,
}: {
  campaign: CampaignRow | null;
  onClose: () => void;
  onSave: (id: string, budget: number) => void;
}) {
  const [value, setValue] = useState(campaign ? String(campaign.budget) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  if (!campaign) return null;

  const handleSave = async () => {
    const num = parseFloat(value.replace(',', '.'));
    if (isNaN(num) || num <= 0) {
      setError('Informe um valor válido maior que zero.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await fetchAuth(`/api/google-ads/campaigns/${encodeURIComponent(campaign.id)}/budget`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ daily_budget: num, currency: 'BRL' }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error ?? 'Erro ao atualizar orçamento.');
        return;
      }
      onSave(campaign.id, num);
      onClose();
    } catch {
      setError('Erro ao atualizar orçamento. Tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Editar Orçamento Diário"
      description={`Campanha: ${campaign.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button>
          <Button onClick={handleSave} loading={saving}>Salvar</Button>
        </>
      }
    >
      <div className="space-y-4">
        <Input
          label="Orçamento diário (R$)"
          type="number"
          value={value}
          onChange={(e) => { setValue(e.target.value); setError(''); }}
          placeholder="Ex: 150.00"
          error={error}
          helper={`Orçamento atual: ${formatCurrency(campaign.budget)}/dia`}
        />
        <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl">
          <p className="text-xs text-blue-400">
            A alteração será aplicada na API do Google Ads em até 2 minutos.
          </p>
        </div>
      </div>
    </Modal>
  );
}

// ─── Column definitions ───────────────────────────────────────────────────────

interface ColDef { id: string; label: string; defaultVisible: boolean }

const ALL_COLUMNS: ColDef[] = [
  { id: 'status',      label: 'Status/Veiculação',     defaultVisible: true  },
  { id: 'name',        label: 'Nome',                  defaultVisible: true  },
  { id: 'type',        label: 'Tipo',                  defaultVisible: true  },
  { id: 'budget',      label: 'Orçamento',             defaultVisible: true  },
  { id: 'spend',       label: 'Gastos',                defaultVisible: true  },
  { id: 'revenue',     label: 'Faturamento',           defaultVisible: true  },
  { id: 'roi',         label: 'ROI',                   defaultVisible: true  },
  { id: 'sales',       label: 'Vendas',                defaultVisible: true  },
  { id: 'roas',        label: 'ROAS',                  defaultVisible: true  },
  { id: 'cpa',         label: 'CPA',                   defaultVisible: true  },
  { id: 'cpa_target',  label: 'CPA Meta',              defaultVisible: true  },
  { id: 'clicks',      label: 'Cliques',               defaultVisible: false },
  { id: 'impressions', label: 'Impressões',            defaultVisible: false },
  { id: 'ctr',         label: 'CTR',                   defaultVisible: false },
  { id: 'cpc',         label: 'CPC',                   defaultVisible: false },
  { id: 'cpm',         label: 'CPM',                   defaultVisible: false },
  { id: 'ic',          label: 'IC (Iniciações)',        defaultVisible: false },
  { id: 'cpi',         label: 'CPI',                   defaultVisible: false },
  { id: 'conv_total',  label: 'Conv. Totais',          defaultVisible: false },
  { id: 'reembolso',   label: 'Vendas Reemb.',         defaultVisible: false },
];

// ─── Column customizer modal ──────────────────────────────────────────────────

function ColumnCustomizer({
  open, onClose, visible, order, onChange,
}: {
  open: boolean;
  onClose: () => void;
  visible: string[];
  order: string[];
  onChange: (visible: string[], order: string[]) => void;
}) {
  const [localVisible, setLocalVisible] = useState(visible);
  const [localOrder, setLocalOrder] = useState(order);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  if (!open) return null;

  const toggle = (id: string) => {
    setLocalVisible((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const onDragStart = (i: number) => setDragIdx(i);
  const onDragOver = (e: React.DragEvent, i: number) => {
    e.preventDefault();
    if (dragIdx === null || dragIdx === i) return;
    const next = [...localOrder];
    const [item] = next.splice(dragIdx, 1);
    next.splice(i, 0, item);
    setLocalOrder(next);
    setDragIdx(i);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end">
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" onClick={onClose} />
      <div className="relative bg-[#283046] border-l border-white/8 h-full w-80 flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/8">
          <h3 className="text-sm font-semibold text-zinc-200">Personalizar colunas</h3>
          <button onClick={onClose} className="text-zinc-500 hover:text-zinc-300 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="px-5 py-3 text-xs text-zinc-500 border-b border-white/6">
          Ative/desative colunas e arraste para reordenar.
        </p>
        <div className="flex-1 overflow-y-auto py-2">
          {localOrder.map((colId, i) => {
            const col = ALL_COLUMNS.find((c) => c.id === colId);
            if (!col) return null;
            const isVisible = localVisible.includes(colId);
            return (
              <div
                key={colId}
                draggable
                onDragStart={() => onDragStart(i)}
                onDragOver={(e) => onDragOver(e, i)}
                onDragEnd={() => setDragIdx(null)}
                className={`flex items-center gap-3 px-5 py-2.5 cursor-grab active:cursor-grabbing transition-colors
                  ${dragIdx === i ? 'bg-white/8' : 'hover:bg-white/4'}`}
              >
                <GripVertical className="w-4 h-4 text-zinc-600 flex-shrink-0" />
                <label className="flex items-center gap-2.5 flex-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isVisible}
                    onChange={() => toggle(colId)}
                    className="w-3.5 h-3.5 rounded border-white/20 bg-transparent accent-[#005AE3] cursor-pointer"
                  />
                  <span className={`text-xs font-medium ${isVisible ? 'text-zinc-300' : 'text-zinc-600'}`}>
                    {col.label}
                  </span>
                </label>
              </div>
            );
          })}
        </div>
        <div className="px-5 py-4 border-t border-white/8 flex gap-2">
          <button
            onClick={() => { setLocalVisible(ALL_COLUMNS.map((c) => c.id)); setLocalOrder(ALL_COLUMNS.map((c) => c.id)); }}
            className="flex-1 h-8 rounded-lg text-xs text-zinc-400 border border-white/10 hover:bg-white/5 cursor-pointer transition-colors"
          >
            Redefinir
          </button>
          <button
            onClick={() => { onChange(localVisible, localOrder); onClose(); }}
            className="flex-1 h-8 rounded-lg text-xs font-semibold bg-[#005AE3] text-white hover:bg-[#005AE3]/90 cursor-pointer transition-colors"
          >
            Aplicar
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Tabs ─────────────────────────────────────────────────────────────────────

type Tab = 'contas' | 'campanhas' | 'grupos' | 'anuncios';

const TABS: { id: Tab; label: string; count?: number }[] = [
  { id: 'contas', label: 'Contas' },
  { id: 'campanhas', label: 'Campanhas' },
];

// ─── Main page ────────────────────────────────────────────────────────────────

export default function GoogleAdsPage() {
  const { activeProductId, products } = useProduct();
  const [tab, setTab]             = useState<Tab>('campanhas');
  const [accounts, setAccounts]   = useState<AccountRow[]>([]);
  const [campaigns, setCampaigns] = useState<CampaignRow[]>([]);
  const toast = useToast();

  // Liga/pausa no Google Ads de verdade. Atualiza a tela na hora e desfaz se o
  // Google recusar.
  const applyStatus = async (ids: string[], next: CampaignStatus) => {
    if (!ids.length) return;
    const previous = new Map(campaigns.filter((c) => ids.includes(c.id)).map((c) => [c.id, c.status]));
    setCampaigns((p) => p.map((c) => (ids.includes(c.id) ? { ...c, status: next } : c)));
    try {
      const res = await fetchAuth('/api/google-ads/campaigns/bulk-status', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, status: next }),
      });
      const d = await res.json().catch(() => ({}));
      const failed: Array<{ id: string; error: string }> = d.failed ?? (res.ok ? [] : ids.map((id) => ({ id, error: d.error ?? 'Erro' })));
      if (failed.length) {
        const bad = new Set(failed.map((f) => f.id));
        setCampaigns((p) => p.map((c) => (bad.has(c.id) ? { ...c, status: previous.get(c.id) ?? c.status } : c)));
        toast.error('O Google Ads recusou a mudança', failed[0].error);
      } else {
        toast.success(next === 'PAUSED' ? 'Campanha pausada no Google Ads' : 'Campanha ativada no Google Ads');
      }
    } catch {
      setCampaigns((p) => p.map((c) => (previous.has(c.id) ? { ...c, status: previous.get(c.id)! } : c)));
      toast.error('Erro de conexão', 'Nada foi alterado no Google Ads.');
    }
  };
  const [loadingAccts, setLoadingAccts] = useState(true);
  const [loadingCamps, setLoadingCamps] = useState(true);
  const [syncing, setSyncing]     = useState<string | null>(null);
  const { periodo: dateRange, setPeriodo: setDateRange } = usePeriodo(); // período global do painel
  const [productDropOpen, setProductDropOpen] = useState<string | null>(null);

  const handleAssignProduct = async (campaignId: string, productId: string | null) => {
    setProductDropOpen(null);
    setCampaigns((prev) => prev.map((c) => c.id === campaignId ? { ...c, product_id: productId } : c));
    try {
      await fetchAuth('/api/products/assign-campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product_id: productId, campaign_ids: [campaignId] }),
      });
    } catch {
      // revert on fail
      setCampaigns((prev) => prev.map((c) => c.id === campaignId ? { ...c, product_id: null } : c));
    }
  };

  // Load accounts
  const loadAccounts = useCallback(async () => {
    setLoadingAccts(true);
    try {
      const res = await fetchAuth('/api/google-ads/accounts');
      if (res.ok) {
        const d = await res.json();
        // Map to AccountRow with computed health field
        const rows = (d.accounts ?? []).map((a: any): AccountRow => ({
          id:               a.id,
          user_id:          a.user_id ?? '',
          platform:         a.platform ?? 'google',
          account_id:       a.account_id ?? '',
          enabled:          a.enabled !== false,
          last_synced_at:   a.last_synced_at ?? null,
          customer_id:      a.account_id ?? a.customer_id ?? '',
          account_name:     a.account_name ?? 'Conta Google Ads',
          status:           a.enabled === false ? 'inactive' : ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(a.account_status) ? 'suspended' : 'active',
          suspension_reason: a.suspension_reason ?? null,
          last_sync_at:     a.last_synced_at ?? a.last_sync_at ?? null,
          created_at:       a.created_at,
          spend_30d:        a.spend_30d ?? 0,
          revenue_30d:      a.revenue_30d ?? 0,
          roas_30d:         a.roas_30d ?? 0,
          campaigns_count:  a.campaigns_count ?? 0,
          health:           a.enabled === false || ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(a.account_status) ? 'suspended' : 'healthy',
        }));
        setAccounts(rows);
      }
    } finally {
      setLoadingAccts(false);
    }
  }, []);

  // Load campaigns
  const loadCampaigns = useCallback(async () => {
    setLoadingCamps(true);
    try {
      const pq = activeProductId ? `&product_id=${encodeURIComponent(activeProductId)}` : '';
      const res = await fetchAuth(`/api/dashboard/campaigns?range=${dateRange}${pq}`);
      if (res.ok) {
        const d = await res.json();
        // Map API shape → CampaignRow
        const rows = (d.campaigns ?? []).map((c: any): CampaignRow => ({
          id:           c.id,
          account_id:   c.google_ads_account_id ?? '',
          account_name: c.account_name ?? '',
          campaign_id:  c.google_campaign_id ?? c.id,
          name:         c.name,
          status:       c.status as CampaignStatus,
          type:         (c.campaign_type ?? 'SEARCH') as CampaignType,
          budget:       c.daily_budget ?? 0,
          spend:        c.spend ?? 0,
          revenue:      c.revenue ?? 0,
          roas:         c.roas ?? 0,
          roi:          c.spend > 0 ? ((c.revenue - c.spend) / c.spend) * 100 : 0,
          sales:        c.sales ?? c.conversions ?? 0,
          clicks:       c.clicks ?? 0,
          impressions:  c.impressions ?? 0,
          conversions:  c.conversions ?? 0,
          product_id:   c.product_id ?? null,
        }));
        setCampaigns(rows);
      }
    } finally {
      setLoadingCamps(false);
    }
  }, [dateRange, activeProductId]);

  // Só busca dados depois que a sessão do Supabase (localStorage) estiver
  // hidratada. Ao voltar de um redirect externo (OAuth Google) o token pode
  // ainda não estar disponível — sem isto, as chamadas caem em 401.
  const [sessionReady, setSessionReady] = useState(false);
  useEffect(() => {
    let alive = true;
    waitForSession().then(() => { if (alive) setSessionReady(true); });
    return () => { alive = false; };
  }, []);

  useEffect(() => { if (sessionReady) loadAccounts(); }, [sessionReady, loadAccounts]);
  useEffect(() => { if (sessionReady) loadCampaigns(); }, [sessionReady, loadCampaigns]);

  // Campaign filters
  const [camSearch, setCamSearch] = useState('');
  const [camStatus, setCamStatus] = useState<'all' | CampaignStatus>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [budgetModal, setBudgetModal] = useState<CampaignRow | null>(null);

  // Group filters
  const [grpSearch, setGrpSearch] = useState('');
  const [grpStatus, setGrpStatus] = useState<'all' | CampaignStatus>('all');
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);

  // Ad filters
  const [adSearch, setAdSearch] = useState('');
  const [adStatus, setAdStatus] = useState<'all' | AdStatus>('all');

  const handleSync = async (id: string) => {
    setSyncing(id);
    try {
      // Lê as campanhas desta conta direto no Google e atualiza a cópia local (antes este botão não buscava nada).
      await fetchAuth('/api/google-ads/sync', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: Number(id) || undefined }) });
      await Promise.all([loadAccounts(), loadCampaigns()]);
    } finally {
      setSyncing(null);
    }
  };

  const handleBudgetSave = (id: string, budget: number) => {
    setCampaigns((prev) => prev.map((c) => c.id === id ? { ...c, budget } : c));
  };

  // Campaigns
  const filteredCampaigns = campaigns
    .filter((c) => camSearch === '' || c.name.toLowerCase().includes(camSearch.toLowerCase()))
    .filter((c) => camStatus === 'all' || c.status === camStatus);
  const allSelected = filteredCampaigns.length > 0 && filteredCampaigns.every((c) => selected.includes(c.id));
  const toggleAll = () => setSelected(allSelected ? [] : filteredCampaigns.map((c) => c.id));
  const toggleOne = (id: string) => setSelected((p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id]);
  const bulkPause = () => { void applyStatus(selected, 'PAUSED'); setSelected([]); };
  const bulkEnable = () => { void applyStatus(selected, 'ENABLED'); setSelected([]); };

  // Inline editing
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingVal, setEditingVal] = useState('');
  const [adGroups, setAdGroups] = useState<AdGroupRow[]>([]);
  const [ads, setAds] = useState<AdRow[]>([]);

  // Column customizer
  const [showColCustomizer, setShowColCustomizer] = useState(false);
  const [visibleCols, setVisibleCols] = useState<string[]>(
    ALL_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.id)
  );
  const [colOrder, setColOrder] = useState<string[]>(ALL_COLUMNS.map((c) => c.id));

  const isColVisible = (id: string) => visibleCols.includes(id);

  // CPA Desejado (target CPA per campaign)
  const [cpaTargets, setCpaTargets] = useState<Record<string, number>>({});
  const [editingCpa, setEditingCpa] = useState<string | null>(null);
  const [editingCpaVal, setEditingCpaVal] = useState('');

  const startEdit = (id: string, currentName: string) => {
    setEditingId(id);
    setEditingVal(currentName);
  };

  const commitEdit = () => {
    if (!editingId || !editingVal.trim()) { setEditingId(null); return; }
    setCampaigns((p) => p.map((c) => c.id === editingId ? { ...c, name: editingVal.trim() } : c));
    setAdGroups((p) => p.map((g) => g.id === editingId ? { ...g, name: editingVal.trim() } : g));
    setAds((p) => p.map((a) => a.id === editingId ? { ...a, headline: editingVal.trim() } : a));
    setEditingId(null);
  };

  const cancelEdit = () => setEditingId(null);

  // Conectar Google Ads: o callback é uma navegação top-level (sem cookie nem
  // Authorization), então a identidade PRECISA viajar no `state`. Resolvemos o
  // user_id no clique via getSession() (localStorage, sem rede) com getUser()
  // de reserva. Sem sessão, mandamos pro login com sinal honesto — nunca pro
  // OAuth sem state (que voltaria como not_authenticated).
  const handleConnectGoogle = async () => {
    let uid: string | null = null;
    try {
      const s = await getSession();
      uid = s?.user?.id ?? null;
    } catch { /* cai no getUser */ }
    if (!uid) {
      try {
        const u = await getUser();
        uid = u?.id ?? null;
      } catch { uid = null; }
    }
    window.location.href = uid
      ? `/api/auth/google?state=${uid}`
      : '/auth/login?error=session_missing';
  };

  // Groups
  const filteredGroups = adGroups
    .filter((g) => grpSearch === '' || g.name.toLowerCase().includes(grpSearch.toLowerCase()) || g.campaign_name.toLowerCase().includes(grpSearch.toLowerCase()))
    .filter((g) => grpStatus === 'all' || g.status === grpStatus);
  const toggleGroup = (id: string) => setExpandedGroups((p) => p.includes(id) ? p.filter((x) => x !== id) : [...p, id]);

  // Ads
  const filteredAds = ads
    .filter((a) => adSearch === '' || a.headline.toLowerCase().includes(adSearch.toLowerCase()) || a.campaign_name.toLowerCase().includes(adSearch.toLowerCase()))
    .filter((a) => adStatus === 'all' || a.status === adStatus);

  return (
    <div className="flex flex-col min-h-full">
      <TopBar
        filtraProduto
        title="Google Ads"
        subtitle="Gerencie contas, campanhas, grupos e anúncios"
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        actions={
          tab === 'contas' ? (
            <Button
              onClick={() => void handleConnectGoogle()}
              icon={<Plus className="w-4 h-4" />}
              size="sm"
            >
              Conectar Conta
            </Button>
          ) : undefined
        }
      />

      <div className="flex-1 p-6 space-y-5">
        {/* Tab bar */}
        <div className="flex items-center gap-0 border-b border-white/8 -mx-0">
          {TABS.map((t) => {
            const isActive = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`relative px-5 py-3.5 text-sm font-medium transition-all duration-200 cursor-pointer flex items-center gap-2 ${
                  isActive ? 'text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
                }`}
                aria-pressed={isActive}
              >
                {t.label}
                {t.id === 'campanhas' && (
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-full font-semibold transition-all ${
                    isActive ? 'bg-[#E4E6EB]/20 text-[#E4E6EB]' : 'bg-white/8 text-zinc-500'
                  }`}>
                    {campaigns.length}
                  </span>
                )}
                {isActive && (
                  <span className="absolute bottom-0 left-0 right-0 h-0.5 bg-[#005AE3] rounded-t-full" />
                )}
              </button>
            );
          })}
        </div>

        {/* ── Aba: Contas ── */}
        {tab === 'contas' && (
          <>
            {loadingAccts ? (
              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="bg-[#283046] border border-white/8 rounded-xl p-5 animate-pulse h-48" />
                ))}
              </div>
            ) : accounts.length === 0 ? (
              <EmptyState
                icon={<BarChart3 className="w-7 h-7" />}
                title="Nenhuma conta conectada"
                description="Conecte sua conta do Google Ads para visualizar métricas em tempo real."
                action={
                  <Button
                    onClick={() => void handleConnectGoogle()}
                    icon={<Plus className="w-4 h-4" />}
                  >
                    Conectar conta Google Ads
                  </Button>
                }
              />
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4">
                {accounts.map((account) => (
                  <div key={account.id} className="bg-[#283046] border border-white/8 rounded-xl p-5 card-hover">
                    <div className="flex items-start justify-between mb-4">
                      <div className="flex-1 min-w-0 mr-3">
                        <div className="flex items-center gap-2 mb-1">
                          {healthIcons[account.health]}
                          <h3 className="text-sm font-semibold text-zinc-200 truncate">{account.account_name ?? 'Sem nome'}</h3>
                        </div>
                        <p className="text-xs text-zinc-500 font-mono">{account.customer_id}</p>
                      </div>
                      <StatusBadge status={account.status} className="flex-shrink-0" />
                    </div>
                    {account.suspension_reason && (
                      <div className="mb-4 p-3 bg-red-500/10 border border-red-500/20 rounded-lg">
                        <p className="text-xs text-red-400"><ShieldAlert className="w-3.5 h-3.5 inline mr-1" />{account.suspension_reason}</p>
                      </div>
                    )}
                    <div className="grid grid-cols-3 gap-3 mb-4">
                      {[
                        { label: 'Investimento', value: formatCurrency(account.spend_30d), color: 'text-zinc-200' },
                        { label: 'Faturamento', value: formatCurrency(account.revenue_30d), color: 'text-[#28C76F]' },
                        { label: 'ROAS', value: formatROAS(account.roas_30d), color: account.roas_30d >= 3 ? 'text-[#28C76F]' : account.roas_30d >= 2 ? 'text-amber-400' : 'text-red-400' },
                      ].map((m) => (
                        <div key={m.label} className="bg-[#161D31]/60 rounded-lg p-2.5 text-center">
                          <p className="text-xs text-zinc-500 mb-0.5">{m.label}</p>
                          <p className={`text-sm font-semibold tabular-nums ${m.color}`}>{m.value}</p>
                        </div>
                      ))}
                    </div>
                    <div className="flex items-center justify-between pt-3 border-t border-white/6">
                      <div className="flex items-center gap-3">
                        <span className="text-xs text-zinc-500">{account.campaigns_count} campanhas</span>
                        {account.last_sync_at && (
                          <span className="text-xs text-zinc-600">
                            Sync: {new Date(account.last_sync_at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleSync(account.id)}
                          disabled={syncing === account.id || account.status === 'suspended'}
                          className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-300 hover:bg-white/8 transition-all cursor-pointer disabled:opacity-40"
                          aria-label="Sincronizar"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${syncing === account.id ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          onClick={() => { setTab('campanhas'); setCamSearch(''); }}
                          className="flex items-center gap-1.5 text-xs text-[#E4E6EB] hover:underline cursor-pointer"
                        >
                          Ver campanhas
                          <ExternalLink className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* ── Aba: Campanhas ── */}
        {tab === 'campanhas' && (
          <CampanhasInteligentes
            dateRange={dateRange}
            aviso={(tipo, titulo, detalhe) => (tipo === 'ok' ? toast.success(titulo, detalhe) : toast.error(titulo, detalhe))}
          />
        )}

        {/* ── Aba: Grupos ── */}
        {tab === 'grupos' && (
          <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/6 flex items-center gap-3">
              <div className="relative flex-1 max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                <input
                  type="search"
                  placeholder="Buscar grupo ou campanha..."
                  value={grpSearch}
                  onChange={(e) => setGrpSearch(e.target.value)}
                  className="w-full pl-9 pr-4 h-9 bg-[#161D31]/60 border border-white/10 rounded-xl text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#E4E6EB]/40"
                />
              </div>
              <div className="flex items-center gap-1 bg-[#161D31]/60 border border-white/10 rounded-xl p-0.5">
                {(['all', 'ENABLED', 'PAUSED'] as const).map((s) => (
                  <button key={s} onClick={() => setGrpStatus(s)} className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${grpStatus === s ? 'bg-[#005AE3] text-white' : 'text-zinc-400 hover:text-zinc-200'}`}>
                    {s === 'all' ? 'Todos' : s === 'ENABLED' ? 'Ativos' : 'Pausados'}
                  </button>
                ))}
              </div>
              <span className="text-xs text-zinc-500">{filteredGroups.length} grupos</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" aria-label="Grupos de anúncios">
                <thead>
                  <tr className="border-b border-white/6">
                    {['', 'Status', 'Grupo', 'Campanha', 'Tipo', 'Gastos', 'Faturamento', 'Vendas', 'ROAS'].map((h) => (
                      <th key={h} className={`py-3 px-3 text-xs font-medium text-zinc-500 ${h === 'Grupo' || h === 'Campanha' ? 'text-left' : h === '' ? 'w-8 pl-5' : 'text-right'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredGroups.map((g) => {
                    const groupAds = ads.filter((a) => a.ad_group_id === g.id);
                    const expanded = expandedGroups.includes(g.id);
                    return (
                      <>
                        <tr key={g.id} className="border-b border-white/4 hover:bg-white/3 transition-colors">
                          <td className="pl-5 py-3.5 w-8">
                            {groupAds.length > 0 && (
                              <button onClick={() => toggleGroup(g.id)} className="w-5 h-5 flex items-center justify-center rounded text-zinc-500 hover:text-zinc-300 cursor-pointer transition-colors">
                                <ChevronDown className={`w-3.5 h-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                              </button>
                            )}
                          </td>
                          <td className="py-3.5 px-3">
                            <div className="flex justify-center">
                              <StatusToggle
                                status={g.status}
                                onChange={(next) =>
                                  setAdGroups((p) => p.map((x) => x.id === g.id ? { ...x, status: next } : x))
                                }
                              />
                            </div>
                          </td>
                          <td className="py-3.5 pr-3">
                            {editingId === g.id ? (
                              <input
                                autoFocus
                                value={editingVal}
                                onChange={(e) => setEditingVal(e.target.value)}
                                onBlur={commitEdit}
                                onKeyDown={(e) => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') cancelEdit(); }}
                                className="bg-transparent border border-[#E4E6EB]/50 rounded-md px-2 py-0.5 text-sm text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#E4E6EB]/50 w-full max-w-[200px]"
                              />
                            ) : (
                              <div className="group flex items-center gap-1.5">
                                <span className="text-zinc-200 font-medium truncate max-w-[180px] block">{g.name}</span>
                                <button onClick={() => startEdit(g.id, g.name)} className="opacity-0 group-hover:opacity-60 hover:!opacity-100 transition-opacity cursor-pointer text-zinc-400 hover:text-[#E4E6EB]" title="Renomear">
                                  <Pencil className="w-3 h-3" />
                                </button>
                              </div>
                            )}
                            {groupAds.length > 0 && <span className="text-[10px] text-zinc-600">{groupAds.length} anúncios</span>}
                          </td>
                          <td className="py-3.5 px-3 text-zinc-400 text-xs truncate max-w-[160px]">{g.campaign_name}</td>
                          <td className="py-3.5 px-3 text-right">
                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${typeColors[g.type]}`}>{typeLabels[g.type]}</span>
                          </td>
                          <td className="py-3.5 px-3 text-right text-zinc-300 tabular-nums">{g.spend > 0 ? formatCurrency(g.spend) : '—'}</td>
                          <td className="py-3.5 px-3 text-right text-[#28C76F] tabular-nums font-medium">{g.revenue > 0 ? formatCurrency(g.revenue) : '—'}</td>
                          <td className="py-3.5 px-3 text-right text-zinc-400 tabular-nums">{g.sales || '—'}</td>
                          <td className="py-3.5 px-3 text-right"><RoasCell roas={g.roas} /></td>
                        </tr>
                        {expanded && groupAds.map((a) => (
                          <tr key={a.id} className="border-b border-white/3 bg-[#161D31]/30">
                            <td className="pl-5 py-2.5" />
                            <td className="py-2.5 px-3 text-center">
                              <span className="flex justify-center">{adStatusIcon[a.status]}</span>
                            </td>
                            <td className="py-2.5 pr-3 pl-6" colSpan={2}>
                              <span className="text-xs text-zinc-400 truncate max-w-[280px] block">{a.headline}</span>
                              <span className="text-[10px] text-zinc-600 truncate max-w-[280px] block">{a.description}</span>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <span className="text-xs text-zinc-500 bg-white/5 px-1.5 py-0.5 rounded">{a.type}</span>
                            </td>
                            <td className="py-2.5 px-3 text-right text-xs text-zinc-400 tabular-nums">{a.spend > 0 ? formatCurrency(a.spend) : '—'}</td>
                            <td className="py-2.5 px-3 text-right text-xs text-[#28C76F] tabular-nums">{a.revenue > 0 ? formatCurrency(a.revenue) : '—'}</td>
                            <td className="py-2.5 px-3 text-right text-xs text-zinc-400 tabular-nums">{a.sales || '—'}</td>
                            <td className="py-2.5 px-3 text-right"><RoasCell roas={a.roas} /></td>
                          </tr>
                        ))}
                      </>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ── Aba: Anúncios ── */}
        {tab === 'anuncios' && (
          <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-white/6 flex items-center gap-3">
              <div className="relative flex-1 max-w-xs">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
                <input
                  type="search"
                  placeholder="Buscar anúncio ou campanha..."
                  value={adSearch}
                  onChange={(e) => setAdSearch(e.target.value)}
                  className="w-full pl-9 pr-4 h-9 bg-[#161D31]/60 border border-white/10 rounded-xl text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#E4E6EB]/40"
                />
              </div>
              <div className="flex items-center gap-1 bg-[#161D31]/60 border border-white/10 rounded-xl p-0.5">
                {(['all', 'ENABLED', 'PAUSED', 'DISAPPROVED'] as const).map((s) => (
                  <button key={s} onClick={() => setAdStatus(s)} className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${adStatus === s ? 'bg-[#005AE3] text-white' : 'text-zinc-400 hover:text-zinc-200'}`}>
                    {s === 'all' ? 'Todos' : s === 'ENABLED' ? 'Ativos' : s === 'PAUSED' ? 'Pausados' : 'Desaprovados'}
                  </button>
                ))}
              </div>
              <span className="text-xs text-zinc-500">{filteredAds.length} anúncios</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm" aria-label="Anúncios">
                <thead>
                  <tr className="border-b border-white/6">
                    {['Status', 'Anúncio', 'Grupo', 'Campanha', 'Tipo', 'Gastos', 'Faturamento', 'Vendas', 'ROAS'].map((h) => (
                      <th key={h} className={`py-3 px-3 text-xs font-medium text-zinc-500 ${['Anúncio', 'Grupo', 'Campanha'].includes(h) ? 'text-left' : h === 'Status' ? 'text-center pl-5' : 'text-right'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filteredAds.map((a) => (
                    <tr key={a.id} className="border-b border-white/4 hover:bg-white/3 transition-colors">
                      <td className="py-3.5 px-3 pl-5 text-center">
                        <span className="flex justify-center">{adStatusIcon[a.status]}</span>
                      </td>
                      <td className="py-3.5 pr-3 max-w-[200px]">
                        {editingId === a.id ? (
                          <input
                            autoFocus
                            value={editingVal}
                            onChange={(e) => setEditingVal(e.target.value)}
                            onBlur={commitEdit}
                            onKeyDown={(e) => { if (e.key === 'Enter') commitEdit(); if (e.key === 'Escape') cancelEdit(); }}
                            className="bg-transparent border border-[#E4E6EB]/50 rounded-md px-2 py-0.5 text-sm text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#E4E6EB]/50 w-full max-w-[200px]"
                          />
                        ) : (
                          <div className="group flex items-center gap-1.5">
                            <p className="text-sm text-zinc-200 truncate font-medium">{a.headline}</p>
                            <button onClick={() => startEdit(a.id, a.headline)} className="opacity-0 group-hover:opacity-60 hover:!opacity-100 transition-opacity cursor-pointer text-zinc-400 hover:text-[#E4E6EB] flex-shrink-0" title="Renomear">
                              <Pencil className="w-3 h-3" />
                            </button>
                          </div>
                        )}
                        <p className="text-xs text-zinc-500 truncate">{a.description}</p>
                      </td>
                      <td className="py-3.5 px-3 text-xs text-zinc-400 truncate max-w-[140px]">{a.ad_group_name}</td>
                      <td className="py-3.5 px-3 text-xs text-zinc-500 truncate max-w-[140px]">{a.campaign_name}</td>
                      <td className="py-3.5 px-3 text-right">
                        <span className="text-xs text-zinc-500 bg-white/5 px-2 py-0.5 rounded-full">{a.type}</span>
                      </td>
                      <td className="py-3.5 px-3 text-right text-zinc-300 tabular-nums">{a.spend > 0 ? formatCurrency(a.spend) : '—'}</td>
                      <td className="py-3.5 px-3 text-right text-[#28C76F] tabular-nums font-medium">{a.revenue > 0 ? formatCurrency(a.revenue) : '—'}</td>
                      <td className="py-3.5 px-3 text-right text-zinc-400 tabular-nums">{a.sales || '—'}</td>
                      <td className="py-3.5 px-3 text-right"><RoasCell roas={a.roas} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Column customizer */}
      <ColumnCustomizer
        open={showColCustomizer}
        onClose={() => setShowColCustomizer(false)}
        visible={visibleCols}
        order={colOrder}
        onChange={(v, o) => { setVisibleCols(v); setColOrder(o); }}
      />

      {/* Budget edit modal */}
      {budgetModal && (
        <BudgetModal
          campaign={budgetModal}
          onClose={() => setBudgetModal(null)}
          onSave={handleBudgetSave}
        />
      )}

    </div>
  );
}
