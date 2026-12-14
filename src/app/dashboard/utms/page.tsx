'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { useProduct } from '@/contexts/ProductContext';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';
import { inp } from '@/lib/ui';
import { BotaoFiltros, btnContorno, btnIcone, btnPrincipal, cartao, JanelaColunas, MenuEngrenagem, rotuloFiltro, td, ThOrdenavel, theadCls, tfootCls, useColunas, useOrdem } from '@/components/dashboard/PecasUtmify';

// "Relatório de UTMs" no desenho da UTMify (07/11/2026, pedido do dono: "faz identica utmify"; conferido com REA em 09/11).
// Tabela larga com filtros em linha (Contém Texto, Período, Agrupar por, Produto, Conta de Anúncio) e total no rodapé.
// Cabeçalho clicável ordena a coluna e tem o "ⓘ" com a fórmula, como na UTMify.
// Gasto/cliques só existem por campanha do Google: nos outros agrupamentos ficam N/A, igual à UTMify.
// Fora (não temos o dado): agrupar por src/keyword e os botões Facebook/Kwai da barra.

type Linha = { utm: string; nome: string | null; vendas: number; faturamento: number; gastos: number | null; cliques: number | null; impressoes: number | null; checkouts: number | null };
type Resp = { linhas: Linha[]; contas: { id: string; nome: string }[] };
const AGRUPAR = ['utm_campaign', 'utm_medium', 'utm_content', 'utm_source', 'utm_term'];
const PERIODOS: [string, string][] = [['today', 'Hoje'], ['yesterday', 'Ontem'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias'], ['90d', 'Últimos 90 dias']];

const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const na = 'N/A';
const div = (a: number | null, b: number | null) => (a == null || b == null || b === 0 ? null : a / b);
// Métricas de uma linha (ou do total). null = sem dado → N/A.
const metricas = (l: Pick<Linha, 'vendas' | 'faturamento' | 'gastos' | 'cliques' | 'impressoes' | 'checkouts'>) => {
  const lucro = l.gastos == null ? null : l.faturamento - l.gastos;
  return {
    lucro, cpa: div(l.gastos, l.vendas), roas: div(l.faturamento, l.gastos), margem: div(lucro, l.faturamento), roi: div(l.faturamento, l.gastos), // ROI = faturamento ÷ gasto, como a UTMify mostra
    cpi: div(l.gastos, l.checkouts), cpc: div(l.gastos, l.cliques), ctr: div(l.cliques, l.impressoes), cpm: div(l.gastos == null ? null : l.gastos * 1000, l.impressoes),
  };
};
type M = ReturnType<typeof metricas>;
const COLS: { id: string; rotulo: string; nomeLongo?: string; dica?: string; v: (l: Linha, m: M) => string; cor?: (l: Linha, m: M) => string }[] = [
  { id: 'vendas', rotulo: 'Vendas', v: (l) => String(l.vendas) },
  { id: 'cpa', rotulo: 'CPA', dica: 'Custo por aquisição considerando as vendas aprovadas.', v: (_, m) => (m.cpa == null ? na : brl(m.cpa)) },
  { id: 'gastos', rotulo: 'Gastos', dica: 'Gastos reconhecidos para essa UTM. Vazio se não identificado.', v: (l) => (l.gastos == null ? na : brl(l.gastos)) },
  { id: 'faturamento', rotulo: 'Faturamento', dica: 'Faturamento das vendas aprovadas.', v: (l) => brl(l.faturamento) },
  { id: 'lucro', rotulo: 'Lucro', dica: 'Lucro = Faturamento - Gastos com anúncios.', v: (_, m) => (m.lucro == null ? na : brl(m.lucro)), cor: (_, m) => (m.lucro == null ? '' : m.lucro >= 0 ? 'text-[#28C76F]' : 'text-[#EA5455]') },
  { id: 'roas', rotulo: 'ROAS', dica: 'ROAS = Faturamento / Gastos com anúncios.', v: (_, m) => (m.roas == null ? na : m.roas.toFixed(2).replace('.', ',')), cor: (_, m) => (m.roas == null ? '' : m.roas >= 1 ? 'text-[#28C76F]' : 'text-[#EA5455]') },
  { id: 'margem', rotulo: 'Margem', dica: 'Margem = Lucro / Faturamento.', v: (_, m) => (m.margem == null ? na : `${(m.margem * 100).toFixed(1).replace('.', ',')}%`) },
  { id: 'roi', rotulo: 'ROI', dica: 'ROI = Faturamento / Gastos.', v: (_, m) => (m.roi == null ? na : m.roi.toFixed(2).replace('.', ',')) },
  { id: 'checkouts', rotulo: 'Initiate Checkout', nomeLongo: '[IC] - Finalização de compra iniciada', dica: 'Finalizações de compra iniciadas. Métrica estimada, pode não ser 100% precisa.', v: (l) => (l.checkouts == null ? na : String(l.checkouts)) },
  { id: 'cpi', rotulo: 'CPI', nomeLongo: '[CPI] - Custo por finalização de compra iniciada', dica: 'Custo por finalização de compra iniciada.', v: (_, m) => (m.cpi == null ? na : brl(m.cpi)) },
  { id: 'cpc', rotulo: 'CPC', nomeLongo: '[CPC] - Custo por clique', dica: 'Custo por clique.', v: (_, m) => (m.cpc == null ? na : brl(m.cpc)) },
  { id: 'ctr', rotulo: 'CTR', dica: 'Taxa de cliques.', v: (_, m) => (m.ctr == null ? na : `${(m.ctr * 100).toFixed(2).replace('.', ',')}%`) },
  { id: 'cpm', rotulo: 'CPM', dica: 'Custo por mil impressões.', v: (_, m) => (m.cpm == null ? na : brl(m.cpm)) },
  { id: 'impressoes', rotulo: 'Impressões', v: (l) => (l.impressoes == null ? na : l.impressoes.toLocaleString('pt-BR')) },
  { id: 'cliques', rotulo: 'Cliques', dica: 'Cliques no anúncio.', v: (l) => (l.cliques == null ? na : l.cliques.toLocaleString('pt-BR')) },
];
const soma = (ls: Linha[], k: 'gastos' | 'cliques' | 'impressoes' | 'checkouts') => (ls.some((l) => l[k] != null) ? ls.reduce((s, l) => s + (l[k] ?? 0), 0) : null);
// Valor para ordenar uma coluna (clique no cabeçalho). null vai para o fim.
const valorOrdem = (l: Linha, id: string): number | null => {
  if (id === 'vendas' || id === 'faturamento' || id === 'gastos' || id === 'cliques' || id === 'impressoes' || id === 'checkouts') return l[id];
  return (metricas(l) as Record<string, number | null>)[id] ?? null;
};
const caixa = 'space-y-1.5 min-w-0';

export function UTMsConteudo({ semTopBar }: { semTopBar?: boolean } = {}) {
  const { pq, products } = useProduct();
  const { periodo, setPeriodo } = usePeriodo(); // período global do painel
  const [texto, setTexto] = useState('');
  const [agrupar, setAgrupar] = useState('utm_campaign');
  const [produto, setProduto] = useState<string | null>(null); // null = o do dashboard aberto
  const [conta, setConta] = useState('');
  const [soGoogle, setSoGoogle] = useState(false);
  const [filtrosAbertos, setFiltrosAbertos] = useState(true);
  const [janelaColunas, setJanelaColunas] = useState(false);
  const colunas = useColunas('utms', COLS);
  const ordem = useOrdem<Linha>((l, c) => (c === 'utm' ? l.utm : valorOrdem(l, c)));
  const [d, setD] = useState<Resp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  const filtroProduto = produto === null ? pq : produto ? `&product_id=${encodeURIComponent(produto)}` : '';
  const load = useCallback(() => {
    setCarregando(true); setErro(null);
    fetchAuthJson<Resp>(`/api/dashboard/utms/relatorio?range=${periodo}&agrupar=${agrupar}${conta ? `&conta=${conta}` : ''}${filtroProduto}`)
      .then(setD).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  }, [periodo, agrupar, conta, filtroProduto]);
  useEffect(() => { load(); }, [load]);

  const linhas = useMemo(() => {
    const t = texto.trim().toLowerCase();
    const l = (d?.linhas || []).filter((x) => (!t || x.utm.toLowerCase().includes(t) || (x.nome || '').toLowerCase().includes(t)) && (!soGoogle || x.nome != null));
    return ordem.ordenar(l);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, texto, soGoogle, ordem.coluna, ordem.desc]);
  const total: Linha = {
    utm: '', nome: null, vendas: linhas.reduce((s, l) => s + l.vendas, 0), faturamento: linhas.reduce((s, l) => s + l.faturamento, 0),
    gastos: soma(linhas, 'gastos'), cliques: soma(linhas, 'cliques'), impressoes: soma(linhas, 'impressoes'), checkouts: soma(linhas, 'checkouts'),
  };
  const cols = colunas.ligadas.map((id) => COLS.find((c) => c.id === id)!).filter(Boolean);

  const exportar = () => {
    const q = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = '﻿' + [[agrupar, ...cols.map((c) => c.rotulo)], ...linhas.map((l) => [l.utm, ...cols.map((c) => c.v(l, metricas(l)))])].map((r) => r.map(q).join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `utms-${agrupar}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click(); URL.revokeObjectURL(a.href);
  };

  return (
    <div className="flex flex-col min-h-full">
      {!semTopBar && <TopBar filtraProduto title="UTMs" subtitle="Relatório de UTMs" dateRange={periodo} onDateRangeChange={setPeriodo} />}
      <div className="flex-1 p-4 sm:p-6">
        <div className={cartao}>
          <h2 className="px-[14px] py-10 text-[17px] font-medium text-[#d0d2d6] border-b border-[#3b4253]">Relatório de UTMs</h2>

          <div className="flex flex-wrap items-center gap-3 px-[14px] py-[21px] border-b border-[#3b4253]">
            <div className="flex gap-px">
              <MenuEngrenagem onColunas={() => setJanelaColunas(true)} />
              <button onClick={() => setSoGoogle(!soGoogle)} title="Buscar dados vindos do Google" aria-pressed={soGoogle} className={`${btnIcone} font-bold text-base ${soGoogle ? '!text-[#005AE3]' : ''}`}>G</button>
              <BotaoFiltros abertos={filtrosAbertos} onTrocar={() => setFiltrosAbertos(!filtrosAbertos)} />
            </div>
            <div className="ml-auto flex gap-6">
              <button onClick={exportar} className={btnContorno}>Exportar</button>
              <button onClick={load} disabled={carregando} className={btnPrincipal}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
            </div>
          </div>
          <JanelaColunas aberta={janelaColunas} onFechar={() => setJanelaColunas(false)} titulo="Relatório de UTMs" todas={COLS} ligadas={colunas.ligadas} onSalvar={colunas.salvar} />

          {filtrosAbertos && <div className="grid gap-x-7 gap-y-4 px-[18px] pt-[14px] pb-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.3fr_1.3fr_0.85fr_0.85fr_0.85fr]">
            <label className={caixa}><span className={rotuloFiltro}>Contém Texto</span><input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Filtrar por nome" className={`${inp} w-full`} /></label>
            <label className={caixa}><span className={rotuloFiltro}>Período de Visualização</span>
              <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} className={`${inp} w-full cursor-pointer`}>
                {!PERIODOS.some(([v]) => v === periodo) && <option value={periodo}>Personalizado</option>}
                {PERIODOS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
              </select>
            </label>
            <label className={caixa}><span className={rotuloFiltro}>Agrupar por</span>
              <select value={agrupar} onChange={(e) => setAgrupar(e.target.value)} className={`${inp} w-full cursor-pointer`}>{AGRUPAR.map((a) => <option key={a} value={a}>{a}</option>)}</select>
            </label>
            <label className={caixa}><span className={rotuloFiltro}>Produto</span>
              <select value={produto ?? '__dash'} onChange={(e) => setProduto(e.target.value === '__dash' ? null : e.target.value)} className={`${inp} w-full cursor-pointer`}>
                <option value="__dash">Do dashboard</option>
                <option value="">Qualquer</option>
                {products.filter((p) => !p.short_label).map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
              </select>
            </label>
            <label className={caixa}><span className={rotuloFiltro}>Conta de Anúncio</span>
              <select value={conta} onChange={(e) => setConta(e.target.value)} className={`${inp} w-full cursor-pointer`}>
                <option value="">Qualquer</option>
                {(d?.contas || []).map((c) => <option key={c.id} value={c.id}>{c.nome}</option>)}
              </select>
            </label>
          </div>}

          {erro && <p className="px-[14px] pb-4 text-sm text-[#EA5455]">{erro}</p>}
          <div className="overflow-auto max-h-[75vh]">
            <table className="w-full text-[13px] text-[#b4b7bd]">
              <thead className={theadCls}>
                <tr>
                  <ThOrdenavel rotulo={agrupar} {...ordem.props('utm')} />
                  {cols.map((c) => <ThOrdenavel key={c.id} rotulo={c.rotulo} dica={c.dica} alinhar="right" {...ordem.props(c.id)} />)}
                </tr>
              </thead>
              <tbody>
                {!d && !erro && <tr><td colSpan={cols.length + 1} className="py-8 text-center text-[#676d7d]">Carregando…</td></tr>}
                {d && linhas.length === 0 && <tr><td colSpan={cols.length + 1} className="py-8 text-center text-[#676d7d]">Nenhum resultado no período.</td></tr>}
                {linhas.map((l) => {
                  const m = metricas(l);
                  return (
                    <tr key={l.utm} className="border-t border-[#3b4253] hover:bg-white/[0.02]">
                      <td className={`${td} max-w-[320px]`}>
                        <p className="text-[#d0d2d6] truncate" title={l.utm}>{l.utm}</p>
                        {l.nome && <p className="text-[11px] text-[#676d7d] truncate" title={l.nome}>{l.nome}</p>}
                      </td>
                      {cols.map((c) => <td key={c.id} className={`${td} text-right tabular-nums ${c.cor ? c.cor(l, m) : ''}`}>{c.v(l, m)}</td>)}
                    </tr>
                  );
                })}
              </tbody>
              {linhas.length > 0 && (
                <tfoot className={tfootCls}>
                  <tr>
                    <td className={`${td} py-3`}>{linhas.length} resultados</td>
                    {cols.map((c) => <td key={c.id} className={`${td} py-3 text-right tabular-nums`}>{c.v(total, metricas(total))}</td>)}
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

// Página de sempre: mesma tela, com TopBar. O conteúdo puro (UTMsConteudo) entra embutido no dash geral e no do produto.
export default function UTMsPage() {
  return <UTMsConteudo />;
}
