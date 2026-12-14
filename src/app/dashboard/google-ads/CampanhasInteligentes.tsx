'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, ChevronDown, ChevronRight, ShieldAlert, Settings, Zap, RefreshCw, Wallet, FolderOpen, LayoutGrid, FileImage, Upload } from 'lucide-react';
import { EscalarCampanhas, type ModoEscala } from '@/components/dashboard/EscalarCampanhas';
import { useProduct } from '@/contexts/ProductContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';
import { alternarFixadas, fixadasPrimeiro, gravarNivelNaUrl, lerNivel, levelDaUrl, nivelParaUrl } from '@/lib/nivel-url';
import { AbasNivel, barraCamp, btnBarra, caixaCamp, campoCamp, cartaoCamp, corNegativo, corPositivo, DireitaBarra, filtrosCamp, fixaNome, fixaSel, fixaStatus, grupoBarra, icBarra, Interruptor, nomeCamp, rotuloFiltroCamp, SeloVendas, subCamp, tabelaCamp, tdCamp, tdNum, thCamp, ThCamp, totCamp, trCamp } from '@/components/dashboard/PecasUtmify';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, brl as brlCent, post, inp } from '@/lib/ui';
import { DetalheCampanhas } from './DetalheCampanhas';
import { INTERVALOS, useAutoAtualizar } from '@/lib/useAutoAtualizar';
import { NomeDaConta } from '@/components/dashboard/NomeDaConta';

// ABA CAMPANHAS — feita para decidir em 10 segundos: escalo, mantenho ou corto?
// Vendas, CPA e ROAS são os REAIS da plataforma de pagamento (não os do Google).
//
// As colunas vêm em três conjuntos, porque gestor de tráfego precisa de dois
// olhares diferentes e os dois juntos não cabem na tela:
//   Resultado — o que o dinheiro fez (gasto, venda, CPA, ROAS, lucro)
//   Mídia     — por que fez (impressão, clique, CTR, CPM, CPC)
// Gasto e vendas ficam nos dois: são a âncora para ler qualquer um dos lados.

type Veredito = 'escalar' | 'manter' | 'cortar' | 'atencao' | 'conferir' | 'sem_dados' | 'conta_caiu' | 'pausada';
type Campanha = {
  id: string; google_campaign_id: string; account_name: string; /** Principal da conta, quando ela é subconta. */ account_parent?: string | null; account_suspended: boolean; account_disconnected?: boolean;
  account_risk: { score: number; level: string; reasons: string[] } | null;
  name: string; status: string; campaign_type: string; bidding: string | null; primary_status: string | null;
  limited_by_budget: boolean; budget_shared: boolean; daily_budget: number; cpa_target: number | null; cpa_target_own: number | null;
  product_id: string | null; product_source: string | null;
  spend: number; revenue: number; sales: number; profit: number; roas: number; conversions: number; cpa: number;
  clicks: number; impressions: number; ctr: number; cpc: number; cpm: number; taxaClique: number;
  visitas: number; checkouts: number; fugaPagina: number; custoCheckout: number; cliquesPorVenda: number; checkoutsPorVenda: number; roi: number; margem: number;
  views: number; viewRate: number; cpv: number; usoOrcamento: number | null; cpaGoogle: number | null;
  prev: { spend: number; sales: number; revenue: number; cpa: number | null };
  prevMidia: { ctr: number; cpm: number; cpc: number; viewRate: number; cpv: number };
  spark: { date: string; spend: number; sales: number }[];
  veredito: Veredito; porque: string;
};

const VER: Record<Veredito, { t: string; c: string; ordem: number; dot: string }> = {
  escalar: { t: 'escalar', c: 'bg-[#E4E6EB]/15 text-[#E4E6EB]', ordem: 0, dot: 'bg-[#005AE3]' },
  cortar: { t: 'cortar', c: 'bg-red-500/15 text-red-400', ordem: 1, dot: 'bg-red-400' },
  atencao: { t: 'atenção', c: 'bg-amber-500/15 text-amber-300', ordem: 2, dot: 'bg-amber-300' },
  conferir: { t: 'venda não chega', c: 'bg-violet-500/15 text-violet-300', ordem: 2, dot: 'bg-violet-300' },
  manter: { t: 'manter', c: 'bg-sky-500/15 text-sky-300', ordem: 3, dot: 'bg-sky-300' },
  sem_dados: { t: 'sem dados', c: 'bg-white/5 text-zinc-500', ordem: 4, dot: 'bg-zinc-500' },
  conta_caiu: { t: 'conta caiu', c: 'bg-red-500/10 text-red-400/80', ordem: 5, dot: 'bg-red-400/70' },
  pausada: { t: 'pausada', c: 'bg-white/5 text-zinc-500', ordem: 6, dot: 'bg-zinc-500' },
};
// Tipo de campanha (canal) — a UTMify mostra essa coluna logo após o nome; a
// gente já tinha o dado (campaign_type), só faltava exibir.
const TIPO_CANAL: Record<string, string> = {
  SEARCH: 'Pesquisa', DISPLAY: 'Display', SHOPPING: 'Shopping', VIDEO: 'Vídeo',
  PERFORMANCE_MAX: 'Performance Max', DEMAND_GEN: 'Demand Gen', DISCOVERY: 'Descoberta',
  LOCAL: 'Local', SMART: 'Inteligente', HOTEL: 'Hotel', TRAVEL: 'Viagem',
  MULTI_CHANNEL: 'Multicanal', LOCAL_SERVICES: 'Serviços locais',
  UNKNOWN: 'Desconhecido', UNSPECIFIED: 'Não especificado',
};
const LANCE: Record<string, string> = {
  MAXIMIZE_CONVERSIONS: 'Máx. conversões', TARGET_CPA: 'CPA desejado', TARGET_ROAS: 'ROAS desejado',
  MAXIMIZE_CONVERSION_VALUE: 'Máx. valor', TARGET_SPEND: 'Máx. cliques', MANUAL_CPC: 'CPC manual',
};
// Status de veiculação (o que o Google diz sobre a campanha estar rodando): pílula colorida, como numa grade de gerenciador.
const VEIC: Record<string, { t: string; c: string; dica: string }> = {
  ELIGIBLE: { t: 'Veiculando', c: 'bg-emerald-500/15 text-emerald-300', dica: 'A campanha está elegível e rodando.' },
  LEARNING: { t: 'Aprendendo', c: 'bg-sky-500/15 text-sky-300', dica: 'Em fase de aprendizado do Google: evite mexer no lance e no orçamento.' },
  LIMITED: { t: 'Limitado', c: 'bg-red-500/15 text-red-300', dica: 'Limitada pelo orçamento: o Google queria gastar mais.' },
  NOT_ELIGIBLE: { t: 'Não elegível', c: 'bg-white/5 text-zinc-400', dica: 'O Google não está servindo esta campanha agora.' },
  PAUSED: { t: 'Pausada', c: 'bg-white/5 text-zinc-400', dica: 'Pausada.' },
  PENDING: { t: 'Pendente', c: 'bg-amber-500/15 text-amber-300', dica: 'Aguardando início ou aprovação.' },
  ENDED: { t: 'Encerrada', c: 'bg-white/5 text-zinc-400', dica: 'A data final já passou.' },
  MISCONFIGURED: { t: 'Config. incompleta', c: 'bg-amber-500/15 text-amber-300', dica: 'Falta algo na configuração (pagamento, anúncio, segmentação).' },
  REMOVED: { t: 'Removida', c: 'bg-white/5 text-zinc-500', dica: 'Campanha removida.' },
};
const veic = (c: { account_suspended: boolean; account_disconnected?: boolean; status: string; primary_status: string | null; limited_by_budget: boolean }) => {
  if (c.account_disconnected) return { t: 'Conta desconectada', c: 'bg-white/10 text-zinc-300', dica: 'A conta perdeu o login ou foi desativada no painel. Só o histórico aparece; para agir nela, reconecte em Geral → Integrações.' };
  if (c.account_suspended) return { t: 'Conta suspensa', c: 'bg-red-500/15 text-red-300', dica: 'A conta do Google está suspensa.' };
  if (c.status !== 'ENABLED') return VEIC.PAUSED;
  const base = VEIC[c.primary_status || ''];
  if (c.limited_by_budget && (!base || base === VEIC.ELIGIBLE)) return VEIC.LIMITED;
  return base || { t: c.primary_status || '—', c: 'bg-white/5 text-zinc-400', dica: '' };
};
type Visao = 'utmify' | 'resultado' | 'funil' | 'midia' | 'tudo';
// Padrão da tela (07/11/2026, dono: "igual utmify"): as colunas da UTMify, nesta ordem e com estes nomes.
// Conferido na tela /google da UTMify em 09/11/2026: ... CPA DESEJADO, CPA, MARGEM, CPC ... (sem Initiate checkout, que fica na visão Funil).
const ORDEM_UTMIFY = ['tipo', 'budget', 'spend', 'revenue', 'roi', 'sales', 'roas', 'profit', 'meta', 'cpa', 'margem', 'cpc', 'ctr', 'cpm', 'impressions', 'clicks'];
const NOME_UTMIFY: Record<string, string> = { budget: 'Orçamento', spend: 'Gastos', sales: 'Vendas', profit: 'Lucro', meta: 'CPA desejado', cpa: 'CPA', checkouts: 'Initiate checkout' };
type NivelG = 'contas' | 'campanhas' | 'grupos' | 'anuncios';
const NIVEL_URL = { advertiser: 'contas', campaign: 'campanhas', adgroup: 'grupos', ad: 'anuncios' } as const;
const POR_PAGINA = 100;
const rotuloFiltro = rotuloFiltroCamp;
const btnIcone = btnBarra;
type Agrupar = 'produto' | 'conta' | 'nada';
type Soma = {
  spend: number; revenue: number; sales: number; profit: number; clicks: number; impressions: number; views: number;
  cpv: number | null; viewRate: number | null;
  cpa: number | null; roas: number | null; ctr: number | null; cpm: number | null; cpc: number | null; taxaClique: number | null;
  visitas: number; checkouts: number; fuga: number | null; custoCheckout: number | null; cliquesPorVenda: number | null; checkoutsPorVenda: number | null; roi: number | null; margem: number | null;
};

