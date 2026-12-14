'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useProduct } from '@/contexts/ProductContext';
import { Wallet, TrendingDown, Plus, Trash2, Pencil, Info, AlertTriangle, MoreVertical } from 'lucide-react';
import { btnPrincipal, cartao, CabecalhoCartao, Gaveta, rotuloCampo, rotuloFiltro, td, ThOrdenavel, theadCls, tfootCls, useOrdem } from '@/components/dashboard/PecasUtmify';

// Apagar imposto/despesa era a unica coisa que so existia na tela antiga
// "Taxas & Despesas"; agora tudo mora aqui.
const apagar = async (url: string, id: string) =>
  fetchAuth(`${url}?id=${encodeURIComponent(id)}`, { method: 'DELETE' });

const editar = (url: string, body: object) =>
  fetchAuth(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';
import { moeda0, moeda, post, card, inp } from '@/lib/ui';
import { INTERVALOS, useAutoAtualizar } from '@/lib/useAutoAtualizar';
import { IdadeDoDado, EtiquetaGasto } from '@/components/dashboard/IdadeDoDado';

type Cascade = { gross: number; platformFee: number; refund: number; tax: number; adsSpend: number; adsConnected: number; adsManual: number; expense: number; profit: number; margin: number };
type Platform = { platform: string; sales: number; gross: number; fee_pct: number; fee: number; source: string; measured_pct: number | null; coverage: number };
type Data = {
  days: number; cascade: Cascade; platforms: Platform[]; currency?: string;
  refunds: { kind: string; n: number; value: number }[];
  taxes: { id?: string; name: string; rate: number; base: string; value: number }[];
  expenses: { id?: string; description: string; category: string; type: string; value: number }[];
  manualAds: { description: string; category: string; type: string; value: number }[];
  products: { product: string; sales: number; gross: number; fee: number; tax: number; net: number }[];
  warnings: { accountsWithSpend: number; noTaxes: boolean; noExpenses: boolean; platformsWithoutFee: string[] };
};

const CATEGORIAS = ['Ferramentas', 'Pessoal', 'Serviços', 'Anúncios (conta fora do painel)', 'Outros'];
const PLAT_LABEL: Record<string, string> = { kirvano: 'Kirvano', perfectpay: 'PerfectPay', kiwify: 'Kiwify', hotmart: 'Hotmart', monetizze: 'Monetizze', braip: 'Braip', eduzz: 'Eduzz', cartpanda: 'CartPanda' };

// A cascata: cada linha tira um pedaço do faturamento até sobrar o lucro.
function Cascade({ c, cur }: { c: Cascade; cur: string }) {
  const brl = (v: number) => moeda0(v, cur);
  const rows = [
    { l: 'Faturamento (tudo que entrou)', v: c.gross, kind: 'in' as const },
    { l: 'Taxa da plataforma de pagamento', v: -c.platformFee, kind: 'out' as const },
    { l: 'Reembolsos e chargebacks', v: -c.refund, kind: 'out' as const },
    { l: 'Imposto', v: -c.tax, kind: 'out' as const },
    { l: c.adsManual > 0 ? 'Gasto com anúncios (painel + manual)' : 'Gasto com anúncios', v: -c.adsSpend, kind: 'out' as const },
    { l: 'Despesas (ferramentas, equipe, etc.)', v: -c.expense, kind: 'out' as const },
  ];
  const max = Math.max(c.gross, 1);
  return (
    <div className="space-y-2">
      {/* No celular o rótulo vai em cima e barra+valor dividem a linha de baixo:
          antes o rótulo comia 224px dos 375px e o valor quebrava depois do "−". */}
      {rows.map((r) => (
        <div key={r.l} className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3">
          <span className="sm:w-72 text-xs text-zinc-300 sm:shrink-0">{r.l}</span>
          <div className="flex items-center gap-3">
            <div className="flex-1 h-5 sm:h-6 bg-white/5 rounded-md overflow-hidden">
              <div className={`h-full ${r.kind === 'in' ? 'bg-[#28C76F]/40' : 'bg-red-500/30'}`} style={{ width: `${Math.min(100, (Math.abs(r.v) / max) * 100)}%` }} />
            </div>
            <span className={`w-28 text-right text-sm tabular-nums whitespace-nowrap ${r.kind === 'in' ? 'text-[#28C76F]' : 'text-zinc-300'}`}>{r.kind === 'in' ? brl(r.v) : `− ${brl(Math.abs(r.v))}`}</span>
          </div>
        </div>
      ))}
      <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-3 pt-3 border-t border-white/10">
        <span className="sm:w-72 text-sm font-semibold text-zinc-100 sm:shrink-0">Lucro que sobra</span>
        <div className="flex items-center gap-3">
          <div className="flex-1 h-6 sm:h-7 bg-white/5 rounded-md overflow-hidden">
            <div className={`h-full ${c.profit >= 0 ? 'bg-[#28C76F]' : 'bg-red-500'}`} style={{ width: `${Math.min(100, (Math.abs(c.profit) / max) * 100)}%` }} />
          </div>
          <span className={`w-28 text-right text-base font-bold tabular-nums whitespace-nowrap ${c.profit >= 0 ? 'text-[#28C76F]' : 'text-red-400'}`}>{brl(c.profit)}</span>
        </div>
      </div>
      <p className="text-xs text-zinc-400 pl-1">Margem: <b className={c.margin >= 0 ? 'text-[#28C76F]' : 'text-red-400'}>{c.margin.toFixed(1)}%</b> do faturamento vira lucro.</p>
    </div>
  );
}

function FeeBox({ platforms, reload, cur }: { platforms: Platform[]; reload: () => void; cur: string }) {
  const brl = (v: number) => moeda0(v, cur);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const save = async (platform: string) => {
    const res = await post('/api/financeiro', { platform, pct: Number(edit[platform]) });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Taxa salva' : b.error);
    if (res.ok) { setEdit((e) => ({ ...e, [platform]: '' })); reload(); }
  };
  return (
    <div className={`${card} space-y-3`}>
      <h3 className="text-sm font-semibold text-zinc-100">Taxa de cada plataforma de pagamento</h3>
      <p className="text-xs text-zinc-400">Quando a plataforma manda no webhook quanto sobrou pra você, a gente usa o valor <b>real</b>. Quando não manda, você informa a % aqui.</p>
      {platforms.map((p) => (
        <div key={p.platform} className="flex flex-wrap items-center gap-2 text-xs border-t border-white/5 pt-3">
          <span className="w-24 text-zinc-200">{PLAT_LABEL[p.platform] || p.platform}</span>
          <span className="text-zinc-400">{p.sales} vendas · {brl(p.gross)}</span>
          <span className={`px-2 py-0.5 rounded-md ${p.source === 'medida no webhook' ? 'bg-[#28C76F]/10 text-[#28C76F]' : p.source === 'configurada' ? 'bg-sky-500/10 text-sky-300' : 'bg-amber-500/10 text-amber-300'}`}>
            {p.fee_pct.toFixed(1)}% · {p.source}
          </span>
          <div className="ml-auto flex items-center gap-1">
            <input value={edit[p.platform] ?? ''} onChange={(e) => setEdit({ ...edit, [p.platform]: e.target.value })} placeholder="ex: 9.9" className={`${inp} w-24 py-1`} />
            <button onClick={() => save(p.platform)} disabled={!edit[p.platform]} className="px-2.5 py-1.5 rounded-lg bg-[#005AE3] text-white font-semibold disabled:opacity-40 cursor-pointer">Salvar %</button>
          </div>
        </div>
      ))}
      {msg && <p className="text-xs text-zinc-300">{msg}</p>}
    </div>
  );
}

/** Imposto: clica no lápis, edita nome e % ali mesmo. */
function LinhaImposto({ t, reload, cur }: { t: Data['taxes'][number]; reload: () => void; cur: string }) {
  const brl = (v: number) => moeda0(v, cur);
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ name: t.name, rate: String(t.rate) });
  const [msg, setMsg] = useState<string | null>(null);

  const salvar = async () => {
    const res = await editar('/api/taxes', { id: t.id, name: f.name, rate: Number(f.rate) });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg(b.error || 'não consegui salvar');
    setEdit(false); setMsg(null); reload();
  };

  if (edit) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs border-t border-white/5 pt-2">
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} className={`${inp} flex-1 min-w-32 py-1`} />
        <input value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} className={`${inp} w-20 py-1`} placeholder="%" />
        <button onClick={salvar} className="px-2.5 py-1 rounded-lg bg-[#005AE3] text-white font-semibold cursor-pointer">Salvar</button>
        <button onClick={() => { setEdit(false); setF({ name: t.name, rate: String(t.rate) }); }} className="text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
        {msg && <span className="text-red-400 w-full">{msg}</span>}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-xs border-t border-white/5 pt-2 group">
      <span className="text-zinc-200">{t.name}</span>
      <span className="text-zinc-400">{t.rate}% sobre {t.base === 'spending' ? 'o gasto em anúncios' : 'o que sobra das taxas'}</span>
      <span className="ml-auto text-zinc-300 tabular-nums">− {brl(t.value)}</span>
      {t.id && (
        <>
          <button onClick={() => setEdit(true)} className="text-zinc-500 hover:text-sky-300 cursor-pointer" title="Editar"><Pencil className="w-3.5 h-3.5" /></button>
          <button onClick={async () => { if (window.confirm(`Apagar o imposto "${t.name}"?`)) { await apagar('/api/taxes', t.id!); reload(); } }}
            className="text-zinc-500 hover:text-red-400 cursor-pointer" title="Apagar"><Trash2 className="w-3.5 h-3.5" /></button>
        </>
      )}
    </div>
  );
}

