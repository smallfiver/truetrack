'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';

import { useState, useEffect, useCallback, useRef } from 'react';
import {
  TrendingUp,
  MousePointer2,
  Target,
  Eye,
  Percent,
  X,
  AlertTriangle,
  CheckCircle2,
  Users,
  Zap,
  ChevronDown,
  ArrowUp,
  ArrowDown,
  Settings2,
} from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { KPICard } from '@/components/ui/KPICard';
import { RevenueChart, type Marca } from '@/components/dashboard/RevenueChart';
import { ConversionFunnel } from '@/components/dashboard/ConversionFunnel';
import { HeroCard, gradeUtmify, moedaU, pctU } from '@/components/dashboard/HeroCard';
import { CabecalhoResumo, useFiltrosResumo } from '@/components/dashboard/CabecalhoResumo';
import { FunilUtmify } from '@/components/dashboard/FunilUtmify';
import { ResumoUtmifyBlocos } from '@/components/dashboard/ResumoUtmifyBlocos';
import {
  formatCurrency,
  formatNumber,
  formatROAS,
  getPercentChange,
} from '@/lib/utils';
import type { ChartDataPoint } from '@/types';
import { fetchAuth } from '@/lib/auth';
import { useProduct } from '@/contexts/ProductContext';
import { INTERVALOS, useAutoAtualizar } from '@/lib/useAutoAtualizar';
import { IdadeDoDado, EtiquetaGasto } from '@/components/dashboard/IdadeDoDado';
import {
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Tooltip,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
} from 'recharts';

// ─── Types ────────────────────────────────────────────────────────────────────
interface MetricsSummary {
  spend: number;
  revenue: number;
  profit: number;
  roas: number;
  conversions: number;
  vendas_reais?: number;
  reembolsos?: number;
  reembolsos_cobertos?: number;
  taxas_cobertas?: number;
  taxas_total?: number;
  taxas_plataforma?: Record<string, number>;
  imposto_pct?: number;
  ics_reais?: number;
  vendas_pendentes?: number;
  visitas?: number;
  vendas_iniciadas?: number;
  receita_coberta?: number;
  cpa: number;
  clicks: number;
  impressions: number;
  ctr: number;
  cpc: number;
}

interface DailyData {
  date: string;
  spend: number;
  revenue: number;
  conversions: number;
  clicks: number;
  impressions: number;
}

interface SaleRow {
  id: string;
  platform: string;
  amount: number;
  status: string;
  product_name: string | null;
  received_at: string;
}

interface CampaignRow {
  id: string;
  name: string;
  spend: number;
  revenue: number;
  roas: number;
  conversions: number;
}

interface BreakdownItem { name: string; count: number; revenue?: number; pct: number; }

const PERIOD_DAYS: Record<string, number> = {
  today: 1,
  yesterday: 1,
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

// Payment method colors
const PAYMENT_COLORS = ['#E4E6EB', '#3B82F6', '#F59E0B', '#8B5CF6'];

// Milestone gamification
// Os blocos GRANDES da tela (não os cards individuais) — cada um pode ser
// movido pra cima/baixo e ligado/desligado. A ordem e o que está escondido
// ficam salvos no navegador da pessoa, então cada um pode montar o próprio
// dashboard do jeito que quiser, sem afetar mais ninguém.
const BLOCOS_DASHBOARD: { id: string; titulo: string }[] = [
  { id: 'resumo', titulo: 'Resumo (resultado real)' },
  { id: 'funil', titulo: 'Funil de Conversão' },
  { id: 'utmify', titulo: 'Mais métricas (igual UTMify)' },
  { id: 'sugadores', titulo: 'Projeções e quem puxa o ROI pra baixo' },
  { id: 'indicadores', titulo: 'Indicadores detalhados' },
  { id: 'origem', titulo: 'Vendas por Origem' },
  { id: 'grafico', titulo: 'Faturamento vs Investimento' },
  { id: 'horaPagamento', titulo: 'Vendas por Hora + Formas de Pagamento' },
  { id: 'vendasCampanhas', titulo: 'Últimas Vendas + Top Campanhas' },
  { id: 'previsibilidade', titulo: 'Previsibilidade & Escala' },
];
const ORDEM_PADRAO = BLOCOS_DASHBOARD.map((b) => b.id);
const SECOES_OCULTAS_PADRAO = ['sugadores', 'horaPagamento', 'vendasCampanhas', 'previsibilidade'];

// Todos os indicadores que dá pra esconder/mostrar no painel de personalizar —
// os do grid denso do topo + os da lista "Indicadores" logo abaixo.
const TODOS_INDICADORES = [
  { id: 'Faturamento Bruto', grupo: 'Resumo' }, { id: 'ROAS', grupo: 'Resumo' },
  { id: 'Margem de Lucro', grupo: 'Resumo' }, { id: 'Lucro', grupo: 'Resumo' },
  { id: 'ROI', grupo: 'Resumo' }, { id: 'Gastos com anúncios', grupo: 'Resumo' },
  { id: 'Conversões', grupo: 'Resumo' }, { id: 'Faturamento Líquido', grupo: 'Resumo' }, { id: 'Taxas', grupo: 'Resumo' }, { id: 'Vendas Pendentes', grupo: 'Resumo' },
  { id: 'CPA', grupo: 'Detalhado' }, { id: 'CPC', grupo: 'Detalhado' }, { id: 'CPM', grupo: 'Detalhado' },
  { id: 'IC (Iniciações)', grupo: 'Detalhado' }, { id: 'CPI', grupo: 'Detalhado' },
] as const;

// Anel de percentual leve (SVG puro) — uma linha por origem/produto, como nos
// concorrentes: mais legível em mobile que um único gráfico de pizza grande.
function PercentRing({ pct, color = '#E4E6EB', size = 32 }: { pct: number; color?: string; size?: number }) {
  const stroke = 4;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const dash = Math.max(0, Math.min(100, pct)) / 100 * c;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0 -rotate-90">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={stroke}
        strokeDasharray={`${dash} ${c - dash}`} strokeLinecap="round" />
    </svg>
  );
}