const num = (v: number) => v.toLocaleString('pt-BR');
const pct = (v: number | null, casas = 2) => (v == null ? '—' : `${v.toFixed(casas).replace('.', ',')}%`);
const vezes = (v: number | null) => (v == null ? '—' : `${v.toFixed(2).replace('.', ',')}x`);

/** Barrinhas dos últimos 7 dias: altura = gasto do dia; verde = dia com venda. */
function Spark({ dados }: { dados: Campanha['spark'] }) {
  const max = Math.max(...dados.map((d) => d.spend), 1);
  const semGasto = max <= 1 && dados.every((d) => d.spend === 0);
  if (semGasto) return <span className="text-zinc-700 text-[11px]">sem gasto</span>;
  return (
    <div className="flex items-end gap-[3px] h-7 bg-white/[0.03] rounded px-1" title={dados.map((d) => `${d.date.slice(8)}/${d.date.slice(5, 7)}: ${brl(d.spend)} · ${d.sales} venda(s)`).join('\n')}>
      {dados.map((d) => (
        <div key={d.date} className={`w-[6px] rounded-[1px] ${d.sales > 0 ? 'bg-[#005AE3]' : d.spend > 0 ? 'bg-zinc-500' : 'bg-white/10'}`} style={{ height: `${Math.max(12, (d.spend / max) * 100)}%` }} />
      ))}
    </div>
  );
}

function Delta({ atual, anterior, bomSeSobe }: { atual: number; anterior: number | null; bomSeSobe: boolean }) {
  if (anterior == null || anterior === 0 || !atual) return null;
  const d = ((atual - anterior) / anterior) * 100;
  if (Math.abs(d) < 5) return null;
  const bom = (d > 0) === bomSeSobe;
  return <span className={`block text-[10px] ${bom ? 'text-[#28C76F]' : 'text-red-400'}`}>{d > 0 ? '+' : ''}{d.toFixed(0)}%</span>;
}

