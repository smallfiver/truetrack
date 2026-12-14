'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { useProduct } from '@/contexts/ProductContext';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';
import { inp } from '@/lib/ui';

import { BotaoFiltros, btnContorno, btnPrincipal, cartao, CabecalhoCartao, JanelaColunas, MenuEngrenagem, rotuloFiltro, td, ThOrdenavel, theadCls, tfootCls, useColunas, useOrdem } from '@/components/dashboard/PecasUtmify';

// "Relatórios" no desenho da UTMify (09/11/2026, pedido do dono: "precisa ficar igual da UTMify"; raio-X em
// Segundo-Cerebro/Projects/TrueTrack/referencia-utmify-layout.md). Uma linha por dia, filtros em linha, total no rodapé,
// engrenagem para esconder colunas. Fórmulas iguais às dos "ⓘ" da UTMify: Faturamento = líquido (venda − taxa − imposto),
// Lucro = líquido − gastos − despesas, ROAS = bruto ÷ gastos, Margem = lucro ÷ líquido, ROI = líquido ÷ (gastos + despesas).
// Fora por enquanto: "Agrupar por" além de dia e a chave "ignorar filtro de conta na coluna de vendas".

type Dia = { data: string; vendas: number; bruto: number; taxa: number; gastos: number; despesas: number | null; checkouts: number | null; cliques: number; impressoes: number };
type Resp = { dias: Dia[]; contas: { id: string; nome: string }[] };
const PERIODOS: [string, string][] = [['today', 'Hoje'], ['yesterday', 'Ontem'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias'], ['90d', 'Últimos 90 dias']];
const SEMANA = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const num = (v: number, casas = 2) => v.toFixed(casas).replace('.', ',');
const pct = (v: number) => `${num(v * 100)}%`;
const na = 'N/A';
const div = (a: number | null, b: number | null) => (a == null || b == null || b === 0 ? null : a / b);

const metricas = (l: Dia) => {
  const liquido = l.bruto - l.taxa;
  const lucro = liquido - l.gastos - (l.despesas ?? 0);
  return {
    liquido, lucro, cpa: div(l.gastos, l.vendas), roas: div(l.bruto, l.gastos), margem: div(lucro, liquido),
    roi: div(liquido, l.gastos + (l.despesas ?? 0)), cpi: div(l.gastos, l.checkouts), cpc: div(l.gastos, l.cliques),
    ctr: div(l.cliques, l.impressoes), cpm: div(l.gastos * 1000, l.impressoes),
  };
};
type M = ReturnType<typeof metricas>;
const COLS: { id: string; rotulo: string; nomeLongo?: string; dica?: string; v: (l: Dia, m: M) => string; cor?: (m: M) => string }[] = [
  { id: 'vendas', rotulo: 'Vendas', v: (l) => String(l.vendas) },
  { id: 'cpa', rotulo: 'CPA', dica: 'Custo por aquisição: gastos ÷ vendas aprovadas.', v: (_, m) => (m.cpa == null ? na : brl(m.cpa)) },
  { id: 'gastos', rotulo: 'Gastos', v: (l) => brl(l.gastos) },
  { id: 'despesas', rotulo: 'Despesas', dica: "Despesas cadastradas na aba 'Despesas'.", v: (l) => (l.despesas == null ? na : brl(l.despesas)) },
  { id: 'faturamento', rotulo: 'Faturamento', dica: 'Faturamento líquido: venda − taxa da plataforma − imposto.', v: (_, m) => brl(m.liquido) },
  { id: 'lucro', rotulo: 'Lucro', dica: 'Lucro = faturamento líquido − gastos com anúncios − despesas.', v: (_, m) => brl(m.lucro), cor: (m) => (m.lucro >= 0 ? 'text-[#28C76F]' : 'text-[#EA5455]') },
  { id: 'roas', rotulo: 'ROAS', dica: 'ROAS = faturamento bruto ÷ gastos com anúncios.', v: (_, m) => (m.roas == null ? na : num(m.roas)) },
  { id: 'margem', rotulo: 'Margem', dica: 'Margem = lucro ÷ faturamento líquido.', v: (_, m) => (m.margem == null ? na : pct(m.margem)) },
  { id: 'roi', rotulo: 'ROI', dica: 'ROI = faturamento líquido ÷ gastos totais (anúncios + despesas).', v: (_, m) => (m.roi == null ? na : num(m.roi)) },
  { id: 'ic', rotulo: 'IC', nomeLongo: '[IC] - Finalização de compra iniciada', dica: 'Finalizações de compra iniciadas (checkouts).', v: (l) => (l.checkouts == null ? na : String(l.checkouts)) },
  { id: 'cpi', rotulo: 'CPI', nomeLongo: '[CPI] - Custo por finalização de compra iniciada', dica: 'Custo por finalização de compra iniciada.', v: (_, m) => (m.cpi == null ? na : brl(m.cpi)) },
  { id: 'cpc', rotulo: 'CPC', nomeLongo: '[CPC] - Custo por clique', dica: 'Custo por clique.', v: (_, m) => (m.cpc == null ? na : brl(m.cpc)) },
  { id: 'ctr', rotulo: 'CTR', dica: 'Taxa de cliques: cliques ÷ impressões.', v: (_, m) => (m.ctr == null ? na : pct(m.ctr)) },
  { id: 'cpm', rotulo: 'CPM', dica: 'Custo por mil impressões.', v: (_, m) => (m.cpm == null ? na : brl(m.cpm)) },
  { id: 'impressoes', rotulo: 'Impressões', v: (l) => l.impressoes.toLocaleString('pt-BR') },
  { id: 'cliques', rotulo: 'Cliques', v: (l) => l.cliques.toLocaleString('pt-BR') },
];
const somaNula = (ls: Dia[], k: 'despesas' | 'checkouts') => (ls.some((l) => l[k] != null) ? ls.reduce((s, l) => s + (l[k] ?? 0), 0) : null);
const caixa = 'space-y-1.5 min-w-0';
const celula = td;

// Valor numérico de uma coluna, para ordenar.
const valorColuna = (l: Dia, id: string): number | null => {
  const m = metricas(l);
  const base: Record<string, number | null> = { vendas: l.vendas, gastos: l.gastos, despesas: l.despesas, faturamento: m.liquido, ic: l.checkouts, impressoes: l.impressoes, cliques: l.cliques };
  return id in base ? base[id] : ((m as Record<string, number | null>)[id] ?? null);
};

export function RelatoriosConteudo({ semTopBar }: { semTopBar?: boolean } = {}) {
  const { pq, products } = useProduct();
  const { periodo, setPeriodo } = usePeriodo(); // período global do painel
  const [produto, setProduto] = useState<string | null>(null); // null = o do dashboard aberto
  const [conta, setConta] = useState('');
  const [filtrosAbertos, setFiltrosAbertos] = useState(true);
  const [janelaColunas, setJanelaColunas] = useState(false);
  const colunas = useColunas('relatorios', COLS);
  const [d, setD] = useState<Resp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);


  const filtroProduto = produto === null ? pq : produto ? `&product_id=${encodeURIComponent(produto)}` : '';
  const load = useCallback(() => {
    setCarregando(true); setErro(null);
    fetchAuthJson<Resp>(`/api/dashboard/relatorio-diario?range=${periodo}${conta ? `&conta=${conta}` : ''}${filtroProduto}`)
      .then(setD).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  }, [periodo, conta, filtroProduto]);
  useEffect(() => { load(); }, [load]);

  // Ordem padrão da UTMify: dia mais antigo em cima. Clique no cabeçalho ordena pela coluna.
  const ordem = useOrdem<Dia>((l, c) => (c === 'data' || c === 'dia' ? l.data : valorColuna(l, c)));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const dias = useMemo(() => ordem.ordenar(d?.dias || []), [d, ordem.coluna, ordem.desc]);
  const total: Dia = {
    data: '', vendas: dias.reduce((s, l) => s + l.vendas, 0), bruto: dias.reduce((s, l) => s + l.bruto, 0), taxa: dias.reduce((s, l) => s + l.taxa, 0),
    gastos: dias.reduce((s, l) => s + l.gastos, 0), despesas: somaNula(dias, 'despesas'), checkouts: somaNula(dias, 'checkouts'),
    cliques: dias.reduce((s, l) => s + l.cliques, 0), impressoes: dias.reduce((s, l) => s + l.impressoes, 0),
  };
  const cols = colunas.ligadas.map((id) => COLS.find((c) => c.id === id)!).filter(Boolean);
  const dataBr = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const diaSemana = (iso: string) => SEMANA[new Date(`${iso}T12:00:00Z`).getUTCDay()];

  const exportar = () => {
    const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const linhas = [['Data', 'Dia', ...cols.map((c) => c.rotulo)], ...dias.map((l) => [dataBr(l.data), diaSemana(l.data), ...cols.map((c) => c.v(l, metricas(l)))])];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + linhas.map((r) => r.map(q).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `relatorio-diario-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="flex flex-col min-h-full">
      {!semTopBar && <TopBar filtraProduto title="Relatórios" subtitle="Relatório diário" dateRange={periodo} onDateRangeChange={setPeriodo} />}
      <div className="flex-1 p-4 sm:p-6">
        <div className={cartao}>
          <CabecalhoCartao titulo="Relatórios" subtitulo="Use essa tela para visualizar relatórios diários." />

          <div className="flex flex-wrap items-center gap-3 px-[14px] py-[21px] border-b border-[#3b4253]">
            <div className="flex gap-px">
              <MenuEngrenagem onColunas={() => setJanelaColunas(true)} />
              <BotaoFiltros abertos={filtrosAbertos} onTrocar={() => setFiltrosAbertos(!filtrosAbertos)} />
            </div>
            <div className="ml-auto flex gap-6">
              <button onClick={exportar} className={btnContorno}>Exportar</button>
              <button onClick={load} disabled={carregando} className={btnPrincipal}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
            </div>
          </div>
          <JanelaColunas aberta={janelaColunas} onFechar={() => setJanelaColunas(false)} titulo="Relatórios" todas={COLS} ligadas={colunas.ligadas} onSalvar={colunas.salvar} />

          {filtrosAbertos && <div className="grid gap-x-7 gap-y-4 px-[18px] pt-[14px] pb-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
            <label className={caixa}><span className={rotuloFiltro}>Agrupar por</span>
              <select value="dia" disabled className={`${inp} w-full lg:max-w-[200px]`}><option value="dia">Por dia</option></select>
            </label>
            <label className={caixa}><span className={rotuloFiltro}>Período de Visualização</span>
              <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} className={`${inp} w-full cursor-pointer`}>
                {!PERIODOS.some(([v]) => v === periodo) && <option value={periodo}>Personalizado</option>}
                {PERIODOS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
              </select>
            </label>
            <label className={caixa}><span className={rotuloFiltro}>Conta de Anúncio</span>
              <select value={conta} onChange={(e) => setConta(e.target.value)} className={`${inp} w-full cursor-pointer`}>
                <option value="">Todas</option>
                {(d?.contas || []).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </label>
            <label className={caixa}><span className={rotuloFiltro}>Produto</span>
              <select value={produto ?? '__dash'} onChange={(e) => setProduto(e.target.value === '__dash' ? null : e.target.value)} className={`${inp} w-full cursor-pointer`}>
                <option value="__dash">Do dashboard</option>
                <option value="">Qualquer</option>
                {products.filter((p) => !p.short_label).map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
              </select>
            </label>
          </div>}

          {erro && <p className="px-[14px] pb-4 text-sm text-[#EA5455]">{erro}</p>}
          <div className="overflow-auto max-h-[75vh]">
            <table className="w-full text-[13px] text-[#b4b7bd]">
              <thead className={theadCls}>
                <tr>
                  <ThOrdenavel rotulo="Data" {...ordem.props("data")} />
                  <ThOrdenavel rotulo="Dia" {...ordem.props("dia")} />
                  {cols.map((c) => <ThOrdenavel key={c.id} rotulo={c.rotulo} dica={c.dica} alinhar="right" {...ordem.props(c.id)} />)}
                </tr>
              </thead>
              <tbody>
                {!d && !erro && <tr><td colSpan={cols.length + 2} className="py-8 text-center text-[#676d7d]">Carregando…</td></tr>}
                {dias.map((l) => {
                  const m = metricas(l);
                  return (
                    <tr key={l.data} className="border-t border-[#3b4253] hover:bg-white/[0.02]">
                      <td className={`${celula} text-[#d0d2d6]`}>{dataBr(l.data)}</td>
                      <td className={`${celula} text-right`}>{diaSemana(l.data)}</td>
                      {cols.map((c) => <td key={c.id} className={`${celula} text-right tabular-nums ${c.cor ? c.cor(m) : ''}`}>{c.v(l, m)}</td>)}
                    </tr>
                  );
                })}
              </tbody>
              {dias.length > 0 && (
                <tfoot className={tfootCls}>
                  <tr>
                    <td className={`${celula} py-3.5`}>{dias.length} {dias.length === 1 ? 'Dia' : 'Dias'}</td>
                    <td className={`${celula} py-3.5 text-right`}>{na}</td>
                    {cols.map((c) => { const m = metricas(total); return <td key={c.id} className={`${celula} py-3.5 text-right tabular-nums ${c.cor ? c.cor(m) : ''}`}>{c.v(total, m)}</td>; })}
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

// Página de sempre: mesma tela, com TopBar. O conteúdo puro (RelatoriosConteudo) entra embutido no dash geral e no do produto.
export default function ReportsPage() {
  return <RelatoriosConteudo />;
}
