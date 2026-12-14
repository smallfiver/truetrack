'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';
import { TagUpfiyChecklist } from '@/components/dashboard/TagUpfiy';
import { SaudeDasContas } from '@/components/dashboard/SaudeDasContas';
import { VendasPorCliente } from '@/components/dashboard/VendasPorCliente';
import { SaudeDoRastreio } from '@/components/dashboard/SaudeDoRastreio';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowUpRight, ArrowDownRight, AlertTriangle, Target, ArrowUp, ArrowDown, Settings2 } from 'lucide-react';
import { ResponsiveContainer, ComposedChart, Bar, Line, XAxis, YAxis, CartesianGrid, Tooltip } from 'recharts';
import { TopBar } from '@/components/dashboard/TopBar';
import { CabecalhoResumo, useFiltrosResumo } from '@/components/dashboard/CabecalhoResumo';
import { VendasDoProduto } from '@/components/dashboard/VendasDoProduto';
import { ChecoutsConteudo } from '@/app/dashboard/checkouts/page';
import { ConfigDoProduto } from '@/components/dashboard/ConfigDoProduto';
import { IntegracoesDoProduto } from '@/components/dashboard/IntegracoesDoProduto';
import { DespesasDoProduto } from '@/components/dashboard/DespesasDoProduto';
import { FuncoesDoProduto } from '@/components/dashboard/FuncoesDoProduto';
import { TELAS_SEM_PERIODO_NO_TOPO } from '@/components/dashboard/telas';
import { CampanhasInteligentes } from '@/app/dashboard/google-ads/CampanhasInteligentes';
import { FunilUtmify } from '@/components/dashboard/FunilUtmify';
import { ResumoUtmifyBlocos, type Lugar } from '@/components/dashboard/ResumoUtmifyBlocos';
import { HeroCard, gradeUtmify, moedaU, pctU } from '@/components/dashboard/HeroCard';
import { NovoTeste } from '@/components/dashboard/NovoTeste';
import { DuplicarCampanha } from '@/components/dashboard/DuplicarCampanha';
import { CampanhasTikTok } from '@/components/dashboard/CampanhasTikTok';
import { useProduct } from '@/contexts/ProductContext';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, brl as brlCent, post, card, inp } from '@/lib/ui';
import { RelatorioProduto } from '@/components/dashboard/RelatorioProduto';
import { INTERVALOS, useAutoAtualizar } from '@/lib/useAutoAtualizar';
import { IdadeDoDado, EtiquetaGasto } from '@/components/dashboard/IdadeDoDado';

type Plataforma = 'todas' | 'google' | 'tiktok';
type Campanha = {
  id: string; plataforma?: 'google' | 'tiktok'; conta: string; nome: string; status: string; contaSuspensa: boolean; lance: string | null; orcamento: number | null;
  origem: string; gasto: number; vendas: number; receita: number; convGoogle: number; cpa: number | null; roas: number | null; lucro: number;
};
// Conta ligada ao produto (etiqueta na conta ou campanha do produto). Vem sempre, gastando ou não.
type ContaDoProduto = {
  customerId: string; nome: string; suspensa: boolean; conectada: boolean; ativa: boolean; etiqueta: boolean;
  campanhas: number; campanhasAtivas: number; gasto: number; outrosProdutos: string[]; plataforma?: 'google' | 'tiktok';
};
type Painel = {
  produto: { name: string; label: string; kind: string; cpaTarget: number | null; dominios: number; checkoutsCadastrados: number };
  periodo: { startDate: string; endDate: string; days: number; anterior: { startDate: string; endDate: string } };
  moedas: { moeda: string; n: number; bruto: number }[];
  resumo: {
    vendas: number; vendasAnt: number; receita: number; receitaAnt: number; receitaVendas: number; receitaJunto: number; ticket: number;
    gasto: number; gastoAnt: number; cpa: number | null; cpaAnt: number | null; roas: number | null; roasAnt: number | null;
    vendasCobertas: number; receitaCoberta: number; cobertura: number; lucroAnuncio: number;
    imposto: number; taxaExtra: number; custoProduto: number; despesasTotal: number; impostoPct: number; taxaExtraPct: number;
    taxaPct: number | null; taxa: number; reembolsoN: number; reembolsoV: number; reembolsoPct: number; lucro: number; margem: number; pendentes?: number;
  };
  junto: { produto: string; tipo: string; n: number; receita: number; taxa: number }[];
  pagamento: { pixGerado: number; recusado: number; abandono: number; cancelado: number };
  funil: { cliques?: number; iniciadas?: number; visitantes: number; checkouts: number; vendas: number; paginas: { hostname: string; visitantes: number; checkouts: number }[] };
  campanhas: Campanha[];
  contas: number;
  contasLista: ContaDoProduto[];
  avisos: { semCampanha: boolean; vendasSemCampanha: number; vendasFora: { conta: string; vendas: number }[]; semDominio: boolean; semTaxaMedida: boolean };
  diario: { date: string; gasto: number; receita: number; lucro: number }[];
  tiktok?: { contas: number; erros: { conta: string; erro: string }[] };
};

const SeloPlataforma = ({ p }: { p?: 'google' | 'tiktok' }) => p === 'tiktok'
  ? <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-zinc-200">TikTok</span>
  : <span className="text-[10px] px-1.5 py-0.5 rounded bg-[#4285F4]/15 text-[#8AB4F8]">Google</span>;