export function CampanhasInteligentes({ dateRange, aviso }: { dateRange: string; aviso: (tipo: 'ok' | 'erro', titulo: string, detalhe?: string) => void }) {
  const { pq, products } = useProduct();
  const [lista, setLista] = useState<Campanha[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState<'ativas' | 'todas' | 'pausadas'>('todas') // padrão UTMify: Qualquer;
  const [filtroVer, setFiltroVer] = useState<Veredito | 'todos'>('todos');
  const [ordem, setOrdem] = useState<{ col: string; desc: boolean }>({ col: 'status', desc: false }); // padrão UTMify: ativas primeiro, depois quem gastou mais
  const [agrupar, setAgrupar] = useState<Agrupar>('nada');
  const [visao, setVisao] = useState<Visao>('utmify');
  const [pagina, setPagina] = useState(0);
  const [produtoSel, setProdutoSel] = useState('');
  const [soComGasto, setSoComGasto] = useState(false); // UTMify mostra todas, inclusive pausadas sem gasto
  const [nivel, setNivel] = useState<NivelG>('campanhas');
  const [massaAberta, setMassaAberta] = useState(false);
  const [fixadas, setFixadas] = useState<string[]>([]); // "Fixar" (UTMify): campanhas presas no topo, guardadas no navegador
  const [soSelecionadas, setSoSelecionadas] = useState(false); // "Filtrar selecionadas"
  const [criacao, setCriacao] = useState<Record<string, string>>({}); // data de criação de cada campanha ("conta:campanha" → aaaa-mm-dd)
  const [contaSel, setContaSel] = useState('');
  const [cobertura, setCobertura] = useState<{ vendasTotais: number; vendasComCampanha: number } | null>(null);
  const [fechados, setFechados] = useState<string[]>([]);
  const [sel, setSel] = useState<string[]>([]);
  const [editCpa, setEditCpa] = useState<{ id: string; v: string } | null>(null);
  const [editOrc, setEditOrc] = useState<{ id: string; v: string } | null>(null);
  const [menuProduto, setMenuProduto] = useState<string | null>(null);
  const [escalar, setEscalar] = useState<{ lista: Campanha[]; modo: ModoEscala } | null>(null);   // campanhas abertas na janela Escalar (3 jeitos)
  // Engrenagem de colunas (padrão UTMify): esconde colunas por cima do preset. Tudo visível por padrão.
  const [ocultas, setOcultas] = useState<string[]>([]);
  const [engrenagem, setEngrenagem] = useState(false);
  const [atualizadoEm, setAtualizadoEm] = useState<number | null>(null);
  const [carregando, setCarregando] = useState(false);

  // A tela busca uma vez sem filtro e outra com o produto salvo; se a resposta velha chegar por último
  // ela sobrescreve a certa. Só vale a resposta do último pedido.
  const pedido = useRef(0);
  const marcarRef = useRef<() => void>(() => {});
  // `silencioso` = atualização automática: troca a lista sem "Atualizando…" e sem derrubar a tela se falhar.
  // Ela usa a rota irmã /copia-local: mesma conta e mesma resposta, mas só lê o banco. A rota de sempre (abrir a tela,
  // botão Atualizar) dispara em segundo plano a reconferência de gasto no Google, e isso não pode rodar o dia inteiro.
  const buscar = useCallback((silencioso: boolean) => {
    if (!silencioso) setErr(null);
    const meu = silencioso ? pedido.current : ++pedido.current;
    if (!silencioso) setCarregando(true);
    const rota = silencioso ? '/api/dashboard/campaigns/copia-local' : '/api/dashboard/campaigns';
    return fetchAuthJson<{ campaigns: Campanha[]; cobertura?: { vendasTotais: number; vendasComCampanha: number } }>(`${rota}?range=${dateRange}${pq}`)
      .then((d) => { if (meu === pedido.current) { setLista(d.campaigns || []); setCobertura(d.cobertura || null); setAtualizadoEm(Date.now()); if (!silencioso) marcarRef.current(); } })
      .catch((e) => { if (silencioso) throw e; if (meu === pedido.current) setErr(String(e?.message || e)); })
      .finally(() => { if (!silencioso && meu === pedido.current) setCarregando(false); });
  }, [dateRange, pq]);
  const load = useCallback(() => { void buscar(false); }, [buscar]);
  const recarregar = useCallback(() => buscar(true), [buscar]);
  useEffect(() => {
    try {
      const a = localStorage.getItem('upfiy_camp_agrupar2') as Agrupar | null; if (a) setAgrupar(a);
      const v = localStorage.getItem('upfiy_camp_visao2') as Visao | null; if (v) setVisao(v);
      const o = localStorage.getItem('upfiy_camp_ocultas'); if (o) setOcultas(JSON.parse(o));
      const f = localStorage.getItem('upfiy_google_fixadas'); if (f) setFixadas(JSON.parse(f));
    } catch { /* ignora */ }
    const n = lerNivel(NIVEL_URL, levelDaUrl(), 'campanhas');
    if (n !== 'campanhas') { setNivel(n); if (n === 'contas') setAgrupar('conta'); }
  }, []);
  // Aba de nível guardada na URL (?level=), como a UTMify: recarregar ou mandar o link abre na mesma aba.
  const trocarNivel = (k: NivelG) => {
    setNivel(k); setPagina(0); setSel([]); setAgrupar(k === 'contas' ? 'conta' : 'nada');
    gravarNivelNaUrl(nivelParaUrl(NIVEL_URL, k));
  };
  useEffect(() => { load(); }, [load]);
  useEffect(() => { fetchAuthJson<{ criacao: Record<string, string> }>('/api/dashboard/campaigns/detalhe?nivel=criacao').then((d) => setCriacao(d.criacao || {})).catch(() => { /* sem data: a coluna fica em branco */ }); }, []);
  const lembrar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* ignora */ } };

  const rotuloProduto = useCallback((id: string | null) => (id ? products.find((p) => p.id === id)?.name || id : 'Sem produto'), [products]);

  // ── ações (as mesmas rotas de sempre: mexem no Google Ads de verdade)
  const mudarStatus = async (ids: string[], next: 'ENABLED' | 'PAUSED') => {
    if (!ids.length) return;
    if (ids.length > 1 && !window.confirm(`${next === 'PAUSED' ? 'Pausar' : 'Ativar'} ${ids.length} campanhas no Google Ads?`)) return;
    const antes = new Map((lista || []).filter((c) => ids.includes(c.id)).map((c) => [c.id, c.status]));
    setLista((p) => (p || []).map((c) => (ids.includes(c.id) ? { ...c, status: next } : c)));
    try {
      const res = await fetchAuth('/api/google-ads/campaigns/bulk-status', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, status: next }) });
      const d = await res.json().catch(() => ({}));
      const falhas: { id: string; error: string }[] = d.failed ?? (res.ok ? [] : ids.map((id) => ({ id, error: d.error ?? 'Erro' })));
      if (falhas.length) {
        const ruins = new Set(falhas.map((f) => f.id));
        setLista((p) => (p || []).map((c) => (ruins.has(c.id) ? { ...c, status: antes.get(c.id) || c.status } : c)));
        aviso('erro', 'O Google Ads recusou a mudança', falhas[0].error);
      } else { aviso('ok', next === 'PAUSED' ? 'Pausada no Google Ads' : 'Ativada no Google Ads'); setSel([]); }
    } catch {
      setLista((p) => (p || []).map((c) => (antes.has(c.id) ? { ...c, status: antes.get(c.id)! } : c)));
      aviso('erro', 'Erro de conexão', 'Nada foi alterado no Google Ads.');
    }
  };
  const salvarCpa = async () => {
    if (!editCpa) return;
    const v = Number(editCpa.v.replace(',', '.')) || 0;
    const res = await post('/api/dashboard/campaigns', { id: editCpa.id, cpa_target: v });
    setEditCpa(null);
    if (res.ok) { aviso('ok', v > 0 ? 'Meta de CPA salva' : 'Meta de CPA removida'); load(); } else aviso('erro', 'Não consegui salvar a meta');
  };
  const salvarOrcamento = async () => {
    if (!editOrc) return;
    const c = (lista || []).find((y) => y.id === editOrc.id);
    const v = Number(editOrc.v.replace(',', '.'));
    if (!c || !(v > 0)) { setEditOrc(null); return; }
    if (!window.confirm(`Mudar o orçamento diário de "${c.name}" de ${brl(c.daily_budget)} para ${brl(v)} no Google Ads?`)) return;
    const res = await fetchAuth(`/api/google-ads/campaigns/${encodeURIComponent(c.id)}/budget`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ daily_budget: v, currency: 'BRL' }) });
    const d = await res.json().catch(() => ({}));
    setEditOrc(null);
    if (res.ok) { setLista((p) => (p || []).map((y) => (y.id === c.id ? { ...y, daily_budget: v } : y))); aviso('ok', 'Orçamento alterado no Google Ads'); }
    else aviso('erro', res.status === 405 || res.status >= 500 ? 'Não consegui mudar o orçamento' : 'O Google Ads recusou o orçamento', d.error || `Erro ${res.status} do servidor`);
  };
  const ligarProduto = async (id: string, produto: string | null) => {
    setMenuProduto(null);
    const res = await post('/api/products/assign-campaigns', { product_id: produto, campaign_ids: [id] });
    if (res.ok) { aviso('ok', produto ? 'Campanha ligada ao produto' : 'Campanha desligada do produto'); load(); } else aviso('erro', 'Não consegui ligar a campanha');
  };

  // "Alterar CPA" das ações em massa: grava a meta de CPA do TrueTrack (não mexe no Google) em cada campanha marcada.
  const cpaEmMassa = async () => {
    setMassaAberta(false);
    const txt = window.prompt(`Meta de CPA (R$) para ${sel.length} campanha(s). Deixe 0 para remover:`);
    if (txt == null) return;
    const v = Number(txt.replace(',', '.'));
    if (!(v >= 0)) { aviso('erro', 'Valor inválido'); return; }
    const res = await Promise.all(sel.map((id) => post('/api/dashboard/campaigns', { id, cpa_target: v }).then((r) => r.ok).catch(() => false)));
    const falhas = res.filter((ok) => !ok).length;
    if (falhas) aviso('erro', `${falhas} de ${sel.length} metas não foram salvas`); else aviso('ok', v > 0 ? 'Meta de CPA salva' : 'Meta de CPA removida');
    load();
  };
  const fixar = () => {
    setMassaAberta(false);
    const n = alternarFixadas(fixadas, sel);
    setFixadas(n); lembrar('upfiy_google_fixadas', JSON.stringify(n));
  };

  // ── colunas: uma definição só alimenta cabeçalho, linhas, subtotal e total
  type Col = {
    id: string; rotulo: string; em: Visao[]; ordenavel?: boolean; dica?: string; esquerda?: boolean;
    valor?: (c: Campanha) => number;
    celula: (c: Campanha) => React.ReactNode;
    total?: (s: Soma) => React.ReactNode;
  };
  const cpaCor = (c: Campanha) => (c.sales === 0 ? 'text-zinc-600' : c.cpa_target && c.cpa > c.cpa_target * 1.15 ? 'text-red-400' : c.cpa_target && c.cpa <= c.cpa_target ? 'text-[#28C76F]' : 'text-zinc-200');

  // As colunas que vêm do RASTREAMENTO NO NAVEGADOR (visita, checkout iniciado) dependem do script gravar esses eventos. Quando o script parou
  // (poucas visitas pra muitos cliques pagos), mostrar "100% de fuga" seria mentira: a coluna vira "—" e um aviso explica.
  const totCliques = (lista || []).reduce((x, c) => x + c.clicks, 0);
  const totVisitas = (lista || []).reduce((x, c) => x + c.visitas, 0);
  const funilOk = totCliques < 50 || totVisitas >= totCliques * 0.2;
  const DO_NAVEGADOR = new Set(['visitas', 'fuga', 'checkouts', 'custoCheckout', 'checkoutsVenda']);
  const semDado = <span className="text-zinc-600" title="O rastreamento de página não gravou visitas neste período">—</span>;
  const COLS_BASE: Col[] = [
    { id: 'veredito', rotulo: 'Veredito', em: ['resultado', 'funil', 'tudo'], ordenavel: true, esquerda: true, valor: (c) => VER[c.veredito].ordem,
      celula: (c) => <span className="inline-flex items-center gap-1.5"><span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[12px] font-medium whitespace-nowrap cursor-help ${VER[c.veredito].c}`} title={c.porque}><span className={`w-1.5 h-1.5 rounded-full ${VER[c.veredito].dot}`} />{VER[c.veredito].t}</span>
        {c.veredito === 'escalar' && c.status === 'ENABLED' && <button onClick={() => setEscalar({ lista: [c], modo: 'orcamento' })} title="Escalar esta campanha (subir orçamento, duplicar ou lateralizar)" className="p-1 rounded-md bg-[#E4E6EB]/15 text-[#E4E6EB] hover:bg-[#E4E6EB]/30 cursor-pointer"><Zap className="w-3.5 h-3.5" /></button>}</span> },
    { id: 'veic', rotulo: 'Veiculação', em: ['resultado', 'midia', 'tudo'], esquerda: true, dica: 'Status de veiculação segundo o Google.',
      celula: (c) => { const v = veic(c); return <span className={`inline-flex items-center px-2.5 py-1 rounded-md text-[12px] font-medium whitespace-nowrap cursor-help ${v.c}`} title={v.dica}>{v.t}</span>; } },
    { id: 'spark', rotulo: '7 dias', em: ['resultado', 'tudo'], esquerda: true, celula: (c) => <Spark dados={c.spark} /> },
    { id: 'tipo', rotulo: 'Tipo', em: ['resultado', 'midia', 'tudo'], esquerda: true,
      celula: (c) => <span className="text-zinc-400">{TIPO_CANAL[c.campaign_type] || c.campaign_type || '—'}</span> },
    { id: 'criacao', rotulo: 'Criação', em: ['resultado', 'tudo'], esquerda: true, ordenavel: true, valor: (c) => (criacao[c.id] ? Date.parse(criacao[c.id]) : 0), dica: 'Data em que a campanha foi criada no Google Ads (campaign.start_date).',
      celula: (c) => { const d = criacao[c.id]; return <span className="text-zinc-400 whitespace-nowrap">{d ? d.slice(8, 10) + '/' + d.slice(5, 7) + '/' + d.slice(0, 4) : '—'}</span>; } },
    { id: 'lance', rotulo: 'Estratégia de lance', em: ['resultado', 'tudo'], esquerda: true, dica: 'Como o Google otimiza o lance desta campanha.',
      celula: (c) => <span className="inline-flex items-center px-2.5 py-1 rounded-md text-[12px] bg-white/5 text-zinc-300 whitespace-nowrap">{(c.bidding && LANCE[c.bidding]) || c.bidding || '—'}</span> },
    { id: 'budget', rotulo: 'Orçam./dia', em: ['resultado', 'tudo'], ordenavel: true, valor: (c) => c.daily_budget, celula: (c) => (
      editOrc?.id === c.id
        ? <input autoFocus value={editOrc.v} onChange={(e) => setEditOrc({ id: c.id, v: e.target.value })} onBlur={() => setEditOrc(null)} onKeyDown={(e) => { if (e.key === 'Enter') void salvarOrcamento(); if (e.key === 'Escape') setEditOrc(null); }} inputMode="decimal" className={`${inp} w-20 !py-1 !px-1.5 text-right text-xs`} />
        : <button onClick={() => setEditOrc({ id: c.id, v: String(c.daily_budget || '') })} disabled={c.account_suspended || c.budget_shared}
            title={c.budget_shared ? 'Orçamento compartilhado: altere no Google Ads' : 'Clique, digite o novo valor e aperte Enter'} className="text-[#d0d2d6] hover:text-white cursor-pointer disabled:cursor-not-allowed disabled:opacity-40">{visao === 'utmify' ? brlCent(c.daily_budget) : brl(c.daily_budget)}</button>) },
    { id: 'impressions', rotulo: 'Impressões', em: ['midia', 'tudo'], ordenavel: true, valor: (c) => c.impressions,
      celula: (c) => <span className="text-zinc-300">{num(c.impressions)}</span>, total: (s) => num(s.impressions) },
    { id: 'clicks', rotulo: 'Cliques', em: ['funil', 'midia', 'tudo'], ordenavel: true, valor: (c) => c.clicks,
      celula: (c) => <span className="text-zinc-300">{num(c.clicks)}</span>, total: (s) => num(s.clicks) },
    { id: 'views', rotulo: 'Views', em: ['midia', 'tudo'], ordenavel: true, valor: (c) => c.views, dica: 'Visualizações do vídeo (campanhas de vídeo / Demand Gen).',
      celula: (c) => <span className="text-zinc-300">{num(c.views)}</span>, total: (s) => num(s.views) },
    { id: 'viewRate', rotulo: 'Taxa de view', em: ['midia', 'tudo'], ordenavel: true, valor: (c) => c.viewRate, dica: 'Views ÷ impressões: de cada 100 exibições, quantas pessoas assistiram. Mede o gancho do vídeo.',
      celula: (c) => <><span className="text-zinc-300">{c.impressions > 0 ? pct(c.viewRate) : '—'}</span><Delta atual={c.viewRate} anterior={c.prevMidia?.viewRate ?? null} bomSeSobe /></>, total: (s) => pct(s.viewRate) },
    { id: 'cpv', rotulo: 'CPV', em: ['midia', 'tudo'], ordenavel: true, valor: (c) => c.cpv, dica: 'Custo por visualização do vídeo.',
      celula: (c) => <><span className="text-zinc-300">{c.views > 0 ? brlCent(c.cpv) : '—'}</span><Delta atual={c.cpv} anterior={c.prevMidia?.cpv ?? null} bomSeSobe={false} /></>, total: (s) => (s.cpv == null ? '—' : brlCent(s.cpv)) },
    { id: 'ctr', rotulo: 'CTR', em: ['midia', 'tudo'], ordenavel: true, valor: (c) => c.ctr, dica: 'Cliques ÷ impressões. Mede o anúncio: quantos pararam para clicar.',
      celula: (c) => <><span className="text-zinc-300">{c.impressions > 0 ? pct(c.ctr) : '—'}</span><Delta atual={c.ctr} anterior={c.prevMidia?.ctr ?? null} bomSeSobe /></>, total: (s) => pct(s.ctr) },
    { id: 'cpm', rotulo: 'CPM', em: ['midia', 'tudo'], ordenavel: true, valor: (c) => c.cpm, dica: 'Custo por mil impressões. Mede o preço do leilão: se subiu, o público ficou mais disputado.',
      celula: (c) => <><span className="text-zinc-300">{c.impressions > 0 ? brlCent(c.cpm) : '—'}</span><Delta atual={c.cpm} anterior={c.prevMidia?.cpm ?? null} bomSeSobe={false} /></>, total: (s) => (s.cpm == null ? '—' : brlCent(s.cpm)) },
    { id: 'cpc', rotulo: 'CPC', em: ['midia', 'tudo'], ordenavel: true, valor: (c) => c.cpc, dica: 'Custo por clique.',
      celula: (c) => <><span className="text-zinc-300">{c.clicks > 0 ? brlCent(c.cpc) : '—'}</span><Delta atual={c.cpc} anterior={c.prevMidia?.cpc ?? null} bomSeSobe={false} /></>, total: (s) => (s.cpc == null ? '—' : brlCent(s.cpc)) },
    { id: 'spend', rotulo: 'Gasto', em: ['resultado', 'funil', 'midia', 'tudo'], ordenavel: true, valor: (c) => c.spend,
      celula: (c) => <><span className="text-zinc-200">{brl(c.spend)}</span><Delta atual={c.spend} anterior={c.prev.spend} bomSeSobe /></>, total: (s) => brl(s.spend) },
    { id: 'revenue', rotulo: 'Faturamento', em: ['resultado', 'funil', 'tudo'], ordenavel: true, valor: (c) => c.revenue,
      celula: (c) => <span className="text-zinc-100">{c.revenue > 0 ? brl(c.revenue) : '—'}</span>, total: (s) => brl(s.revenue) },
    { id: 'sales', rotulo: 'Vendas', em: ['resultado', 'funil', 'midia', 'tudo'], ordenavel: true, valor: (c) => c.sales,
      celula: (c) => <><span className="text-zinc-200">{c.sales}</span><Delta atual={c.sales} anterior={c.prev.sales} bomSeSobe /></>, total: (s) => String(s.sales) },
    { id: 'visitas', rotulo: 'Visitas na página', em: ['funil', 'tudo'], ordenavel: true, valor: (c) => c.visitas, dica: 'Vezes que a página carregou com o número desta campanha (evento de visita do rastreamento).',
      celula: (c) => <span className="text-zinc-300">{num(c.visitas)}</span>, total: (s) => num(s.visitas) },
    { id: 'fuga', rotulo: 'Fuga na página', em: ['funil', 'tudo'], ordenavel: true, valor: (c) => c.fugaPagina, dica: 'Dos cliques pagos, quantos nunca viraram visita: a pessoa clicou e saiu antes da página carregar. 100% também aparece quando o rastreamento não gravou visita.',
      celula: (c) => <span className={c.clicks > 0 && c.fugaPagina >= 60 ? 'text-red-300' : 'text-zinc-300'}>{c.clicks > 0 ? pct(c.fugaPagina, 1) : '—'}</span>, total: (s) => pct(s.fuga, 1) },
    { id: 'checkouts', rotulo: 'Initiate checkout', em: ['funil', 'tudo'], ordenavel: true, valor: (c) => c.checkouts, dica: 'Pessoas que clicaram pra ir ao checkout (evento initiate_checkout do rastreamento).',
      celula: (c) => <span className="text-zinc-300">{num(c.checkouts)}</span>, total: (s) => num(s.checkouts) },
    { id: 'custoCheckout', rotulo: 'Custo por checkout', em: ['funil', 'tudo'], ordenavel: true, valor: (c) => (c.checkouts > 0 ? c.custoCheckout : Number.POSITIVE_INFINITY), dica: 'Gasto ÷ initiate checkout.',
      celula: (c) => <span className="text-zinc-300">{c.checkouts > 0 ? brlCent(c.custoCheckout) : '—'}</span>, total: (s) => (s.custoCheckout == null ? '—' : brlCent(s.custoCheckout)) },
    { id: 'taxaClique', rotulo: 'Clique → venda', em: ['funil', 'midia', 'tudo'], ordenavel: true, valor: (c) => c.taxaClique, dica: 'De cada 100 cliques pagos, quantos viraram venda real.',
      celula: (c) => <span className="text-zinc-300">{c.clicks > 0 ? pct(c.taxaClique) : '—'}</span>, total: (s) => pct(s.taxaClique) },
    { id: 'cliquesVenda', rotulo: 'Cliques por venda', em: ['funil', 'tudo'], ordenavel: true, valor: (c) => (c.sales > 0 ? c.cliquesPorVenda : Number.POSITIVE_INFINITY), dica: 'Quantos cliques pagos foram precisos pra 1 venda real.',
      celula: (c) => <span className="text-zinc-300">{c.sales > 0 ? num(Math.round(c.cliquesPorVenda)) : '—'}</span>, total: (s) => (s.cliquesPorVenda == null ? '—' : num(Math.round(s.cliquesPorVenda))) },
    { id: 'checkoutsVenda', rotulo: 'Checkouts por venda', em: ['funil', 'tudo'], ordenavel: true, valor: (c) => (c.sales > 0 ? c.checkoutsPorVenda : Number.POSITIVE_INFINITY), dica: 'Quantos checkouts iniciados foram precisos pra 1 venda (alto = o pagamento está travando).',
      celula: (c) => <span className="text-zinc-300">{c.sales > 0 ? c.checkoutsPorVenda.toFixed(1).replace('.', ',') : '—'}</span>, total: (s) => (s.checkoutsPorVenda == null ? '—' : s.checkoutsPorVenda.toFixed(1).replace('.', ',')) },
    { id: 'cpa', rotulo: 'CPA real', em: ['resultado', 'funil', 'tudo'], ordenavel: true, valor: (c) => (c.sales > 0 ? c.cpa : Number.POSITIVE_INFINITY), dica: 'Gasto ÷ vendas reais da plataforma de pagamento.',
      celula: (c) => <><span className={cpaCor(c)}>{c.sales === 0 ? '—' : brlCent(c.cpa)}</span><Delta atual={c.sales ? c.cpa : 0} anterior={c.prev.cpa} bomSeSobe={false} /></>, total: (s) => (s.cpa == null ? '—' : brlCent(s.cpa)) },
    { id: 'meta', rotulo: 'Meta', em: ['resultado', 'tudo'], celula: (c) => (
      editCpa?.id === c.id
        ? <input autoFocus value={editCpa.v} onChange={(e) => setEditCpa({ id: c.id, v: e.target.value })} onBlur={salvarCpa} onKeyDown={(e) => { if (e.key === 'Enter') void salvarCpa(); if (e.key === 'Escape') setEditCpa(null); }} inputMode="decimal" className={`${inp} w-16 !py-1 !px-1.5 text-right text-xs`} />
        : <button onClick={() => setEditCpa({ id: c.id, v: c.cpa_target_own ? String(c.cpa_target_own) : '' })} title={c.cpa_target_own ? 'Meta desta campanha' : c.cpa_target ? 'Meta herdada do produto — clique para definir uma só desta campanha' : 'Definir meta de CPA'}
            className={`tabular-nums cursor-pointer hover:text-white ${c.cpa_target_own ? 'text-zinc-200' : 'text-zinc-500'}`}>{c.cpa_target ? brl(c.cpa_target) : 'N/A'}</button>) },
    { id: 'roas', rotulo: 'ROAS', em: ['resultado', 'funil', 'tudo'], ordenavel: true, valor: (c) => c.roas,
      celula: (c) => <span className={`font-medium ${c.spend > 0 && c.roas < 1 ? 'text-red-300' : 'text-zinc-100'}`}>{c.spend > 0 ? vezes(c.roas) : '—'}</span>, total: (s) => vezes(s.roas) },
    { id: 'profit', rotulo: 'Lucro', em: ['resultado', 'funil', 'tudo'], ordenavel: true, valor: (c) => c.profit,
      celula: (c) => <span className={`text-[14px] font-semibold ${c.profit >= 0 ? 'text-[#28C76F]' : 'text-red-400'}`}>{c.spend > 0 || c.revenue > 0 ? brl(c.profit) : '—'}</span>,
      total: (s) => <span className={s.profit >= 0 ? 'text-[#28C76F]' : 'text-red-400'}>{brl(s.profit)}</span> },
    { id: 'roi', rotulo: 'ROI', em: ['funil', 'tudo'], ordenavel: true, valor: (c) => c.roi, dica: '(Faturamento − gasto) ÷ gasto, antes de taxa e imposto.',
      celula: (c) => <span className={c.spend > 0 ? (c.roi >= 0 ? 'text-[#28C76F]' : 'text-red-300') : 'text-zinc-600'}>{c.spend > 0 ? pct(c.roi, 0) : '—'}</span>, total: (s) => (s.roi == null ? '—' : pct(s.roi, 0)) },
    { id: 'margem', rotulo: 'Margem', em: ['funil', 'tudo'], ordenavel: true, valor: (c) => (c.revenue > 0 ? c.margem : Number.NEGATIVE_INFINITY), dica: '(Faturamento − gasto) ÷ faturamento, antes de taxa e imposto.',
      celula: (c) => <span className={c.revenue > 0 ? (c.margem >= 0 ? 'text-zinc-200' : 'text-red-300') : 'text-zinc-600'}>{c.revenue > 0 ? pct(c.margem, 0) : '—'}</span>, total: (s) => (s.margem == null ? '—' : pct(s.margem, 0)) },
    { id: 'usoOrc', rotulo: 'Uso do orçam.', em: ['resultado', 'tudo'], ordenavel: true, valor: (c) => c.usoOrcamento ?? -1,
      dica: 'Média diária gasta ÷ orçamento diário. Baixo em campanha boa = dinheiro na mesa; perto de 100% = pode estar limitada.',
      celula: (c) => c.usoOrcamento == null ? <span className="text-zinc-600">—</span>
        : <span className={c.usoOrcamento >= 90 ? 'text-amber-300' : c.usoOrcamento < 30 && c.sales > 0 ? 'text-sky-300' : 'text-zinc-300'}>{c.usoOrcamento.toFixed(0)}%</span> },
    { id: 'conversions', rotulo: 'Google diz', em: ['resultado', 'tudo'], ordenavel: true, valor: (c) => c.conversions, dica: 'Conversões que o Google conta. Serve para comparar com as vendas reais.',
      celula: (c) => <span className="text-zinc-500" title={c.cpaGoogle != null ? `CPA que o Google calcula: ${brlCent(c.cpaGoogle)}` : undefined}>{Math.round(c.conversions * 10) / 10} conv.{c.cpaGoogle != null ? ` · ${brlCent(c.cpaGoogle)}` : ''}</span> },
  ];
  const COLS: Col[] = COLS_BASE.map((c) => (!funilOk && DO_NAVEGADOR.has(c.id) ? { ...c, celula: () => semDado, total: () => '—', dica: (c.dica || '') + ' — SEM DADO: o rastreamento de página não gravou visitas neste período.' } : c));
  // Visão padrão (UTMify): centavos, ROI/ROAS como número (faturamento ÷ gasto), N/A sem dado, sem setinha de variação.
  const dec = (v: number) => v.toFixed(2).replace('.', ',');
  const razao = (v: number | null) => <span className={!v ? corNegativo : v >= 1 ? corPositivo : corNegativo}>{dec(v ?? 0)}</span>;
  const dinheiro = (v: number, cor = false) => <span className={cor ? (v > 0 ? corPositivo : v < 0 ? corNegativo : '') : ''}>{brlCent(v)}</span>;
  const CEL_U: Record<string, (c: Campanha) => React.ReactNode> = {
    budget: (c) => <>{COLS.find((x) => x.id === 'budget')!.celula(c)}<span className={subCamp}>Diário</span></>,
    spend: (c) => dinheiro(c.spend), revenue: (c) => dinheiro(c.revenue), sales: (c) => String(c.sales),
    roi: (c) => razao(c.spend > 0 ? c.revenue / c.spend : 0), roas: (c) => razao(c.spend > 0 ? c.revenue / c.spend : 0),
    profit: (c) => dinheiro(c.profit, true), cpa: (c) => (c.sales > 0 ? brlCent(c.cpa) : 'N/A'),
    margem: (c) => <span className={c.revenue > 0 && c.margem > 0 ? corPositivo : c.revenue > 0 && c.margem < 0 ? corNegativo : ''}>{pct(c.revenue > 0 ? c.margem : 0)}</span>,
    checkouts: (c) => num(c.checkouts), cpc: (c) => (c.clicks > 0 ? brlCent(c.cpc) : 'N/A'), ctr: (c) => (c.impressions > 0 ? pct(c.ctr) : 'N/A'),
    cpm: (c) => (c.impressions > 0 ? brlCent(c.cpm) : 'N/A'), impressions: (c) => num(c.impressions), clicks: (c) => num(c.clicks),
  };
  const TOT_U: Record<string, (t: Soma) => React.ReactNode> = {
    spend: (t) => dinheiro(t.spend), revenue: (t) => dinheiro(t.revenue), sales: (t) => String(t.sales),
    roi: (t) => razao(t.roas), roas: (t) => razao(t.roas), profit: (t) => dinheiro(t.profit, true),
    cpa: (t) => (t.cpa == null ? 'N/A' : brlCent(t.cpa)), checkouts: (t) => num(t.checkouts),
    margem: (t) => (t.margem == null ? 'N/A' : pct(t.margem)),
    // UTMify: "3 TIPOS" (tipos diferentes na lista) e soma dos orçamentos diários.
    tipo: () => `${new Set(visiveis.map((c) => c.campaign_type)).size} tipos`,
    budget: () => { const v = visiveis.reduce((x, c) => x + (c.daily_budget || 0), 0); return v > 0 ? brlCent(v) : 'N/A'; }, cpc: (t) => (t.cpc == null ? 'N/A' : brlCent(t.cpc)),
    ctr: (t) => pct(t.ctr), cpm: (t) => (t.cpm == null ? 'N/A' : brlCent(t.cpm)), impressions: (t) => num(t.impressions), clicks: (t) => num(t.clicks),
  };
  const centro = visao === 'utmify';
  const cols = centro
    ? ORDEM_UTMIFY.map((id) => COLS.find((c) => c.id === id)).filter((c): c is Col => !!c && !ocultas.includes(c.id))
        .map((c) => ({ ...c, esquerda: c.id === 'tipo', rotulo: NOME_UTMIFY[c.id] || c.rotulo, celula: CEL_U[c.id] || c.celula, total: TOT_U[c.id] || c.total }))
    : COLS.filter((c) => c.em.includes(visao) && !ocultas.includes(c.id));
  const alternarColuna = (id: string) => { const n = ocultas.includes(id) ? ocultas.filter((x) => x !== id) : [...ocultas, id]; setOcultas(n); lembrar('upfiy_camp_ocultas', JSON.stringify(n)); };

  // Campanha criada nos últimos 3 dias (data de criação vem do Google): ainda não gastou nem vendeu, mas tem que aparecer.
  const recente = (c: { id: string }) => { const d = criacao[c.id]; return !!d && Date.now() - Date.parse(d) < 3 * 86_400_000; };

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const v = (lista || []).filter((c) => {
      if (status === 'ativas' && (c.status !== 'ENABLED' || c.account_suspended)) return false;
      if (status === 'pausadas' && c.status === 'ENABLED' && !c.account_suspended) return false;
      if (filtroVer !== 'todos' && c.veredito !== filtroVer) return false;
      if (soSelecionadas && !sel.includes(c.id)) return false;
      if (soComGasto && c.spend === 0 && c.sales === 0 && !recente(c)) return false; // campanha criada nos últimos 3 dias sempre aparece, mesmo sem gasto ainda
      if (contaSel && c.account_name !== contaSel) return false;
      if (produtoSel && (produtoSel === '__sem' ? !!c.product_id : c.product_id !== produtoSel)) return false;
      if (q && !`${c.name} ${c.account_name} ${c.product_id || ''}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const def = COLS.find((c) => c.id === ordem.col);
    return fixadasPrimeiro([...v].sort((a, b) => {
      if (ordem.col === 'status') { const ativa = (x: Campanha) => (x.status === 'ENABLED' && !x.account_suspended ? 0 : 1); return ativa(a) - ativa(b) || b.spend - a.spend; }
      if (ordem.col === 'name') { const r = a.name.toLowerCase().localeCompare(b.name.toLowerCase()); return ordem.desc ? -r : r; }
      const r = (def?.valor?.(a) ?? 0) - (def?.valor?.(b) ?? 0);
      return ordem.desc ? -r : r;
    }), fixadas, (c) => c.id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lista, busca, status, filtroVer, ordem, soComGasto, contaSel, produtoSel, criacao, fixadas, soSelecionadas, sel]);

  const escondidas = useMemo(
    () => (soComGasto ? (lista || []).filter((c) => c.spend === 0 && c.sales === 0 && !recente(c) && (status === 'todas' || (status === 'ativas' ? c.status === 'ENABLED' && !c.account_suspended : !(c.status === 'ENABLED' && !c.account_suspended)))).length : 0),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [lista, soComGasto, status, criacao]
  );

  // Busca as campanhas direto no Google (todas as contas) e atualiza a lista: serve para campanha criada fora do painel, sem esperar o monitor (~30 min).
  const [buscando, setBuscando] = useState(false);
  // Não recarrega sozinha com seleção, edição ou janela em andamento, nem nos níveis que vêm ao vivo do Google
  // (Grupos, Anúncios, Palavras-chave: esses nunca entram na atualização automática, para não gastar a cota).
  const auto = useAutoAtualizar(recarregar, {
    intervalo: INTERVALOS.pesada,
    pausado: (nivel !== 'campanhas' && nivel !== 'contas') || sel.length > 0 || !!editCpa || !!editOrc || !!menuProduto || !!escalar || engrenagem || massaAberta || buscando,
  });
  useEffect(() => { marcarRef.current = auto.marcar; }, [auto.marcar]);
  const buscarDoGoogle = async () => {
    setBuscando(true);
    try {
      const r = await fetchAuthJson<{ novas: number; nomesNovos?: string[]; comErro: number; message: string }>('/api/google-ads/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}),
      });
      aviso(r.comErro ? 'erro' : 'ok', r.message, [...(r.nomesNovos || []), r.comErro ? `${r.comErro} conta(s) não foram lidas (suspensas ou sem acesso).` : ''].filter(Boolean).join(' · ') || undefined);
      load();
    } catch (e) {
      aviso('erro', 'Não consegui buscar no Google', e instanceof Error ? e.message : String(e));
    } finally { setBuscando(false); }
  };

  const paginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  const pag = Math.min(pagina, paginas - 1);
  const daPagina = useMemo(() => visiveis.slice(pag * POR_PAGINA, (pag + 1) * POR_PAGINA), [visiveis, pag]);
  const grupos = useMemo(() => {
    if (agrupar === 'nada') return [{ chave: 'todas', titulo: '', itens: daPagina }];
    const m = new Map<string, Campanha[]>();
    for (const c of nivel === 'contas' ? visiveis : daPagina) { // aba Contas: uma linha por conta com TODAS as campanhas filtradas
      const k = agrupar === 'produto' ? rotuloProduto(c.product_id) : c.account_name;
      m.set(k, [...(m.get(k) || []), c]);
    }
    return [...m.entries()].map(([titulo, itens]) => ({ chave: titulo, titulo, itens }))
      .sort((a, b) => b.itens.reduce((s, c) => s + c.spend, 0) - a.itens.reduce((s, c) => s + c.spend, 0));
  }, [daPagina, visiveis, nivel, agrupar, rotuloProduto]);

  const soma = (itens: Campanha[]): Soma => {
    const spend = itens.reduce((s, c) => s + c.spend, 0), revenue = itens.reduce((s, c) => s + c.revenue, 0);
    const sales = itens.reduce((s, c) => s + c.sales, 0), clicks = itens.reduce((s, c) => s + c.clicks, 0);
    const impressions = itens.reduce((s, c) => s + c.impressions, 0);
    const views = itens.reduce((s, c) => s + c.views, 0);
    return {
      spend, revenue, sales, clicks, impressions, views, profit: revenue - spend,
      cpv: views > 0 ? spend / views : null, viewRate: impressions > 0 ? (views / impressions) * 100 : null,
      cpa: sales > 0 ? spend / sales : null, roas: spend > 0 ? revenue / spend : null,
      ctr: impressions > 0 ? (clicks / impressions) * 100 : null,
      cpm: impressions > 0 ? (spend / impressions) * 1000 : null,
      cpc: clicks > 0 ? spend / clicks : null,
      taxaClique: clicks > 0 ? (sales / clicks) * 100 : null,
      visitas: itens.reduce((x, c) => x + c.visitas, 0), checkouts: itens.reduce((x, c) => x + c.checkouts, 0),
      fuga: clicks > 0 ? (itens.reduce((x, c) => x + c.visitas, 0) > 0 ? Math.max(0, (1 - itens.reduce((x, c) => x + c.visitas, 0) / clicks) * 100) : 100) : null,
      custoCheckout: itens.reduce((x, c) => x + c.checkouts, 0) > 0 ? spend / itens.reduce((x, c) => x + c.checkouts, 0) : null,
      cliquesPorVenda: sales > 0 ? clicks / sales : null, checkoutsPorVenda: sales > 0 ? itens.reduce((x, c) => x + c.checkouts, 0) / sales : null,
      roi: spend > 0 ? ((revenue - spend) / spend) * 100 : null, margem: revenue > 0 ? ((revenue - spend) / revenue) * 100 : null,
    };
  };
  const total = soma(visiveis);

  const exportarCsv = () => {
    const aspas = (v: string | number) => '"' + String(v).replace(/"/g, '""') + '"';
    const cab = ['Campanha', 'Conta', 'Produto', 'Status', 'Veiculação', 'Veredito', 'Orçamento/dia', 'Gasto', 'Faturamento', 'Vendas', 'CPA real', 'ROAS', 'Lucro', 'Impressões', 'Cliques'];
    const linhas = visiveis.map((c) => [c.name, c.account_name, rotuloProduto(c.product_id), c.status === 'ENABLED' ? 'Ativa' : 'Pausada', veic(c).t, VER[c.veredito].t,
      c.daily_budget, c.spend.toFixed(2), c.revenue.toFixed(2), c.sales, c.sales > 0 ? c.cpa.toFixed(2) : '', c.roas.toFixed(2), c.profit.toFixed(2), c.impressions, c.clicks]);
    const csv = '\uFEFF' + [cab, ...linhas].map((l) => l.map(aspas).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'campanhas-' + new Date().toISOString().slice(0, 10) + '.csv';
    a.click(); URL.revokeObjectURL(a.href);
  };
  const resetar = () => { setBusca(''); setStatus('todas'); setFiltroVer('todos'); setSoComGasto(false); setOrdem({ col: 'status', desc: false }); setSel([]); };
  const ordenar = (col: string) => setOrdem((o) => ({ col, desc: o.col === col ? !o.desc : col !== 'name' }));

  if (err) return <p className="text-sm text-red-400">{err}</p>;
  if (!lista) return <p className="text-sm text-zinc-400">Carregando campanhas…</p>;

  return (
    <div className="space-y-4">
      <div>
      <AbasNivel abas={[['contas', 'Contas', Wallet], ['campanhas', 'Campanhas', FolderOpen], ['grupos', 'Grupos', LayoutGrid], ['anuncios', 'Anúncios', FileImage]] as const} ativa={nivel} onTrocar={trocarNivel} />

      {nivel === 'grupos' || nivel === 'anuncios' ? (
        <DetalheCampanhas nivel={nivel} dateRange={dateRange} pq={pq} />
      ) : (<>
      <div className={cartaoCamp}>
        <div className={barraCamp}>
          <div className="flex flex-wrap items-center gap-[35px]">
          <div className={grupoBarra}>
            <div className="relative">
              <button onClick={() => setEngrenagem((v) => !v)} title="Colunas e visão" className={`${btnIcone} rounded-l-[5px] ${ocultas.length || visao !== 'utmify' ? '!text-[#005AE3]' : ''}`}><Settings className={icBarra} /></button>
              {engrenagem && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setEngrenagem(false)} />
                  <div className="absolute left-0 top-10 z-30 w-60 max-h-96 overflow-y-auto bg-[#283046] border border-[#3b4253] rounded-md shadow-xl p-2 space-y-2">
                    <label className="block px-2 text-[11px] text-[#b4b7bd]">Visão
                      <select value={visao} onChange={(e) => { const v = e.target.value as Visao; setVisao(v); lembrar('upfiy_camp_visao2', v); }} className={`${inp} w-full mt-1 cursor-pointer`}>
                        <option value="utmify">Padrão</option><option value="resultado">Resultado</option><option value="midia">Mídia</option><option value="funil">Funil</option><option value="tudo">Tudo</option>
                      </select>
                    </label>
                    <label className="block px-2 text-[11px] text-[#b4b7bd]">Agrupar por
                      <select value={agrupar} onChange={(e) => { const a = e.target.value as Agrupar; setAgrupar(a); lembrar('upfiy_camp_agrupar2', a); }} className={`${inp} w-full mt-1 cursor-pointer`}>
                        <option value="nada">Sem grupo</option><option value="produto">Produto</option><option value="conta">Conta</option>
                      </select>
                    </label>
                    <label className="flex items-center gap-2 px-2 text-xs text-[#d0d2d6] cursor-pointer">
                      <input type="checkbox" checked={soComGasto} onChange={(e) => setSoComGasto(e.target.checked)} className="accent-[#005AE3]" /> só com gasto{soComGasto && escondidas > 0 ? ` (${escondidas} escondidas)` : ''}
                    </label>
                    <div className="border-t border-[#3b4253] pt-2 space-y-0.5">
                      <p className="text-[10px] uppercase tracking-wide text-[#676d7d] px-2 pb-1">Colunas</p>
                      {(visao === 'utmify' ? COLS.filter((c) => ORDEM_UTMIFY.includes(c.id)) : COLS.filter((c) => c.em.includes(visao))).map((c) => (
                        <label key={c.id} className="flex items-center gap-2 px-2 py-1 rounded hover:bg-white/5 cursor-pointer text-xs text-[#d0d2d6]">
                          <input type="checkbox" checked={!ocultas.includes(c.id)} onChange={() => alternarColuna(c.id)} className="accent-[#005AE3]" /> {visao === 'utmify' ? NOME_UTMIFY[c.id] || c.rotulo : c.rotulo}
                        </label>
                      ))}
                      {ocultas.length > 0 && <button onClick={() => { setOcultas([]); lembrar('upfiy_camp_ocultas', '[]'); }} className="text-[11px] text-[#b4b7bd] hover:text-white px-2 pt-1 cursor-pointer">mostrar todas</button>}
                    </div>
                    <button onClick={() => { resetar(); setProdutoSel(''); setContaSel(''); setEngrenagem(false); }} className="w-full text-left px-2 py-1 text-xs text-[#b4b7bd] hover:text-white cursor-pointer">Resetar filtros</button>
                  </div>
                </>
              )}
            </div>
            <button onClick={exportarCsv} title="Exportar CSV" aria-label="Exportar CSV" className={btnIcone}><Upload className={icBarra} /></button>
            <button onClick={buscarDoGoogle} disabled={buscando} title="Buscar do Google agora (campanha criada fora do painel)" aria-label="Buscar do Google agora" className={btnIcone}><RefreshCw className={`${icBarra} ${buscando ? 'animate-spin' : ''}`} /></button>
            {/* Ações em massa (UTMify: Ativar, Desativar, Alterar orçamento, Copiar ID) + os jeitos de escalar do TrueTrack. Desligado sem linha marcada. */}
            <div className="relative">
              <button onClick={() => setMassaAberta((v) => !v)} disabled={!sel.length || nivel === 'contas'} title={sel.length ? `Ações em massa (${sel.length} selecionada(s))` : 'Ações em massa: marque linhas na tabela'} aria-label="Ações em massa" className={`${btnIcone} rounded-l-[2px] rounded-r-[5px]`}>
                <ChevronDown className="w-[18px] h-[18px]" />
                {sel.length > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-[#005AE3] text-white text-[10px] leading-4">{sel.length}</span>}
              </button>
              {massaAberta && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setMassaAberta(false)} />
                  <div className="absolute left-0 top-10 z-30 w-56 bg-[#283046] border border-[#3b4253] rounded-md p-1 shadow-xl text-xs text-[#d0d2d6]">
                    <button onClick={() => { setMassaAberta(false); void mudarStatus(sel, 'ENABLED'); }} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer flex items-center gap-2"><Play className="w-3.5 h-3.5" /> Ativar</button>
                    <button onClick={() => { setMassaAberta(false); void mudarStatus(sel, 'PAUSED'); }} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer flex items-center gap-2"><Pause className="w-3.5 h-3.5" /> Desativar</button>
                    <button onClick={fixar} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">{sel.every((id) => fixadas.includes(id)) ? 'Desafixar' : 'Fixar'}</button>
                    {([['orcamento', 'Alterar orçamento', 'Muda o orçamento diário no Google (+20% · +50% · dobrar)'], ['duplicar', 'Duplicar aqui', 'Cria cópias PAUSADAS na mesma conta'], ['lateralizar', 'Lateralizar', 'Cria cópias PAUSADAS em outras contas'], ['agenda', 'Agendar por horário', 'Sobe o orçamento numa janela de horas e volta ao normal depois']] as const).map(([m, t, dica]) => (
                      <button key={m} title={dica} onClick={() => { setMassaAberta(false); setEscalar({ lista: (lista || []).filter((c) => sel.includes(c.id) && c.status === 'ENABLED'), modo: m }); }} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer flex items-center gap-2"><Zap className="w-3.5 h-3.5" /> {t}</button>
                    ))}
                    <button onClick={() => void cpaEmMassa()} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">Alterar CPA</button>
                    <button onClick={() => { setMassaAberta(false); const ids = (lista || []).filter((c) => sel.includes(c.id)).map((c) => c.google_campaign_id).join('\n'); void navigator.clipboard?.writeText(ids).then(() => aviso('ok', 'IDs copiados'), () => aviso('erro', 'Não consegui copiar')); }} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">Copiar ID</button>
                    <button onClick={() => { setMassaAberta(false); setSoSelecionadas((v) => !v); setPagina(0); }} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">{soSelecionadas ? 'Mostrar todas' : 'Filtrar selecionadas'}</button>
                    <button onClick={() => { setMassaAberta(false); setSel([]); setSoSelecionadas(false); }} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer text-[#b4b7bd]">Limpar seleção</button>
                  </div>
                </>
              )}
            </div>
          </div>
          <SeloVendas carregando={carregando} naoTrackeadas={cobertura && cobertura.vendasTotais > 0 ? cobertura.vendasTotais - cobertura.vendasComCampanha : null} />
          </div>
          <DireitaBarra pagina={pag} porPagina={POR_PAGINA} total={visiveis.length} onIr={setPagina}
            quando={atualizadoEm == null ? null : new Date(atualizadoEm)} carregando={carregando} onAtualizar={load} />
        </div>

        <div className={`${filtrosCamp} grid-cols-1 sm:grid-cols-2 lg:grid-cols-5`}>
          <label><span className={rotuloFiltro}>Nome da {nivel === 'contas' ? 'Conta' : 'Campanha'}</span><input value={busca} onChange={(e) => { setBusca(e.target.value); setPagina(0); }} placeholder="Filtrar por nome" className={`${inp} ${campoCamp} w-full`} /></label>
          <label><span className={rotuloFiltro}>Status da {nivel === 'contas' ? 'Conta' : 'Campanha'}</span>
            <select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPagina(0); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
              <option value="todas">Qualquer</option><option value="ativas">Ativas</option><option value="pausadas">Pausadas</option>
            </select>
          </label>
          <div><span className={rotuloFiltro}>Período de Visualização</span><SeletorPeriodo className={`${inp} ${campoCamp} w-full`} /></div>
          <label><span className={rotuloFiltro}>Conta de Anúncio</span>
            <select value={contaSel} onChange={(e) => { setContaSel(e.target.value); setPagina(0); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
              <option value="">Qualquer</option>
              {[...new Set((lista || []).map((c) => c.account_name))].sort().map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
          <label><span className={rotuloFiltro}>Produto</span>
            <select value={produtoSel} onChange={(e) => { setProdutoSel(e.target.value); setPagina(0); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
              <option value="">Qualquer</option>
              {products.filter((p) => !p.short_label).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              <option value="__sem">Sem produto</option>
            </select>
          </label>
        </div>

        {!funilOk && (visao === 'funil' || visao === 'tudo') && (
          <div className="mx-[18px] mb-[14px] rounded-md border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-xs text-amber-200/90 leading-relaxed">
            <b>Visitas, fuga e checkout estão sem dado neste período.</b> O Google contou {num(totCliques)} cliques pagos e o rastreamento de página gravou só {num(totVisitas)} visita(s).
            O script de página parou de gravar (as vendas seguem chegando pelo webhook, por isso lucro, CPA e ROAS estão certos). Confira no assistente da TAG TrueTrack, passo Verificar.
          </div>
        )}
        <div className="overflow-auto max-h-[78vh] rounded-b-md">
        <table className={tabelaCamp}>
          <thead className="sticky top-0 z-10">
            <tr>
              <th className={`${thCamp} ${fixaSel} !bg-[#343d55] z-20`}><input type="checkbox" aria-label="Marcar todas" checked={daPagina.length > 0 && daPagina.every((c) => sel.includes(c.id))} onChange={(e) => setSel(e.target.checked ? daPagina.map((c) => c.id) : [])} className={caixaCamp} /></th>
              <ThCamp rotulo="Status" className={`${fixaStatus} !bg-[#343d55] z-20`} />
              <ThCamp rotulo={nivel === 'contas' ? 'Conta' : 'Campanha'} ativo={ordem.col === 'name'} desc={ordem.desc} onClick={() => ordenar('name')} className={`${fixaNome()} !bg-[#343d55] z-20 w-full min-w-[240px]`} />
              {cols.map((c) => <ThCamp key={c.id} rotulo={c.rotulo} title={c.dica} ativo={ordem.col === c.id} desc={ordem.desc} onClick={c.ordenavel ? () => ordenar(c.id) : undefined} />)}
            </tr>
          </thead>
          <tbody>
            {grupos.map((g) => {
              const t = soma(g.itens);
              const fechado = fechados.includes(g.chave);
              return (
                <Fragment key={g.chave}>
                  {nivel === 'contas' ? (
                    // Aba Contas (UTMify): uma linha por conta, com a soma das campanhas; clicar no nome abre as campanhas dela.
                    <tr className={trCamp}>
                      <td className={`${tdCamp} ${fixaSel} z-[5]`} />
                      <td className={`${tdCamp} ${fixaStatus} z-[5]`}>
                        {(() => { const ativa = g.itens.some((c) => c.status === 'ENABLED' && !c.account_suspended); const susp = g.itens.some((c) => c.account_suspended);
                          return <span title={susp ? 'Conta suspensa' : ativa ? 'Tem campanha ativa' : 'Nenhuma campanha ativa'} className={`inline-block w-2 h-2 rounded-full ${susp ? 'bg-[#EE4542]' : ativa ? 'bg-[#2C9231]' : 'bg-[#676d7d]'}`} />; })()}
                      </td>
                      <td className={`${tdCamp} ${fixaNome()} z-[5] min-w-[240px]`}>
                        <button onClick={() => { setContaSel(g.titulo); trocarNivel('campanhas'); }} title={`Ver campanhas de ${g.titulo}`} className={`${nomeCamp} hover:underline cursor-pointer`}>{g.titulo}</button>
                        <span className={subCamp}>{g.itens.length} campanha{g.itens.length === 1 ? '' : 's'}</span>
                      </td>
                      {cols.map((c) => <td key={c.id} className={c.esquerda ? `${tdCamp} whitespace-nowrap` : tdNum}>{c.id === 'tipo' ? `${new Set(g.itens.map((x) => x.campaign_type)).size} tipos` : c.id === 'budget' ? brlCent(g.itens.reduce((x, y) => x + (y.daily_budget || 0), 0)) : c.total ? c.total(t) : 'N/A'}</td>)}
                    </tr>
                  ) : agrupar !== 'nada' && (
                    // Linha de grupo (produto/conta): faixa mais escura que separa cada bloco.
                    <tr className="cursor-pointer" onClick={() => setFechados((f) => (fechado ? f.filter((y) => y !== g.chave) : [...f, g.chave]))}>
                      <td className="py-[10px] px-7 bg-[#1e2436] border-b border-[#3b4253] sticky left-0 z-[5]" colSpan={2}>{fechado ? <ChevronRight className="w-4 h-4 text-[#b4b7bd]" /> : <ChevronDown className="w-4 h-4 text-[#b4b7bd]" />}</td>
                      <td className={`py-[10px] px-7 bg-[#1e2436] border-b border-[#3b4253] sticky left-[207px] z-[5] text-[14px] font-semibold text-[#d0d2d6]`}>{g.titulo} <span className="ml-1 text-[11.2px] font-normal opacity-70">{g.itens.length} campanha{g.itens.length === 1 ? '' : 's'}</span></td>
                      {cols.map((c) => <td key={c.id} className="py-[10px] px-7 bg-[#1e2436] border-b border-[#3b4253] text-right whitespace-nowrap font-semibold text-[#d0d2d6]">{c.total ? c.total(t) : null}</td>)}
                    </tr>
                  )}
                  {!fechado && nivel !== 'contas' && g.itens.map((c) => (
                    <tr key={c.id} className={trCamp}>
                      <td className={`${tdCamp} ${fixaSel} z-[5]`}><input type="checkbox" checked={sel.includes(c.id)} onChange={() => setSel((s) => (s.includes(c.id) ? s.filter((y) => y !== c.id) : [...s, c.id]))} className={caixaCamp} /></td>
                      <td className={`${tdCamp} ${fixaStatus} z-[5]`}>
                        <Interruptor ligado={c.status === 'ENABLED'} onClick={() => mudarStatus([c.id], c.status === 'ENABLED' ? 'PAUSED' : 'ENABLED')} disabled={c.account_suspended}
                          title={c.account_disconnected ? 'Conta desconectada: reconecte para agir nela' : c.account_suspended ? 'Conta suspensa: o Google não aceita alteração' : c.status === 'ENABLED' ? 'Pausar no Google Ads' : 'Ativar no Google Ads'} />
                      </td>
                      <td className={`${tdCamp} ${fixaNome()} z-[5] min-w-[240px]`}>
                        <div className="flex items-start gap-2">
                          {fixadas.includes(c.id) && <span className="text-[10px] px-1 rounded bg-[#005AE3]/15 text-[#4d8ff0] shrink-0 mt-0.5" title="Fixada no topo (Ações → Fixar)">fixada</span>}
                          <p className={nomeCamp} title={`${c.name} · ${c.account_name}${c.product_id ? ` · ${rotuloProduto(c.product_id)}` : ''}`}>{c.name}</p>
                        </div>
                        {/* Conta + produto embaixo do nome, no tamanho das linhas pequenas da UTMify (80%, 70% de opacidade). */}
                        <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 relative text-[11.2px] leading-[16.24px] text-[#d0d2d6]">
                          <span className="truncate max-w-[180px] opacity-70" title={c.account_name}><NomeDaConta nome={c.account_name} papel={c.account_parent ? { subconta: true, principal: false, grupoNome: c.account_parent } : null} /></span>
                          {(c.limited_by_budget || c.primary_status === 'LEARNING' || c.budget_shared) && (
                            <span className="truncate opacity-70" title={c.budget_shared ? 'Orçamento compartilhado com outra campanha' : undefined}>
                              · {[c.limited_by_budget && 'limitada pelo orçamento', c.primary_status === 'LEARNING' && 'aprendendo', c.budget_shared && 'orç. compartilhado'].filter(Boolean).join(' · ')}
                            </span>
                          )}
                          {c.account_risk && c.account_risk.score >= 30 && !c.account_suspended && (
                            <span className="px-1.5 rounded bg-[#EE4542]/15 text-[#EE4542] flex items-center gap-1 shrink-0" title={`Conta em risco ${c.account_risk.level}\n` + c.account_risk.reasons.join('\n')}><ShieldAlert className="w-3 h-3" /> risco</span>
                          )}
                          {(agrupar !== 'produto' || !c.product_id) && (
                            <button onClick={() => setMenuProduto(menuProduto === c.id ? null : c.id)} className="px-1 rounded bg-white/5 hover:bg-white/10 cursor-pointer opacity-70 hover:opacity-100">
                              {c.product_id ? rotuloProduto(c.product_id).slice(0, 26) : 'ligar a um produto'}
                            </button>
                          )}
                          {menuProduto === c.id && (
                            <div className="absolute z-20 top-5 left-9 w-64 max-h-60 overflow-y-auto bg-[#283046] border border-[#3b4253] rounded-md shadow-xl">
                              <button onClick={() => ligarProduto(c.id, null)} className="block w-full text-left px-3 py-1.5 text-[12px] text-[#b4b7bd] hover:bg-white/5 cursor-pointer">— sem produto —</button>
                              {products.filter((p) => !p.short_label).map((p) => (
                                <button key={p.id} onClick={() => ligarProduto(c.id, p.id)} className={`block w-full text-left px-3 py-1.5 text-[12px] hover:bg-white/5 cursor-pointer ${p.id === c.product_id ? 'text-[#005AE3]' : 'text-[#d0d2d6]'}`}>{p.name}</button>
                              ))}
                            </div>
                          )}
                        </div>
                      </td>
                      {cols.map((col) => (
                        <td key={col.id} className={col.esquerda ? `${tdCamp} whitespace-nowrap` : tdNum}>{col.celula(c)}</td>
                      ))}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
            {visiveis.length === 0 && <tr><td colSpan={cols.length + 3} className="py-8 text-center text-[#676d7d]">Nenhuma campanha com esses filtros.</td></tr>}
          </tbody>
          {visiveis.length > 0 && (
            <tfoot className="sticky bottom-0 z-10">
              <tr>
                <td className={`${totCamp} ${fixaSel} !bg-[#343d55] z-20`}>N/A</td>
                <td className={`${totCamp} ${fixaStatus} !bg-[#343d55] z-20`}>N/A</td>
                <td className={`${totCamp} ${fixaNome()} !bg-[#343d55] z-20`}>{nivel === 'contas' ? `${grupos.length} contas` : `${visiveis.length} campanhas`}</td>
                {cols.map((c) => <td key={c.id} className={`${totCamp} ${c.esquerda ? '' : 'text-right'}`}>{c.total ? c.total(total) : 'N/A'}</td>)}
              </tr>
            </tfoot>
          )}
        </table>
        </div>
      </div>

      {escalar && escalar.lista.length > 0 && (
        <EscalarCampanhas modoInicial={escalar.modo} campanhas={escalar.lista.map((c) => ({ id: c.id, name: c.name, daily_budget: c.daily_budget, product_id: c.product_id, account_name: c.account_name, veredito: c.veredito, roas: c.roas }))}
          onFechar={() => setEscalar(null)} onFeito={() => { load(); }} aviso={aviso} />
      )}


      <p className="mt-4 text-[11px] text-zinc-500 flex items-center gap-1.5">
        <span className="cursor-help" title={
          'Vendas, CPA, ROAS e lucro são os reais da plataforma de pagamento, ligados à campanha pela UTM — "Google diz" fica ao lado só para comparar. ' +
          'Bump e upsell entram na receita, mas não contam como venda nova. Lucro aqui é receita − gasto, antes de taxa da plataforma e imposto. ' +
          'Impressões, cliques, CTR, CPM e CPC vêm do Google. Passe o mouse no veredito para ver o motivo, e no nome da coluna para ver o que ela mede.'
        }>ⓘ números reais da venda, comparados com o que o Google diz</span>
        · o veredito é uma sugestão: nada muda no Google sem o seu clique.
      </p>
      </>)}
      </div>
    </div>
  );
}
