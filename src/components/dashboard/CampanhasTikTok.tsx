'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { CheckSquare, ChevronDown, ChevronRight, RefreshCw, Settings, Upload, Wallet, FolderOpen, LayoutGrid, FileImage } from 'lucide-react';
import { fetchAuth } from '@/lib/auth';
import { inp } from '@/lib/ui';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { useProduct } from '@/contexts/ProductContext';
import { SeletorPeriodo } from './BarraFiltros';
import { alternarFixadas, emLote, fixadasPrimeiro, gravarNivelNaUrl, lerNivel, levelDaUrl, nivelParaUrl } from '@/lib/nivel-url';
import { AbasNivel, barraCamp, btnBarra, caixaCamp, campoCamp, cartaoCamp, corNegativo, corPositivo, DireitaBarra, filtrosCamp, fixaNome, fixaSel, fixaStatus, grupoBarra, icBarra, Interruptor, nomeCamp, rotuloFiltroCamp, subCamp, tabelaCamp, tdCamp, tdNum, thCamp, ThCamp, totCamp, trCamp } from './PecasUtmify';
import { BotoesConectarTikTok } from './ContasTikTokDoProduto';

// Campanhas do TikTok no desenho da UTMify (07/11/2026; revisto 09/11/2026 com a tela /tiktok da UTMify aberta):
// abas de nível na URL (?level=advertiser|campaign|adgroup|ad), barra ⚙ ↑ ☑ ▾ como a UTMify (☑ = ativar as marcadas;
// ▾ = Desativar, Fixar, Copiar ID, Filtrar selecionadas) + ⟳ sincronizar do TrueTrack, filtros Nome · Status · Período · Conta · Produto, caixinha + interruptor por linha, TOTAIS no rodapé.
// Colunas padrão na ordem da UTMify: Veiculação, Orçamento, Vendas, CPA, Gastos, Faturamento, Impressões, Cliques, ROAS, ROI,
// CPC, CTR, CPM (IC e CPAC ficam de fora: a rota do TikTok não tem checkout iniciado). Lucro e as do TikTok ficam na engrenagem.
// Dados e ações de sempre (métricas copiadas a cada 15 min, vendas reais pela UTM, pausar/ativar nos três níveis,
// orçamento diário na campanha e no grupo).

type Nivel = 'campanha' | 'grupo' | 'anuncio';
type Derivadas = {
  ctr: number | null; cpc: number | null; cpm: number | null; cpaTikTok: number | null; custoPorResultado: number | null;
  taxaConversao: number | null; frequencia: number | null; tempoMedioVideo: number | null; taxa2s: number | null; taxa6s: number | null;
  conclusao: number | null; engajamento: number; taxaEngajamento: number | null; valorTikTok: number; roasTikTok: number | null;
};
type Linha = {
  nivel: Nivel; accountId: string; accountName: string; currency: string | null; id: string; name: string;
  status: 'ACTIVE' | 'PAUSED' | 'OTHER'; rawStatus: string; secondaryStatus: string | null;
  budget: number | null; budgetBrl: number | null; budgetMode: string | null; optimizationGoal: string | null; bidType: string | null;
  somas: Record<string, number>; derivadas: Derivadas;
  vendas: number | null; receita: number | null; cpaReal: number | null; roas: number | null; lucro: number | null;
};
type Total = Pick<Linha, 'somas' | 'derivadas' | 'vendas' | 'receita' | 'cpaReal' | 'roas' | 'lucro'>;
type Resposta = { moeda?: string; linhas: Linha[]; total: Total; erros: { conta: string; erro: string }[]; sincronizadoEm: string | null; contas: { id: string }[] };
type Trilha = { nivel: Nivel; parent: string | null; nome: string }[];
type Aba = 'contas' | 'campanha' | 'grupo' | 'anuncio';

// shortcut: moeda da tela num valor do módulo (só existe uma tabela TikTok por página); virar prop se um dia tiver duas.
let moedaTela = 'BRL';
const NA = 'N/A';
const brl = (v: number | null | undefined) => (v == null ? NA : v.toLocaleString('pt-BR', { style: 'currency', currency: moedaTela }));
const moeda = (v: number, m: string | null) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: m || 'USD' }).format(v);
const num = (v: number | null | undefined) => (v == null ? NA : Math.round(v).toLocaleString('pt-BR'));
const pct = (v: number | null | undefined, casas = 2) => (v == null ? NA : `${v.toFixed(casas).replace('.', ',')}%`);
const dec = (v: number | null | undefined, casas = 2) => (v == null ? NA : v.toFixed(casas).replace('.', ','));
const s = (l: Total, k: string) => l.somas[k] ?? 0;
const razao = (v: number | null | undefined) => <span className={v != null && v >= 1 ? corPositivo : corNegativo}>{dec(v ?? 0)}</span>;