/** Despesa: dá para corrigir o nome, o valor, a categoria e se repete todo mês. */
function LinhaDespesa({ e, reload, cur }: { e: Data['expenses'][number]; reload: () => void; cur: string }) {
  const brl2 = (v: number) => moeda(v, cur);
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState({ description: e.description, value: String(e.value), type: e.type, category: e.category });
  const [msg, setMsg] = useState<string | null>(null);

  const salvar = async () => {
    const res = await editar('/api/expenses', { id: e.id, ...f, value: Number(f.value) });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg(b.error || 'não consegui salvar');
    setEdit(false); setMsg(null); reload();
  };

  if (edit) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs border-t border-white/5 pt-2">
        <input value={f.description} onChange={(ev) => setF({ ...f, description: ev.target.value })} className={`${inp} flex-1 min-w-32 py-1`} />
        <input value={f.value} onChange={(ev) => setF({ ...f, value: ev.target.value })} className={`${inp} w-24 py-1`} placeholder="R$" />
        <select value={f.category} onChange={(ev) => setF({ ...f, category: ev.target.value })} className={`${inp} py-1`}>
          {CATEGORIAS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={f.type} onChange={(ev) => setF({ ...f, type: ev.target.value })} className={`${inp} py-1`}>
          <option value="recorrente">todo mês</option>
          <option value="unico">uma vez só</option>
        </select>
        <button onClick={salvar} className="px-2.5 py-1 rounded-lg bg-[#005AE3] text-white font-semibold cursor-pointer">Salvar</button>
        <button onClick={() => setEdit(false)} className="text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
        {msg && <span className="text-red-400 w-full">{msg}</span>}
      </div>
    );
  }
  return (
    <div className="flex items-center gap-2 text-xs border-t border-white/5 pt-2">
      <span className="text-zinc-200">{e.description}</span>
      <span className="text-zinc-500">{e.category}{e.type === 'recorrente' ? ' · todo mês' : ''}</span>
      <span className="ml-auto text-zinc-300 tabular-nums">− {brl2(e.value)}</span>
      {e.id && (
        <>
          <button onClick={() => setEdit(true)} className="text-zinc-500 hover:text-sky-300 cursor-pointer" title="Editar"><Pencil className="w-3.5 h-3.5" /></button>
          <button onClick={async () => { if (window.confirm(`Apagar "${e.description}"?`)) { await apagar('/api/expenses', e.id!); reload(); } }}
            className="text-zinc-500 hover:text-red-400 cursor-pointer" title="Apagar"><Trash2 className="w-3.5 h-3.5" /></button>
        </>
      )}
    </div>
  );
}