const TIPO: Record<string, string> = { order_bump: 'order bump', upsell: 'upsell', downsell: 'downsell' };
const ORIGEM: Record<string, string> = { manual: 'ligada à mão', dominio: 'pelo domínio do anúncio', vendas: 'pelas vendas', conta: 'pela conta' };
const pct = (v: number) => `${v.toFixed(1).replace('.', ',')}%`;

/** Variação contra o período anterior. `bomSeSobe` = verde quando aumenta (receita) ou quando cai (CPA). */
function Delta({ atual, anterior, bomSeSobe = true }: { atual: number | null; anterior: number | null; bomSeSobe?: boolean }) {
  if (atual == null || anterior == null || anterior === 0) return <span className="text-[11px] text-zinc-600">sem base anterior</span>;
  const d = ((atual - anterior) / Math.abs(anterior)) * 100;
  const subiu = d >= 0;
  const bom = subiu === bomSeSobe;
  return (
    <span className={`text-[11px] flex items-center gap-0.5 ${Math.abs(d) < 3 ? 'text-zinc-500' : bom ? 'text-[#28C76F]' : 'text-red-400'}`}>
      {subiu ? <ArrowUpRight className="w-3 h-3" /> : <ArrowDownRight className="w-3 h-3" />}
      {Math.abs(d).toFixed(0)}% vs período anterior
    </span>
  );
}

// Blocos GRANDES do Resumo do produto — mesmo recurso do Dash Geral: mover
// pra cima/baixo e ligar/desligar cada um. Fica salvo no navegador, vale pra
// todos os produtos (não é por produto — é preferência de quem está olhando).
const BLOCOS_PRODUTO: { id: string; titulo: string }[] = [
  { id: 'utmify', titulo: 'Resumo (igual UTMify)' },
  { id: 'cards', titulo: 'Cartões extras do TrueTrack' },
  { id: 'relatorio', titulo: 'Relatório do dia (picos, horários, escala)' },
  { id: 'metaCpa', titulo: 'Meta de CPA' },
  { id: 'diario', titulo: 'Dia a dia (receita, gasto, lucro)' },
  { id: 'dinheiroFunil', titulo: 'Para onde vai o dinheiro + Checkout e páginas' },
  { id: 'junto', titulo: 'Vendido junto no mesmo pedido' },
  { id: 'campanhas', titulo: 'Campanhas deste produto' },
];
const ORDEM_PADRAO_PRODUTO = BLOCOS_PRODUTO.map((b) => b.id);

function veredito(c: Campanha, alvo: number | null): { t: string; c: string } {
  if (c.contaSuspensa) return { t: 'conta caiu', c: 'bg-red-500/10 text-red-400' };
  if (c.gasto < 30) return { t: 'pouco dado', c: 'bg-white/5 text-zinc-500' };
  // o Google conta muito mais do que chegou ao painel: o problema é a venda não chegar, não a campanha
  if (c.convGoogle >= 5 && c.vendas < c.convGoogle * 0.4) return { t: 'venda não chega ao painel', c: 'bg-violet-500/10 text-violet-300' };
  if (c.vendas === 0) return { t: 'gastando sem venda', c: 'bg-red-500/10 text-red-400' };
  if (alvo && c.cpa != null) {
    if (c.cpa <= alvo * 0.8) return { t: 'escalar', c: 'bg-[#E4E6EB]/10 text-[#E4E6EB]' };
    if (c.cpa <= alvo * 1.15) return { t: 'manter', c: 'bg-sky-500/10 text-sky-300' };
    return { t: 'CPA acima da meta', c: 'bg-amber-500/10 text-amber-300' };
  }
  if (c.roas != null && c.roas >= 1.5) return { t: 'no lucro', c: 'bg-[#28C76F]/10 text-[#28C76F]' };
  if (c.roas != null && c.roas < 1) return { t: 'no prejuízo', c: 'bg-red-500/10 text-red-400' };
  return { t: 'no limite', c: 'bg-amber-500/10 text-amber-300' };
}