const NIVEL_TXT: Record<Nivel, { plural: string; um: string }> = {
  campanha: { plural: 'Campanha', um: 'campanha' }, grupo: { plural: 'Grupo de anúncios', um: 'grupo de anúncios' }, anuncio: { plural: 'Anúncio', um: 'anúncio' },
};
const ABAS: [Aba, string, typeof Wallet][] = [['contas', 'Contas', Wallet], ['campanha', 'Campanhas', FolderOpen], ['grupo', 'Grupos', LayoutGrid], ['anuncio', 'Anúncios', FileImage]];
const ABA_URL = { advertiser: 'contas', campaign: 'campanha', adgroup: 'grupo', ad: 'anuncio' } as const;
const POR_PAGINA = 100;
// Medidas UTMify (09/11/2026): vêm de PecasUtmify; ficam exportadas aqui porque Meta e Google › grupos importam deste arquivo.
export const rotuloFiltro = rotuloFiltroCamp;
export const btnIcone = btnBarra;
export const cartao = 'bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)]';
export const cel = tdNum;

// Colunas na ordem da UTMify (Vendas, CPA, Gastos, Faturamento, Impressões, Cliques, ROAS, ROI, Lucro...). As do TikTok ficam na engrenagem.
type Col = { id: string; rotulo: string; dica?: string; valor: (l: Total) => number | null; mostra: (l: Total) => ReactNode; oculta?: boolean };
const COLS: Col[] = [
  { id: 'vendas', rotulo: 'Vendas', dica: 'Vendas da plataforma de pagamento ligadas pela UTM (campanha: utm_campaign; anúncio: utm_content).', valor: (l) => l.vendas, mostra: (l) => String(l.vendas ?? 0) },
  { id: 'cpaReal', rotulo: 'CPA', dica: 'Gasto ÷ vendas reais.', valor: (l) => l.cpaReal, mostra: (l) => brl(l.cpaReal) },
  { id: 'spend', rotulo: 'Gastos', valor: (l) => s(l, 'spend'), mostra: (l) => brl(s(l, 'spend')) },
  { id: 'receita', rotulo: 'Faturamento', valor: (l) => l.receita, mostra: (l) => brl(l.receita ?? 0) },
  { id: 'impressions', rotulo: 'Impressões', valor: (l) => s(l, 'impressions'), mostra: (l) => num(s(l, 'impressions')) },
  { id: 'clicks', rotulo: 'Cliques', valor: (l) => s(l, 'clicks'), mostra: (l) => num(s(l, 'clicks')) },
  { id: 'roas', rotulo: 'ROAS', dica: 'Faturamento real ÷ gasto.', valor: (l) => l.roas, mostra: (l) => razao(l.roas) },
  { id: 'roi', rotulo: 'ROI', dica: 'Faturamento real ÷ gasto (como a UTMify mostra).', valor: (l) => l.roas, mostra: (l) => razao(l.roas) },
  { id: 'cpc', rotulo: 'CPC', valor: (l) => l.derivadas.cpc, mostra: (l) => brl(l.derivadas.cpc) },
  { id: 'ctr', rotulo: 'CTR', dica: 'Cliques ÷ impressões.', valor: (l) => l.derivadas.ctr, mostra: (l) => pct(l.derivadas.ctr) },
  { id: 'cpm', rotulo: 'CPM', dica: 'Custo por mil impressões.', valor: (l) => l.derivadas.cpm, mostra: (l) => brl(l.derivadas.cpm) },
  { id: 'lucro', rotulo: 'Lucro', dica: 'Faturamento real − gasto, antes de taxa e imposto.', valor: (l) => l.lucro, mostra: (l) => <span className={(l.lucro ?? 0) > 0 ? corPositivo : (l.lucro ?? 0) < 0 ? corNegativo : ''}>{brl(l.lucro ?? 0)}</span>, oculta: true },
  { id: 'reach', rotulo: 'Alcance', dica: 'Soma do alcance de cada dia (a mesma pessoa em dias diferentes conta de novo).', valor: (l) => s(l, 'reach'), mostra: (l) => num(s(l, 'reach')), oculta: true },
  { id: 'freq', rotulo: 'Frequência', dica: 'Impressões ÷ alcance (aproximada: alcance somado por dia).', valor: (l) => l.derivadas.frequencia, mostra: (l) => dec(l.derivadas.frequencia), oculta: true },
  { id: 'conv', rotulo: 'Conversões TikTok', dica: 'O que o TikTok conta como conversão (evento de otimização).', valor: (l) => s(l, 'conversions'), mostra: (l) => dec(s(l, 'conversions'), 0), oculta: true },
  { id: 'cpaTk', rotulo: 'CPA TikTok', dica: 'Gasto ÷ conversões que o TikTok conta.', valor: (l) => l.derivadas.cpaTikTok, mostra: (l) => brl(l.derivadas.cpaTikTok), oculta: true },
  { id: 'results', rotulo: 'Resultados', valor: (l) => s(l, 'results'), mostra: (l) => dec(s(l, 'results'), 0), oculta: true },
  { id: 'cpr', rotulo: 'Custo/resultado', valor: (l) => l.derivadas.custoPorResultado, mostra: (l) => brl(l.derivadas.custoPorResultado), oculta: true },
  { id: 'compras', rotulo: 'Compras TikTok', dica: 'Pagamentos completos que o pixel do TikTok registrou.', valor: (l) => s(l, 'complete_payment'), mostra: (l) => dec(s(l, 'complete_payment'), 0), oculta: true },
  { id: 'roasTk', rotulo: 'ROAS TikTok', dica: 'Valor das compras que o TikTok atribui ÷ gasto.', valor: (l) => l.derivadas.roasTikTok, mostra: (l) => dec(l.derivadas.roasTikTok), oculta: true },
  { id: 'v2s', rotulo: 'Views 2s', valor: (l) => s(l, 'video_views_2s'), mostra: (l) => num(s(l, 'video_views_2s')), oculta: true },
  { id: 'v6s', rotulo: 'Views 6s', valor: (l) => s(l, 'video_views_6s'), mostra: (l) => num(s(l, 'video_views_6s')), oculta: true },
  { id: 'taxa2s', rotulo: 'Gancho (2s)', dica: 'Views de 2s ÷ impressões.', valor: (l) => l.derivadas.taxa2s, mostra: (l) => pct(l.derivadas.taxa2s, 1), oculta: true },
  { id: 'tempo', rotulo: 'Tempo médio', dica: 'Segundos assistidos por reprodução.', valor: (l) => l.derivadas.tempoMedioVideo, mostra: (l) => (l.derivadas.tempoMedioVideo == null ? NA : `${dec(l.derivadas.tempoMedioVideo, 1)}s`), oculta: true },
  { id: 'p100', rotulo: 'Assistiu 100%', dica: 'Reproduções até o fim ÷ reproduções.', valor: (l) => l.derivadas.conclusao, mostra: (l) => pct(l.derivadas.conclusao, 1), oculta: true },
  { id: 'eng', rotulo: 'Engajamento', dica: 'Curtidas + comentários + compartilhamentos + seguidores + visitas ao perfil.', valor: (l) => l.derivadas.engajamento, mostra: (l) => num(l.derivadas.engajamento), oculta: true },
];
const CHAVE_COLS = 'upfiy_tiktok_colunas3'; // 3: padrão novo (Lucro foi para a engrenagem, como na UTMify)
const padraoOcultas = () => COLS.filter((c) => c.oculta).map((c) => c.id);
const minutosDesde = (iso: string | null) => (iso ? Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60_000)) : null);