function TaxBox({ taxes, reload, cur }: { taxes: Data['taxes']; reload: () => void; cur: string }) {
  const [f, setF] = useState({ name: '', rate: '', calculation_base: 'revenue' });
  const [msg, setMsg] = useState<string | null>(null);
  const add = async () => {
    const res = await post('/api/taxes', { name: f.name, type: 'tax', rate: Number(f.rate), calculation_base: f.calculation_base });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Imposto salvo' : b.error);
    if (res.ok) { setF({ name: '', rate: '', calculation_base: 'revenue' }); reload(); }
  };
  return (
    <div className={`${card} space-y-3`}>
      <h3 className="text-sm font-semibold text-zinc-100">Impostos</h3>
      {taxes.length === 0 && <p className="text-xs text-amber-300">Nenhum imposto cadastrado — o lucro abaixo ainda está <b>sem imposto</b>. Ex.: Simples Nacional costuma ficar entre 6% e 15,5%.</p>}
      {taxes.map((t) => <LinhaImposto key={t.id || t.name} t={t} reload={reload} cur={cur} />)}
      <div className="flex flex-wrap gap-2 pt-1">
        <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Nome (ex: Simples Nacional)" className={`${inp} flex-1 min-w-40`} />
        <input value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value })} placeholder="%" className={`${inp} w-20`} />
        <select value={f.calculation_base} onChange={(e) => setF({ ...f, calculation_base: e.target.value })} className={inp}>
          <option value="revenue">sobre o faturamento</option>
          <option value="spending">sobre o gasto em ads</option>
        </select>
        <button onClick={add} disabled={!f.name || !f.rate} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Adicionar</button>
      </div>
      {msg && <p className="text-xs text-zinc-300">{msg}</p>}
    </div>
  );
}