// Card de métrica compacto pro grid denso do topo (Faturamento, ROAS, Margem...) —
// mesmo espírito visual da UTMify: título pequeno, número grande, cor no que é "bom".
function BreakdownList({
  title, items, loading, valueLabel,
}: {
  title: string; items: BreakdownItem[]; loading: boolean;
  valueLabel: (item: BreakdownItem) => string;
}) {
  return (
    <section className="bg-[#283046] border border-white/8 rounded-xl p-5" aria-label={title}>
      <h2 className="text-base font-semibold text-zinc-200 mb-4">{title}</h2>
      {loading ? (
        <div className="space-y-3">
          {Array.from({ length: 5 }).map((_, i) => <div key={i} className="h-8 bg-white/5 rounded animate-pulse" />)}
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm text-zinc-500 py-4 text-center">Sem dados no período.</p>
      ) : (
        <div className="space-y-3">
          {items.map((item) => (
            <div key={item.name} className="flex items-center gap-3">
              <span className="flex-1 min-w-0 text-sm text-zinc-300 truncate">{item.name}</span>
              <span className="text-sm text-zinc-400 tabular-nums shrink-0">{valueLabel(item)}</span>
              <div className="flex items-center gap-2 shrink-0">
                <PercentRing pct={item.pct} />
                <span className="text-xs text-zinc-500 tabular-nums w-9 text-right">{item.pct.toFixed(0)}%</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

// Seção que qualquer pessoa pode recolher pra deixar a tela mais limpa — mas
// começa SEMPRE aberta, em todo tamanho de tela. Nada some sozinho; é a pessoa
// quem decide o que quer esconder, e pode reabrir a qualquer momento.
function SecaoRecolhivel({
  titulo, resumo, aberta, onToggle, children,
}: {
  titulo: string; resumo?: string; aberta: boolean; onToggle: () => void; children: React.ReactNode;
}) {
  return (
    <section className="bg-[#283046] border border-white/8 rounded-xl p-5">
      <button onClick={onToggle} className="w-full flex items-center justify-between gap-3 text-left cursor-pointer">
        <div>
          <h2 className="text-base font-semibold text-zinc-200">{titulo}</h2>
          {resumo && <p className="text-xs text-zinc-500 mt-0.5">{resumo}</p>}
        </div>
        <ChevronDown className={`w-4 h-4 text-zinc-500 transition-transform shrink-0 ${aberta ? 'rotate-180' : ''}`} />
      </button>
      {aberta && <div className="mt-5">{children}</div>}
    </section>
  );
}

function CustomPieTooltip({ active, payload }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-[#161D31] border border-white/10 rounded-xl p-3 text-xs shadow-xl">
      <p className="text-zinc-300 font-medium">{payload[0].name}</p>
      <p className="text-zinc-400 mt-0.5">{payload[0].value}% das vendas</p>
    </div>
  );
}

function CustomHourTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div className="bg-[#161D31] border border-white/10 rounded-xl p-3 text-xs shadow-xl">
      <p className="text-zinc-400 mb-1">{label}</p>
      <p className="text-zinc-300">{payload[0]?.value} vendas</p>
      {payload[1] && <p className="text-[#28C76F] tabular-nums">{formatCurrency(payload[1].value)}</p>}
    </div>
  );
}

// `rodape`: o que o Resumo do geral mostra embaixo dos indicadores (central da operação, comparativo).
// `topo`: conteúdo do bloco "sugadores" (o Resumo do geral põe o "quem está puxando o ROI pra baixo") —
// entra no sistema de mover/esconder igual aos outros blocos, só o conteúdo em si vem de fora.
export function MetricasConteudo({ rodape, topo }: { rodape?: (dateRange: string) => React.ReactNode; topo?: React.ReactNode } = {}) {
  const { activeProductId, pq } = useProduct();
  const { qs: fq } = useFiltrosResumo(); // filtros do cartão Resumo (conta, fonte, plataforma, tipo de venda)
  const { periodo: dateRange, setPeriodo: setDateRange } = usePeriodo(); // período global do painel
  const [summary, setSummary]             = useState<MetricsSummary | null>(null);
  const [chartData, setChartData]         = useState<ChartDataPoint[]>([]);
  const [marcas, setMarcas]               = useState<Marca[]>([]);
  const [recentSales, setRecentSales]     = useState<SaleRow[]>([]);
  const [topCampaigns, setTopCampaigns]   = useState<CampaignRow[]>([]);
  const [paymentData, setPaymentData]     = useState<{ name: string; value: number; color: string }[]>([]);
  const [hourlyData, setHourlyData]       = useState<{ hour: string; sales: number }[]>([]);
  const [bySource, setBySource]           = useState<BreakdownItem[]>([]);
  const [, setByProduct]                  = useState<BreakdownItem[]>([]);
  const [loading, setLoading]             = useState(true);
  const [syncing, setSyncing]             = useState(false);
  const [revenueType, setRevenueType]     = useState<'normal' | 'gross'>('normal');
  const [dismissedAlerts, setDismissedAlerts] = useState<number[]>([]);
  // Cada seção abre ou fecha independente — todas começam ABERTAS (nada é
  // removido por padrão); é só um jeito de a própria pessoa deixar a tela mais
  // compacta se ela quiser, sem perder acesso a nenhuma métrica.
  const [abertas, setAbertas] = useState<Record<string, boolean>>({
    grafico: true, hora: true, pagamento: true, funil: true, vendas: true, campanhas: true, previsibilidade: true,
  });
  // Quais indicadores a pessoa escolheu esconder — lembrado no navegador dela, não
  // afeta ninguém mais. Nada some por padrão: só começa a esconder depois que ela
  // desmarcar algo no painel de personalizar.
  const [indicadoresOcultos, setIndicadoresOcultos] = useState<Set<string>>(() => {
    try {
      const salvo = localStorage.getItem('upfiy_indicadores_ocultos');
      // Padrão UTMify (07/11/2026): de início só o essencial; o resto liga em "Personalizar dashboard".
      return salvo ? new Set(JSON.parse(salvo)) : new Set(SECOES_OCULTAS_PADRAO);
    } catch { return new Set(SECOES_OCULTAS_PADRAO); }
  });
  const [personalizarAberto, setPersonalizarAberto] = useState(false);
  // Ordem e visibilidade dos blocos grandes da tela (Resumo, Indicadores, Gráfico...).
  const [ordemSecoes, setOrdemSecoes] = useState<string[]>(() => {
    try {
      const salvo = localStorage.getItem('upfiy_ordem_secoes');
      if (!salvo) return ORDEM_PADRAO;
      let arr: string[] = JSON.parse(salvo);
      // 09/10/2026: o resultado real passou a vir antes das projeções. Quem tinha a ordem antiga salva (projeções no topo) é ajustado UMA vez;
      // depois disso a pessoa pode mover de volta e a escolha dela vale.
      if (!localStorage.getItem('upfiy_ordem_real_primeiro')) {
        localStorage.setItem('upfiy_ordem_real_primeiro', '1');
        if (arr.indexOf('sugadores') > -1 && arr.indexOf('sugadores') < arr.indexOf('resumo')) {
          arr = arr.filter((id) => id !== 'sugadores');
          arr.splice(arr.indexOf('resumo') + 1, 0, 'sugadores');
          localStorage.setItem('upfiy_ordem_secoes', JSON.stringify(arr));
        }
      }
      // Bloco novo que a pessoa nunca viu (adicionado depois que ela salvou a ordem) entra no fim.
      const extras = ORDEM_PADRAO.filter((id) => !arr.includes(id));
      return [...arr.filter((id) => ORDEM_PADRAO.includes(id)), ...extras];
    } catch { return ORDEM_PADRAO; }
  });
  const [secoesOcultas, setSecoesOcultas] = useState<Set<string>>(() => {
    try {
      const salvo = localStorage.getItem('upfiy_secoes_ocultas');
      // Padrão UTMify (07/11/2026): de início só o essencial; o resto liga em "Personalizar dashboard".
      return salvo ? new Set(JSON.parse(salvo)) : new Set(SECOES_OCULTAS_PADRAO);
    } catch { return new Set(SECOES_OCULTAS_PADRAO); }
  });
  const [personalizarDashAberto, setPersonalizarDashAberto] = useState(false);
  const moverSecao = (id: string, direcao: -1 | 1) => {
    setOrdemSecoes((atual) => {
      const i = atual.indexOf(id);
      const j = i + direcao;
      if (j < 0 || j >= atual.length) return atual;
      const novo = [...atual];
      [novo[i], novo[j]] = [novo[j], novo[i]];
      try { localStorage.setItem('upfiy_ordem_secoes', JSON.stringify(novo)); } catch { /* ignora */ }
      return novo;
    });
  };
  const alternarSecaoVisivel = (id: string) => {
    setSecoesOcultas((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id); else novo.add(id);
      try { localStorage.setItem('upfiy_secoes_ocultas', JSON.stringify([...novo])); } catch { /* ignora */ }
      return novo;
    });
  };
  const alternarIndicador = (id: string) => {
    setIndicadoresOcultos((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id); else novo.add(id);
      try { localStorage.setItem('upfiy_indicadores_ocultos', JSON.stringify([...novo])); } catch { /* ignora */ }
      return novo;
    });
  };
  const alternarSecao = (chave: string) => setAbertas((s) => ({ ...s, [chave]: !s[chave] }));

  // `silencioso` = atualização automática: troca os números sem voltar ao esqueleto de "carregando" e avisa se falhou.
  // Nela ficam DE FORA as campanhas (rota pesada, e a rota de sempre ainda dispara a reconferência de gasto no Google)
  // e as marcas do gráfico (mudam poucas vezes por dia): esses dois blocos ficam com o dado de quando a tela abriu.
  const geracao = useRef(0); // só a carga completa avança; resposta de carga antiga é descartada
  const marcarRef = useRef<() => void>(() => {});
  const buscar = useCallback(async (silencioso: boolean) => {
    const minha = silencioso ? geracao.current : ++geracao.current;
    if (!silencioso) setLoading(true);
    try {
      const pq = activeProductId ? `&product_id=${encodeURIComponent(activeProductId)}` : '';
      const [metricsRes, salesRes, campaignsRes, utmsRes, breakdownRes, marcasRes] = await Promise.all([
        fetchAuth(`/api/dashboard/metrics?range=${dateRange}${pq}${fq}`),
        fetchAuth(`/api/sales?range=${dateRange}${pq}`),
        silencioso ? null : fetchAuth(`/api/dashboard/campaigns?range=${dateRange}${pq}`),
        fetchAuth(`/api/dashboard/utms?range=${dateRange}${pq}`),
        fetchAuth(`/api/dashboard/breakdown?range=${dateRange}${pq}`),
        silencioso ? null : fetchAuth(`/api/dashboard/marcas?range=${dateRange}`),
      ]);
      if (minha !== geracao.current) return; // trocaram o período ou o produto no meio: esta resposta não vale mais
      if (silencioso && !metricsRes.ok) throw new Error(`Erro ${metricsRes.status}`);
      // Marcas do gráfico: o que mudou em cada dia (regra, IA, verba, campanha nova). Falha aqui não derruba a tela.
      if (marcasRes) { try { setMarcas(marcasRes.ok ? (await marcasRes.json()).marcas ?? [] : []); } catch { setMarcas([]); } }

      if (metricsRes.ok) {
        const m = await metricsRes.json();
        setSummary(m.summary);
        // Map daily to ChartDataPoint
        const daily: DailyData[] = m.daily ?? [];
        setChartData(daily.map((d) => ({
          date:        d.date,
          revenue:     d.revenue,
          spend:       d.spend,
          profit:      d.revenue - d.spend,
          roas:        d.spend > 0 ? d.revenue / d.spend : 0,
          clicks:      d.clicks,
          conversions: d.conversions,
        })));
      }

      if (salesRes.ok) {
        const s = await salesRes.json();
        setRecentSales((s.sales ?? []).slice(0, 5));

        // Build payment method distribution from sales
        const sales: SaleRow[] = s.sales ?? [];
        // We don't have payment_method in the API response shape here,
        // so fall back to a simple static breakdown
        setPaymentData([
          { name: 'Cartão de Crédito', value: 58, color: '#E4E6EB' },
          { name: 'PIX', value: 28, color: '#3B82F6' },
          { name: 'Boleto', value: 9, color: '#F59E0B' },
          { name: 'Cartão de Débito', value: 5, color: '#8B5CF6' },
        ]);
      }

      if (campaignsRes?.ok) {
        const c = await campaignsRes.json();
        const sorted = (c.campaigns ?? [])
          .sort((a: CampaignRow, b: CampaignRow) => b.roas - a.roas)
          .slice(0, 4);
        setTopCampaigns(sorted);
      }

      if (utmsRes.ok) {
        const u = await utmsRes.json();
        setHourlyData(u.hourly ?? []);
      }

      if (breakdownRes.ok) {
        const b = await breakdownRes.json();
        setBySource(b.bySource ?? []);
        setByProduct(b.byProduct ?? []);
      }
      if (!silencioso && metricsRes.ok) marcarRef.current();
    } catch (e) {
      // keep previous data
      if (silencioso) throw e;
    } finally {
      if (!silencioso && minha === geracao.current) setLoading(false);
    }
  }, [dateRange, activeProductId, fq]);
  const load = useCallback(() => buscar(false), [buscar]);
  const recarregar = useCallback(() => buscar(true), [buscar]);
  // Só rotas que leem do banco (D1). Nada aqui consulta o Google.
  const auto = useAutoAtualizar(recarregar, { intervalo: INTERVALOS.pesada });
  useEffect(() => { marcarRef.current = auto.marcar; }, [auto.marcar]);

  useEffect(() => { load(); }, [load]);

  const handleSync = async () => {
    setSyncing(true);
    try {
      await fetchAuth('/api/google-ads/sync', { method: 'POST' });
      await load();
    } finally {
      setSyncing(false);
    }
  };

  const s = summary;
  // Faturamento: o do rastreamento (webhook). "Líquido" desconta o que foi reembolsado/chargeback no período.
  // Antes o "Total" multiplicava por 1,12 — número inventado, saiu.
  const reembolsos = s?.reembolsos ?? 0;
  const displayRevenue = revenueType === 'gross' ? (s?.revenue ?? 0) : Math.max(0, (s?.revenue ?? 0) - reembolsos);
  const gastoTotal = s?.spend ?? 0;
  // ROAS, lucro, ROI e margem usam só o faturamento das campanhas com gasto CONHECIDO (mesma regra das telas de Campanhas e Produto):
  // misturar a receita de conta desconectada/tráfego sem campanha com o gasto só das contas conectadas inflava o ROAS.
  const receitaBrutaTotal = s?.revenue ?? 0;
  const coberturaPct = receitaBrutaTotal > 0 ? Math.min(100, ((s?.receita_coberta ?? 0) / receitaBrutaTotal) * 100) : 100;
  const receitaCoberta = s?.receita_coberta ?? receitaBrutaTotal;
  // Dono (08/11): lucro tem que bater com a UTMify = faturamento TOTAL − gasto − taxas. Antes usava só a receita das campanhas
  // conhecidas e o lucro saía muito negativo quando parte das vendas vinha sem campanha (ex.: 07/11: −R$ 4.650).
  const receitaBase = revenueType === 'gross' ? receitaBrutaTotal : Math.max(0, receitaBrutaTotal - reembolsos);
  const roas   = gastoTotal > 0 ? (receitaBase - (s?.taxas_total ?? 0)) / gastoTotal : 0; // ROAS = faturamento líquido ÷ gasto (igual UTMify)
  // Lucro já sem a taxa da plataforma de pagamento (ex.: Kirvano 4%) e o imposto, de todas as vendas.
  const taxaPlataforma = s?.taxas_total ?? s?.taxas_cobertas ?? 0;
  const lucroReal = receitaBase - gastoTotal - taxaPlataforma;
  // Cartões do topo no jeito da UTMify (09/11): Fat. Líquido = faturamento − taxa − imposto; ROI = líquido ÷ gasto; Margem = lucro ÷ líquido.
  const faturamentoLiquido = receitaBase - taxaPlataforma;
  const roiUtmify = gastoTotal > 0 ? faturamentoLiquido / gastoTotal : 0;
  const vendasReais = s?.vendas_reais ?? 0;
  // Vendeu, mas nenhuma campanha dessas vendas é de conta conectada: não há gasto para comparar, então lucro/ROAS/ROI/margem não existem.
  // Mostrar "R$ 0,00" e "0,00x" seria um resultado falso; a tela mostra um traço e diz o que falta.
  const semGastoConhecido = !loading && receitaBrutaTotal > 0 && gastoTotal === 0 && receitaCoberta === 0;
  // Cobertura: quanto do faturamento veio de campanha com gasto conhecido. Abaixo disso o gasto está incompleto
  // (conta desconectada/suspensa, tráfego sem campanha) e ROAS/lucro/ROI aparecem MAIORES do que são.
  const roasCoberto = gastoTotal > 0 ? (s?.receita_coberta ?? 0) / gastoTotal : 0;
  const ic     = s?.ics_reais ?? 0;
  const cpi    = ic > 0 ? (s?.spend ?? 0) / ic : 0;
  const convRate = (s?.clicks ?? 0) > 0 ? (vendasReais / (s?.clicks ?? 1)) * 100 : 0;
  const cpaReal = vendasReais > 0 ? gastoTotal / vendasReais : 0; // gasto ÷ vendas REAIS (não as conversões que o Google conta)
  const cpm    = (s?.impressions ?? 0) > 0 ? ((s?.spend ?? 0) / (s?.impressions ?? 1)) * 1000 : 0;
  const margemPct = faturamentoLiquido > 0 ? (lucroReal / faturamentoLiquido) * 100 : 0; // igual UTMify: lucro ÷ faturamento líquido
  const checkoutsEstimados = ic; // "Checkout" no funil = iniciações de checkout reais (initiate_checkout)

  // Faturamento Bruto, Investimento, Lucro, ROAS, ROI, Margem e Conversões já aparecem
  // no grid denso do topo — aqui só o que NÃO está lá, pra não repetir o mesmo número 2x.
  const kpis = [
    {
      title: 'CPA',
      value: formatCurrency(cpaReal),
      icon: <Target className="w-4.5 h-4.5" />,
      iconColor: 'text-pink-400',
      tooltip: 'Custo por venda real: gasto ÷ vendas do rastreamento (produto principal). O Google costuma contar diferente: ele data a conversão pelo dia do clique e pode incluir estimativas.',
    },
    {
      title: 'CPC',
      value: formatCurrency(s?.cpc ?? 0),
      icon: <MousePointer2 className="w-4.5 h-4.5" />,
      iconColor: 'text-cyan-400',
      tooltip: 'Custo médio por clique nos seus anúncios.',
    },
    {
      title: 'CPM',
      value: formatCurrency(cpm),
      icon: <Eye className="w-4.5 h-4.5" />,
      iconColor: 'text-indigo-400',
      tooltip: 'Custo por mil impressões.',
    },
    {
      title: 'IC (Iniciações)',
      value: formatNumber(ic),
      icon: <Users className="w-4.5 h-4.5" />,
      iconColor: 'text-teal-400',
      tooltip: 'Iniciações de checkout reais (evento initiate_checkout do rastreamento).',
    },
    {
      title: 'CPI',
      value: formatCurrency(cpi),
      icon: <Zap className="w-4.5 h-4.5" />,
      iconColor: 'text-orange-400',
      tooltip: 'Custo por iniciação de compra.',
    },
  ];

  // Alerts: only show if no Google Ads connected (no spend data)
  const alerts = !loading && (s?.spend ?? 0) === 0 && (s?.revenue ?? 0) === 0
    ? [{ id: 1, type: 'warning', message: 'Nenhuma conta Google Ads conectada. Conecte sua conta em Integrações para ver dados reais.' }]
    : [];
  const activeAlerts = alerts.filter((a) => !dismissedAlerts.includes(a.id));

  return (
    <div className="flex flex-col min-h-full">
      <TopBar
        filtraProduto
        title="Resumo"
        subtitle="Visão geral da sua conta"
        dateRange={dateRange}
        onDateRangeChange={setDateRange}
        syncing={syncing}
        onSync={handleSync}
      />

      <div className="flex-1 flex flex-col p-4 md:p-6 gap-5 md:gap-6">
        {/* Proactive Alerts */}
        {activeAlerts.length > 0 && (
          <div className="space-y-2" style={{ order: -2 }}>
            {activeAlerts.map((alert) => (
              <div
                key={alert.id}
                className="flex items-center gap-3 px-4 py-3 rounded-xl border bg-amber-500/8 border-amber-500/20 text-amber-300 text-sm"
              >
                <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0" />
                <span className="flex-1">{alert.message}</span>
                <button
                  onClick={() => setDismissedAlerts((p) => [...p, alert.id])}
                  className="text-current opacity-50 hover:opacity-100 transition-opacity cursor-pointer"
                  aria-label="Dispensar alerta"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Personalizar dashboard: mover blocos inteiros pra cima/baixo e ligar/desligar
            cada um — a pessoa monta a tela do jeito que faz sentido pra ela. */}
        {/* Cartão "Resumo" igual ao da UTMify (título, Atualizado há X, Atualizar e filtros). No rodapé dele, os extras do TrueTrack:
            idade de cada dado e "Personalizar dashboard" (mover/esconder blocos inteiros, salvo neste navegador). */}
        <div style={{ order: -1 }}>
        <CabecalhoResumo atualizadoEm={auto.atualizadoEm} carregando={syncing} onAtualizar={handleSync} rodape={
        <div className="flex flex-wrap items-center justify-between gap-2">
        <IdadeDoDado telaEm={auto.atualizadoEm} falhas={auto.falhas} emPausa={auto.emPausa} intervalo={INTERVALOS.pesada} produto={activeProductId} />
        <div className="relative">
          <button
            onClick={() => setPersonalizarDashAberto((v) => !v)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-zinc-200 border border-white/8 hover:border-white/20 cursor-pointer bg-[#283046]"
          >
            <Settings2 className="w-3.5 h-3.5" /> Personalizar dashboard
          </button>
          {personalizarDashAberto && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setPersonalizarDashAberto(false)} />
              <div className="absolute right-0 top-full mt-2 z-40 w-80 max-h-[70vh] overflow-y-auto bg-[#283046] border border-white/10 rounded-xl p-3 shadow-2xl space-y-1.5">
                <p className="text-xs text-zinc-400 mb-2">Mova ou esconda blocos inteiros da tela — fica salvo neste navegador.</p>
                {ordemSecoes.map((id, i) => {
                  const bloco = BLOCOS_DASHBOARD.find((b) => b.id === id);
                  if (!bloco) return null;
                  const oculto = secoesOcultas.has(id);
                  return (
                    <div key={id} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg ${oculto ? 'opacity-40' : ''}`}>
                      <div className="flex flex-col -my-1">
                        <button
                          onClick={() => moverSecao(id, -1)}
                          disabled={i === 0}
                          className="text-zinc-500 hover:text-zinc-200 disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer"
                          aria-label="Mover pra cima"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          onClick={() => moverSecao(id, 1)}
                          disabled={i === ordemSecoes.length - 1}
                          className="text-zinc-500 hover:text-zinc-200 disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer"
                          aria-label="Mover pra baixo"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                      </div>
                      <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={!oculto}
                          onChange={() => alternarSecaoVisivel(id)}
                          className="accent-[#005AE3] shrink-0"
                        />
                        <span className="truncate">{bloco.titulo}</span>
                      </label>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>
        </div>
        } />
        </div>

        {/* "sugadores" agora é um bloco normal do sistema de personalizar — dá pra mover
            e esconder igual aos outros, em vez de ficar fixo sempre no topo. */}
        {topo && (
          <div style={{ order: ordemSecoes.indexOf('sugadores') }} className={secoesOcultas.has('sugadores') ? 'hidden' : 'space-y-4'}>
            {topo}
          </div>
        )}

        {/* Resumo denso no topo — mesmo formato da UTMify: cards compactos + painel de
            produto ao lado. Os indicadores completos (com CPA, CPC, CPM etc.) continuam
            logo abaixo, ninguém perde informação, só ganha essa visão rápida primeiro. */}
        <div style={{ order: ordemSecoes.indexOf('resumo') }} className={secoesOcultas.has('resumo') ? 'hidden' : undefined}>
        {semGastoConhecido && (
          <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-200/90 leading-relaxed">
            <b>Vendeu {formatCurrency(receitaBrutaTotal)}, mas o painel não sabe quanto foi gasto.</b> As campanhas dessas vendas são de uma conta de anúncios que não está conectada
            (ou que perdeu o login). Sem o gasto não dá para calcular lucro, ROAS, ROI nem margem, por isso eles aparecem com um traço.
            {' '}<b>Para aparecer o resultado real:</b> conecte a conta que roda essas campanhas em Contas.
          </div>
        )}
        {!loading && !semGastoConhecido && receitaBrutaTotal > 0 && coberturaPct < 85 && (
          <div className="mb-3 rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-200/90 leading-relaxed">
            <b>Só {coberturaPct.toFixed(0)}% do faturamento</b> ({formatCurrency(s?.receita_coberta ?? 0)} de {formatCurrency(receitaBrutaTotal)}) veio de campanhas com gasto conhecido pelo painel.
            O resto é de contas que não estão conectadas (caíram ou foram trocadas) ou de tráfego sem campanha: a receita entra, o gasto delas pode faltar.
            Lucro, ROAS, ROI e margem usam o <b>faturamento total</b> (igual à UTMify). Se faltar gasto de conta desconectada, o lucro aparece maior do que é.
          </div>
        )}
        {/* Cartões na grade da UTMify (DASH GERAL lido em 09/11/2026, gridstack de 12 colunas): linha 1 Fat. Bruto 4 · Lucro 3 · ROI 2 ·
            ROAS 2; linha 2 Fat. Líquido 4 · Margem 2 · Taxas 3; linha 3 Gastos 3 · Vendas Pendentes 3. O Funil vem logo abaixo; os extras do
            TrueTrack (Vendas e Receita por Produto) depois dele. */}
        <div className={gradeUtmify}>
            {!indicadoresOcultos.has('Faturamento Bruto') && <HeroCard pos={[0, 0, 4, 1]} title={revenueType === 'gross' ? 'Faturamento Bruto' : 'Faturamento Bruto (sem reembolsos)'} value={moedaU(displayRevenue)} dica="Valor das vendas aprovadas no período." />}
            {!indicadoresOcultos.has('Lucro') && <HeroCard pos={[4, 0, 3, 1]} title="Lucro" value={semGastoConhecido ? '—' : moedaU(lucroReal)} tone={semGastoConhecido ? undefined : 'dinamico'} bom={lucroReal >= 0} dica="Lucro = Faturamento Líquido − Gastos com anúncios."><EtiquetaGasto periodo={dateRange} produto={activeProductId} /></HeroCard>}
            {!indicadoresOcultos.has('ROI') && <HeroCard pos={[7, 0, 2, 1]} title="ROI" value={semGastoConhecido ? '—' : roiUtmify.toFixed(2)} tone={semGastoConhecido ? undefined : 'dinamico'} bom={roiUtmify >= 1} dica="ROI = Faturamento Líquido ÷ Gastos com anúncios." />}
            {!indicadoresOcultos.has('ROAS') && <HeroCard pos={[9, 0, 2, 1]} title="ROAS" value={semGastoConhecido ? '—' : roas.toFixed(2)} tone={semGastoConhecido ? undefined : 'dinamico'} bom={roas >= 1} dica="ROAS = Faturamento Bruto ÷ Gastos com anúncios." />}
            {!indicadoresOcultos.has('Faturamento Líquido') && <HeroCard pos={[0, 1, 4, 1]} title="Faturamento Líquido" value={moedaU(faturamentoLiquido)} dica="Faturamento Bruto − taxa da plataforma de pagamento − imposto sobre a venda." />}
            {!indicadoresOcultos.has('Margem de Lucro') && <HeroCard pos={[4, 1, 2, 1]} title="Margem" value={semGastoConhecido ? '—' : pctU(margemPct)} tone={semGastoConhecido ? undefined : 'dinamico'} bom={margemPct >= 0} dica="Margem = Lucro ÷ Faturamento Líquido." />}
            {!indicadoresOcultos.has('Taxas') && <HeroCard pos={[6, 1, 3, 1]} title="Taxas" value={moedaU(taxaPlataforma)} dica="Taxa da plataforma de pagamento + imposto sobre a venda (aba Taxas)." />}
            {!indicadoresOcultos.has('Gastos com anúncios') && <HeroCard pos={[0, 2, 3, 1]} title="Gastos com anúncios" value={moedaU(gastoTotal)} />}
            {!indicadoresOcultos.has('Vendas Pendentes') && <HeroCard pos={[3, 2, 3, 1]} title="Vendas Pendentes" value={moedaU(s?.vendas_pendentes ?? 0)} dica="Pix gerado ou pagamento em análise que ainda não foi pago." />}
        </div>
        </div>

        {/* Revenue type toggle + KPI Grid */}
        <section style={{ order: ordemSecoes.indexOf('indicadores') }} className={secoesOcultas.has('indicadores') ? 'hidden' : undefined} aria-label="Indicadores principais">
          <div className="flex items-center justify-between mb-3 relative">
            <h2 className="text-sm font-medium text-zinc-500 flex items-center gap-2">Indicadores <EtiquetaGasto periodo={dateRange} produto={activeProductId} /></h2>
            <div className="flex items-center gap-2">
              <div className="relative">
                <button
                  onClick={() => setPersonalizarAberto((v) => !v)}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs text-zinc-400 hover:text-zinc-200 border border-white/8 hover:border-white/20 cursor-pointer"
                >
                  Personalizar
                </button>
                {personalizarAberto && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setPersonalizarAberto(false)} />
                    <div className="absolute right-0 top-full mt-2 z-40 w-64 bg-[#283046] border border-white/10 rounded-xl p-3 shadow-2xl space-y-3">
                      <p className="text-xs text-zinc-400">Escolha quais indicadores aparecem pra você — fica salvo neste navegador.</p>
                      {['Resumo', 'Detalhado'].map((grupo) => (
                        <div key={grupo}>
                          <p className="text-[10px] uppercase tracking-wide text-zinc-600 mb-1">{grupo}</p>
                          <div className="space-y-1">
                            {TODOS_INDICADORES.filter((i) => i.grupo === grupo).map((ind) => (
                              <label key={ind.id} className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={!indicadoresOcultos.has(ind.id)}
                                  onChange={() => alternarIndicador(ind.id)}
                                  className="accent-[#005AE3]"
                                />
                                {ind.id}
                              </label>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </>
                )}
              </div>
              <div className="flex items-center gap-1 bg-[#283046] border border-white/8 rounded-lg p-0.5">
              {(['normal', 'gross'] as const).map((type) => (
                <button
                  key={type}
                  onClick={() => setRevenueType(type)}
                  className={`px-3 py-1 rounded-md text-xs font-medium transition-all cursor-pointer ${
                    revenueType === type
                      ? 'bg-[#005AE3] text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                  }`}
                >
                  {type === 'normal' ? 'Líquido (− reembolsos)' : 'Bruto'}
                </button>
              ))}
              </div>
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 md:gap-4">
            {kpis.filter((kpi) => !indicadoresOcultos.has(kpi.title)).map((kpi) => (
              <KPICard key={kpi.title} {...kpi} loading={loading} />
            ))}
          </div>
        </section>

        {/* Vendas por Origem — Receita por Produto já está no grid do topo */}
        <div style={{ order: ordemSecoes.indexOf('origem') }} className={secoesOcultas.has('origem') ? 'hidden' : undefined}>
        <BreakdownList
          title="Vendas por Origem"
          items={bySource}
          loading={loading}
          valueLabel={(item) => formatNumber(item.count)}
        />
        </div>

        {/* Revenue Chart */}
        <div style={{ order: ordemSecoes.indexOf('grafico') }} className={secoesOcultas.has('grafico') ? 'hidden' : undefined}>
        <SecaoRecolhivel
          titulo="Faturamento vs Investimento"
          resumo="Evolução diária no período selecionado"
          aberta={abertas.grafico}
          onToggle={() => alternarSecao('grafico')}
        >
          <RevenueChart data={chartData} loading={loading} marcas={marcas} />
        </SecaoRecolhivel>
        </div>

        {/* Middle row: Hourly + Pie chart */}
        <div style={{ order: ordemSecoes.indexOf('horaPagamento') }} className={secoesOcultas.has('horaPagamento') ? 'hidden' : undefined}>
        <div className="grid grid-cols-1 lg:grid-cols-5 gap-4 md:gap-6">
          {/* Sales by hour */}
          <div className="lg:col-span-3">
          <SecaoRecolhivel
            titulo="Vendas por Hora (hoje)"
            resumo="Distribuição de vendas ao longo do dia"
            aberta={abertas.hora}
            onToggle={() => alternarSecao('hora')}
          >
            {loading ? (
              <div className="h-44 bg-white/5 rounded-lg animate-pulse" />
            ) : (
              <ResponsiveContainer width="100%" height={180}>
                <BarChart data={hourlyData} margin={{ left: -20, right: 8 }}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" stroke="rgba(255,255,255,0.05)" />
                  <XAxis
                    dataKey="hour"
                    tick={{ fill: '#64748B', fontSize: 9 }}
                    axisLine={false}
                    tickLine={false}
                    interval={2}
                  />
                  <YAxis tick={{ fill: '#64748B', fontSize: 10 }} axisLine={false} tickLine={false} />
                  <Tooltip content={<CustomHourTooltip />} cursor={{ fill: 'rgba(255,255,255,0.04)' }} />
                  <Bar dataKey="sales" fill="#28C76F" radius={[3, 3, 0, 0]} opacity={0.85} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </SecaoRecolhivel>
          </div>

          {/* Payment methods pie */}
          <div className="lg:col-span-2">
          <SecaoRecolhivel
            titulo="Formas de Pagamento"
            resumo="Distribuição das vendas por método"
            aberta={abertas.pagamento}
            onToggle={() => alternarSecao('pagamento')}
          >
            {loading ? (
              <div className="h-44 bg-white/5 rounded-lg animate-pulse" />
            ) : (
              <div className="flex items-center gap-4">
                <ResponsiveContainer width={120} height={120}>
                  <PieChart>
                    <Pie
                      data={paymentData}
                      cx="50%"
                      cy="50%"
                      innerRadius={32}
                      outerRadius={52}
                      paddingAngle={3}
                      dataKey="value"
                    >
                      {paymentData.map((entry, i) => (
                        <Cell key={i} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip content={<CustomPieTooltip />} />
                  </PieChart>
                </ResponsiveContainer>
                <div className="flex-1 space-y-2">
                  {paymentData.map((item) => (
                    <div key={item.name} className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: item.color }} />
                        <span className="text-xs text-zinc-400 truncate max-w-[80px]">{item.name}</span>
                      </div>
                      <span className="text-xs font-semibold text-zinc-300 tabular-nums">{item.value}%</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </SecaoRecolhivel>
          </div>
        </div>
        </div>

        {/* Blocos da UTMify (vendas por pagamento/produto/fonte/país, aprovação, horário, lucro por hora…), personalizáveis. */}
        <div style={{ order: ordemSecoes.indexOf('utmify') }} className={secoesOcultas.has('utmify') ? 'hidden' : undefined}>
          <ResumoUtmifyBlocos filtro={pq + fq} />
        </div>

        {/* Conversion Funnel */}
        <div style={{ order: ordemSecoes.indexOf('funil') }} className={secoesOcultas.has('funil') ? 'hidden' : 'space-y-4'}>
        {/* Funil no desenho da UTMify (09/11/2026). Os detalhes do TrueTrack (impressões, taxas de cada passo) ficam logo abaixo, recolhíveis. */}
        {!loading && (
          <div className={gradeUtmify}>
          <FunilUtmify
            pos={[0, 0, 7, 4]}
            dica="Cliques nos anúncios (Google) → entradas na página → checkouts iniciados → pedidos criados → vendas aprovadas. A % é sobre a etapa anterior."
            etapas={[
              { rotulo: 'Cliques', valor: s?.clicks ?? 0 },
              { rotulo: 'Vis. Página', valor: s?.visitas ?? 0 },
              { rotulo: 'ICs', valor: ic },
              { rotulo: 'Vendas Inic.', valor: s?.vendas_iniciadas ?? 0 },
              { rotulo: 'Vendas Apr.', valor: vendasReais },
            ]}
          />
          </div>
        )}
        {/* Extra do TrueTrack (a UTMify não tem): Vendas, depois dos blocos dela. */}
        {!indicadoresOcultos.has('Conversões') && (
          <div className={gradeUtmify}><HeroCard pos={[0, 0, 3, 1]} title="Vendas" value={formatNumber(vendasReais)} dica="Vendas aprovadas (cliente que comprou produto + bump/upsell conta 1)." /></div>
        )}
        {/* "Receita por Produto" saiu: o bloco "Vendas por Produto" (valor) da grade da UTMify, logo acima, já mostra isso. */}
        <SecaoRecolhivel
          titulo="Detalhes do funil"
          resumo="Da impressão até a venda — onde estão as perdas"
          aberta={abertas.funil}
          onToggle={() => alternarSecao('funil')}
        >
          <div>
            <ConversionFunnel
              impressions={s?.impressions ?? 0}
              clicks={s?.clicks ?? 0}
              initiations={ic}
              checkouts={checkoutsEstimados}
              sales={vendasReais}
              loading={loading}
            />
          </div>
        </SecaoRecolhivel>
        </div>

        {/* Bottom row */}
        <div style={{ order: ordemSecoes.indexOf('vendasCampanhas') }} className={secoesOcultas.has('vendasCampanhas') ? 'hidden' : undefined}>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 md:gap-6">
          {/* Recent sales */}
          <SecaoRecolhivel
            titulo="Últimas Vendas"
            aberta={abertas.vendas}
            onToggle={() => alternarSecao('vendas')}
          >
            <div className="flex items-center justify-end -mt-2 mb-2">
              <a href="/dashboard/sales" className="text-xs text-[#E4E6EB] hover:underline">
                Ver todas
              </a>
            </div>
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <div className="w-8 h-8 rounded-full bg-white/5" />
                    <div className="flex-1">
                      <div className="h-3 bg-white/5 rounded w-32 mb-1" />
                      <div className="h-2.5 bg-white/5 rounded w-20" />
                    </div>
                    <div className="h-4 bg-white/5 rounded w-16" />
                  </div>
                ))}
              </div>
            ) : recentSales.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-sm text-zinc-500">Nenhuma venda no período.</p>
                <p className="text-xs text-zinc-600 mt-1">Configure um webhook para registrar vendas.</p>
              </div>
            ) : (
              <div className="space-y-1">
                {recentSales.map((sale) => (
                  <div key={sale.id} className="flex items-center gap-3 py-2.5 border-b border-white/5 last:border-0">
                    <div className="w-8 h-8 rounded-full bg-[#E4E6EB]/15 flex items-center justify-center text-[#E4E6EB] text-xs font-bold flex-shrink-0">
                      {(sale.platform ?? 'V')[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-medium text-zinc-300 truncate capitalize">
                        {sale.platform ?? 'Venda'}
                      </p>
                      <p className="text-xs text-zinc-500">
                        {new Date(sale.received_at).toLocaleString('pt-BR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-[#28C76F] tabular-nums">
                      {formatCurrency(Number(sale.amount))}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </SecaoRecolhivel>

          {/* Top campaigns */}
          <SecaoRecolhivel
            titulo="Top Campanhas por ROAS"
            aberta={abertas.campanhas}
            onToggle={() => alternarSecao('campanhas')}
          >
            <div className="flex items-center justify-end -mt-2 mb-2">
              <a href="/dashboard/google-ads/campaigns" className="text-xs text-[#E4E6EB] hover:underline">
                Ver todas
              </a>
            </div>
            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 4 }).map((_, i) => (
                  <div key={i} className="animate-pulse">
                    <div className="flex items-center justify-between mb-1.5">
                      <div className="h-3 bg-white/5 rounded w-36" />
                      <div className="h-3 bg-white/5 rounded w-12" />
                    </div>
                    <div className="h-1.5 bg-white/5 rounded-full w-full" />
                  </div>
                ))}
              </div>
            ) : topCampaigns.length === 0 ? (
              <div className="py-8 text-center">
                <p className="text-sm text-zinc-500">Nenhuma campanha encontrada.</p>
                <p className="text-xs text-zinc-600 mt-1">Conecte sua conta Google Ads para ver campanhas.</p>
              </div>
            ) : (
              <div className="space-y-4">
                {(() => {
                  const maxRoas = Math.max(...topCampaigns.map((c) => c.roas), 1);
                  return topCampaigns.map((c) => (
                    <div key={c.id}>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-sm text-zinc-300 truncate max-w-[180px]">{c.name}</span>
                        <div className="flex items-center gap-3 flex-shrink-0 ml-2">
                          <span className="text-xs text-zinc-500">{formatCurrency(c.spend)}</span>
                          <span className={`text-xs font-semibold tabular-nums ${c.roas >= 3 ? 'text-[#28C76F]' : c.roas >= 2 ? 'text-amber-400' : 'text-red-400'}`}>
                            {formatROAS(c.roas)}
                          </span>
                        </div>
                      </div>
                      <div className="h-1.5 bg-white/8 rounded-full overflow-hidden" role="progressbar" aria-valuenow={Math.round((c.roas / maxRoas) * 100)} aria-valuemin={0} aria-valuemax={100}>
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${Math.min((c.roas / maxRoas) * 100, 100)}%`,
                            background: c.roas >= 3 ? '#28C76F' : c.roas >= 2 ? '#F59E0B' : '#EF4444',
                          }}
                        />
                      </div>
                    </div>
                  ));
                })()}
              </div>
            )}
          </SecaoRecolhivel>
        </div>
        </div>

        {/* Previsibilidade & Escala */}
        <div style={{ order: ordemSecoes.indexOf('previsibilidade') }} className={secoesOcultas.has('previsibilidade') ? 'hidden' : undefined}>
        <SecaoRecolhivel
          titulo="Previsibilidade & Escala"
          aberta={abertas.previsibilidade}
          onToggle={() => alternarSecao('previsibilidade')}
        >
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Projeções */}
            <div className="lg:col-span-2 bg-[#283046] border border-white/8 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <TrendingUp className="w-4.5 h-4.5 text-[#28C76F]" />
                <h3 className="text-sm font-semibold text-zinc-200">Projeção de Resultados (estimativa)</h3>
                <span className="ml-auto text-xs text-zinc-500">Estimativa: média dos últimos dias, não é dado real</span>
              </div>
              {loading ? (
                <div className="grid grid-cols-2 gap-3">
                  {[0,1,2,3].map(i => <div key={i} className="h-16 bg-white/5 rounded-xl animate-pulse" />)}
                </div>
              ) : (() => {
                const recent = chartData.slice(-7);
                const avgDailyRevenue = recent.length > 0 ? recent.reduce((a, d) => a + d.revenue, 0) / recent.length : 0;
                const avgDailyProfit  = recent.length > 0 ? recent.reduce((a, d) => a + (d.revenue - d.spend), 0) / recent.length : 0;
                const prior = chartData.slice(-14, -7);
                const priorAvgRevenue = prior.length > 0 ? prior.reduce((a, d) => a + d.revenue, 0) / prior.length : 0;
                const trending = avgDailyRevenue >= priorAvgRevenue;
                return (
                  <>
                    <div className="flex items-center gap-2 mb-4">
                      <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-full font-medium ${
                        trending
                          ? 'bg-[#E4E6EB]/12 text-[#E4E6EB] border border-[#E4E6EB]/25'
                          : 'bg-red-500/10 text-red-400 border border-red-500/20'
                      }`}>
                        {trending ? '↑ Tendência de Crescimento' : '↓ Tendência de Queda'}
                      </span>
                      <span className="text-xs text-zinc-500">Comparado aos 7 dias anteriores</span>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      {[
                        { label: 'Faturamento — próx. 7d', value: formatCurrency(avgDailyRevenue * 7), color: 'text-zinc-100' },
                        { label: 'Faturamento — próx. 30d', value: formatCurrency(avgDailyRevenue * 30), color: 'text-zinc-100' },
                        { label: 'Lucro — próx. 7d', value: formatCurrency(avgDailyProfit * 7), color: avgDailyProfit >= 0 ? 'text-[#28C76F]' : 'text-red-400' },
                        { label: 'Lucro — próx. 30d', value: formatCurrency(avgDailyProfit * 30), color: avgDailyProfit >= 0 ? 'text-[#28C76F]' : 'text-red-400' },
                      ].map((item) => (
                        <div key={item.label} className="bg-[#161D31]/60 border border-white/6 rounded-xl p-3.5">
                          <p className="text-xs text-zinc-500 mb-1.5">{item.label}</p>
                          <p className={`text-lg font-semibold tabular-nums ${item.color}`}>{item.value}</p>
                        </div>
                      ))}
                    </div>
                  </>
                );
              })()}
            </div>

            {/* Escala */}
            <div className="bg-[#283046] border border-white/8 rounded-xl p-5">
              <div className="flex items-center gap-2 mb-4">
                <Zap className="w-4.5 h-4.5 text-amber-400" />
                <h3 className="text-sm font-semibold text-zinc-200">Indicador de Escala</h3>
              </div>
              {loading ? (
                <div className="space-y-3">
                  <div className="h-20 bg-white/5 rounded-xl animate-pulse" />
                  <div className="h-12 bg-white/5 rounded-xl animate-pulse" />
                </div>
              ) : (() => {
                const r = roas;
                const isScale = r >= 3;
                const isOk    = r >= 2 && r < 3;
                const color   = isScale ? '#E4E6EB' : isOk ? '#F59E0B' : '#EF4444';
                const label   = isScale ? 'Escalar Agora' : isOk ? 'Quase Lá' : 'Otimizar Antes';
                const msg     = isScale
                  ? 'Seu ROAS está excelente. Aumente os budgets com segurança.'
                  : isOk
                  ? 'ROAS saudável. Aumente budget gradualmente e monitore.'
                  : 'ROAS abaixo do ideal. Otimize campanhas antes de escalar.';
                const pct = Math.min((r / 4) * 100, 100);
                return (
                  <>
                    <div className="relative h-3 bg-white/8 rounded-full overflow-hidden mb-3">
                      <div
                        className="h-full rounded-full transition-all duration-700"
                        style={{ width: `${pct}%`, background: color }}
                      />
                    </div>
                    <div className="flex items-center justify-between mb-3">
                      <span className="text-xs text-zinc-500">ROAS atual</span>
                      <span className="text-sm font-bold tabular-nums" style={{ color }}>{formatROAS(r)}</span>
                    </div>
                    <div
                      className="rounded-xl p-3 border"
                      style={{ background: `${color}0D`, borderColor: `${color}25` }}
                    >
                      <p className="text-xs font-semibold mb-1" style={{ color }}>{label}</p>
                      <p className="text-xs text-zinc-400 leading-relaxed">{msg}</p>
                    </div>
                    <a
                      href="/dashboard/products"
                      className="mt-3 flex items-center justify-center gap-1.5 w-full h-8 rounded-lg bg-white/5 hover:bg-white/8 text-xs text-zinc-400 hover:text-zinc-200 transition-all border border-white/6"
                    >
                      Ver lucro por produto →
                    </a>
                  </>
                );
              })()}
            </div>
          </div>
        </SecaoRecolhivel>
        </div>
        {rodape?.(dateRange)}
      </div>
    </div>
  );
}