// Soma linhas por conta (aba Contas e total filtrado): o TikTok não tem um nível "conta" na rota de métricas.
function somarPorConta(linhas: Linha[]): Linha[] {
  const m = new Map<string, Linha>();
  for (const l of linhas) {
    const a = m.get(l.accountId);
    if (!a) { m.set(l.accountId, { ...l, id: l.accountId, name: l.accountName, budget: null, budgetBrl: null, somas: { ...l.somas }, vendas: l.vendas ?? 0, receita: l.receita ?? 0 }); continue; }
    for (const [k, v] of Object.entries(l.somas)) a.somas[k] = (a.somas[k] ?? 0) + v;
    a.vendas = (a.vendas ?? 0) + (l.vendas ?? 0); a.receita = (a.receita ?? 0) + (l.receita ?? 0);
    if (l.status === 'ACTIVE') a.status = 'ACTIVE';
  }
  return [...m.values()].map((a) => {
    const g = a.somas.spend ?? 0, imp = a.somas.impressions ?? 0, cl = a.somas.clicks ?? 0;
    return {
      ...a, cpaReal: a.vendas ? g / a.vendas : null, roas: g > 0 ? (a.receita ?? 0) / g : null, lucro: (a.receita ?? 0) - g,
      derivadas: { ...a.derivadas, ctr: imp ? (cl / imp) * 100 : null, cpc: cl ? g / cl : null, cpm: imp ? (g / imp) * 1000 : null },
    };
  });
}