function ExpenseBox({ expenses, reload, cur }: { expenses: Data['expenses']; reload: () => void; cur: string }) {
  const [f, setF] = useState({ description: '', value: '', type: 'recorrente', category: 'Ferramentas' });
  const [msg, setMsg] = useState<string | null>(null);
  const add = async () => {
    const res = await post('/api/expenses', { ...f, value: Number(f.value), date: new Date().toISOString().slice(0, 10) });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Despesa salva' : b.error);
    if (res.ok) { setF({ ...f, description: '', value: '' }); reload(); }
  };
  return (
    <div className={`${card} space-y-3`}>
      <h3 className="text-sm font-semibold text-zinc-100">Despesas (fora anúncios)</h3>
      {expenses.length === 0 && <p className="text-xs text-zinc-400">Nada cadastrado. Coloque aqui o que você paga todo mês: VPS, Resend, editor de vídeo, copy, ferramentas.</p>}
      {expenses.map((e, i) => <LinhaDespesa key={e.id || i} e={e} reload={reload} cur={cur} />)}
      <div className="flex flex-wrap gap-2 pt-1">
        <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="O que é (ex: VPS, Resend)" className={`${inp} flex-1 min-w-40`} />
        <input value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder="R$" className={`${inp} w-24`} />
        <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={inp}>
          {CATEGORIAS.map((c) => <option key={c} value={c}>{c}</option>)}
        </select>
        <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className={inp}>
          <option value="recorrente">todo mês</option>
          <option value="unico">uma vez só</option>
        </select>
        <button onClick={add} disabled={!f.description || !f.value} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Adicionar</button>
      </div>
      {msg && <p className="text-xs text-zinc-300">{msg}</p>}
    </div>
  );
}

