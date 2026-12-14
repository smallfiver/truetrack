'use client';

// Tela Criativos no desenho da UTMify (09/11/2026). A UTMify não tem esta tela; o molde é o da tela Meta/Relatórios:
// cartão com título, barra (engrenagem de colunas, filtros, blocos, exportar, Atualizar), filtros em linha e tabela
// ordenável com TOTAIS no topo. Venda = webhook (utm_content = id do anúncio), nunca a conversão do Google.
// Selos e ordem vêm de src/lib/criativos-selos.ts, com a mesma conta do ranking do grupo MAQUINA DE CRIATIVOS.

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { Sparkles, ChevronDown, ChevronRight, Trash2, ExternalLink, Copy } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';
import { AiKeyCard } from '@/components/dashboard/AiKeyCard';
import {
  AtualizadoHa, BotaoFiltros, btnContorno, btnPrincipal, cartao, CabecalhoCartao, Dica, JanelaColunas, MenuEngrenagem,
  rotuloFiltro, td, ThOrdenavel, theadCls, useColunas, useOrdem,
} from '@/components/dashboard/PecasUtmify';
import { MenuBlocos, useBlocos } from '@/components/dashboard/MenuBlocos';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { useProduct } from '@/contexts/ProductContext';
import { useToast } from '@/components/ui/Toast';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl, btnPrimario, inp } from '@/lib/ui';
import { janelas, ordemVigia, selar, type InfoSelo, type Janela, type Selo } from '@/lib/criativos-selos';

type Creative = {
  key: string; videoId: string | null; title: string; thumbnail: string | null; adIds: string[]; accounts: string[];
  campaigns: number; headlines: string[]; products: string[]; cost: number; impressions: number; clicks: number;
  views: number; hook_rate: number; p50_rate: number; p75_rate: number; complete_rate: number; ctr: number; sales: number; revenue: number;
  duracaoSeg: number | null; ytViews: number | null; enviadoEm: string | null; foraDoAr: boolean;
  cpa: number | null; roas: number | null; connected: boolean; dias?: Record<string, number[]>;
};
type Idea = {
  id: number; creative_key: string; creative_label: string | null; kind: 'hook' | 'cta'; text: string; status: string;
  test_ad_id: string | null; test_sales: number; test_revenue: number; created_at: string;
};
type Data = { creatives: Creative[]; ideas: Idea[]; accounts: number; errors: string[]; period?: { days: number }; hoje?: string };
type Extra = { selo: InfoSelo; j: { hoje: Janela; ontem: Janela; d7: Janela } };
type Chave = 'hoje' | 'ontem' | 'd7';

const NA = 'N/A';
const pct = (v: number) => `${(v || 0).toFixed(1).replace('.', ',')}%`;
const vezes = (v: number | null) => (v == null ? NA : `${v.toFixed(2).replace('.', ',')}x`);
const corRoas = (v: number | null) => (v == null ? '' : v >= 1 ? 'text-[#28C76F]' : 'text-[#EA5455]');
const hojeBrt = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);

const STATUS = [
  { v: 'ideia', l: 'Ideia' }, { v: 'gravando', l: 'Gravando' }, { v: 'no_ar', l: 'No ar' }, { v: 'venceu', l: 'Venceu' }, { v: 'perdeu', l: 'Perdeu' },
];

const SELOS: Record<Selo, { rotulo: string; cls: string; dica: string }> = {
  campeao: { rotulo: 'Campeão', cls: 'bg-[#FF9F43]/15 text-[#FF9F43]', dica: 'Um dos 3 primeiros com lucro da oferta (vendas → faturamento → gasto). Mesma conta do ranking do grupo MAQUINA DE CRIATIVOS.' },
  promissor: { rotulo: 'Promissor', cls: 'bg-[#28C76F]/15 text-[#28C76F]', dica: 'Vendeu e deu lucro (faturamento ≥ gasto), fora do pódio. É o 🟢 do grupo.' },
  prejuizo: { rotulo: 'Prejuízo', cls: 'bg-[#EA5455]/15 text-[#EA5455]', dica: 'Vendeu, mas o gasto passou o faturamento. É o 🔴 do grupo.' },
  sem_venda: { rotulo: 'Sem venda', cls: 'bg-[#EA5455]/15 text-[#EA5455]', dica: '0 venda e gasto ≥ R$ 30 (1 dia), R$ 100 (até 7 dias) ou R$ 300 (mais). Mínimos do "pior criativo" (decisão 22/10).' },
  cansando: { rotulo: 'Cansando', cls: 'bg-[#00CFE8]/15 text-[#00CFE8]', dica: 'CTR (ou taxa de view) dos 3 últimos dias abaixo de 65% dos 7 dias antes, com volume mínimo. Mesma regra do aviso "criativo perdendo força" do vigia.' },
};
const MEDALHA = ['', '🥇', '🥈', '🥉'];