export function CampanhasTikTok({ produto }: { produto?: string }) {
  const { periodo } = usePeriodo();
  const { products } = useProduct();
  const [dados, setDados] = useState<Resposta | null>(null);
  moedaTela = dados?.moeda || 'BRL';
  const [carregando, setCarregando] = useState(false);
  const [sincronizando, setSincronizando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [editando, setEditando] = useState<{ chave: string; valor: string } | null>(null);
  const [aba, setAba] = useState<Aba>('campanha');
  const [trilha, setTrilha] = useState<Trilha>([]); // campanha → grupos → anúncios (clicar no nome)
  const [ordem, setOrdem] = useState<{ id: string; desc: boolean }>({ id: 'status', desc: false });
  const [ocultas, setOcultas] = useState<string[]>(padraoOcultas);
  const [engrenagem, setEngrenagem] = useState(false);
  const [massaAberta, setMassaAberta] = useState(false);
  const [busca, setBusca] = useState('');
  const [status, setStatus] = useState<'todas' | 'ativas' | 'pausadas'>('todas');
  const [conta, setConta] = useState('');
  const [produtoSel, setProdutoSel] = useState(''); // só no DASH GERAL; no produto vale o `produto` da página
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const [soSelecionadas, setSoSelecionadas] = useState(false);
  const [fixadas, setFixadas] = useState<string[]>([]); // "Fixar" (UTMify): linhas presas no topo, guardadas no navegador
  const [pagina, setPagina] = useState(0);
  const fundo = trilha[trilha.length - 1];
  const nivel: Nivel = fundo ? fundo.nivel : aba === 'contas' ? 'campanha' : aba;
  const produtoFiltro = produto || produtoSel;

  useEffect(() => {
    setAba(lerNivel(ABA_URL, levelDaUrl(), 'campanha'));
    try { const o = localStorage.getItem(CHAVE_COLS); if (o) setOcultas(JSON.parse(o)); const f = localStorage.getItem('upfiy_tiktok_fixadas'); if (f) setFixadas(JSON.parse(f)); } catch { /* fica o padrão */ }
  }, []);
  const alternarColuna = (id: string) => {
    const n = ocultas.includes(id) ? ocultas.filter((x) => x !== id) : [...ocultas, id];
    setOcultas(n);
    try { localStorage.setItem(CHAVE_COLS, JSON.stringify(n)); } catch { /* ignora */ }
  };

  const carregar = useCallback(async () => {
    setCarregando(true);
    try {
      const q = new URLSearchParams({ range: periodo, nivel });
      if (produtoFiltro) q.set('product_id', produtoFiltro);
      if (fundo?.parent) q.set('parent', fundo.parent);
      const r = await fetchAuth(`/api/tiktok-ads/metricas?${q}`);
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Erro ${r.status}`);
      setDados(d);
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'Não consegui ler as métricas do TikTok.');
    } finally { setCarregando(false); }
  }, [periodo, produtoFiltro, nivel, fundo?.parent]);
  useEffect(() => { void carregar(); }, [carregar]);

  const sincronizar = async () => {
    setSincronizando(true); setAviso(null);
    try {
      const r = await fetchAuth('/api/tiktok-ads/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(produtoFiltro ? { product_id: produtoFiltro } : {}),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Erro ${r.status}`);
      const falhas = (d.contas || []).filter((c: { erro?: string }) => c.erro);
      if (falhas.length) setAviso(falhas.map((c: { conta: string; erro: string }) => `${c.conta}: ${c.erro}`).join(' · '));
      await carregar();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'Não consegui sincronizar com o TikTok.');
    } finally { setSincronizando(false); }
  };

  // Uma chamada à rota de ação (muda DE VERDADE no TikTok). Lança erro com a mensagem da rota.
  const chamarAcao = async (l: Linha, action: 'pause' | 'enable' | 'budget', dailyBudget?: number) => {
    const r = await fetchAuth('/api/tiktok-ads/campaigns/action', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ advertiserId: l.accountId, nivel: l.nivel, id: l.id, action, dailyBudget }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `Erro ${r.status}`);
  };
  const agir = async (l: Linha, action: 'pause' | 'enable' | 'budget', dailyBudget?: number) => {
    const chave = `${l.accountId}:${l.id}`;
    if (action === 'budget' && !(Number(dailyBudget) > 0)) { setAviso('Informe um orçamento maior que zero.'); return; }
    setOcupada(chave); setAviso(null);
    try {
      await chamarAcao(l, action, dailyBudget);
      setEditando(null);
      await carregar();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : 'Não consegui aplicar no TikTok.');
    } finally { setOcupada(null); }
  };

  const ehConta = aba === 'contas' && !fundo;
  const limparSelecao = () => { setSelecionadas([]); setSoSelecionadas(false); };
  const abrir = (l: Linha) => {
    if (ehConta) { setConta(l.accountId); trocarAba('campanha'); return; }
    if (l.nivel === 'anuncio') return;
    setTrilha([...trilha, { nivel: l.nivel === 'campanha' ? 'grupo' : 'anuncio', parent: l.id, nome: l.name }]);
    setPagina(0); limparSelecao();
  };
  function trocarAba(a: Aba) {
    setAba(a); setTrilha([]); setPagina(0); limparSelecao();
    gravarNivelNaUrl(nivelParaUrl(ABA_URL, a));
  }

  const cols = COLS.filter((c) => !ocultas.includes(c.id));
  const base = useMemo(() => (ehConta ? somarPorConta(dados?.linhas ?? []) : dados?.linhas ?? []), [dados, ehConta]);
  const contas = useMemo(() => [...new Map((dados?.linhas ?? []).map((l) => [l.accountId, l.accountName])).entries()], [dados]);
  const linhas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    const colOrdem = COLS.find((c) => c.id === ordem.id);
    return fixadasPrimeiro(base
      .filter((l) => (!t || l.name.toLowerCase().includes(t)) && (!conta || l.accountId === conta)
        && (status === 'todas' || (status === 'ativas' ? l.status === 'ACTIVE' : l.status !== 'ACTIVE'))
        && (!soSelecionadas || selecionadas.includes(`${l.accountId}:${l.id}`)))
      .sort((a, b) => {
        if (ordem.id === 'status') return (a.status === 'ACTIVE' ? 0 : 1) - (b.status === 'ACTIVE' ? 0 : 1) || s(b, 'spend') - s(a, 'spend');
        const va = colOrdem?.valor(a) ?? Number.NEGATIVE_INFINITY, vb = colOrdem?.valor(b) ?? Number.NEGATIVE_INFINITY;
        return ordem.desc ? vb - va : va - vb;
      }), fixadas, (l) => `${l.accountId}:${l.id}`);
  }, [base, busca, conta, status, ordem, soSelecionadas, selecionadas, fixadas]);
  const paginas = Math.max(1, Math.ceil(linhas.length / POR_PAGINA));
  const pag = Math.min(pagina, paginas - 1);
  const daPagina = linhas.slice(pag * POR_PAGINA, (pag + 1) * POR_PAGINA);
  // Total da rota quando nada foi filtrado; com filtro (ou na aba Contas), soma o que está na tela.
  const total: Total | null = !dados ? null : linhas.length === (dados.linhas.length) && !ehConta ? dados.total : somarPorConta(linhas.map((l) => ({ ...l, accountId: 'total' })))[0] ?? null;
  // A UTMify soma o orçamento diário das linhas no rodapé (N/A quando ninguém tem orçamento próprio).
  const totalOrcamento = ehConta ? 0 : linhas.reduce((x, l) => x + (l.budgetBrl ?? 0), 0);
  const minutos = minutosDesde(dados?.sincronizadoEm ?? null);
  const semDado = !carregando && dados && dados.linhas.length === 0;
  const titulo = ehConta ? 'Conta' : NIVEL_TXT[nivel].plural;
  const tituloFiltro = ehConta ? 'Conta' : nivel === 'campanha' ? 'Campanha' : nivel === 'grupo' ? 'Grupo' : 'Anúncio';
  const plural = ehConta ? 'contas' : nivel === 'campanha' ? 'campanhas' : nivel === 'grupo' ? 'grupos' : 'anúncios';

  const chaveDe = (l: Linha) => `${l.accountId}:${l.id}`;
  const todasMarcadas = !ehConta && linhas.length > 0 && linhas.every((l) => selecionadas.includes(chaveDe(l)));
  const marcar = (k: string) => setSelecionadas((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]));
  const emMassa = async (action: 'pause' | 'enable') => {
    setMassaAberta(false);
    const alvo = (dados?.linhas ?? []).filter((l) => selecionadas.includes(chaveDe(l)) && l.status !== 'OTHER');
    if (!alvo.length) return;
    if (alvo.length > 1 && !window.confirm(`${action === 'pause' ? 'Pausar' : 'Ativar'} ${alvo.length} ${plural} no TikTok?`)) return;
    setOcupada('lote'); setAviso(null);
    const r = await emLote(alvo, (l) => chamarAcao(l, action));
    if (r.falhas.length) setAviso(`${r.falhas.length} de ${alvo.length} não mudaram: ${r.falhas[0].erro}`);
    limparSelecao(); setOcupada(null);
    await carregar();
  };
  const fixar = () => {
    setMassaAberta(false);
    const n = alternarFixadas(fixadas, selecionadas);
    setFixadas(n);
    try { localStorage.setItem('upfiy_tiktok_fixadas', JSON.stringify(n)); } catch { /* ignora */ }
  };
  const copiarIds = () => {
    setMassaAberta(false);
    const ids = selecionadas.map((k) => k.split(':').pop()).join('\n');
    void navigator.clipboard?.writeText(ids).then(() => setAviso(null), () => setAviso('Não consegui copiar os IDs.'));
  };
  const exportar = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const veic = (l: Linha) => (l.status === 'ACTIVE' ? 'Ativo' : l.status === 'PAUSED' ? 'Pausado' : l.rawStatus);
    const cab = [titulo, 'Conta', 'Veiculação', 'Orçamento', ...cols.map((c) => c.rotulo)];
    const corpo = linhas.map((l) => [l.name, l.accountName, veic(l), l.budgetBrl ?? '', ...cols.map((c) => c.valor(l) ?? '')]);
    const csv = [cab, ...corpo].map((r) => r.map(esc).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `tiktok-${ehConta ? 'contas' : nivel}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };
  const nCols = cols.length + (ehConta ? 2 : 5);

  return (
    <div className="space-y-4">
      <div>
      <AbasNivel abas={ABAS} ativa={aba} onTrocar={trocarAba} />

      <div className={cartaoCamp}>
        <div className={barraCamp}>
          <div className={grupoBarra}>
            <div className="relative">
              <button onClick={() => setEngrenagem((v) => !v)} title="Personalizar colunas" aria-label="Personalizar colunas" className={`${btnIcone} rounded-l-[5px]`}><Settings className={icBarra} /></button>
              {engrenagem && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setEngrenagem(false)} />
                  <div className="absolute left-0 top-10 z-30 w-56 max-h-80 overflow-auto bg-[#283046] border border-[#3b4253] rounded-md p-2 shadow-xl">
                    <p className="text-[10px] uppercase tracking-wide text-[#676d7d] px-2 pb-1">Colunas</p>
                    {COLS.map((c) => (
                      <label key={c.id} className="flex items-center gap-2 px-2 py-1 text-xs text-[#d0d2d6] hover:bg-white/5 rounded cursor-pointer">
                        <input type="checkbox" checked={!ocultas.includes(c.id)} onChange={() => alternarColuna(c.id)} className="accent-[#005AE3]" /> {c.rotulo}
                      </label>
                    ))}
                    <button onClick={() => { const p = padraoOcultas(); setOcultas(p); try { localStorage.setItem(CHAVE_COLS, JSON.stringify(p)); } catch { /* ignora */ } }}
                      className="mt-1 w-full text-left px-2 py-1 text-[11px] text-[#b4b7bd] hover:text-white cursor-pointer">Voltar ao padrão</button>
                  </div>
                </>
              )}
            </div>
            <button onClick={exportar} disabled={!linhas.length} title="Exportar CSV" aria-label="Exportar CSV" className={btnIcone}><Upload className={icBarra} /></button>
            <button onClick={() => void emMassa('enable')} disabled={!selecionadas.length || ocupada === 'lote'} title="Ativar as selecionadas" aria-label="Ativar as selecionadas" className={btnIcone}><CheckSquare className={icBarra} /></button>
            <button onClick={() => void sincronizar()} disabled={sincronizando || !dados?.contas.length} title="Sincronizar com o TikTok agora (TrueTrack)" aria-label="Sincronizar" className={btnIcone}>
              <RefreshCw className={`${icBarra} ${sincronizando ? 'animate-spin' : ''}`} />
            </button>
            <div className="relative">
              <button onClick={() => setMassaAberta((v) => !v)} disabled={!selecionadas.length || ocupada === 'lote'} title={selecionadas.length ? `Ações em massa (${selecionadas.length} selecionada(s))` : 'Ações em massa: marque linhas na tabela'} aria-label="Ações em massa" className={`${btnIcone} rounded-l-[2px] rounded-r-[5px]`}>
                <ChevronDown className="w-[18px] h-[18px]" />
                {selecionadas.length > 0 && <span className="absolute -top-1.5 -right-1.5 min-w-4 h-4 px-1 rounded-full bg-[#005AE3] text-white text-[10px] leading-4">{selecionadas.length}</span>}
              </button>
              {massaAberta && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setMassaAberta(false)} />
                  <div className="absolute left-0 top-10 z-30 w-48 bg-[#283046] border border-[#3b4253] rounded-md p-1 shadow-xl text-xs text-[#d0d2d6]">
                    <button onClick={() => void emMassa('pause')} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">Desativar</button>
                    <button onClick={fixar} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">{selecionadas.every((k) => fixadas.includes(k)) ? 'Desafixar' : 'Fixar'}</button>
                    <button onClick={copiarIds} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">Copiar ID</button>
                    <button onClick={() => { setSoSelecionadas((v) => !v); setPagina(0); setMassaAberta(false); }} className="w-full text-left px-3 py-2 hover:bg-white/5 rounded cursor-pointer">{soSelecionadas ? 'Mostrar todas' : 'Filtrar selecionadas'}</button>
                  </div>
                </>
              )}
            </div>
          </div>
          {trilha.length > 0 && (
            <nav aria-label="Caminho" className="flex items-center gap-1 text-[14px] text-[#b4b7bd] min-w-0">
              <button onClick={() => setTrilha([])} className="hover:text-white cursor-pointer">Campanhas</button>
              {trilha.map((t, i) => (
                <span key={`${t.nivel}:${t.parent}`} className="inline-flex items-center gap-1 min-w-0">
                  <ChevronRight className="w-3.5 h-3.5 text-[#676d7d] shrink-0" aria-hidden />
                  <button onClick={() => setTrilha(trilha.slice(0, i + 1))} className={`truncate max-w-[220px] cursor-pointer ${i === trilha.length - 1 ? 'text-[#d0d2d6]' : 'hover:text-white'}`}>{t.nome}</button>
                </span>
              ))}
            </nav>
          )}
          <DireitaBarra pagina={pag} porPagina={POR_PAGINA} total={linhas.length} onIr={setPagina}
            quando={dados?.sincronizadoEm ? new Date(dados.sincronizadoEm) : null} carregando={carregando} onAtualizar={() => void carregar()} />
        </div>

        <div className={`${filtrosCamp} grid-cols-1 sm:grid-cols-2 ${produto ? 'lg:grid-cols-4' : 'lg:grid-cols-5'}`}>
          <label><span className={rotuloFiltro}>Nome da {tituloFiltro}</span><input value={busca} onChange={(e) => { setBusca(e.target.value); setPagina(0); }} placeholder="Filtrar por nome" className={`${inp} ${campoCamp} w-full`} /></label>
          <label><span className={rotuloFiltro}>Status da {tituloFiltro}</span>
            <select value={status} onChange={(e) => { setStatus(e.target.value as typeof status); setPagina(0); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
              <option value="todas">Qualquer</option><option value="ativas">Ativas</option><option value="pausadas">Pausadas</option>
            </select>
          </label>
          <div><span className={rotuloFiltro}>Período de Visualização</span><SeletorPeriodo className={`${inp} ${campoCamp} w-full`} /></div>
          <label><span className={rotuloFiltro}>Conta de Anúncio</span>
            <select value={conta} onChange={(e) => { setConta(e.target.value); setPagina(0); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
              <option value="">Qualquer</option>
              {contas.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}
            </select>
          </label>
          {!produto && (
            <label><span className={rotuloFiltro}>Produto</span>
              <select value={produtoSel} onChange={(e) => { setProdutoSel(e.target.value); setPagina(0); limparSelecao(); }} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
                <option value="">Qualquer</option>
                {products.map((p) => <option key={p.id} value={p.id}>{p.short_label ? `${p.short_label} – ${p.name}` : p.name}</option>)}
              </select>
            </label>
          )}
        </div>

        {(aviso || (dados?.erros ?? []).length > 0) && (
          <div className="px-[18px] pb-[14px] space-y-1">
            {aviso && <p className="text-xs text-[#EE4542]">{aviso}</p>}
            {(dados?.erros ?? []).map((e) => <p key={e.conta} className="text-xs text-[#EE4542]">{e.conta}: {e.erro}</p>)}
          </div>
        )}

      {semDado ? (
        <div className="px-5 py-8 text-center border-t border-[#3b4253]">
          <p className="text-sm text-[#b4b7bd]">
            {!dados?.contas.length
              ? (produtoFiltro ? 'Nenhuma conta TikTok ligada a este produto.' : 'Nenhuma conta TikTok conectada.')
              : minutos == null ? 'As métricas ainda não foram copiadas do TikTok. Clique em sincronizar.' : `Nenhum(a) ${NIVEL_TXT[nivel].um} com dado neste período.`}
          </p>
          {produto && !dados?.contas.length && <div className="mt-3 flex justify-center"><BotoesConectarTikTok produto={produto} /></div>}
        </div>
      ) : (
        <div className="overflow-auto max-h-[78vh] rounded-b-md">
          <table className={tabelaCamp}>
            <thead className="sticky top-0 z-10">
              <tr>
                {!ehConta && (
                  <th className={`${thCamp} ${fixaSel} !bg-[#343d55] z-20`}>
                    <input type="checkbox" checked={todasMarcadas} onChange={() => setSelecionadas(todasMarcadas ? [] : linhas.map(chaveDe))} className={caixaCamp} aria-label="Selecionar todas" />
                  </th>
                )}
                {!ehConta && <ThCamp rotulo="Status" ativo={ordem.id === 'status'} desc={ordem.desc} onClick={() => setOrdem({ id: 'status', desc: false })} className={`${fixaStatus} !bg-[#343d55] z-20`} />}
                <ThCamp rotulo={titulo} className={`${fixaNome(!ehConta)} !bg-[#343d55] z-20 min-w-[220px]`} />
                {!ehConta && <ThCamp rotulo="Veiculação" />}
                <ThCamp rotulo="Orçamento" />
                {cols.map((c) => <ThCamp key={c.id} rotulo={c.rotulo} title={c.dica} ativo={ordem.id === c.id} desc={ordem.desc} onClick={() => setOrdem({ id: c.id, desc: ordem.id === c.id ? !ordem.desc : true })} />)}
              </tr>
            </thead>
            <tbody>
              {!dados && <tr><td colSpan={nCols} className="py-8 text-center text-[#676d7d]">Carregando…</td></tr>}
              {dados && !linhas.length && <tr><td colSpan={nCols} className="py-8 text-center text-[#676d7d]">Nenhum(a) {ehConta ? 'conta' : NIVEL_TXT[nivel].um} com estes filtros.</td></tr>}
              {daPagina.map((l) => {
                const chave = chaveDe(l);
                const emEdicao = editando?.chave === chave;
                const podeOrcamento = !ehConta && l.nivel !== 'anuncio' && l.budget != null;
                const ativa = l.status === 'ACTIVE';
                const marcada = selecionadas.includes(chave);
                const fundoLinha = marcada ? '!bg-[#2d3447]' : '';
                return (
                  <tr key={chave} className={trCamp}>
                    {!ehConta && (
                      <td className={`${tdCamp} ${fixaSel} z-[5] ${fundoLinha}`}>
                        <input type="checkbox" checked={marcada} onChange={() => marcar(chave)} aria-label={`Selecionar ${l.name}`} className={caixaCamp} />
                      </td>
                    )}
                    {!ehConta && (
                      <td className={`${tdCamp} ${fixaStatus} z-[5] ${fundoLinha}`}>
                        <Interruptor ligado={ativa} onClick={() => void agir(l, ativa ? 'pause' : 'enable')} disabled={ocupada === chave || ocupada === 'lote' || l.status === 'OTHER'}
                          title={`${ativa ? 'Pausar' : 'Ativar'} ${NIVEL_TXT[l.nivel].um} ${l.name} no TikTok`} />
                      </td>
                    )}
                    <td className={`${tdCamp} ${fixaNome(!ehConta)} z-[5] min-w-[220px] max-w-[280px] ${fundoLinha}`}>
                      {fixadas.includes(chave) && <span className="text-[10px] px-1 rounded bg-[#005AE3]/15 text-[#4d8ff0]" title="Fixada no topo (Ações → Fixar)">fixada</span>}
                      {l.nivel === 'anuncio' && !ehConta
                        ? <p className={nomeCamp} title={`${l.name} · ${l.accountName}`}>{l.name}</p>
                        : <button onClick={() => abrir(l)} className={`${nomeCamp} hover:underline cursor-pointer`} title={ehConta ? `Ver campanhas de ${l.name}` : `Ver ${l.nivel === 'campanha' ? 'grupos' : 'anúncios'} de ${l.name} · ${l.accountName}`}>{l.name}</button>}
                    </td>
                    {!ehConta && <td className={`${tdCamp} whitespace-nowrap ${fundoLinha}`}>{l.status === 'ACTIVE' ? 'Ativo' : l.status === 'PAUSED' ? 'Pausado' : l.rawStatus || 'Sem status'}</td>}
                    <td className={`${cel} ${fundoLinha}`}>
                      {emEdicao ? (
                        <span className="inline-flex items-center gap-1">
                          <input autoFocus type="number" min="0.01" step="0.01" value={editando.valor} onChange={(e) => setEditando({ chave, valor: e.target.value })}
                            onKeyDown={(e) => { if (e.key === 'Enter') void agir(l, 'budget', Number(editando.valor)); if (e.key === 'Escape') setEditando(null); }}
                            aria-label={`Orçamento diário em ${l.currency || 'moeda da conta'}`} className={`${inp} w-24 !py-1 !px-2 text-xs`} />
                          <span className="text-[10px] text-[#676d7d]">{l.currency}</span>
                          <button onClick={() => void agir(l, 'budget', Number(editando.valor))} disabled={ocupada === chave} className="text-xs text-[#005AE3] hover:underline cursor-pointer">salvar</button>
                          <button onClick={() => setEditando(null)} className="text-xs text-[#676d7d] cursor-pointer" aria-label="Cancelar edição do orçamento">x</button>
                        </span>
                      ) : podeOrcamento ? (
                        <>
                          <button onClick={() => setEditando({ chave, valor: String(l.budget) })} title={`${moeda(l.budget!, l.currency)}/dia na conta, clique para mudar`}
                            className="text-[#d0d2d6] hover:text-white cursor-pointer">{brl(l.budgetBrl)}</button>
                          <span className={subCamp}>Diário</span>
                        </>
                      ) : NA}
                    </td>
                    {cols.map((c) => <td key={c.id} className={`${cel} ${fundoLinha}`}>{c.mostra(l)}</td>)}
                  </tr>
                );
              })}
            </tbody>
            {total && linhas.length > 0 && (
              <tfoot className="sticky bottom-0 z-10">
                <tr>
                  {!ehConta && <td className={`${totCamp} ${fixaSel} !bg-[#343d55] z-20`}>N/A</td>}
                  {!ehConta && <td className={`${totCamp} ${fixaStatus} !bg-[#343d55] z-20`}>N/A</td>}
                  <td className={`${totCamp} ${fixaNome(!ehConta)} !bg-[#343d55] z-20`}>{linhas.length} {plural}</td>
                  {!ehConta && <td className={totCamp}>N/A</td>}
                  <td className={`${totCamp} text-right`}>{totalOrcamento > 0 ? brl(totalOrcamento) : NA}</td>
                  {cols.map((c) => <td key={c.id} className={`${totCamp} text-right`}>{c.mostra(total)}</td>)}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      </div>
      </div>
      <p className="text-[11px] text-[#676d7d]">
        Métricas do TikTok copiadas para o painel a cada 15 min (valores em reais pela cotação do painel). Vendas reais pela UTM: use utm_campaign=__CAMPAIGN_ID__ e utm_content=__CID__ nos anúncios.
      </p>
    </div>
  );
}