// Tela "Despesas" (09/11/2026): o dono tirou o Lucro Real do menu; o cadastro de despesas mora aqui, no desenho da UTMify
// (raio-X REA 09/11): título + "Adicionar gasto" azul, filtros Descrição · Categoria · Período, tabela Data · Tipo · Categoria ·
// Descrição · Valor · Mais (⋮ Editar/Apagar). Lista crua de upfiy_expenses (valor cheio; recorrente = por mês).
type Despesa = { id: string; description: string; category: string; type: string; value: number; date: string | null };
const PERIODOS_DESPESA: [string, string][] = [['hoje', 'Hoje'], ['7d', 'Últimos 7 dias'], ['mes', 'Esse mês'], ['mes_passado', 'Mês passado'], ['30d', 'Últimos 30 dias'], ['tudo', 'Todo o período']];
const hojeSP = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
// [início, fim] em AAAA-MM-DD (horário de Brasília). null = sem limite.
function janelaDespesa(p: string): [string | null, string | null] {
  const hoje = hojeSP();
  const menos = (dias: number) => new Date(Date.parse(`${hoje}T12:00:00Z`) - dias * 86400_000).toISOString().slice(0, 10);
  if (p === 'hoje') return [hoje, hoje];
  if (p === '7d') return [menos(6), hoje];
  if (p === '30d') return [menos(29), hoje];
  if (p === 'mes') return [`${hoje.slice(0, 7)}-01`, hoje];
  if (p === 'mes_passado') {
    const ini = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 2, 1));
    const fim = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1, 0));
    return [ini.toISOString().slice(0, 10), fim.toISOString().slice(0, 10)];
  }
  return [null, null];
}
// Único: a data cai no período. Recorrente: começou até o fim do período (vale todo mês depois disso).
const despesaNoPeriodo = (e: Despesa, [ini, fim]: [string | null, string | null]) => {
  const d = (e.date || '').slice(0, 10);
  if (!d) return true;
  if (e.type === 'recorrente') return !fim || d <= fim;
  return (!ini || d >= ini) && (!fim || d <= fim);
};

function MenuDespesa({ onEditar, onApagar }: { onEditar: () => void; onApagar: () => void }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="relative inline-block">
      <button onClick={() => setAberto(!aberto)} aria-label="Mais" className="text-[#b4b7bd] hover:text-white cursor-pointer"><MoreVertical className="w-4 h-4" /></button>
      {aberto && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setAberto(false)} />
          <div className="absolute right-0 top-6 z-30 min-w-28 bg-[#283046] border border-[#3b4253] rounded-md shadow-xl py-1 text-left">
            <button onClick={() => { setAberto(false); onEditar(); }} className="block w-full px-4 py-1.5 text-xs text-[#d0d2d6] hover:bg-white/5 cursor-pointer text-left">Editar</button>
            <button onClick={() => { setAberto(false); onApagar(); }} className="block w-full px-4 py-1.5 text-xs text-[#EA5455] hover:bg-white/5 cursor-pointer text-left">Apagar</button>
          </div>
        </>
      )}
    </div>
  );
}