export default function PainelDoProduto() {
  const params = useParams() as { id: string; aba?: string[] };
  let id = params.id;
  try { id = decodeURIComponent(params.id); } catch { /* já veio decodificado */ }

  const { setActiveProductId, activeProductId } = useProduct();
  const { periodo: dateRange, setPeriodo: setDateRange } = usePeriodo(); // período global do painel
  const [d, setD] = useState<Painel | null>(null);
  // filtro de plataforma, lembrado por produto
  const chavePlat = `upfiy_produto_plataforma:${id}`;
  const [plataforma, setPlataformaEstado] = useState<Plataforma>(() => {
    try { const s = localStorage.getItem(chavePlat); return s === 'google' || s === 'tiktok' ? s : 'todas'; } catch { return 'todas'; }
  });
  const setPlataforma = (p: Plataforma) => { setPlataformaEstado(p); try { localStorage.setItem(chavePlat, p); } catch { /* ignora */ } };
  const { qs: fq } = useFiltrosResumo(); // filtros do cartão Resumo (conta, fonte, plataforma de pagamento, tipo de venda)
  const [atualizadoEm, setAtualizadoEm] = useState<number | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [meta, setMeta] = useState('');
  const [salvando, setSalvando] = useState(false);
  // A seção vem do endereço (/dashboard/products/<produto>/<seção>) e é escolhida no menu lateral.
  const rotaAba = params.aba?.[0] || '';
  // Taxas e Despesas saíram daqui — moraram só no geral (Lucro Real). Link antigo cai no Resumo.
  const MAPA_ABA: Record<string, string> = { '': 'visao', google: 'ads', tiktok: 'tiktok', checkouts: 'checkouts', integracoes: 'integracoes', notificacoes: 'notificacoes', eventos: 'eventos', funcoes: 'funcoes', tag: 'tag', saude: 'saude', clientes: 'clientes', rastreio: 'rastreio' };
  const aba: string = MAPA_ABA[rotaAba] ?? 'visao';
  // Google, TikTok e Checkouts já têm o próprio Período no cartão; Integrações e Notificações não usam período.
  // Em "Mais funções" depende da tela aberta (?aba=). Sem isto o filtro de período aparecia duas vezes.
  const telaFuncoes = useSearchParams().get('aba') || 'criativos';
  const semPeriodoNoTopo = ['ads', 'tiktok', 'checkouts', 'integracoes', 'notificacoes', 'tag', 'saude'].includes(aba) || (aba === 'funcoes' && TELAS_SEM_PERIODO_NO_TOPO.has(telaFuncoes));
  const [aviso, setAviso] = useState<{ tipo: 'ok' | 'erro'; titulo: string; detalhe?: string } | null>(null);
  const [ordemSecoes, setOrdemSecoes] = useState<string[]>(() => {
    try {
      const salvo = localStorage.getItem('upfiy_produto_ordem_secoes');
      if (!salvo) return ORDEM_PADRAO_PRODUTO;
      const arr: string[] = JSON.parse(salvo);
      // 09/11/2026: os cartões da UTMify passaram para dentro do bloco 'utmify' (grade do PD15); o que ficou em 'cards' são os
      // extras do TrueTrack, que vão depois. Quem tinha 'cards' antes de 'utmify' salvo é ajustado UMA vez.
      if (!localStorage.getItem('upfiy_produto_utmify_primeiro')) {
        localStorage.setItem('upfiy_produto_utmify_primeiro', '1');
        const iu = arr.indexOf('utmify'), ic = arr.indexOf('cards');
        if (iu > -1 && ic > -1 && ic < iu) { arr.splice(iu, 1); arr.splice(ic, 0, 'utmify'); localStorage.setItem('upfiy_produto_ordem_secoes', JSON.stringify(arr)); }
      }
      const extras = ORDEM_PADRAO_PRODUTO.filter((x) => !arr.includes(x));
      return [...arr.filter((x) => ORDEM_PADRAO_PRODUTO.includes(x)), ...extras];
    } catch { return ORDEM_PADRAO_PRODUTO; }
  });
  const [secoesOcultas, setSecoesOcultas] = useState<Set<string>>(() => {
    try { const s = localStorage.getItem('upfiy_produto_secoes_ocultas'); return s ? new Set(JSON.parse(s)) : new Set(); } catch { return new Set(); }
  });
  const [personalizarDashAberto, setPersonalizarDashAberto] = useState(false);
  const moverSecao = (id: string, dir: -1 | 1) => {
    setOrdemSecoes((atual) => {
      const i = atual.indexOf(id), j = i + dir;
      if (j < 0 || j >= atual.length) return atual;
      const novo = [...atual];
      [novo[i], novo[j]] = [novo[j], novo[i]];
      try { localStorage.setItem('upfiy_produto_ordem_secoes', JSON.stringify(novo)); } catch { /* ignora */ }
      return novo;
    });
  };
  const alternarSecaoVisivel = (id: string) => {
    setSecoesOcultas((atual) => {
      const novo = new Set(atual);
      if (novo.has(id)) novo.delete(id); else novo.add(id);
      try { localStorage.setItem('upfiy_produto_secoes_ocultas', JSON.stringify([...novo])); } catch { /* ignora */ }
      return novo;
    });
  };
  // `silencioso` = atualização automática: troca os números sem "Atualizando…", sem apagar o que está na tela
  // e sem mexer no campo da meta de CPA (a pessoa pode estar digitando nele).
  const geracao = useRef(0); // só a carga completa avança; resposta de carga antiga é descartada
  const marcarRef = useRef<() => void>(() => {});
  const buscar = useCallback((silencioso: boolean) => {
    const minha = silencioso ? geracao.current : ++geracao.current;
    if (!silencioso) { setErr(null); setCarregando(true); }
    return fetchAuthJson<Painel>(`/api/products/painel?range=${dateRange}&product_id=${encodeURIComponent(id)}${fq}`)
      .then((r) => {
        if (minha !== geracao.current) return;
        setD(r); setErr(null); setAtualizadoEm(Date.now());
        if (!silencioso) { setMeta(r.produto.cpaTarget ? String(r.produto.cpaTarget) : ''); marcarRef.current(); }
      })
      .catch((e) => { if (silencioso) throw e; if (minha === geracao.current) setErr(String(e?.message || e)); })
      .finally(() => { if (!silencioso && minha === geracao.current) setCarregando(false); });
  }, [id, dateRange, fq]);
  const load = useCallback(() => { void buscar(false); }, [buscar]);
  const recarregar = useCallback(() => buscar(true), [buscar]);
  // /api/products/painel só lê do banco (D1). Só recarrega no Resumo: as outras abas têm a própria carga.
  const auto = useAutoAtualizar(recarregar, { intervalo: INTERVALOS.pesada, pausado: aba !== 'visao' });
  useEffect(() => { marcarRef.current = auto.marcar; }, [auto.marcar]);
  useEffect(() => { load(); }, [load]);
  // Entrar no painel do produto liga o modo produto: o menu todo passa a mostrar só ele.
  useEffect(() => { setActiveProductId(id); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const salvarMeta = async () => {
    setSalvando(true);
    await post('/api/products', { action: 'update', product: id, cpa_target: Number(String(meta).replace(',', '.')) || 0 });
    setSalvando(false);
    load();
  };

  const r = d?.resumo;
  const alvo = d?.produto.cpaTarget ?? null;

  return (
    <div className="min-h-screen">
      <TopBar title={d?.produto.label || id} subtitle="Painel do produto — vendas, gasto, lucro, funil e campanhas só dele" dateRange={dateRange} onDateRangeChange={setDateRange} showDateFilter={!semPeriodoNoTopo} />
      <div className="p-4 sm:p-6 space-y-4">
        {aba === 'visao' && (
          // Cartão "Resumo" da UTMify. No rodapé, os extras do TrueTrack: idade de cada dado, moedas e o período comparado.
          <CabecalhoResumo atualizadoEm={atualizadoEm} carregando={carregando} onAtualizar={load} produtoFixo={d?.produto.label || id}
            rodape={
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                <IdadeDoDado telaEm={auto.atualizadoEm} falhas={auto.falhas} emPausa={auto.emPausa} intervalo={INTERVALOS.pesada} produto={id} />
                {d && d.moedas.length > 0 && <span className="text-[11px] text-zinc-500" title="Cada venda já converte sozinha pra BRL — isto é só pra mostrar em que moeda o cliente pagou.">vende em {d.moedas.map((m) => `${m.moeda} (${m.n})`).join(' · ')}</span>}
                {d && <span className="ml-auto text-[11px] text-zinc-500">{d.periodo.startDate} a {d.periodo.endDate} · comparado com {d.periodo.anterior.startDate} a {d.periodo.anterior.endDate}</span>}
              </div>
            } />
        )}
        {/* O "← dash geral" saiu: o menu lateral já tem o DASH GERAL (era o mesmo caminho duas vezes). */}
        {aba !== 'visao' && d && (
        <div className="flex flex-wrap items-center gap-3">
          {d.moedas.length > 0 && (
            <span className="text-[11px] text-zinc-400 flex items-center gap-1" title="Cada venda já converte sozinha pra BRL — isto é só pra mostrar em que moeda o cliente pagou, não dá pra escolher.">
              vende em {d.moedas.map((m) => `${m.moeda} (${m.n})`).join(' · ')}
            </span>
          )}
          <span className="ml-auto text-[11px] text-zinc-500">{d.periodo.startDate} a {d.periodo.endDate} · comparado com {d.periodo.anterior.startDate} a {d.periodo.anterior.endDate}</span>
        </div>
        )}

        <div className="flex md:hidden flex-wrap gap-1.5 border-b border-white/8 pb-2">
          {([['', 'Resumo'], ['google', 'Google'], ['tiktok', 'TikTok'], ['checkouts', 'Checkouts'], ['integracoes', 'Integrações'], ['notificacoes', 'Notificações'], ['eventos', 'Eventos'], ['funcoes', 'Mais']] as const).map(([r, l]) => (
            <Link key={r} href={`/dashboard/products/${encodeURIComponent(id)}${r ? `/${r}` : ''}`} className={`px-3 py-1.5 rounded-lg text-xs border ${rotaAba === r ? 'bg-[#E4E6EB]/15 border-[#E4E6EB]/40 text-[#E4E6EB]' : 'border-transparent text-zinc-400'}`}>{l}</Link>
          ))}
        </div>

        {aviso && <p className={`text-xs ${aviso.tipo === 'ok' ? 'text-[#28C76F]' : 'text-red-400'}`}>{aviso.titulo}{aviso.detalhe ? ` — ${aviso.detalhe}` : ''}</p>}
        {/* Google e TikTok em abas separadas: cada uma mostra só as campanhas da sua plataforma */}
        {aba === 'ads' && (
          <>
            <div className="flex justify-end gap-2"><DuplicarCampanha produto={id} rotulo={d?.produto.label || id} onCriado={load} /><NovoTeste produto={id} rotulo={d?.produto.label || id} onCriado={load} /></div>
            <CampanhasInteligentes dateRange={dateRange} aviso={(tipo, titulo, detalhe) => setAviso({ tipo, titulo, detalhe })} />
          </>
        )}
        {aba === 'tiktok' && <CampanhasTikTok produto={id} />}
        {aba === 'eventos' && <VendasDoProduto produto={id} dateRange={dateRange} />}
        {aba === 'checkouts' && <ChecoutsConteudo />}
        {aba === 'integracoes' && (<>
          {/* TAG TrueTrack do produto: só o checklist; corrigir abre o Geral → Integrações já neste produto */}
          <TagUpfiyChecklist produto={id} rotulo={d?.produto.label || id} />
          <Suspense fallback={null}><IntegracoesDoProduto produto={id} rotulo={d?.produto.label || id} /></Suspense>
        </>)}
        {aba === 'notificacoes' && <ConfigDoProduto produto={id} rotulo={d?.produto.label || id} secao={aba} />}
        {aba === 'funcoes' && <Suspense fallback={null}><FuncoesDoProduto produto={id} /></Suspense>}
        {aba === 'tag' && <TagUpfiyChecklist produto={id} rotulo={d?.produto.label || id} />}
        {aba === 'saude' && <SaudeDasContas produto={id} />}
        {aba === 'clientes' && <VendasPorCliente produto={id} dateRange={dateRange} />}
        {aba === 'rastreio' && <SaudeDoRastreio produto={id} dateRange={dateRange} />}

        {err && <p className="text-sm text-red-400">{err}</p>}
        {!d && !err && <p className="text-sm text-zinc-400">Montando o painel do produto…</p>}

        {d && r && aba === 'visao' && (
          <>
            {(d.avisos.semCampanha || d.avisos.vendasSemCampanha > 0 || d.avisos.semDominio) && (
              <div className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-3 space-y-1">
                <p className="text-xs text-amber-200 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> O que pode estar faltando neste painel</p>
                {d.avisos.semCampanha && <p className="text-xs text-zinc-300">• Nenhuma campanha está ligada a este produto — o gasto aparece zerado e o lucro fica maior do que é.</p>}
                {d.avisos.vendasSemCampanha > 0 && (
                  <p className="text-xs text-zinc-300">
                    • {d.avisos.vendasSemCampanha} de {r.vendas} venda(s) vieram de campanhas cujo gasto o painel não conhece
                    {d.avisos.vendasFora.length > 0 && <> — contas: <b>{d.avisos.vendasFora.map((f) => `${f.conta} (${f.vendas})`).join(' · ')}</b></>}.
                    Conecte essas contas para o CPA e o lucro deste produto ficarem completos.
                  </p>
                )}
                {d.avisos.semDominio && <p className="text-xs text-zinc-300">• Produto sem domínio cadastrado — o funil de páginas fica vazio.</p>}
              </div>
            )}

            <div className="flex justify-end relative gap-2">
              <div className="relative">
                <button onClick={() => setPersonalizarDashAberto((v) => !v)} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer flex items-center gap-1 px-2.5 py-1 rounded-lg border border-white/8 hover:border-white/20">
                  <Settings2 className="w-3 h-3" /> Personalizar dashboard
                </button>
                {personalizarDashAberto && (
                  <>
                    <div className="fixed inset-0 z-30" onClick={() => setPersonalizarDashAberto(false)} />
                    <div className="absolute right-0 top-full mt-2 z-40 w-80 max-h-[70vh] overflow-y-auto bg-[#283046] border border-white/10 rounded-xl p-3 shadow-2xl space-y-1.5">
                      <p className="text-xs text-zinc-400 mb-2">Mova ou esconda blocos inteiros — fica salvo neste navegador.</p>
                      {ordemSecoes.map((id, i) => {
                        const bloco = BLOCOS_PRODUTO.find((b) => b.id === id);
                        if (!bloco) return null;
                        const oculto = secoesOcultas.has(id);
                        return (
                          <div key={id} className={`flex items-center gap-2 px-2 py-1.5 rounded-lg ${oculto ? 'opacity-40' : ''}`}>
                            <div className="flex flex-col -my-1">
                              <button onClick={() => moverSecao(id, -1)} disabled={i === 0} className="text-zinc-500 hover:text-zinc-200 disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer" aria-label="Mover pra cima"><ArrowUp className="w-3 h-3" /></button>
                              <button onClick={() => moverSecao(id, 1)} disabled={i === ordemSecoes.length - 1} className="text-zinc-500 hover:text-zinc-200 disabled:opacity-20 disabled:cursor-not-allowed cursor-pointer" aria-label="Mover pra baixo"><ArrowDown className="w-3 h-3" /></button>
                            </div>
                            <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer flex-1 min-w-0">
                              <input type="checkbox" checked={!oculto} onChange={() => alternarSecaoVisivel(id)} className="accent-[#005AE3] shrink-0" />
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

            <div className="flex flex-col gap-4">

            {/* Resumo na grade do PD15 da UTMify (REA 09/11/2026): os cartões do painel do produto e o funil entram nos lugares de lá,
                junto com os blocos de vendas por pagamento/produto/fonte/país, aprovação, horários e lucro por hora.
                Fat. Líquido = bruto − taxa − imposto − taxa extra − custo de produto; ROI = líquido ÷ gasto. */}
            {(() => {
              const liquido = r.receita - r.taxa - r.imposto - r.taxaExtra - r.custoProduto;
              const taxas = r.taxa + r.imposto + r.taxaExtra;
              const roi = r.gasto > 0 ? liquido / r.gasto : null;
              const margem = liquido > 0 ? (r.lucro / liquido) * 100 : null;
              const lucroMostrado = r.cobertura >= 90 ? r.lucro : r.lucroAnuncio;
              const injetados: Record<string, (l: Lugar) => React.ReactNode> = {
                liquido: ((l) => <HeroCard {...l} title="Faturamento Líquido" value={moedaU(liquido)} dica="Faturamento Bruto − taxa da plataforma − imposto − taxa extra − custo de produto." />),
                gasto: ((l) => <HeroCard {...l} title="Gastos com anúncios" value={moedaU(r.gasto)}><Delta atual={r.gasto} anterior={r.gastoAnt} bomSeSobe={false} /></HeroCard>),
                roas: ((l) => <HeroCard {...l} title="ROAS" value={r.roas == null ? '—' : r.roas.toFixed(2)} tone="dinamico" bom={r.roas != null && r.roas >= 1} dica="ROAS = Faturamento Bruto ÷ Gastos com anúncios."><Delta atual={r.roas} anterior={r.roasAnt} /></HeroCard>),
                lucro: ((l) => (
                  <HeroCard {...l} title={r.cobertura >= 90 ? 'Lucro' : 'Lucro das campanhas conhecidas'} value={moedaU(lucroMostrado)} tone="dinamico" bom={lucroMostrado >= 0} dica="Lucro = Faturamento Líquido − reembolsos − despesas − Gastos com anúncios.">
                    {r.cobertura < 90 && <span className="text-[11px] text-zinc-500">só das {r.vendasCobertas} vendas com gasto conhecido</span>}
                    <EtiquetaGasto periodo={dateRange} produto={id} className="block mt-0.5" />
                  </HeroCard>
                )),
                bruto: ((l) => <HeroCard {...l} title="Faturamento Bruto" value={moedaU(r.receita)} dica="Valor das vendas aprovadas no período."><Delta atual={r.receita} anterior={r.receitaAnt} /></HeroCard>),
                pendentes: ((l) => <HeroCard {...l} title="Vendas Pendentes" value={moedaU(r.pendentes ?? 0)} dica="Pix gerado ou pagamento em análise que ainda não foi pago." />),
                roi: ((l) => <HeroCard {...l} title="ROI" value={roi == null ? '—' : roi.toFixed(2)} tone="dinamico" bom={roi != null && roi >= 1} dica="ROI = Faturamento Líquido ÷ Gastos com anúncios." />),
                margem: ((l) => <HeroCard {...l} title="Margem" value={margem == null ? '—' : pctU(margem)} tone="dinamico" bom={margem != null && margem >= 0} dica="Margem = Lucro ÷ Faturamento Líquido." />),
                taxas: ((l) => <HeroCard {...l} title="Taxas" value={moedaU(taxas)} dica="Taxa da plataforma + imposto + taxa extra (aba Taxas)." />),
                cpa: ((l) => (
                  <HeroCard {...l} title="CPA" value={r.cpa == null ? '—' : moedaU(r.cpa)} tone={alvo ? 'dinamico' : 'neutro'} bom={!alvo || r.cpa == null || r.cpa <= alvo * 1.15} dica="Gasto com anúncios ÷ vendas das campanhas com gasto conhecido.">
                    <Delta atual={r.cpa} anterior={r.cpaAnt} bomSeSobe={false} />
                    <span className={`text-[11px] ${r.cobertura >= 90 ? 'text-zinc-500' : 'text-amber-300'}`}>sobre {r.vendasCobertas} de {r.vendas} vendas ({pct(r.cobertura)})</span>
                  </HeroCard>
                )),
                funil: (l) => (
                  <FunilUtmify {...l}
                    dica="Cliques nos anúncios → entradas na página → checkouts iniciados → pedidos criados → vendas aprovadas. A % é sobre a etapa anterior."
                    etapas={[
                      { rotulo: 'Cliques', valor: d.funil.cliques ?? 0 },
                      { rotulo: 'Vis. Página', valor: d.funil.visitantes },
                      { rotulo: 'ICs', valor: d.funil.checkouts },
                      { rotulo: 'Vendas Inic.', valor: d.funil.iniciadas ?? 0 },
                      { rotulo: 'Vendas Apr.', valor: d.funil.vendas },
                    ]}
                  />
                ),
              };
              return (
                <>
                  <div style={{ order: ordemSecoes.indexOf('utmify') }} className={secoesOcultas.has('utmify') ? 'hidden' : undefined}>
                    <ResumoUtmifyBlocos modo="produto" filtro={`&product_id=${encodeURIComponent(id)}${fq}`} injetados={injetados} />
                  </div>
                  {/* Extras do TrueTrack (a UTMify não tem), depois dos blocos dela. */}
                  <div style={{ order: ordemSecoes.indexOf('cards') }} className={secoesOcultas.has('cards') ? 'hidden' : undefined}>
                    <div className={gradeUtmify}>
                      <HeroCard auto={{ w: 3, h: 1 }} title="Vendas" value={String(r.vendas)}><Delta atual={r.vendas} anterior={r.vendasAnt} /></HeroCard>
                      <HeroCard auto={{ w: 3, h: 1 }} title="Ticket por venda" value={moedaU(r.ticket)}><span className="text-[11px] text-zinc-500">{brl(r.receitaJunto)} vieram de bump/upsell</span></HeroCard>
                      {/* "Reembolso + chargeback" saiu: os blocos Vendas Reembolsadas, Reembolso (%) e Chargeback (%) da grade da UTMify já mostram isso. */}
                    </div>
                  </div>
                </>
              );
            })()}

            <div style={{ order: ordemSecoes.indexOf('relatorio') }} className={secoesOcultas.has('relatorio') ? 'hidden' : undefined}>
              <RelatorioProduto produto={id} />
            </div>

            <div style={{ order: ordemSecoes.indexOf('metaCpa') }} className={secoesOcultas.has('metaCpa') ? 'hidden' : undefined}>
            <div className={`${card} flex flex-wrap items-center gap-3`}>
              <Target className="w-4 h-4 text-[#E4E6EB]" />
              <span className="text-sm text-zinc-200">Meta de CPA deste produto</span>
              <input value={meta} onChange={(e) => setMeta(e.target.value)} inputMode="decimal" placeholder="ex.: 45" className={`${inp} w-28`} />
              <button onClick={salvarMeta} disabled={salvando} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">salvar</button>
              <span className="text-[11px] text-zinc-500">Com a meta, cada campanha abaixo ganha o veredito escalar / manter / CPA acima da meta.</span>
            </div>
            </div>

            <div style={{ order: ordemSecoes.indexOf('diario') }} className={secoesOcultas.has('diario') ? 'hidden' : undefined}>
            <div className={card}>
              <h3 className="text-sm font-semibold text-zinc-100 mb-3">Dia a dia — receita, gasto e lucro</h3>
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={d.diario}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                    <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v: string) => v.slice(8) + '/' + v.slice(5, 7)} />
                    <YAxis tick={{ fill: '#64748b', fontSize: 10 }} tickFormatter={(v: number) => (Math.abs(v) >= 1000 ? `${(v / 1000).toFixed(1)}k` : String(v))} />
                    <Tooltip contentStyle={{ background: '#161D31', border: '1px solid rgba(255,255,255,0.1)', borderRadius: 12, fontSize: 12 }} formatter={(v) => brl(Number(v))} />
                    <Bar dataKey="receita" name="Receita" fill="#28C76F" opacity={0.75} />
                    <Bar dataKey="gasto" name="Gasto" fill="#60a5fa" opacity={0.75} />
                    <Line dataKey="lucro" name="Lucro" stroke="#fbbf24" strokeWidth={2} dot={false} />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
            </div>

            <div style={{ order: ordemSecoes.indexOf('dinheiroFunil') }} className={secoesOcultas.has('dinheiroFunil') ? 'hidden' : undefined}>
            <div className="grid gap-4 lg:grid-cols-2">
              <div className={`${card} space-y-2`}>
                <h3 className="text-sm font-semibold text-zinc-100">Para onde vai o dinheiro</h3>
                {[
                  ['Receita das vendas', r.receitaVendas, 'text-zinc-100'],
                  ['+ Bump / upsell no mesmo pedido', r.receitaJunto, 'text-zinc-100'],
                  [`− Taxa da plataforma${r.taxaPct == null ? ' (não medida)' : ` (${pct(r.taxaPct)} medida no webhook)`}`, -r.taxa, 'text-red-300'],
                  ...(r.imposto > 0 ? [[`− Imposto (${pct(r.impostoPct)})`, -r.imposto, 'text-red-300']] : []),
                  ...(r.taxaExtra > 0 ? [[`− Taxa extra (${pct(r.taxaExtraPct)})`, -r.taxaExtra, 'text-red-300']] : []),
                  ...(r.custoProduto > 0 ? [['− Custo do produto', -r.custoProduto, 'text-red-300']] : []),
                  ...(r.despesasTotal > 0 ? [['− Despesas do produto', -r.despesasTotal, 'text-red-300']] : []),
                  ['− Reembolso e chargeback', -r.reembolsoV, 'text-red-300'],
                  ['− Anúncio', -r.gasto, 'text-red-300'],
                ].map(([l, v, c]) => (
                  <div key={String(l)} className="flex justify-between text-xs"><span className="text-zinc-400">{l}</span><span className={`tabular-nums ${c}`}>{brl(Number(v))}</span></div>
                ))}
                <div className="flex justify-between text-sm font-semibold pt-2 border-t border-white/8"><span className="text-zinc-200">= Lucro do produto</span><span className={r.lucro >= 0 ? 'text-[#28C76F]' : 'text-red-400'}>{brl(r.lucro)}</span></div>
                {r.cobertura < 90 && (
                  <p className="text-[11px] text-amber-300">Este lucro está MAIOR do que o real: a receita é de todas as {r.vendas} vendas, mas o gasto só das contas conectadas ({pct(r.cobertura)} das vendas).</p>
                )}
                <p className="text-[11px] text-zinc-500">Imposto, taxa extra, custo e despesas deste produto vêm das abas Taxas e Despesas. Despesas gerais da empresa ficam em Lucro Real.</p>
              </div>

              <div className={`${card} space-y-2`}>
                {/* As barras Visitaram → Clicaram → Compraram saíram: repetiam o Funil de Conversão da grade de cima (mesmos números). Fica o que só tem aqui. */}
                <h3 className="text-sm font-semibold text-zinc-100">Checkout e páginas</h3>
                <p className="text-[11px] text-zinc-500">
                  No checkout: {d.pagamento.abandono} abandono(s) · {d.pagamento.pixGerado} pix gerado(s) · {d.pagamento.recusado} cartão recusado · {d.pagamento.cancelado} cancelado(s).
                </p>
                {d.funil.paginas.length > 0 && (
                  <div className="pt-2 border-t border-white/6 space-y-1">
                    {d.funil.paginas.slice(0, 6).map((p) => (
                      <div key={p.hostname} className="flex justify-between text-[11px]"><span className="text-zinc-400 truncate">{p.hostname}</span><span className="text-zinc-300 tabular-nums shrink-0">{p.visitantes.toLocaleString('pt-BR')} visitas · {p.checkouts} cliques</span></div>
                    ))}
                  </div>
                )}
              </div>
            </div>
            </div>

            {d.junto.length > 0 && (
              <div style={{ order: ordemSecoes.indexOf('junto') }} className={secoesOcultas.has('junto') ? 'hidden' : undefined}>
              <div className={`${card} space-y-2`}>
                <h3 className="text-sm font-semibold text-zinc-100">Vendido junto no mesmo pedido</h3>
                {d.junto.map((j) => (
                  <div key={j.produto} className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-zinc-400">{TIPO[j.tipo] || j.tipo}</span>
                    <span className="text-zinc-200">{j.produto}</span>
                    <span className="ml-auto text-zinc-400 tabular-nums">{j.n} pedido(s) · {pct(j.taxa)} das vendas · {brl(j.receita)}</span>
                  </div>
                ))}
              </div>
              </div>
            )}

            <div style={{ order: ordemSecoes.indexOf('campanhas') }} className={secoesOcultas.has('campanhas') ? 'hidden' : undefined}>
            <div className={`${card} space-y-2.5 mb-4`}>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-zinc-100">Contas deste produto <span className="text-zinc-500 font-normal">· {d.contasLista.length}</span></h3>
                <Link href="/dashboard/geral/integracoes?aba=contas" className="ml-auto text-[11px] px-2.5 py-1 rounded-md border border-white/15 text-zinc-300 hover:text-white">Ligar ou desligar contas</Link>
              </div>
              {d.contasLista.length === 0 ? (
                <p className="text-xs text-zinc-400">Nenhuma conta ligada a este produto.</p>
              ) : (
                <div className="divide-y divide-white/6">
                  {d.contasLista.map((c) => (
                    <div key={c.customerId} className={`flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 text-xs ${c.suspensa ? 'opacity-70' : ''}`}>
                      <SeloPlataforma p={c.plataforma} />
                      <span className="text-zinc-200 min-w-[140px]">{c.nome}</span>
                      {c.suspensa && <span className="text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300">suspensa</span>}
                      {!c.conectada && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">desconectada</span>}
                      {c.conectada && !c.ativa && <span className="text-[10px] px-1.5 py-0.5 rounded bg-white/8 text-zinc-400">desativada</span>}
                      <span className="text-zinc-500">
                        {c.campanhas > 0 ? `${c.campanhas} campanha(s)${c.campanhasAtivas ? ` · ${c.campanhasAtivas} ativa(s)` : ''}`
                          : c.outrosProdutos.length ? `sem campanha aqui · as dela estão em ${c.outrosProdutos.join(', ')}` : 'sem campanha ainda'}
                      </span>
                      <span className="ml-auto tabular-nums text-zinc-300">{c.gasto > 0 ? brl(c.gasto) : '—'}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className={`${card} space-y-3`}>
              <h3 className="text-sm font-semibold text-zinc-100">Campanhas deste produto <span className="text-zinc-500 font-normal">· {d.campanhas.length} campanha(s)</span></h3>
              {d.campanhas.length === 0 ? (
                <p className="text-xs text-zinc-400">Nenhuma campanha ligada. O vigia liga sozinho, uma vez por dia, pelo domínio da página do anúncio; ou ligue à mão em Google Ads → Campanhas.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead><tr className="text-left text-zinc-500">
                      <th className="py-2 pr-3 font-medium">Campanha</th><th className="py-2 px-2 font-medium">Veredito</th>
                      <th className="py-2 px-2 font-medium text-right">Gasto</th><th className="py-2 px-2 font-medium text-right">Vendas</th>
                      <th className="py-2 px-2 font-medium text-right">CPA real</th><th className="py-2 px-2 font-medium text-right">ROAS</th>
                      <th className="py-2 px-2 font-medium text-right">Lucro</th><th className="py-2 pl-2 font-medium text-right">Google diz</th>
                    </tr></thead>
                    <tbody>
                      {d.campanhas.map((c) => {
                        const v = veredito(c, alvo);
                        return (
                          <tr key={c.id} className="border-t border-white/6">
                            <td className="py-2 pr-3 max-w-[340px]">
                              <p className="text-zinc-200 truncate flex items-center gap-1.5"><SeloPlataforma p={c.plataforma} /> {c.nome}</p>
                              <p className="text-[10px] text-zinc-500">{c.conta} · {c.status === 'ENABLED' ? 'ativa' : 'pausada'} · {ORIGEM[c.origem] || c.origem}{c.lance ? ` · ${c.lance}` : ''}</p>
                            </td>
                            <td className="py-2 px-2"><span className={`px-2 py-0.5 rounded-md whitespace-nowrap ${v.c}`}>{v.t}</span></td>
                            <td className="py-2 px-2 text-right tabular-nums text-zinc-200">{brl(c.gasto)}</td>
                            <td className="py-2 px-2 text-right tabular-nums text-zinc-200">{c.vendas}</td>
                            <td className="py-2 px-2 text-right tabular-nums text-zinc-200">{c.cpa == null ? '—' : brlCent(c.cpa)}</td>
                            <td className="py-2 px-2 text-right tabular-nums text-zinc-200">{c.roas == null ? '—' : `${c.roas.toFixed(2).replace('.', ',')}x`}</td>
                            <td className={`py-2 px-2 text-right tabular-nums ${c.lucro >= 0 ? 'text-[#28C76F]' : 'text-red-400'}`}>{brl(c.lucro)}</td>
                            <td className="py-2 pl-2 text-right tabular-nums text-zinc-500">{c.plataforma === 'tiktok' ? '—' : `${c.convGoogle} conv.`}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
              <p className="text-[11px] text-zinc-500">
                Vendas e receita são as REAIS da plataforma de pagamento (ligadas à campanha pela UTM), não as que o Google conta. “Google diz” fica ao lado para comparar.
              </p>
            </div>
            </div>

            </div>
          </>
        )}
      </div>
    </div>
  );
}