// ─── Colunas (engrenagem → Personalizar colunas) ─────────────────────────────
type Col = { id: string; rotulo: string; dica?: string; n: (c: Creative, x: Extra) => number | null; v: (c: Creative, x: Extra) => React.ReactNode; cor?: (c: Creative, x: Extra) => string };
const tripla = (a: React.ReactNode, b: React.ReactNode, c: React.ReactNode) => <>{a} <span className="text-[#676d7d]">·</span> {b} <span className="text-[#676d7d]">·</span> {c}</>;
const COLS: Col[] = [
  { id: 'selo', rotulo: 'Selo', dica: 'Passe o mouse no selo para ver a regra. O porquê aparece embaixo.',
    n: (_, x) => (x.selo.medalha ? 10 - x.selo.medalha : x.selo.selos.includes('promissor') ? 5 : x.selo.selos.length ? 1 : 0), v: (_, x) => <SelosCelula s={x.selo} /> },
  { id: 'vendas', rotulo: 'Vendas', dica: 'Vendas aprovadas do webhook com utm_content = id do anúncio.', n: (c) => c.sales, v: (c) => c.sales },
  { id: 'cpa', rotulo: 'CPA', dica: 'Gasto ÷ vendas reais.', n: (c) => c.cpa, v: (c) => (c.cpa ? brl(c.cpa) : NA) },
  { id: 'gasto', rotulo: 'Gastos', dica: 'Gasto no Google Ads (só contas conectadas ao painel).', n: (c) => c.cost, v: (c) => (c.cost ? brl(c.cost) : NA) },
  { id: 'faturamento', rotulo: 'Faturamento', n: (c) => c.revenue, v: (c) => brl(c.revenue) },
  { id: 'lucro', rotulo: 'Lucro', dica: 'Faturamento − gasto, antes de taxa.', n: (c) => (c.cost ? c.revenue - c.cost : null), v: (c) => (c.cost ? brl(c.revenue - c.cost) : NA),
    cor: (c) => (!c.cost ? '' : c.revenue >= c.cost ? 'text-[#28C76F]' : 'text-[#EA5455]') },
  { id: 'roas', rotulo: 'ROAS', dica: 'Faturamento ÷ gasto.', n: (c) => c.roas, v: (c) => vezes(c.roas), cor: (c) => corRoas(c.roas) },
  { id: 'vendasdia', rotulo: 'Vendas hoje · ontem · 7d', dica: '7d = hoje e os 6 dias antes. Não muda com o período escolhido.', n: (_, x) => x.j.hoje.vendas,
    v: (_, x) => tripla(x.j.hoje.vendas, x.j.ontem.vendas, x.j.d7.vendas) },
  { id: 'roasdia', rotulo: 'ROAS hoje · ontem · 7d', dica: 'Faturamento ÷ gasto em cada janela. Não muda com o período escolhido.', n: (_, x) => x.j.hoje.roas,
    v: (_, x) => tripla(<span className={corRoas(x.j.hoje.roas)}>{vezes(x.j.hoje.roas)}</span>, <span className={corRoas(x.j.ontem.roas)}>{vezes(x.j.ontem.roas)}</span>, <span className={corRoas(x.j.d7.roas)}>{vezes(x.j.d7.roas)}</span>) },
  { id: 'gastodia', rotulo: 'Gasto hoje · ontem · 7d', n: (_, x) => x.j.hoje.gasto, v: (_, x) => tripla(brl(x.j.hoje.gasto), brl(x.j.ontem.gasto), brl(x.j.d7.gasto)) },
  { id: 'ctr', rotulo: 'CTR', dica: 'Cliques ÷ impressões.', n: (c) => (c.impressions ? c.ctr : null), v: (c) => (c.impressions ? pct(c.ctr) : NA) },
  { id: 'retencao', rotulo: 'Retenção 25 · 50 · 75 · 100', dica: '% das impressões que viram 25%, 50%, 75% e 100% do vídeo (média ponderada pelas impressões).',
    n: (c) => (c.impressions && c.videoId ? c.hook_rate : null), v: (c) => (c.impressions && c.videoId ? <>{pct(c.hook_rate)} · {pct(c.p50_rate)} · {pct(c.p75_rate)} · {pct(c.complete_rate)}</> : NA) },
  { id: 'impressoes', rotulo: 'Impressões', n: (c) => c.impressions, v: (c) => c.impressions.toLocaleString('pt-BR') },
  { id: 'cliques', rotulo: 'Cliques', n: (c) => c.clicks, v: (c) => c.clicks.toLocaleString('pt-BR') },
  { id: 'views', rotulo: 'Views (anúncio)', dica: 'Visualizações TrueView pagas no período.', n: (c) => c.views, v: (c) => c.views.toLocaleString('pt-BR') },
  { id: 'contas', rotulo: 'Contas', n: (c) => c.accounts.length, v: (c) => c.accounts.length || NA },
  { id: 'campanhas', rotulo: 'Campanhas', n: (c) => c.campaigns, v: (c) => c.campaigns || NA },
  { id: 'anuncios', rotulo: 'Anúncios', n: (c) => c.adIds.length, v: (c) => c.adIds.length },
  { id: 'duracao', rotulo: 'Duração', n: (c) => c.duracaoSeg, v: (c) => (c.duracaoSeg == null ? NA : `${Math.floor(c.duracaoSeg / 60)}:${String(c.duracaoSeg % 60).padStart(2, '0')}`) },
  { id: 'ytviews', rotulo: 'Views no YouTube', dica: 'Contador público do vídeo (inclui orgânico).', n: (c) => c.ytViews, v: (c) => (c.ytViews == null ? NA : c.ytViews.toLocaleString('pt-BR')) },
  { id: 'enviado', rotulo: 'Enviado em', n: (c) => (c.enviadoEm ? Date.parse(c.enviadoEm) : null), v: (c) => (c.enviadoEm ? c.enviadoEm.split('-').reverse().join('/') : NA) },
];
const DESLIGADAS = ['gastodia', 'impressoes', 'cliques', 'views', 'contas', 'campanhas', 'anuncios', 'duracao', 'ytviews', 'enviado'];
// Sem soma que faça sentido (campanha com 2 criativos contaria 2 vezes).
const SEM_TOTAL = new Set(['selo', 'retencao', 'duracao', 'ytviews', 'enviado', 'contas', 'campanhas']);
const BLOCOS = [{ id: 'resumo', rotulo: 'Hoje × Ontem × 7 dias' }, { id: 'tabela', rotulo: 'Ranking de criativos' }];