export function DespesasConteudo() {
  const [lista, setLista] = useState<Despesa[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [categoria, setCategoria] = useState('');
  const [periodo, setPeriodo] = useState('mes');
  const [janela, setJanela] = useState<null | { id: string | null }>(null);
  const [f, setF] = useState({ description: '', value: '', type: 'unico', category: 'Ferramentas', date: hojeSP() });
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    fetchAuthJson<{ expenses: Despesa[] }>('/api/expenses').then((r) => setLista(r.expenses || [])).catch((e) => setErr(String(e?.message || e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  const faixa = janelaDespesa(periodo);
  const t = busca.trim().toLowerCase();
  const linhas = (lista || []).filter((e) => (!t || e.description.toLowerCase().includes(t)) && (!categoria || e.category === categoria) && despesaNoPeriodo(e, faixa));
  const total = linhas.reduce((s, e) => s + e.value, 0);
  const ordem = useOrdem<Despesa>((e, c) => (c === 'mais' ? null : (e as unknown as Record<string, string | number | null>)[c] ?? null));

  const abrir = (e?: Despesa) => {
    setMsg(null);
    setF(e ? { description: e.description, value: String(e.value), type: e.type, category: e.category, date: (e.date || hojeSP()).slice(0, 10) }
      : { description: '', value: '', type: 'unico', category: 'Ferramentas', date: hojeSP() });
    setJanela({ id: e?.id ?? null });
  };
  const salvar = async () => {
    const valor = Number(f.value.replace(',', '.'));
    if (!f.description.trim() || !(valor > 0)) { setMsg('Preencha a descrição e um valor maior que zero.'); return; }
    const corpo = { ...f, description: f.description.trim(), value: valor };
    const res = janela?.id ? await editar('/api/expenses', { id: janela.id, ...corpo }) : await post('/api/expenses', corpo);
    const b = await res.json().catch(() => ({}));
    if (!res.ok) { setMsg(b.error || 'Não foi possível salvar.'); return; }
    setJanela(null); load();
  };
  const remover = async (e: Despesa) => {
    if (!window.confirm(`Apagar "${e.description}"?`)) return;
    const res = await apagar('/api/expenses', e.id);
    if (!res.ok) setErr('Não foi possível apagar.'); else load();
  };

  return (
    <div className="p-4 sm:p-6">
      <div className={cartao}>
        <CabecalhoCartao titulo="Despesas" subtitulo="Use essa tela para adicionar despesas personalizadas.">
          <button onClick={() => abrir()} className={btnPrincipal}>Adicionar gasto</button>
        </CabecalhoCartao>
        <div className="grid gap-x-7 gap-y-4 px-[18px] pt-[14px] pb-8 grid-cols-1 sm:grid-cols-3 lg:grid-cols-[200px_200px_200px]">
          <label className="space-y-1.5"><span className={rotuloFiltro}>Descrição</span>
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Descrição" className={`${inp} w-full`} />
          </label>
          <label className="space-y-1.5"><span className={rotuloFiltro}>Categoria</span>
            <select value={categoria} onChange={(e) => setCategoria(e.target.value)} className={`${inp} w-full cursor-pointer`}>
              <option value="">Qualquer</option>
              {CATEGORIAS.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label className="space-y-1.5"><span className={rotuloFiltro}>Período de visualização</span>
            <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} className={`${inp} w-full cursor-pointer`}>
              {PERIODOS_DESPESA.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
            </select>
          </label>
        </div>
        {err && <p className="px-[14px] pb-4 text-sm text-[#EA5455]">{err}</p>}
        <div className="overflow-auto">
          <table className="w-full text-[13px] text-[#b4b7bd]">
            <thead className={theadCls}>
              <tr>{([['date', 'Data'], ['type', 'Tipo'], ['category', 'Categoria'], ['description', 'Descrição'], ['value', 'Valor'], ['mais', 'Mais']] as const).map(([k, h]) => <ThOrdenavel key={k} rotulo={h} {...ordem.props(k)} />)}</tr>
            </thead>
            <tbody>
              {!lista && !err && <tr><td colSpan={6} className="py-8 text-center text-[#676d7d]">Carregando…</td></tr>}
              {ordem.ordenar(linhas).map((e) => (
                <tr key={e.id} className="border-t border-[#3b4253] hover:bg-white/[0.02]">
                  <td className={`${td} text-[#d0d2d6]`}>{e.date ? `${e.date.slice(8, 10)}/${e.date.slice(5, 7)}/${e.date.slice(0, 4)}` : '--'}</td>
                  <td className={td}>{e.type === 'recorrente' ? 'Recorrente (mensal)' : 'Único'}</td>
                  <td className={td}>{e.category}</td>
                  <td className={`${td} !whitespace-normal`}>{e.description}</td>
                  <td className={`${td} tabular-nums`}>{moeda(e.value, 'BRL')}</td>
                  <td className={td}><MenuDespesa onEditar={() => abrir(e)} onApagar={() => remover(e)} /></td>
                </tr>
              ))}
            </tbody>
            {linhas.length > 0 && (
              <tfoot className={tfootCls}>
                <tr>
                  <td className={`${td} py-3`}>{linhas.length} {linhas.length === 1 ? 'despesa' : 'despesas'}</td>
                  <td className={`${td} py-3`} colSpan={3} />
                  <td className={`${td} py-3 tabular-nums`}>{moeda(total, 'BRL')}</td>
                  <td className={`${td} py-3`} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Gaveta da direita, como a "Adicionar Despesa" da UTMify: Descrição · Tipo · Categoria · Data · Valor · botão azul largo */}
      <Gaveta aberta={janela !== null} onFechar={() => setJanela(null)} titulo={janela?.id ? 'Editar Despesa' : 'Adicionar Despesa'}
        botao={janela?.id ? 'Salvar Despesa' : 'Adicionar Despesa'} onBotao={salvar}>
        <label className="block"><span className={rotuloCampo}>Descrição</span>
          <input value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} placeholder="Descrição" className={`${inp} w-full`} />
        </label>
        <label className="block"><span className={rotuloCampo}>Tipo de Despesa</span>
          <select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} className={`${inp} w-full cursor-pointer`}>
            <option value="unico">Único</option>
            <option value="recorrente">Recorrente</option>
          </select>
        </label>
        <label className="block"><span className={rotuloCampo}>Categoria</span>
          <select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} className={`${inp} w-full cursor-pointer`}>
            {CATEGORIAS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="block"><span className={rotuloCampo}>Data</span>
          <input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} className={`${inp} w-full`} />
        </label>
        <label className="block"><span className={rotuloCampo}>Valor</span>
          <input value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} placeholder="R$ 0,00" inputMode="decimal" className={`${inp} w-full`} />
        </label>
        {msg && <p className="text-xs text-[#EA5455]">{msg}</p>}
      </Gaveta>
    </div>
  );
}

export function LucroRealConteudo() {
  const { query: periodoQuery, periodo } = usePeriodo(); // período global do painel
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { pq, activeProduct, activeProductId } = useProduct();
  // `silencioso` = atualização automática: troca os números sem apagar a tela nem mostrar erro. A rota só lê do banco (D1).
  const geracao = useRef(0); // só a carga completa avança; resposta de carga antiga é descartada
  const marcarRef = useRef<() => void>(() => {});
  const buscar = useCallback((silencioso: boolean) => {
    const minha = silencioso ? geracao.current : ++geracao.current;
    return fetchAuthJson<Data>(`/api/financeiro?${periodoQuery}${pq}`)
      .then((r) => { if (minha !== geracao.current) return; setD(r); if (!silencioso) marcarRef.current(); })
      .catch((e) => { if (silencioso) throw e; if (minha === geracao.current) setErr(String(e?.message || e)); });
  }, [periodoQuery, pq]);
  const load = useCallback(() => { void buscar(false); }, [buscar]);
  const recarregar = useCallback(() => buscar(true), [buscar]);
  const auto = useAutoAtualizar(recarregar, { intervalo: INTERVALOS.pesada });
  useEffect(() => { marcarRef.current = auto.marcar; }, [auto.marcar]);
  useEffect(() => { load(); }, [load]);
  const cur = d?.currency || 'BRL';
  const brl = (v: number) => moeda0(v, cur);
  const brl2 = (v: number) => moeda(v, cur);

  return (
    <div className="min-h-screen">
      <div className="p-4 sm:p-6 space-y-4">
        {activeProduct && (
          <p className="text-xs text-amber-200/90 bg-amber-500/5 border border-amber-500/20 rounded-lg px-3 py-2">
            Mostrando só <b>{activeProduct.name}</b>: faturamento, taxa, reembolso e o gasto das campanhas ligadas a ele.
            As despesas gerais da empresa <b>não</b> entram aqui — não dá para dividi-las por produto sem inventar número.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <SeletorPeriodo />
          <IdadeDoDado telaEm={auto.atualizadoEm} falhas={auto.falhas} emPausa={auto.emPausa} intervalo={INTERVALOS.pesada} produto={activeProductId} />
        </div>
        {err && <p className="text-sm text-red-400">{err}</p>}
        {!d && !err && <p className="text-sm text-zinc-400">Carregando…</p>}
        {d && (
          <>
            <div className={`${card} space-y-4`}>
              <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><Wallet className="w-4 h-4 text-[#E4E6EB]" /> De cada real que entrou, o que sobra <EtiquetaGasto periodo={periodo} produto={activeProductId} className="font-normal" /></h3>
              <Cascade c={d.cascade} cur={cur} />
            </div>

            {(d.warnings.accountsWithSpend > 0 || d.warnings.noTaxes) && (
              <div className={`${card} border-amber-500/20 space-y-1.5`}>
                <h3 className="text-sm font-semibold text-amber-300 flex items-center gap-2"><AlertTriangle className="w-4 h-4" /> Leia antes de confiar 100% no número</h3>
                <p className="text-xs text-zinc-300">• O <b>gasto com anúncios</b> puxado automático ({brl(d.cascade.adsConnected)}) só cobre as {d.warnings.accountsWithSpend} contas conectadas. Se você roda em conta que ainda não está ligada aqui, o lucro aparece <b>maior do que é</b> — lance esse gasto em Despesas escolhendo a categoria <b>&quot;Anúncios (conta fora do painel)&quot;</b>{d.cascade.adsManual > 0 ? ` (já lançado: ${brl(d.cascade.adsManual)})` : ''}.</p>
                {d.warnings.noTaxes && <p className="text-xs text-zinc-300">• Nenhum <b>imposto</b> cadastrado ainda — cadastre abaixo para o número ficar certo.</p>}
                {d.warnings.platformsWithoutFee.length > 0 && <p className="text-xs text-zinc-300">• Sem taxa configurada para: <b>{d.warnings.platformsWithoutFee.join(', ')}</b> (usando 10% por enquanto).</p>}
              </div>
            )}

            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <FeeBox platforms={d.platforms} reload={load} cur={cur} />
              <TaxBox taxes={d.taxes} reload={load} cur={cur} />
              <ExpenseBox expenses={d.expenses} reload={load} cur={cur} />
              <div className={`${card} space-y-2`}>
                <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><TrendingDown className="w-4 h-4 text-red-400" /> Reembolsos e chargebacks</h3>
                {d.refunds.length === 0 ? <p className="text-xs text-zinc-400">Nenhum no período.</p> : d.refunds.map((r) => (
                  <div key={r.kind} className="flex items-center gap-2 text-xs border-t border-white/5 pt-2">
                    <span className="text-zinc-200">{r.kind === 'refund' ? 'Reembolso' : 'Chargeback'}</span>
                    <span className="text-zinc-400">{r.n} venda(s)</span>
                    <span className="ml-auto text-zinc-300 tabular-nums">− {brl2(r.value)}</span>
                  </div>
                ))}
                <p className="text-[11px] text-zinc-500 pt-1 flex items-start gap-1"><Info className="w-3 h-3 mt-0.5 shrink-0" /> Conta o que foi devolvido no período, mesmo que a venda seja de antes.</p>
              </div>
            </div>

            <div className={`${card} overflow-x-auto`}>
              <h3 className="text-sm font-semibold text-zinc-100 mb-3">Quanto cada produto deixa (já sem taxa e imposto)</h3>
              <table className="w-full text-xs">
                <thead className="text-zinc-400"><tr className="text-left">
                  <th className="pb-2">Produto</th><th className="pb-2 text-right">Vendas</th><th className="pb-2 text-right">Faturou</th>
                  <th className="pb-2 text-right">Taxa</th><th className="pb-2 text-right">Imposto</th><th className="pb-2 text-right">Sobrou</th>
                </tr></thead>
                <tbody>
                  {d.products.map((p) => (
                    <tr key={p.product} className="border-t border-white/5">
                      <td className="py-2 text-zinc-200 max-w-[22rem] truncate">{p.product || '—'}</td>
                      <td className="py-2 text-right text-zinc-400 tabular-nums">{p.sales}</td>
                      <td className="py-2 text-right text-zinc-300 tabular-nums">{brl(p.gross)}</td>
                      <td className="py-2 text-right text-zinc-500 tabular-nums">− {brl(p.fee)}</td>
                      <td className="py-2 text-right text-zinc-500 tabular-nums">− {brl(p.tax)}</td>
                      <td className="py-2 text-right text-[#28C76F] tabular-nums font-semibold">{brl(p.net)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="text-[11px] text-zinc-500 mt-2">Aqui não entra o gasto de anúncio de cada produto. Para o lucro do produto já com o anúncio descontado, veja <a href="/dashboard/products" className="text-[#28C76F] underline">Lucro por Produto</a>.</p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// Página de sempre: mesma tela, com TopBar. O conteúdo puro (LucroRealConteudo) é o que entra embutido em Mais funções do produto.
export default function FinanceiroPage() {
  return (
    <div className="min-h-screen flex flex-col">
      <TopBar filtraProduto title="Lucro Real" subtitle="Quanto sobra de verdade depois de taxa, imposto, anúncio e despesa" />
      <div className="flex-1">
        <LucroRealConteudo />
      </div>
    </div>
  );
}
