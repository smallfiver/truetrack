'use client';

// Tela Meta no desenho da UTMify (09/11/2026), no mesmo molde da tela TikTok (CampanhasTikTok):
// abas de nível no topo (?level=advertiser|campaign|adset|ad), barra (colunas, exportar, ações em massa,
// "Atualizado …" + Atualizar), filtros em linha, tabela ordenável com interruptor por linha e TOTAIS no topo.
// Funções que já existiam e continuam: orçamento diário (CBO), pausar/ativar (um e em massa), produto da
// campanha, habilitar/remover conta, conectar conta, sincronizar e personalizar colunas (com reordenar).

import { Suspense, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import {
  Plus, RefreshCw, Settings, Upload, ChevronDown, X, GripVertical,
  Wallet, FolderOpen, LayoutGrid, FileImage,
} from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';
import { btnIcone, cel, rotuloFiltro } from '@/components/dashboard/CampanhasTikTok';
import { btnAzul } from '@/components/dashboard/integracoes/Abas';
import { AbasNivel, barraCamp, caixaCamp, campoCamp, cartaoCamp, corNegativo, corPositivo, DireitaBarra, filtrosCamp, fixaNome, fixaSel, fixaStatus, grupoBarra, icBarra, Interruptor, nomeCamp, subCamp, tabelaCamp, tdCamp, thCamp, ThCamp, totCamp, trCamp } from '@/components/dashboard/PecasUtmify';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { formatCurrency, formatNumber } from '@/lib/utils';
import { inp } from '@/lib/ui';
import { fetchAuth } from '@/lib/auth';
import { derivar, somar, somarPor, type Base, type Derivadas } from '@/lib/meta-ads-tabela';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { useProduct } from '@/contexts/ProductContext';
import { useToast } from '@/components/ui/Toast';

// ─── Tipos ────────────────────────────────────────────────────────────────────

type Nivel = 'advertiser' | 'campaign' | 'adset' | 'ad';
type Status = 'ENABLED' | 'PAUSED';

interface MetaAccount {
  id: string;
  account_name: string;
  enabled: boolean;
  last_synced_at: string | null;
  last_error?: string | null;
}

/** Linha da tabela. Campanha/conjunto/anúncio vêm de /api/meta-ads/campaigns; conta = soma das campanhas. */
interface Linha extends Base {
  id: string; // "act_...:<id do objeto>" (conta: "act_...")
  account_id: string;
  account_name: string;
  campaign_id: string;
  adset_id?: string | null;
  name: string;
  status: Status;
  effective_status?: string;
  objective?: string;
  budget: number | null;
  /** campaign_daily = CBO (editável aqui) · adset = ABO (orçamento nos conjuntos) · campaign_lifetime = vitalício */
  budget_level?: 'campaign_daily' | 'campaign_lifetime' | 'adset';
  lifetime_budget?: number | null;
  product_id?: string | null;
  conta?: MetaAccount; // só na aba Contas
}

const NIVEIS: [Nivel, string, typeof Wallet][] = [
  ['advertiser', 'Contas', Wallet], ['campaign', 'Campanhas', FolderOpen], ['adset', 'Conjuntos', LayoutGrid], ['ad', 'Anúncios', FileImage],
];
const NIVEL_TXT: Record<Nivel, { um: string; varios: string; titulo: string }> = {
  advertiser: { um: 'conta', varios: 'contas', titulo: 'Conta' },
  campaign: { um: 'campanha', varios: 'campanhas', titulo: 'Campanha' },
  adset: { um: 'conjunto', varios: 'conjuntos', titulo: 'Conjunto de anúncios' },
  ad: { um: 'anúncio', varios: 'anúncios', titulo: 'Anúncio' },
};
const ehNivel = (v: string | null): v is Nivel => v === 'advertiser' || v === 'campaign' || v === 'adset' || v === 'ad';

const objectiveLabels: Record<string, string> = {
  OUTCOME_TRAFFIC: 'Tráfego', OUTCOME_SALES: 'Vendas', OUTCOME_LEADS: 'Leads', OUTCOME_AWARENESS: 'Alcance',
  OUTCOME_ENGAGEMENT: 'Engajamento', OUTCOME_APP_PROMOTION: 'App', LINK_CLICKS: 'Cliques', CONVERSIONS: 'Conversões',
  REACH: 'Alcance', BRAND_AWARENESS: 'Brand', LEAD_GENERATION: 'Leads', MESSAGES: 'Mensagens', VIDEO_VIEWS: 'Vídeo',
  PAGE_LIKES: 'Curtidas', PRODUCT_CATALOG_SALES: 'Catálogo', STORE_VISITS: 'Lojas', UNKNOWN: 'Outro',
};

const NA = 'N/A';
const brl = (v: number | null) => (v == null ? NA : formatCurrency(v));
const pct = (v: number | null) => (v == null ? NA : `${v.toFixed(2).replace('.', ',')}%`);
const verde = (v: number | null, txt: string) => <span className={v != null && v > 0 ? corPositivo : v != null && v < 0 ? corNegativo : ''}>{txt}</span>;
const POR_PAGINA = 100;
const CHAVE_COLS = 'upfiy_meta_colunas';

// ─── Colunas (padrão UTMify Meta: Orçamento, Vendas, CPA, Gastos, Faturamento, Lucro, ROAS, Margem, ROI) ──

type Col = { id: string; rotulo: string; dica?: string; padrao: boolean; valor: (l: Linha, d: Derivadas) => number | null; mostra: (l: Linha, d: Derivadas) => ReactNode };
const COLS: Col[] = [
  { id: 'budget', rotulo: 'Orçamento', padrao: true, valor: (l) => l.budget, mostra: () => null }, // célula própria (edição)
  { id: 'sales', rotulo: 'Vendas', padrao: true, dica: 'Vendas aprovadas ligadas pela UTM: campanha = utm_campaign, conjunto = utm_medium, anúncio = utm_content (id ou "nome|id").', valor: (l) => l.sales, mostra: (l) => formatNumber(l.sales) },
  { id: 'cpa', rotulo: 'CPA', padrao: true, dica: 'Gasto ÷ vendas.', valor: (_, d) => d.cpa, mostra: (_, d) => brl(d.cpa) },
  { id: 'spend', rotulo: 'Gastos', padrao: true, valor: (l) => l.spend, mostra: (l) => brl(l.spend) },
  { id: 'revenue', rotulo: 'Faturamento', padrao: true, valor: (l) => l.revenue, mostra: (l) => brl(l.revenue) },
  { id: 'lucro', rotulo: 'Lucro', padrao: true, dica: 'Faturamento − gasto, antes de taxa e imposto.', valor: (_, d) => d.lucro, mostra: (_, d) => verde(d.lucro, brl(d.lucro)) },
  { id: 'roas', rotulo: 'ROAS', padrao: true, dica: 'Faturamento ÷ gasto.', valor: (_, d) => d.roas, mostra: (_, d) => (d.roas == null ? NA : <span className={d.roas >= 1 ? corPositivo : corNegativo}>{d.roas.toFixed(2).replace('.', ',')}</span>) },
  { id: 'margem', rotulo: 'Margem', padrao: true, dica: '(Faturamento − gasto) ÷ faturamento.', valor: (_, d) => d.margem, mostra: (_, d) => verde(d.margem, pct(d.margem)) },
  { id: 'roi', rotulo: 'ROI', padrao: true, dica: '(Faturamento − gasto) ÷ gasto.', valor: (_, d) => d.roi, mostra: (_, d) => verde(d.roi, pct(d.roi)) },
  { id: 'objective', rotulo: 'Objetivo', padrao: false, valor: () => null, mostra: (l) => (l.objective ? objectiveLabels[l.objective] ?? l.objective : NA) },
  { id: 'delivery', rotulo: 'Veiculação', padrao: false, dica: 'effective_status do Meta (considera conta, campanha e conjunto pai).', valor: () => null, mostra: (l) => l.effective_status?.replace(/_/g, ' ').toLowerCase() || NA },
  { id: 'impressions', rotulo: 'Impressões', padrao: false, valor: (l) => l.impressions, mostra: (l) => formatNumber(l.impressions) },
  { id: 'clicks', rotulo: 'Cliques', padrao: false, valor: (l) => l.clicks, mostra: (l) => formatNumber(l.clicks) },
  { id: 'ctr', rotulo: 'CTR', padrao: false, valor: (_, d) => d.ctr, mostra: (_, d) => pct(d.ctr) },
  { id: 'cpc', rotulo: 'CPC', padrao: false, valor: (_, d) => d.cpc, mostra: (_, d) => brl(d.cpc) },
  { id: 'cpm', rotulo: 'CPM', padrao: false, valor: (_, d) => d.cpm, mostra: (_, d) => brl(d.cpm) },
  { id: 'conversions', rotulo: 'Conversões Meta', padrao: false, dica: 'Compras que o pixel/CAPI do Meta conta.', valor: (l) => l.conversions, mostra: (l) => formatNumber(l.conversions) },
];
const PADRAO_VISIVEIS = COLS.filter((c) => c.padrao).map((c) => c.id);
const PADRAO_ORDEM = COLS.map((c) => c.id);

// ─── Orçamento (modal de antes) ───────────────────────────────────────────────

function BudgetModal({ campaign, onClose, onSave }: { campaign: Linha | null; onClose: () => void; onSave: (id: string, budget: number) => void }) {
  const toast = useToast();
  const [value, setValue] = useState(campaign?.budget != null ? String(campaign.budget) : '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  if (!campaign) return null;

  const handleSave = async () => {
    const num = parseFloat(value.replace(',', '.'));
    if (isNaN(num) || num <= 0) { setError('Informe um valor válido maior que zero.'); return; }
    setSaving(true); setError('');
    try {
      // id = "act_...:<campaignId>" — o servidor converte para centavos
      const res = await fetchAuth(`/api/meta-ads/campaigns/${encodeURIComponent(campaign.id)}/budget`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ daily_budget: num }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(d.error ?? 'O Meta recusou a mudança de orçamento.');
        toast.error('Orçamento não alterado', d.error ?? 'O Meta recusou a mudança.');
        return;
      }
      onSave(campaign.id, num);
      toast.success('Orçamento atualizado no Meta Ads', `${formatCurrency(num)}/dia`);
      onClose();
    } catch {
      setError('Erro de conexão. Nada foi alterado no Meta Ads.');
    } finally { setSaving(false); }
  };

  return (
    <Modal open onClose={onClose} title="Editar Orçamento Diário" description={`Campanha: ${campaign.name}`}
      footer={<><Button variant="ghost" onClick={onClose} disabled={saving}>Cancelar</Button><Button onClick={handleSave} loading={saving}>Salvar</Button></>}>
      <div className="space-y-4">
        <Input label="Orçamento diário (R$)" type="number" value={value} onChange={(e) => { setValue(e.target.value); setError(''); }}
          placeholder="Ex: 150.00" error={error} helper={`Orçamento atual: ${formatCurrency(campaign.budget ?? 0)}/dia`} />
        {campaign.budget_level === 'adset' ? (
          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl"><p className="text-xs text-amber-400">
            Esta campanha usa orçamento por conjunto de anúncios (ABO). O valor mostrado é a soma dos conjuntos
            ativos — não há orçamento de campanha para alterar aqui. Ajuste cada conjunto no Gerenciador de Anúncios.
          </p></div>
        ) : campaign.budget_level === 'campaign_lifetime' ? (
          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl"><p className="text-xs text-amber-400">
            Esta campanha usa orçamento vitalício (total), não diário. Altere no Gerenciador de Anúncios.
          </p></div>
        ) : (
          <div className="p-3 bg-blue-500/10 border border-blue-500/20 rounded-xl"><p className="text-xs text-blue-400">
            A alteração é enviada direto para o Meta Ads (orçamento de campanha / CBO).
          </p></div>
        )}
      </div>
    </Modal>
  );
}

// ─── Gaveta "Personalizar colunas" (ligar/desligar e arrastar) ────────────────

function ColumnCustomizer({ onClose, visible, order, onChange }: { onClose: () => void; visible: string[]; order: string[]; onChange: (visible: string[], order: string[]) => void }) {
  const [localVisible, setLocalVisible] = useState(visible);
  const [localOrder, setLocalOrder] = useState(order);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const toggle = (id: string) => setLocalVisible((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const onDragOver = (e: React.DragEvent, i: number) => {
    e.preventDefault();
    if (dragIdx === null || dragIdx === i) return;
    const next = [...localOrder];
    const [item] = next.splice(dragIdx, 1);
    next.splice(i, 0, item);
    setLocalOrder(next); setDragIdx(i);
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-end">
      <div className="absolute inset-0 bg-black/50" onClick={onClose} />
      <div className="relative bg-[#283046] border-l border-[#3b4253] h-full w-80 flex flex-col shadow-2xl">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#3b4253]">
          <h3 className="text-sm font-semibold text-[#d0d2d6]">Personalizar colunas</h3>
          <button onClick={onClose} aria-label="Fechar" className="text-[#b4b7bd] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <p className="px-5 py-3 text-xs text-[#b4b7bd] border-b border-[#3b4253]">Marque as colunas e arraste para reordenar.</p>
        <div className="flex-1 overflow-y-auto py-2">
          {localOrder.map((colId, i) => {
            const col = COLS.find((c) => c.id === colId);
            if (!col) return null;
            const on = localVisible.includes(colId);
            return (
              <div key={colId} draggable onDragStart={() => setDragIdx(i)} onDragOver={(e) => onDragOver(e, i)} onDragEnd={() => setDragIdx(null)}
                className={`flex items-center gap-3 px-5 py-2.5 cursor-grab active:cursor-grabbing ${dragIdx === i ? 'bg-white/8' : 'hover:bg-white/4'}`}>
                <GripVertical className="w-4 h-4 text-[#676d7d] shrink-0" />
                <label className="flex items-center gap-2.5 flex-1 cursor-pointer">
                  <input type="checkbox" checked={on} onChange={() => toggle(colId)} className="accent-[#005AE3] cursor-pointer" />
                  <span className={`text-xs font-medium ${on ? 'text-[#d0d2d6]' : 'text-[#676d7d]'}`}>{col.rotulo}</span>
                </label>
              </div>
            );
          })}
        </div>
        <div className="px-5 py-4 border-t border-[#3b4253] flex gap-2">
          <button onClick={() => { setLocalVisible(PADRAO_VISIVEIS); setLocalOrder(PADRAO_ORDEM); }}
            className="flex-1 h-9 rounded-[5px] text-xs text-[#b4b7bd] border border-[#404656] hover:text-white cursor-pointer">Voltar ao padrão</button>
          <button onClick={() => { onChange(localVisible, localOrder); onClose(); }} className={`${btnAzul} flex-1 h-9 !py-0 text-xs`}>Aplicar</button>
        </div>
      </div>
    </div>
  );
}



// ─── Tela ─────────────────────────────────────────────────────────────────────

export default function MetaAdsPage() {
  return <Suspense fallback={null}><MetaAds /></Suspense>;
}

function MetaAds() {
  const { activeProductId, products } = useProduct();
  const toast = useToast();
  const { query: periodoQuery } = usePeriodo();
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const nivelUrl = sp.get('level');
  const nivel: Nivel = ehNivel(nivelUrl) ? nivelUrl : 'campaign';
  const nivelApi = nivel === 'advertiser' ? 'campaign' : nivel; // aba Contas = soma das campanhas

  const [accounts, setAccounts] = useState<MetaAccount[]>([]);
  const [dados, setDados] = useState<Linha[]>([]);
  const [carregado, setCarregado] = useState(false);
  const [loading, setLoading] = useState(true);
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncMsg, setSyncMsg] = useState('');
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState<'ALL' | Status>('ALL');
  const [conta, setConta] = useState('');
  const [produto, setProduto] = useState(activeProductId ?? '');
  const [objetivo, setObjetivo] = useState('ALL');
  const [pai, setPai] = useState<{ nivel: 'campaign' | 'adset'; id: string; nome: string } | null>(null);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [mudando, setMudando] = useState<string[]>([]);
  const [productDropOpen, setProductDropOpen] = useState<string | null>(null);
  const [budgetCampaign, setBudgetCampaign] = useState<Linha | null>(null);
  const [colunasAbertas, setColunasAbertas] = useState(false);
  const [massaAberta, setMassaAberta] = useState(false);
  const [visiveis, setVisiveis] = useState<string[]>(PADRAO_VISIVEIS);
  const [ordemCols, setOrdemCols] = useState<string[]>(PADRAO_ORDEM);
  const [ordem, setOrdem] = useState<{ id: string; desc: boolean }>({ id: 'status', desc: false });
  const [pagina, setPagina] = useState(0);

  useEffect(() => { setProduto(activeProductId ?? ''); }, [activeProductId]);
  useEffect(() => {
    try {
      const s = JSON.parse(localStorage.getItem(CHAVE_COLS) || 'null');
      if (Array.isArray(s?.v) && Array.isArray(s?.o)) { setVisiveis(s.v); setOrdemCols([...s.o, ...PADRAO_ORDEM.filter((id) => !s.o.includes(id))]); }
    } catch { /* fica o padrão */ }
  }, []);
  const salvarColunas = (v: string[], o: string[]) => {
    setVisiveis(v); setOrdemCols(o);
    try { localStorage.setItem(CHAVE_COLS, JSON.stringify({ v, o })); } catch { /* ignora */ }
  };

  // ── Dados ────────────────────────────────────────────────────────────────
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const lv = nivelApi === 'campaign' ? '' : `&level=${nivelApi}`;
      const [accRes, campRes] = await Promise.all([fetchAuth('/api/meta-ads/accounts'), fetchAuth(`/api/meta-ads/campaigns?${periodoQuery}${lv}`)]);
      if (campRes.ok) {
        const d = await campRes.json();
        setDados((d.campaigns ?? []).map((c: Linha) => ({ ...c, budget: c.budget || null })));
        const errs: Array<{ account_name: string; error: string }> = d.errors ?? [];
        if (errs.length) toast.error(errs.length === 1 ? `Conta ${errs[0].account_name} com erro` : `${errs.length} contas Meta com erro`, errs[0].error);
      } else {
        const d = await campRes.json().catch(() => ({}));
        toast.error('Erro ao carregar dados do Meta', d.error);
      }
      if (accRes.ok) setAccounts(((await accRes.json()).accounts ?? []) as MetaAccount[]);
      setAtualizadoEm(new Date());
    } catch {
      toast.error('Erro de conexão', 'Não foi possível carregar os dados do Meta Ads.');
    } finally { setLoading(false); setCarregado(true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [periodoQuery, nivelApi]);
  useEffect(() => { void loadData(); }, [loadData]);

  const irPara = (n: Nivel, novoPai: typeof pai = null) => {
    setPai(novoPai); setSelecionadas([]); setPagina(0);
    router.replace(`${pathname}?level=${n}`, { scroll: false });
  };

  // ── Sincronizar (verifica as contas) ───────────────────────────────────────
  const handleSync = async () => {
    setSyncing(true); setSyncMsg('');
    try {
      const res = await fetchAuth('/api/meta-ads/sync', { method: 'POST' });
      const data = await res.json();
      if (res.ok) {
        setSyncMsg(data.failed || data.warnings ? `Verificado: ${data.healthy} ok, ${data.warnings} com aviso, ${data.failed} com falha` : 'Contas verificadas!');
        await loadData();
      } else setSyncMsg(data.error ?? 'Erro na sincronização.');
    } catch { setSyncMsg('Erro de conexão.'); } finally {
      setSyncing(false);
      setTimeout(() => setSyncMsg(''), 4000);
    }
  };

  // ── Status (um e em massa) — muda DE VERDADE no Meta; vale para campanha, conjunto e anúncio ──
  // Otimista: aplica na tela, reverte o que o Meta recusar e avisa.
  const applyStatus = async (ids: string[], next: Status) => {
    if (!ids.length) return;
    const previous = new Map(dados.filter((c) => ids.includes(c.id)).map((c) => [c.id, c.status]));
    setDados((p) => p.map((c) => (ids.includes(c.id) ? { ...c, status: next } : c)));
    setMudando((p) => [...p, ...ids]);
    const um = NIVEL_TXT[nivel].um;
    try {
      const res = await fetchAuth('/api/meta-ads/campaigns/bulk-status', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, status: next }),
      });
      const d = await res.json().catch(() => ({}));
      const failed: Array<{ id: string; error: string }> = d.failed ?? (res.ok ? [] : ids.map((id) => ({ id, error: d.error ?? 'Erro' })));
      if (failed.length) {
        const bad = new Set(failed.map((f) => f.id));
        setDados((p) => p.map((c) => (bad.has(c.id) ? { ...c, status: previous.get(c.id) ?? c.status } : c)));
        toast.error(failed.length === ids.length ? 'O Meta Ads recusou a mudança' : `${failed.length} de ${ids.length} não mudaram`, failed[0].error);
      } else if (ids.length > 1) {
        toast.success(`${ids.length} ${NIVEL_TXT[nivel].varios} ${next === 'PAUSED' ? 'pausados(as)' : 'ativados(as)'} no Meta Ads`);
      } else toast.success(`${um[0].toUpperCase()}${um.slice(1)} ${next === 'PAUSED' ? 'pausado(a)' : 'ativado(a)'} no Meta Ads`);
    } catch {
      setDados((p) => p.map((c) => (previous.has(c.id) ? { ...c, status: previous.get(c.id)! } : c)));
      toast.error('Erro de conexão', 'Nada foi alterado no Meta Ads.');
    } finally { setMudando((p) => p.filter((id) => !ids.includes(id))); }
  };

  // ── Contas (habilitar no TrueTrack / remover) ──────────────────────────────
  const handleToggleAccount = async (account: MetaAccount) => {
    const next = !account.enabled;
    setAccounts((prev) => prev.map((a) => (a.id === account.id ? { ...a, enabled: next } : a)));
    try {
      const res = await fetchAuth('/api/meta-ads/accounts', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: account.id, enabled: next }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Erro');
      toast.success(next ? 'Conta habilitada' : 'Conta desabilitada', account.account_name);
    } catch (err: any) {
      setAccounts((prev) => prev.map((a) => (a.id === account.id ? { ...a, enabled: !next } : a)));
      toast.error('Não foi possível alterar a conta', err?.message);
    }
  };
  const handleRemoveAccount = async (account: MetaAccount) => {
    if (!confirm(`Remover a conta "${account.account_name}"?`)) return;
    const snapshot = accounts;
    setAccounts((prev) => prev.filter((a) => a.id !== account.id));
    try {
      const res = await fetchAuth('/api/meta-ads/accounts', {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: account.id }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Erro');
      setDados((prev) => prev.filter((c) => c.account_id !== account.id));
      toast.success('Conta removida', account.account_name);
    } catch (err: any) {
      setAccounts(snapshot);
      toast.error('Não foi possível remover a conta', err?.message);
    }
  };

  // ── Produto da campanha ────────────────────────────────────────────────────
  const handleAssignProduct = async (campaignId: string, productId: string | null) => {
    setProductDropOpen(null);
    const previous = dados.find((c) => c.id === campaignId)?.product_id ?? null;
    setDados((prev) => prev.map((c) => (c.id === campaignId ? { ...c, product_id: productId } : c)));
    try {
      const res = await fetchAuth('/api/products/assign-campaigns', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product_id: productId, campaign_ids: [campaignId] }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'Erro ao salvar');
    } catch (err: any) {
      setDados((prev) => prev.map((c) => (c.id === campaignId ? { ...c, product_id: previous } : c)));
      toast.error('Produto não atribuído', err?.message);
    }
  };

  // ── Linhas da tela ─────────────────────────────────────────────────────────
  const ehConta = nivel === 'advertiser';
  const base = useMemo<Linha[]>(() => {
    const doProduto = dados.filter((c) => !produto || c.product_id === produto);
    if (!ehConta) return doProduto;
    const soma = somarPor(doProduto, (c) => c.account_id);
    return accounts.map((a) => ({
      ...(soma.get(a.id) ?? somar([])), id: a.id, account_id: a.id, account_name: a.account_name, campaign_id: '',
      name: a.account_name, status: a.enabled ? 'ENABLED' : 'PAUSED', budget: null, conta: a,
    }));
  }, [dados, produto, ehConta, accounts]);

  const linhas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const col = COLS.find((c) => c.id === ordem.id);
    return base
      .filter((l) => (!t || l.name.toLowerCase().includes(t)) && (!conta || l.account_id === conta) && (status === 'ALL' || l.status === status)
        && (objetivo === 'ALL' || nivel !== 'campaign' || l.objective === objetivo)
        && (!pai || (pai.nivel === 'campaign' ? l.campaign_id === pai.id : l.adset_id === pai.id)))
      .map((l) => ({ l, d: derivar(l) }))
      .sort((a, b) => {
        if (ordem.id === 'status') return (a.l.status === 'ENABLED' ? 0 : 1) - (b.l.status === 'ENABLED' ? 0 : 1) || b.l.spend - a.l.spend;
        const va = col?.valor(a.l, a.d) ?? Number.NEGATIVE_INFINITY, vb = col?.valor(b.l, b.d) ?? Number.NEGATIVE_INFINITY;
        return ordem.desc ? vb - va : va - vb;
      });
  }, [base, busca, conta, status, objetivo, nivel, pai, ordem]);

  const paginas = Math.max(1, Math.ceil(linhas.length / POR_PAGINA));
  const pag = Math.min(pagina, paginas - 1);
  const daPagina = linhas.slice(pag * POR_PAGINA, (pag + 1) * POR_PAGINA);
  const total = somar(linhas.map((x) => x.l));
  const totalD = derivar(total);
  const totalBudget = linhas.reduce((s, x) => s + (x.l.budget ?? 0), 0);
  const cols = ordemCols.filter((id) => visiveis.includes(id)).map((id) => COLS.find((c) => c.id === id)!).filter(Boolean);
  const objetivos = useMemo(() => [...new Set(dados.map((c) => c.objective).filter(Boolean) as string[])], [dados]);
  const titulo = NIVEL_TXT[nivel].titulo;

  const todasMarcadas = !ehConta && linhas.length > 0 && linhas.every((x) => selecionadas.includes(x.l.id));
  const emMassa = (next: Status) => {
    const ids = dados.filter((c) => selecionadas.includes(c.id)).map((c) => c.id);
    setSelecionadas([]); setMassaAberta(false);
    void applyStatus(ids, next);
  };
  const copiarIds = () => {
    const ids = selecionadas.map((id) => id.split(':').pop()).join('\n');
    void navigator.clipboard?.writeText(ids).then(() => toast.success('IDs copiados'), () => toast.error('Não consegui copiar'));
    setMassaAberta(false);
  };
  const exportar = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const cab = ['Status', titulo, 'Conta', ...cols.map((c) => c.rotulo)];
    const corpo = linhas.map(({ l, d }) => [l.status === 'ENABLED' ? 'Ativo' : 'Pausado', l.name, l.account_name,
      ...cols.map((c) => (c.id === 'objective' || c.id === 'delivery' ? c.mostra(l, d) : c.valor(l, d) ?? ''))]);
    const csv = [cab, ...corpo].map((r) => r.map(esc).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `meta-${nivel}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const abrir = (l: Linha) => {
    if (l.conta) { setConta(l.account_id); irPara('campaign'); return; }
    if (nivel === 'campaign') irPara('adset', { nivel: 'campaign', id: l.campaign_id, nome: l.name });
    else if (nivel === 'adset' && l.adset_id) irPara('ad', { nivel: 'adset', id: l.adset_id, nome: l.name });
  };

  const celulaOrcamento = (l: Linha) => {
    if (l.budget == null) return l.lifetime_budget ? <span title="Orçamento vitalício">{formatCurrency(l.lifetime_budget)}<span className={subCamp}>Vitalício</span></span> : NA;
    const rotulo = l.budget_level === 'adset' ? 'ABO (soma dos conjuntos)' : 'Diário';
    if (nivel !== 'campaign') return <span>{formatCurrency(l.budget)}<span className={subCamp}>{rotulo}</span></span>;
    return (
      <button onClick={() => setBudgetCampaign(l)} title="Clique para mudar o orçamento diário" className="text-right text-[#d0d2d6] hover:text-white cursor-pointer">
        {formatCurrency(l.budget)}<span className={subCamp}>{rotulo}</span>
      </button>
    );
  };

  const celulaNome = (l: Linha) => {
    const podeAbrir = nivel !== 'ad';
    const nome = podeAbrir
      ? <button onClick={() => abrir(l)} className={`${nomeCamp} hover:underline cursor-pointer`} title={l.conta ? `Ver campanhas de ${l.name}` : `Ver ${nivel === 'campaign' ? 'conjuntos' : 'anúncios'} de ${l.name}`}>{l.name}</button>
      : <p className={nomeCamp} title={l.name}>{l.name}</p>;
    if (l.conta) {
      return (
        <div className="flex items-start gap-2">
          <div className="min-w-0">
            {nome}
            <p className={subCamp}>{l.account_id} · verificada {l.conta.last_synced_at ? new Date(l.conta.last_synced_at).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : 'nunca'}</p>
            {l.conta.last_error && <p className="text-[11.2px] leading-[16.24px] text-[#EE4542] mt-0.5 whitespace-normal">{l.conta.last_error}</p>}
          </div>
          <button onClick={() => void handleRemoveAccount(l.conta!)} title="Remover conta" aria-label={`Remover conta ${l.name}`} className="p-1 rounded text-[#676d7d] hover:text-[#EE4542] cursor-pointer"><X className="w-3.5 h-3.5" /></button>
        </div>
      );
    }
    const prod = products.find((p) => p.id === l.product_id);
    return (
      <div>
        {nome}
        <div className="flex items-center gap-1.5 mt-0.5">
          <p className={`${subCamp} truncate max-w-[160px]`}>{l.account_name}</p>
          {nivel === 'campaign' ? (
            <div className="relative">
              <button onClick={(e) => { e.stopPropagation(); setProductDropOpen(productDropOpen === l.id ? null : l.id); }} title="Atribuir a produto"
                className={`text-[10px] px-1.5 py-0.5 rounded-full font-medium cursor-pointer ${l.product_id ? 'bg-[#005AE3]/15 text-[#4d8ff0] hover:bg-[#005AE3]/25' : 'bg-white/6 text-[#676d7d] hover:text-[#b4b7bd]'}`}>
                {l.product_id ? prod?.short_label || prod?.name.slice(0, 4) || 'PD?' : '+ produto'}
              </button>
              {productDropOpen === l.id && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setProductDropOpen(null)} />
                  <div className="absolute left-0 top-full mt-1 bg-[#283046] border border-[#3b4253] rounded-md shadow-2xl z-40 min-w-[160px] overflow-hidden text-left">
                    <button onClick={() => void handleAssignProduct(l.id, null)} className="w-full text-left px-3 py-2 text-xs text-[#b4b7bd] hover:bg-white/5 cursor-pointer">Nenhum produto</button>
                    {products.map((p) => (
                      <button key={p.id} onClick={() => void handleAssignProduct(l.id, p.id)} className={`w-full text-left px-3 py-2 text-xs hover:bg-white/5 cursor-pointer ${l.product_id === p.id ? 'text-[#4d8ff0] font-medium' : 'text-[#d0d2d6]'}`}>
                        {p.short_label ? `${p.short_label} – ${p.name}` : p.name}
                      </button>
                    ))}
                    {products.length === 0 && <p className="px-3 py-2 text-xs text-[#676d7d]">Nenhum produto criado</p>}
                  </div>
                </>
              )}
            </div>
          ) : prod && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#005AE3]/15 text-[#4d8ff0]" title="Produto da campanha">{prod.short_label || prod.name.slice(0, 4)}</span>}
        </div>
      </div>
    );
  };

  const semConta = carregado && accounts.length === 0;

  return (
    <>
      <div className="flex flex-col h-full bg-[#161D31]">
        <TopBar title="Meta Ads" subtitle="Facebook & Instagram Ads" actions={
          <div className="flex items-center gap-2">
            {syncMsg && <span className={`text-xs px-3 py-1 rounded-lg ${syncMsg.includes('Erro') ? 'text-red-400 bg-red-400/10' : 'text-[#28C76F] bg-[#28C76F]/10'}`}>{syncMsg}</span>}
            <Link href="/dashboard/integrations"><Button size="sm" icon={<Plus className="w-4 h-4" />} className="bg-[#005AE3] hover:bg-[#004BC0] text-white border-0">Conectar Conta</Button></Link>
          </div>
        } />

        <div className="flex-1 overflow-auto px-6 py-4 space-y-4">
          <div>
          <AbasNivel abas={NIVEIS} ativa={nivel} onTrocar={(k) => irPara(k)} />

          {semConta ? (
            <div className={`${cartaoCamp} py-2`}>
              <EmptyState title="Nenhuma conta Meta Ads conectada" description="Conecte sua conta do Facebook Ads para começar a monitorar suas campanhas."
                action={<Link href="/dashboard/integrations"><Button icon={<Plus className="w-4 h-4" />} className="bg-[#005AE3] hover:bg-[#004BC0] text-white border-0">Conectar Conta Meta Ads</Button></Link>} />
            </div>
          ) : (
            <>
              <div className={cartaoCamp}>
                <div className={barraCamp}>
                  <div className={grupoBarra}>
                    <button onClick={() => setColunasAbertas(true)} title="Personalizar colunas" aria-label="Personalizar colunas" className={`${btnIcone} rounded-l-[5px]`}><Settings className={icBarra} /></button>
                    <button onClick={exportar} disabled={!linhas.length} title="Exportar CSV" aria-label="Exportar CSV" className={btnIcone}><Upload className={icBarra} /></button>
                    <button onClick={() => void handleSync()} disabled={syncing} title="Sincronizar (verificar as contas no Meta)" aria-label="Sincronizar" className={btnIcone}>
                      <RefreshCw className={`${icBarra} ${syncing ? 'animate-spin' : ''}`} />
                    </button>
                    <div className="relative">
                      <button onClick={() => setMassaAberta((v) => !v)} disabled={!selecionadas.length} title={selecionadas.length ? `Ações em massa (${selecionadas.length} selecionada(s))` : 'Ações em massa: marque linhas na tabela'} aria-label="Ações em massa" className={`${btnIcone} rounded-l-[2px] rounded-r-[5px]`}>
                        <ChevronDown className="w-[18px] h-[18px]" />
                        {selecionadas.length > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-[#005AE3] text-white text-[10px] leading-4">{selecionadas.length}</span>}
                      </button>
                      {massaAberta && (
                        <>
                          <div className="fixed inset-0 z-20" onClick={() => setMassaAberta(false)} />
                          <div className="absolute left-0 top-10 z-30 w-44 bg-[#283046] border border-[#3b4253] rounded-md p-1 shadow-xl text-xs text-[#d0d2d6]">
                            <button onClick={() => emMassa('ENABLED')} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">Ativar</button>
                            <button onClick={() => emMassa('PAUSED')} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">Desativar</button>
                            <button onClick={copiarIds} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">Copiar ID</button>
                          </div>
                        </>
                      )}
                    </div>
                  </div>
                  {pai && (
                    <span className="inline-flex items-center gap-1.5 text-[14px] text-[#b4b7bd] min-w-0">
                      {pai.nivel === 'campaign' ? 'Campanha' : 'Conjunto'}: <span className="text-[#d0d2d6] truncate max-w-[240px]">{pai.nome}</span>
                      <button onClick={() => setPai(null)} aria-label="Tirar filtro" className="hover:text-white cursor-pointer"><X className="w-3.5 h-3.5" /></button>
                    </span>
                  )}
                  <DireitaBarra pagina={pag} porPagina={POR_PAGINA} total={linhas.length} onIr={setPagina} quando={atualizadoEm} carregando={loading} onAtualizar={() => void loadData()} />
                </div>

                <div className={`${filtrosCamp} grid-cols-1 sm:grid-cols-2 ${nivel === 'campaign' ? 'lg:grid-cols-6' : 'lg:grid-cols-5'}`}>
                  <label><span className={rotuloFiltro}>Nome da {titulo}</span><input value={busca} onChange={(e) => { setBusca(e.target.value); setPagina(0); }} placeholder="Filtrar por nome" className={`${inp} ${campoCamp} w-full`} /></label>
                  <label><span className={rotuloFiltro}>Status</span>
                    <select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPagina(0); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
                      <option value="ALL">Qualquer</option><option value="ENABLED">Ativas</option><option value="PAUSED">Pausadas</option>
                    </select>
                  </label>
                  <div><span className={rotuloFiltro}>Período de Visualização</span><SeletorPeriodo className={`${inp} ${campoCamp} w-full`} /></div>
                  <label><span className={rotuloFiltro}>Conta de Anúncio</span>
                    <select value={conta} onChange={(e) => { setConta(e.target.value); setPagina(0); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
                      <option value="">Qualquer</option>
                      {accounts.map((a) => <option key={a.id} value={a.id}>{a.account_name}</option>)}
                    </select>
                  </label>
                  <label><span className={rotuloFiltro}>Produto</span>
                    <select value={produto} onChange={(e) => { setProduto(e.target.value); setPagina(0); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
                      <option value="">Qualquer</option>
                      {products.map((p) => <option key={p.id} value={p.id}>{p.short_label ? `${p.short_label} – ${p.name}` : p.name}</option>)}
                    </select>
                  </label>
                  {nivel === 'campaign' && (
                    <label><span className={rotuloFiltro}>Objetivo</span>
                      <select value={objetivo} onChange={(e) => { setObjetivo(e.target.value); setPagina(0); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
                        <option value="ALL">Qualquer</option>
                        {objetivos.map((o) => <option key={o} value={o}>{objectiveLabels[o] ?? o}</option>)}
                      </select>
                    </label>
                  )}
                </div>

              <div className="overflow-auto max-h-[78vh] rounded-b-md">
                <table className={tabelaCamp}>
                  <thead className="sticky top-0 z-10">
                    <tr>
                      <th className={`${thCamp} ${fixaSel} !bg-[#343d55] z-20`}>
                        <input type="checkbox" checked={todasMarcadas} disabled={ehConta} onChange={() => setSelecionadas(todasMarcadas ? [] : linhas.map((x) => x.l.id))} className={`${caixaCamp} disabled:opacity-40`} aria-label="Selecionar todas" />
                      </th>
                      <ThCamp rotulo="Status" ativo={ordem.id === 'status'} desc={ordem.desc} onClick={() => setOrdem({ id: 'status', desc: false })} className={`${fixaStatus} !bg-[#343d55] z-20`} />
                      <ThCamp rotulo={titulo} className={`${fixaNome()} !bg-[#343d55] z-20 min-w-[240px]`} />
                      {cols.map((c) => <ThCamp key={c.id} rotulo={c.rotulo} title={c.dica} ativo={ordem.id === c.id} desc={ordem.desc} onClick={() => setOrdem({ id: c.id, desc: ordem.id === c.id ? !ordem.desc : true })} />)}
                    </tr>
                  </thead>
                  <tbody>
                    {loading && !carregado && <tr><td colSpan={cols.length + 3} className="py-8 text-center text-[#676d7d]">Carregando…</td></tr>}
                    {carregado && !linhas.length && (
                      <tr><td colSpan={cols.length + 3} className="py-8 text-center text-[#676d7d]">
                        {loading ? 'Carregando…' : `Nenhum(a) ${NIVEL_TXT[nivel].um} com estes filtros.`}
                        {!loading && (nivel === 'adset' || nivel === 'ad') && <span className="block mt-1 text-[11px]">Vendas por {NIVEL_TXT[nivel].um} só aparecem com o UTM do Meta completo (Integrações → UTMs).</span>}
                      </td></tr>
                    )}
                    {daPagina.map(({ l, d }) => {
                      const ativa = l.status === 'ENABLED';
                      const marcada = selecionadas.includes(l.id);
                      const fundoLinha = marcada ? '!bg-[#2d3447]' : '';
                      return (
                        <tr key={l.id} className={`${trCamp} ${mudando.includes(l.id) ? 'opacity-60' : ''}`}>
                          <td className={`${tdCamp} ${fixaSel} z-[5] ${fundoLinha}`}>
                            {!l.conta && <input type="checkbox" checked={marcada} aria-label={`Selecionar ${l.name}`} className={caixaCamp}
                              onChange={() => setSelecionadas((p) => (p.includes(l.id) ? p.filter((x) => x !== l.id) : [...p, l.id]))} />}
                          </td>
                          <td className={`${tdCamp} ${fixaStatus} z-[5] ${fundoLinha}`}>
                            {l.conta
                              ? <Interruptor ligado={l.conta.enabled} onClick={() => void handleToggleAccount(l.conta!)} title={`${l.conta.enabled ? 'Desabilitar' : 'Habilitar'} a leitura da conta ${l.name} no TrueTrack`} />
                              : <Interruptor ligado={ativa} onClick={() => void applyStatus([l.id], ativa ? 'PAUSED' : 'ENABLED')} disabled={mudando.includes(l.id)} title={`${ativa ? 'Pausar' : 'Ativar'} ${NIVEL_TXT[nivel].um} ${l.name} no Meta`} />}
                          </td>
                          <td className={`${tdCamp} ${fixaNome()} z-[5] min-w-[240px] max-w-[300px] ${fundoLinha}`}>{celulaNome(l)}</td>
                          {cols.map((c) => <td key={c.id} className={`${c.id === 'objective' || c.id === 'delivery' ? `${tdCamp} whitespace-nowrap` : cel} ${fundoLinha}`}>{c.id === 'budget' ? celulaOrcamento(l) : c.mostra(l, d)}</td>)}
                        </tr>
                      );
                    })}
                  </tbody>
                  {linhas.length > 0 && (
                    <tfoot className="sticky bottom-0 z-10">
                      <tr>
                        <td className={`${totCamp} ${fixaSel} !bg-[#343d55] z-20`}>N/A</td>
                        <td className={`${totCamp} ${fixaStatus} !bg-[#343d55] z-20`}>N/A</td>
                        <td className={`${totCamp} ${fixaNome()} !bg-[#343d55] z-20`}>{linhas.length} {NIVEL_TXT[nivel].varios}</td>
                        {cols.map((c) => (
                          <td key={c.id} className={`${totCamp} ${c.id === 'objective' || c.id === 'delivery' ? '' : 'text-right'}`}>
                            {c.id === 'budget' ? (totalBudget > 0 ? formatCurrency(totalBudget) : NA) : c.id === 'objective' || c.id === 'delivery' ? NA : c.mostra({ ...total, budget: null } as Linha, totalD)}
                          </td>
                        ))}
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
              </div>
              <p className="text-[11px] text-[#676d7d] mt-4">
                Métricas lidas ao vivo do Meta. Vendas pela UTM do padrão Meta: utm_campaign = {'{{campaign.name}}|{{campaign.id}}'}, utm_medium = {'{{adset.name}}|{{adset.id}}'}, utm_content = {'{{ad.name}}|{{ad.id}}'}.
                Orçamento só muda aqui na campanha com orçamento diário de campanha (CBO).
              </p>
            </>
          )}
          </div>
        </div>
      </div>

      {budgetCampaign && (
        <BudgetModal campaign={budgetCampaign} onClose={() => setBudgetCampaign(null)}
          onSave={(id, budget) => setDados((prev) => prev.map((c) => (c.id === id ? { ...c, budget } : c)))} />
      )}
      {colunasAbertas && <ColumnCustomizer onClose={() => setColunasAbertas(false)} visible={visiveis} order={ordemCols} onChange={salvarColunas} />}
    </>
  );
}