function SelosCelula({ s }: { s: InfoSelo }) {
  if (!s.selos.length) return <span className="text-[#676d7d]" title={s.porque || undefined}>—</span>;
  return (
    <div className="flex flex-col items-center gap-1 whitespace-normal">
      <div className="flex flex-wrap justify-center gap-1">
        {s.selos.map((k) => (
          <span key={k} title={SELOS[k].dica} className={`px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${SELOS[k].cls}`}>
            {k === 'campeao' && s.medalha ? `${MEDALHA[s.medalha]} ` : ''}{SELOS[k].rotulo}
          </span>
        ))}
      </div>
      <span className="text-[11px] text-[#676d7d] max-w-[220px] leading-snug">{s.porque}</span>
    </div>
  );
}

// ─── Variações de hook/CTA com IA (função que já existia) ─────────────────────
function Detail({ c, ideas, reload, aiReady, onAiSaved }: { c: Creative; ideas: Idea[]; reload: () => void; aiReady: boolean; onAiSaved: () => void }) {
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const generate = async () => {
    setBusy(true);
    setErr(null);
    const res = await fetchAuth('/api/creatives/ideas', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        creative_key: c.key, creative_label: c.title, script, product: c.products.join(', '),
        headlines: c.headlines,
        metrics: `${c.sales} vendas, ${brl(c.revenue)}, ROAS ${c.roas?.toFixed(2) ?? '—'}, retenção do gancho ${pct(c.hook_rate)}`,
      }),
    });
    const body = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(body.error === 'NO_AI_KEY' ? 'Conecte a chave da Anthropic acima.' : body.error);
    reload();
  };
  const update = async (id: number, patch: Record<string, any>) => {
    await fetchAuth('/api/creatives/ideas', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...patch }) });
    reload();
  };
  const remove = async (id: number) => {
    await fetchAuth(`/api/creatives/ideas?id=${id}`, { method: 'DELETE' });
    reload();
  };

  return (
    <div className="px-6 py-5 bg-[#161D31]/40 space-y-4 text-left">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-[13px] text-[#b4b7bd]">
        <div>Contas: <span className="text-[#d0d2d6]">{c.accounts.join(', ') || '— (conta não conectada)'}</span></div>
        <div>Campanhas: <span className="text-[#d0d2d6]">{c.campaigns}</span> · Anúncios: <span className="text-[#d0d2d6]">{c.adIds.length}</span></div>
        <div>Produto: <span className="text-[#d0d2d6]">{c.products.join(', ') || '—'}</span></div>
        {c.headlines.length > 0 && <div className="md:col-span-3">Títulos: <span className="text-[#d0d2d6]">{c.headlines.join(' · ')}</span></div>}
      </div>

      <div className={`${cartao} p-5 space-y-3`}>
        <h4 className="text-[15px] font-medium text-[#d0d2d6] flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-[#7367F0]" /> Novas variações de hook e CTA (mantendo o corpo)
        </h4>
        {!aiReady && <AiKeyCard onSaved={onAiSaved} />}
        <textarea value={script} onChange={(e) => setScript(e.target.value)} rows={5}
          placeholder="Cole aqui o roteiro do vídeo (ou pelo menos o hook e o CTA atuais). A IA cria 5 hooks e 3 CTAs novos que encaixam no mesmo corpo."
          className={`${inp} w-full`} />
        <button onClick={generate} disabled={busy || script.trim().length < 20 || !aiReady} className={btnPrimario}>
          {busy ? 'Gerando…' : 'Gerar variações com IA'}
        </button>
        {err && <p className="text-xs text-[#EA5455]">{err}</p>}

        {ideas.length > 0 && (
          <div className="space-y-2 pt-2">
            <p className="text-[12px] text-[#676d7d]">Quando subir a variação, cole o ID do anúncio novo: as vendas dele aparecem aqui para comparar com o original ({c.sales} vendas no período).</p>
            {ideas.map((i) => (
              <div key={i.id} className="flex flex-col md:flex-row md:items-center gap-2 rounded-[5px] border border-[#3b4253] p-2.5">
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${i.kind === 'hook' ? 'bg-[#00CFE8]/15 text-[#00CFE8]' : 'bg-[#FF9F43]/15 text-[#FF9F43]'}`}>{i.kind.toUpperCase()}</span>
                <p className="flex-1 text-[13px] text-[#d0d2d6]">{i.text}</p>
                <select value={i.status} onChange={(e) => update(i.id, { status: e.target.value })} className={`${inp} !py-1 text-xs cursor-pointer`}>
                  {STATUS.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}
                </select>
                <input defaultValue={i.test_ad_id ?? ''} placeholder="ID do anúncio"
                  onBlur={(e) => e.target.value !== (i.test_ad_id ?? '') && update(i.id, { test_ad_id: e.target.value })}
                  className={`${inp} !py-1 w-36 text-xs`} />
                {i.test_ad_id && <span className="text-xs text-[#28C76F] whitespace-nowrap">{i.test_sales} vendas · {brl(i.test_revenue)}</span>}
                <button onClick={() => remove(i.id)} aria-label="Apagar variação" className="text-[#676d7d] hover:text-[#EA5455] cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const somaJanela = (lista: Creative[], extras: Map<string, Extra>, k: Chave): Janela => {
  const t = lista.reduce((s, c) => {
    const j = extras.get(c.key)!.j[k];
    return { gasto: s.gasto + j.gasto, vendas: s.vendas + j.vendas, fat: s.fat + j.fat, impr: s.impr + j.impr, cliques: s.cliques + j.cliques };
  }, { gasto: 0, vendas: 0, fat: 0, impr: 0, cliques: 0 });
  return { ...t, roas: t.gasto > 0 ? t.fat / t.gasto : null };
};

// ─── Bloco Hoje × Ontem × 7 dias ─────────────────────────────────────────────
function Resumo({ lista, extras }: { lista: Creative[]; extras: Map<string, Extra> }) {
  const hojeDe = (c: Creative) => extras.get(c.key)!.j.hoje;
  // "Vendendo mais hoje" = mesma conta do aviso das 15h/18h do vigia: só com vídeo e venda hoje, por vendas → faturamento.
  const topHoje = lista.filter((c) => c.videoId && hojeDe(c).vendas > 0)
    .sort((a, b) => hojeDe(b).vendas - hojeDe(a).vendas || hojeDe(b).fat - hojeDe(a).fat).slice(0, 3);
  const cartoes: [string, Chave][] = [['Hoje', 'hoje'], ['Ontem', 'ontem'], ['7 dias', 'd7']];
  return (
    <div className="grid gap-4 grid-cols-1 md:grid-cols-3">
      {cartoes.map(([rotulo, k]) => {
        const t = somaJanela(lista, extras, k);
        return (
          <div key={k} className={`${cartao} p-5`}>
            <p className="text-[14px] font-medium text-[#d0d2d6]">{rotulo}{k === 'd7' && <Dica texto="Hoje e os 6 dias antes, somando os criativos filtrados." />}</p>
            <p className="mt-2 text-[22px] font-semibold text-[#d0d2d6] tabular-nums">{t.vendas} <span className="text-[13px] font-normal text-[#b4b7bd]">venda(s)</span></p>
            <p className="mt-1 text-[13px] text-[#b4b7bd] tabular-nums">
              {brl(t.fat)} faturado · {brl(t.gasto)} gasto · ROAS <span className={corRoas(t.roas)}>{vezes(t.roas)}</span>
              {t.vendas > 0 && t.gasto > 0 && <> · CPA {brl(t.gasto / t.vendas)}</>}
            </p>
            {k === 'hoje' && (
              <div className="mt-3 pt-3 border-t border-[#3b4253] space-y-1">
                <p className="text-[12px] text-[#676d7d]">Vendendo mais hoje<Dica texto="Mesma conta do aviso das 15h e 18h no grupo MAQUINA DE CRIATIVOS (lá é separado por oferta)." /></p>
                {topHoje.length === 0 && <p className="text-[12px] text-[#676d7d]">Nenhuma venda com vídeo ainda.</p>}
                {topHoje.map((c) => (
                  <a key={c.key} href={`https://youtu.be/${c.videoId}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-[13px] text-[#d0d2d6] hover:text-white">
                    <span className="truncate flex-1">{c.title}</span>
                    <span className="tabular-nums text-[#b4b7bd] whitespace-nowrap">{hojeDe(c).vendas} · <span className={corRoas(hojeDe(c).roas)}>{vezes(hojeDe(c).roas)}</span></span>
                  </a>
                ))}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function CriativosConteudo() {
  const { pq, products } = useProduct();
  const { periodo: range } = usePeriodo(); // período global do painel
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [aiReady, setAiReady] = useState(false);
  const [busca, setBusca] = useState('');
  const [selo, setSelo] = useState<'' | Selo | 'nenhum'>('');
  const [conta, setConta] = useState('');
  const [produto, setProduto] = useState<string | null>(null); // null = o do dashboard aberto
  const [filtrosAbertos, setFiltrosAbertos] = useState(true);
  const [janelaColunas, setJanelaColunas] = useState(false);
  const [marcados, setMarcados] = useState<string[]>([]);
  const [acoesAbertas, setAcoesAbertas] = useState(false);
  const colunas = useColunas('criativos', COLS, DESLIGADAS);
  const blocos = useBlocos('criativos', BLOCOS);

  const filtroProduto = produto === null ? pq : produto ? `&product_id=${encodeURIComponent(produto)}` : '';
  const load = useCallback(() => {
    setCarregando(true); setError(null);
    return fetchAuthJson<Data>(`/api/creatives?range=${range}${filtroProduto}`)
      .then((d) => { setData(d); setAtualizadoEm(new Date()); })
      .catch((e) => setError(e.message))
      .finally(() => setCarregando(false));
  }, [range, filtroProduto]);
  const loadAi = () => fetchAuthJson<{ configured: boolean }>('/api/ai/key').then((r) => setAiReady(r.configured)).catch(() => {});

  useEffect(() => { loadAi(); }, []);
  useEffect(() => { setData(null); setMarcados([]); void load(); }, [load]);

  const hoje = data?.hoje || hojeBrt();
  const dias = data?.period?.days || 1;
  const todos = useMemo(() => data?.creatives ?? [], [data]);
  // Selos sobre a lista inteira da oferta (o pódio não muda com o filtro de nome/conta/selo).
  const extras = useMemo(() => {
    const selos = selar(todos, { diasPeriodo: dias, hoje });
    return new Map<string, Extra>(todos.map((c) => [c.key, { selo: selos.get(c.key)!, j: janelas(c.dias, hoje) }]));
  }, [todos, dias, hoje]);
  const contas = useMemo(() => [...new Set(todos.flatMap((c) => c.accounts))].sort(), [todos]);
  const contagemSelo = useMemo(() => {
    const n: Record<string, number> = {};
    for (const x of extras.values()) { if (!x.selo.selos.length) n.nenhum = (n.nenhum || 0) + 1; for (const s of x.selo.selos) n[s] = (n[s] || 0) + 1; }
    return n;
  }, [extras]);

  const filtrados = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return todos.filter((c) => {
      const s = extras.get(c.key)!.selo.selos;
      return (!t || c.title.toLowerCase().includes(t) || c.adIds.some((id) => id.includes(t)) || (c.videoId || '').toLowerCase().includes(t))
        && (!conta || c.accounts.includes(conta))
        && (!selo || (selo === 'nenhum' ? s.length === 0 : s.includes(selo)));
    });
  }, [todos, extras, busca, conta, selo]);
  // Posição no ranking do vigia (vendas → faturamento → gasto); não muda quando se ordena por outra coluna.
  const posicao = useMemo(() => new Map([...filtrados].sort(ordemVigia).map((c, i) => [c.key, i + 1])), [filtrados]);
  const ordem = useOrdem<Creative>((c, col) => (col === 'nome' ? c.title : COLS.find((x) => x.id === col)?.n(c, extras.get(c.key)!) ?? null));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const linhas = useMemo(() => (ordem.coluna ? ordem.ordenar(filtrados) : [...filtrados].sort(ordemVigia)), [filtrados, ordem.coluna, ordem.desc]);
  const cols = colunas.ligadas.map((id) => COLS.find((c) => c.id === id)!).filter(Boolean);

  // Linha de TOTAIS: soma de vendas/gasto/faturamento; taxas recalculadas sobre a soma.
  const total = useMemo(() => {
    const s = linhas.reduce((t, c) => ({ sales: t.sales + c.sales, revenue: t.revenue + c.revenue, cost: t.cost + c.cost, impressions: t.impressions + c.impressions, clicks: t.clicks + c.clicks, views: t.views + c.views }),
      { sales: 0, revenue: 0, cost: 0, impressions: 0, clicks: 0, views: 0 });
    const c: Creative = {
      ...s, key: '__total', videoId: null, title: '', thumbnail: null, adIds: linhas.flatMap((l) => l.adIds), accounts: [], campaigns: linhas.reduce((t, l) => t + l.campaigns, 0),
      headlines: [], products: [], hook_rate: 0, p50_rate: 0, p75_rate: 0, complete_rate: 0, ctr: s.impressions ? (s.clicks / s.impressions) * 100 : 0,
      duracaoSeg: null, ytViews: null, enviadoEm: null, foraDoAr: false, cpa: s.sales && s.cost ? s.cost / s.sales : null, roas: s.cost ? s.revenue / s.cost : null, connected: true,
    };
    const x: Extra = { selo: { selos: [], medalha: null, porque: '' }, j: { hoje: somaJanela(linhas, extras, 'hoje'), ontem: somaJanela(linhas, extras, 'ontem'), d7: somaJanela(linhas, extras, 'd7') } };
    return { c, x };
  }, [linhas, extras]);

  const copiar = (texto: string, msg: string) => {
    void navigator.clipboard?.writeText(texto).then(() => toast.success(msg), () => toast.error('Não consegui copiar'));
    setAcoesAbertas(false);
  };
  const marcadas = linhas.filter((c) => marcados.includes(c.key));
  const todasMarcadas = linhas.length > 0 && linhas.every((c) => marcados.includes(c.key));

  const exportar = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const outras = cols.filter((c) => c.id !== 'selo');
    const cab = ['Posição', 'Criativo', 'Vídeo', 'Selo', 'Porquê', ...outras.map((c) => c.rotulo)];
    const corpo = linhas.map((c) => {
      const x = extras.get(c.key)!;
      return [posicao.get(c.key), c.title, c.videoId ? `https://youtu.be/${c.videoId}` : '', x.selo.selos.map((s) => SELOS[s].rotulo).join(' + '), x.selo.porque, ...outras.map((k) => k.n(c, x) ?? '')];
    });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + [cab, ...corpo].map((r) => r.map(esc).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `criativos-${hoje}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const colSpan = cols.length + 2;
  const itemMenu = 'w-full text-left px-4 py-2.5 hover:text-[#005AE3] hover:bg-[#005AE3]/10 cursor-pointer';
  return (
    <div className="flex flex-col min-h-full">
      <div className="flex-1 p-4 sm:p-6 space-y-6">
        <div className={cartao}>
          <CabecalhoCartao titulo="Criativos" subtitulo="Use essa tela para ver qual vídeo vende de verdade, qual escalar e qual está puxando o ROI para baixo."
            dica="Venda = webhook do checkout ligada pelo utm_content (id do anúncio). O mesmo vídeo em várias campanhas e contas soma num criativo só. Gasto só das contas Google conectadas.">
            <MenuBlocos todos={BLOCOS} ligados={blocos.ligados} onTrocar={blocos.trocar} />
          </CabecalhoCartao>

          <div className="flex flex-wrap items-center gap-3 px-[14px] py-[21px] border-b border-[#3b4253]">
            <div className="flex gap-px">
              <MenuEngrenagem onColunas={() => setJanelaColunas(true)} />
              <BotaoFiltros abertos={filtrosAbertos} onTrocar={() => setFiltrosAbertos(!filtrosAbertos)} />
            </div>
            <div className="relative">
              <button onClick={() => setAcoesAbertas((v) => !v)} disabled={!marcadas.length}
                className="h-9 px-3 flex items-center gap-1 rounded-[5px] bg-[#343d55] text-[13px] text-[#b4b7bd] hover:text-white disabled:opacity-50 cursor-pointer">
                {marcadas.length ? `${marcadas.length} selecionado(s)` : 'Ações'} <ChevronDown className="w-3.5 h-3.5" />
              </button>
              {acoesAbertas && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setAcoesAbertas(false)} />
                  <div className="absolute left-0 top-11 z-30 min-w-[230px] bg-[#283046] rounded-md shadow-[0_5px_25px_rgba(34,41,47,0.5)] py-2 text-[14px] text-[#b4b7bd]">
                    <button onClick={() => copiar(marcadas.flatMap((c) => c.adIds).join('\n'), 'IDs dos anúncios copiados')} className={itemMenu}>Copiar IDs dos anúncios</button>
                    <button onClick={() => copiar(marcadas.filter((c) => c.videoId).map((c) => `${c.title} — https://youtu.be/${c.videoId}`).join('\n'), 'Links copiados')} className={itemMenu}>Copiar links do YouTube</button>
                  </div>
                </>
              )}
            </div>
            <div className="ml-auto flex flex-wrap items-center gap-6">
              <AtualizadoHa quando={atualizadoEm} />
              <button onClick={exportar} disabled={!linhas.length} className={btnContorno}>Exportar</button>
              <button onClick={() => void load()} disabled={carregando} className={btnPrincipal}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
            </div>
          </div>
          <JanelaColunas aberta={janelaColunas} onFechar={() => setJanelaColunas(false)} titulo="Criativo" todas={COLS} ligadas={colunas.ligadas} onSalvar={colunas.salvar} />

          {filtrosAbertos && (
            <div className="grid gap-x-7 gap-y-4 px-[18px] pt-[14px] pb-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-5">
              <label className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Nome do Criativo</span>
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, id do vídeo ou do anúncio" className={`${inp} w-full`} />
              </label>
              <label className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Selo</span>
                <select value={selo} onChange={(e) => setSelo(e.target.value as typeof selo)} className={`${inp} w-full cursor-pointer`}>
                  <option value="">Qualquer</option>
                  {(Object.keys(SELOS) as Selo[]).map((k) => <option key={k} value={k}>{SELOS[k].rotulo} ({contagemSelo[k] || 0})</option>)}
                  <option value="nenhum">Sem selo ({contagemSelo.nenhum || 0})</option>
                </select>
              </label>
              <div className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Período de Visualização</span><SeletorPeriodo className={`${inp} w-full`} /></div>
              <label className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Conta de Anúncio</span>
                <select value={conta} onChange={(e) => setConta(e.target.value)} className={`${inp} w-full cursor-pointer`}>
                  <option value="">Qualquer</option>
                  {contas.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
              <label className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Produto</span>
                <select value={produto ?? '__dash'} onChange={(e) => setProduto(e.target.value === '__dash' ? null : e.target.value)} className={`${inp} w-full cursor-pointer`}>
                  <option value="__dash">Do dashboard</option>
                  <option value="">Qualquer</option>
                  {products.filter((p) => !p.short_label).map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
                </select>
              </label>
            </div>
          )}
          {error && <p className="px-[14px] pb-4 text-sm text-[#EA5455]">{error}</p>}
          {data && data.errors.length > 0 && <p className="px-[14px] pb-4 text-[12px] text-[#FF9F43]">Sem dados de {data.errors.length} conta(s) agora: {data.errors.join('; ')}</p>}
        </div>

        {data && blocos.tem('resumo') && <Resumo lista={filtrados} extras={extras} />}

        {blocos.tem('tabela') && (
          <div className={`${cartao} overflow-auto max-h-[78vh]`}>
            <table className="w-full text-[13px] text-[#b4b7bd]">
              <thead className={theadCls}>
                <tr>
                  <th className="py-3 px-3 w-10 text-center border-r border-[#3b4253]">
                    <input type="checkbox" checked={todasMarcadas} onChange={() => setMarcados(todasMarcadas ? [] : linhas.map((c) => c.key))} aria-label="Selecionar todos" className="accent-[#005AE3] cursor-pointer" />
                  </th>
                  <ThOrdenavel rotulo="Criativo" dica="Número = posição no ranking do grupo (vendas → faturamento → gasto). Clique na miniatura para abrir o vídeo." className="min-w-[320px]" {...ordem.props('nome')} />
                  {cols.map((c) => <ThOrdenavel key={c.id} rotulo={c.rotulo} dica={c.dica} alinhar="right" {...ordem.props(c.id)} />)}
                </tr>
                {linhas.length > 0 && (
                  <tr className="bg-[#283046] text-[#d0d2d6]">
                    <td className="py-3 px-3 text-center border-r border-t border-[#3b4253]">—</td>
                    <td className={`${td} border-t`}>{linhas.length} criativo(s)</td>
                    {cols.map((c) => (
                      <td key={c.id} className={`${td} border-t text-right tabular-nums ${c.cor && !SEM_TOTAL.has(c.id) ? c.cor(total.c, total.x) : ''}`}>
                        {SEM_TOTAL.has(c.id) ? NA : c.v(total.c, total.x)}
                      </td>
                    ))}
                  </tr>
                )}
              </thead>
              <tbody>
                {!data && !error && <tr><td colSpan={colSpan} className="py-8 text-center text-[#676d7d]">Juntando vendas e dados do Google Ads…</td></tr>}
                {data && !linhas.length && <tr><td colSpan={colSpan} className="py-8 text-center text-[#676d7d]">Nenhum criativo com venda ou entrega com estes filtros.</td></tr>}
                {linhas.map((c) => {
                  const x = extras.get(c.key)!;
                  const ideas = (data?.ideas || []).filter((i) => i.creative_key === c.key);
                  const aberto = open === c.key;
                  return (
                    <Fragment key={c.key}>
                      <tr className={`border-t border-[#3b4253] ${marcados.includes(c.key) ? 'bg-[#005AE3]/8' : 'hover:bg-white/[0.02]'}`}>
                        <td className="py-3 px-3 text-center border-r border-[#3b4253]">
                          <input type="checkbox" checked={marcados.includes(c.key)} aria-label={`Selecionar ${c.title}`} className="accent-[#005AE3] cursor-pointer"
                            onChange={() => setMarcados((p) => (p.includes(c.key) ? p.filter((k) => k !== c.key) : [...p, c.key]))} />
                        </td>
                        <td className={`${td} whitespace-normal`}>
                          <div className="flex items-center gap-3 min-w-[300px]">
                            <button onClick={() => setOpen(aberto ? null : c.key)} aria-label={aberto ? 'Fechar detalhes' : 'Abrir detalhes e variações'} aria-expanded={aberto} className="text-[#676d7d] hover:text-white cursor-pointer">
                              {aberto ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                            </button>
                            <span className="w-6 text-right tabular-nums text-[#676d7d]">{posicao.get(c.key)}</span>
                            {c.videoId ? (
                              <a href={`https://youtu.be/${c.videoId}`} target="_blank" rel="noreferrer" title="Abrir o vídeo no YouTube" className="shrink-0">
                                <img src={c.thumbnail || `https://i.ytimg.com/vi/${c.videoId}/mqdefault.jpg`} alt="" className="w-20 h-[45px] rounded object-cover" loading="lazy" />
                              </a>
                            ) : <div className="w-20 h-[45px] rounded bg-white/5 shrink-0" />}
                            <div className="min-w-0">
                              <p className="text-[#d0d2d6] line-clamp-2 break-words" title={c.title}>{c.title}</p>
                              <p className="text-[11px] text-[#676d7d] flex flex-wrap items-center gap-x-1.5">
                                {c.foraDoAr && <span className="rounded bg-[#EA5455]/15 text-[#EA5455] px-1.5 py-0.5 font-semibold">vídeo fora do ar</span>}
                                <span className="truncate max-w-[220px]">{c.accounts.join(', ') || 'conta não conectada'}</span>
                                {c.products.length > 0 && <span>· {c.products.join(', ')}</span>}
                                {c.videoId && <a href={`https://youtu.be/${c.videoId}`} target="_blank" rel="noreferrer" aria-label="Abrir no YouTube" className="hover:text-white"><ExternalLink className="w-3 h-3" /></a>}
                                {c.adIds.length > 0 && <button onClick={() => copiar(c.adIds.join('\n'), c.adIds.length > 1 ? 'IDs dos anúncios copiados' : 'ID do anúncio copiado')} title="Copiar id(s) do anúncio" aria-label="Copiar id do anúncio" className="hover:text-white cursor-pointer"><Copy className="w-3 h-3" /></button>}
                                {ideas.length > 0 && <span className="text-[#7367F0]">· {ideas.length} variação(ões)</span>}
                              </p>
                            </div>
                          </div>
                        </td>
                        {cols.map((k) => <td key={k.id} className={`${td} ${k.id === 'selo' ? 'text-center' : 'text-right'} tabular-nums ${k.cor ? k.cor(c, x) : ''}`}>{k.v(c, x)}</td>)}
                      </tr>
                      {aberto && (
                        <tr><td colSpan={colSpan} className="p-0 border-t border-[#3b4253]">
                          <Detail c={c} ideas={ideas} reload={() => void load()} aiReady={aiReady} onAiSaved={loadAi} />
                        </td></tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-[11px] text-[#676d7d]">
          Ordem padrão e pódio = ranking do grupo MAQUINA DE CRIATIVOS (vendas → faturamento → gasto; pódio só com lucro, separado por oferta).
          Selos: passe o mouse para ver a regra de cada um. Nada aqui muda campanha.
        </p>
      </div>
    </div>
  );
}

// Página de sempre: mesma tela, com TopBar. O conteúdo puro (CriativosConteudo) é o que entra embutido no dash geral e no do produto.
export default function CriativosPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <TopBar filtraProduto title="Criativos" subtitle="Quais vídeos vendem de verdade — e novas versões de hook e CTA para testar" />
      <div className="flex-1">
        <CriativosConteudo />
      </div>
    </div>
  );
}
