'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';
import { barraCamp, btnBarra, caixaCamp, campoCamp, cartaoCamp, corNegativo, corPositivo, DireitaBarra, filtrosCamp, grupoBarra, icBarra, Interruptor, nomeCamp, rotuloFiltroCamp, subCamp, tabelaCamp, tdCamp, tdNum, ThCamp, totCamp, trCamp } from '@/components/dashboard/PecasUtmify';
import { fetchAuthJson } from '@/lib/auth';
import { brl as brlCent, inp } from '@/lib/ui';

// Grupos de anúncio, anúncios e palavras-chave: direto do Google (consulta ao vivo) + vendas reais ligadas pela UTM
// (utm_medium = grupo, utm_content = anúncio, utm_term = palavra).
// Desenho da UTMify (conferido na tela /google?level=adgroup|ad em 09/11/2026): mesma barra, filtros em linha e a mesma
// ordem de colunas da aba Campanhas (Status, Nome, Tipo, Gastos, Faturamento, ROI, Vendas, ROAS, Lucro, CPA, Margem,
// CPC, CTR, CPM, Impressões, Cliques) com TOTAIS no rodapé. Orçamento e CPA desejado não existem no grupo/anúncio
// (a UTMify mostra N/A) e ficam de fora. Status é só leitura: o painel não tem rota para pausar grupo ou anúncio do Google.

export type NivelDetalhe = 'grupos' | 'anuncios' | 'palavras';
type Linha = {
  id: string; nome: string; detalhe: string; status: string; campanhaId: string; campanha: string; conta: string; grupo: string;
  spend: number; impressions: number; clicks: number; ctr: number; cpc: number; vendas: number; receita: number;
  cpa: number | null; roas: number | null; lucro: number;
};
type Resposta = { linhas: Linha[]; erros: string[]; contas: number };

const TITULO: Record<NivelDetalhe, { um: string; titulo: string; varios: string; utm: string }> = {
  grupos: { um: 'grupo', titulo: 'Grupo', varios: 'grupos', utm: 'utm_medium' },
  anuncios: { um: 'anúncio', titulo: 'Anúncio', varios: 'anúncios', utm: 'utm_content' },
  palavras: { um: 'palavra-chave', titulo: 'Palavra-chave', varios: 'palavras-chave', utm: 'utm_term' },
};
const CORRESP: Record<string, string> = { exact: 'exata', phrase: 'frase', broad: 'ampla' };
const POR_PAGINA = 100;
const NA = 'N/A';

const num = (v: number) => v.toLocaleString('pt-BR');
const pct = (v: number | null) => (v == null ? NA : `${v.toFixed(2).replace('.', ',')}%`);
const dec = (v: number) => v.toFixed(2).replace('.', ',');
const razao = (v: number | null) => <span className={v != null && v >= 1 ? corPositivo : corNegativo}>{v == null ? NA : dec(v)}</span>;
const dinheiro = (v: number, cor = false) => <span className={cor ? (v > 0 ? corPositivo : v < 0 ? corNegativo : '') : ''}>{brlCent(v)}</span>;

type Total = { spend: number; impressions: number; clicks: number; vendas: number; receita: number; lucro: number; cpa: number | null; roas: number | null; ctr: number | null; cpc: number | null; cpm: number | null; margem: number | null };
type Col = { id: string; rotulo: string; dica?: string; valor: (l: Linha) => number; celula: (l: Linha) => React.ReactNode; total: (t: Total) => React.ReactNode };

const somar = (ls: Linha[]): Total => {
  const spend = ls.reduce((s, l) => s + l.spend, 0), receita = ls.reduce((s, l) => s + l.receita, 0);
  const vendas = ls.reduce((s, l) => s + l.vendas, 0), clicks = ls.reduce((s, l) => s + l.clicks, 0), impressions = ls.reduce((s, l) => s + l.impressions, 0);
  return {
    spend, receita, vendas, clicks, impressions, lucro: receita - spend,
    cpa: vendas > 0 ? spend / vendas : null, roas: spend > 0 ? receita / spend : null,
    ctr: impressions > 0 ? (clicks / impressions) * 100 : null, cpc: clicks > 0 ? spend / clicks : null,
    cpm: impressions > 0 ? (spend / impressions) * 1000 : null, margem: receita > 0 ? ((receita - spend) / receita) * 100 : null,
  };
};

export function DetalheCampanhas({ nivel, dateRange, pq }: { nivel: NivelDetalhe; dateRange: string; pq: string }) {
  const [dados, setDados] = useState<Resposta | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [atualizadoEm, setAtualizadoEm] = useState<number | null>(null);
  const [busca, setBusca] = useState('');
  const [conta, setConta] = useState('');
  const [status, setStatus] = useState<'todos' | 'ativos' | 'pausados'>('todos');
  const [soVendas, setSoVendas] = useState(false);
  const [ordem, setOrdem] = useState<{ col: string; desc: boolean }>({ col: 'status', desc: false });
  const [pagina, setPagina] = useState(0);
  const pedido = useRef(0);
  const t = TITULO[nivel];

  // forcar = botão "Atualizar": o servidor guarda a leitura do Google por 10 min; com atualizar=1 ele lê de novo.
  const load = useCallback((forcar = false) => {
    const meu = ++pedido.current;
    setErr(null); setCarregando(true);
    fetchAuthJson<Resposta>(`/api/dashboard/campaigns/detalhe?nivel=${nivel}&range=${dateRange}${pq}${forcar ? '&atualizar=1' : ''}`)
      .then((d) => { if (meu === pedido.current) { setDados(d); setAtualizadoEm(Date.now()); } })
      .catch((e) => { if (meu === pedido.current) setErr(String(e?.message || e)); })
      .finally(() => { if (meu === pedido.current) setCarregando(false); });
  }, [nivel, dateRange, pq]);
  useEffect(() => { setDados(null); setPagina(0); load(); }, [load]);

  const COLS: Col[] = [
    { id: 'spend', rotulo: 'Gastos', valor: (l) => l.spend, celula: (l) => dinheiro(l.spend), total: (s) => dinheiro(s.spend) },
    { id: 'receita', rotulo: 'Faturamento', valor: (l) => l.receita, celula: (l) => dinheiro(l.receita), total: (s) => dinheiro(s.receita) },
    { id: 'roi', rotulo: 'ROI', dica: 'Faturamento ÷ gasto (como a UTMify mostra).', valor: (l) => l.roas ?? -1, celula: (l) => razao(l.spend > 0 ? l.roas ?? 0 : 0), total: (s) => razao(s.roas) },
    { id: 'vendas', rotulo: 'Vendas', dica: `Vendas reais da plataforma de pagamento ligadas pelo ${t.utm} do link do anúncio.`, valor: (l) => l.vendas, celula: (l) => String(l.vendas), total: (s) => String(s.vendas) },
    { id: 'roas', rotulo: 'ROAS', dica: 'Faturamento ÷ gasto.', valor: (l) => l.roas ?? -1, celula: (l) => razao(l.spend > 0 ? l.roas ?? 0 : 0), total: (s) => razao(s.roas) },
    { id: 'lucro', rotulo: 'Lucro', dica: 'Faturamento − gasto, antes de taxa e imposto.', valor: (l) => l.lucro, celula: (l) => dinheiro(l.lucro, true), total: (s) => dinheiro(s.lucro, true) },
    { id: 'cpa', rotulo: 'CPA', dica: 'Gasto ÷ vendas reais.', valor: (l) => l.cpa ?? Number.POSITIVE_INFINITY, celula: (l) => (l.cpa == null ? NA : brlCent(l.cpa)), total: (s) => (s.cpa == null ? NA : brlCent(s.cpa)) },
    { id: 'margem', rotulo: 'Margem', dica: '(Faturamento − gasto) ÷ faturamento.', valor: (l) => (l.receita > 0 ? (l.lucro / l.receita) * 100 : Number.NEGATIVE_INFINITY),
      celula: (l) => pct(l.receita > 0 ? (l.lucro / l.receita) * 100 : 0), total: (s) => pct(s.margem) },
    { id: 'cpc', rotulo: 'CPC', dica: 'Custo por clique.', valor: (l) => l.cpc, celula: (l) => (l.clicks ? brlCent(l.cpc) : NA), total: (s) => (s.cpc == null ? NA : brlCent(s.cpc)) },
    { id: 'ctr', rotulo: 'CTR', dica: 'Cliques ÷ impressões.', valor: (l) => l.ctr, celula: (l) => pct(l.ctr), total: (s) => pct(s.ctr) },
    { id: 'cpm', rotulo: 'CPM', dica: 'Custo por mil impressões.', valor: (l) => (l.impressions ? (l.spend / l.impressions) * 1000 : 0),
      celula: (l) => (l.impressions ? brlCent((l.spend / l.impressions) * 1000) : NA), total: (s) => (s.cpm == null ? NA : brlCent(s.cpm)) },
    { id: 'impressions', rotulo: 'Impressões', valor: (l) => l.impressions, celula: (l) => num(l.impressions), total: (s) => num(s.impressions) },
    { id: 'clicks', rotulo: 'Cliques', valor: (l) => l.clicks, celula: (l) => num(l.clicks), total: (s) => num(s.clicks) },
  ];
  const tipoDe = (l: Linha) => (nivel === 'palavras' ? CORRESP[l.detalhe] || l.detalhe || NA : l.detalhe || NA);

  const visiveis = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const v = (dados?.linhas || []).filter((l) => {
      if (status === 'ativos' && l.status !== 'ENABLED') return false;
      if (status === 'pausados' && l.status === 'ENABLED') return false;
      if (conta && l.conta !== conta) return false;
      if (soVendas && l.vendas === 0) return false;
      if (q && !`${l.nome} ${l.campanha} ${l.grupo} ${l.conta}`.toLowerCase().includes(q)) return false;
      return true;
    });
    const def = COLS.find((c) => c.id === ordem.col);
    return [...v].sort((a, b) => {
      if (ordem.col === 'status') return (a.status === 'ENABLED' ? 0 : 1) - (b.status === 'ENABLED' ? 0 : 1) || b.spend - a.spend;
      if (ordem.col === 'nome') { const r = a.nome.localeCompare(b.nome); return ordem.desc ? -r : r; }
      const r = (def?.valor(a) ?? 0) - (def?.valor(b) ?? 0);
      return ordem.desc ? -r : r;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dados, busca, status, conta, soVendas, ordem, nivel]);

  const total = useMemo(() => somar(visiveis), [visiveis]);
  const paginas = Math.max(1, Math.ceil(visiveis.length / POR_PAGINA));
  const pag = Math.min(pagina, paginas - 1);
  const daPagina = visiveis.slice(pag * POR_PAGINA, (pag + 1) * POR_PAGINA);
  const semVendasLigadas = !!dados && dados.linhas.length > 0 && dados.linhas.every((l) => l.vendas === 0);
  const ordenar = (col: string) => setOrdem((o) => ({ col, desc: o.col === col ? !o.desc : col !== 'nome' }));
  const filtro = (f: () => void) => { f(); setPagina(0); };

  const exportar = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const cab = ['Status', t.titulo, 'Campanha', 'Grupo', 'Conta', 'Tipo', ...COLS.map((c) => c.rotulo)];
    const corpo = visiveis.map((l) => [l.status === 'ENABLED' ? 'Ativo' : l.status === 'PAUSED' ? 'Pausado' : l.status, l.nome, l.campanha, l.grupo, l.conta, tipoDe(l), ...COLS.map((c) => c.valor(l))]);
    const csv = [cab, ...corpo].map((r) => r.map(esc).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = `google-${nivel}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-4">
      <div className={cartaoCamp}>
        <div className={barraCamp}>
          <div className="flex items-center gap-[35px]">
            <div className={grupoBarra}>
              <button onClick={exportar} disabled={!visiveis.length} title="Exportar CSV" aria-label="Exportar CSV" className={`${btnBarra} rounded-[5px]`}><Upload className={icBarra} /></button>
            </div>
            <label className="flex items-center gap-2 text-[14px] text-[#b4b7bd] cursor-pointer">
              <input type="checkbox" checked={soVendas} onChange={(e) => filtro(() => setSoVendas(e.target.checked))} className={caixaCamp} /> só com venda
            </label>
          </div>
          <DireitaBarra pagina={pag} porPagina={POR_PAGINA} total={visiveis.length} onIr={setPagina}
            quando={atualizadoEm == null ? null : new Date(atualizadoEm)} carregando={carregando} onAtualizar={() => load(true)} />
        </div>

        <div className={`${filtrosCamp} grid-cols-1 sm:grid-cols-2 lg:grid-cols-4`}>
          <label><span className={rotuloFiltroCamp}>Nome do {t.titulo}</span><input value={busca} onChange={(e) => filtro(() => setBusca(e.target.value))} placeholder="Filtrar por nome, campanha ou conta" className={`${inp} ${campoCamp} w-full`} /></label>
          <label><span className={rotuloFiltroCamp}>Status do {t.titulo}</span>
            <select value={status} onChange={(e) => filtro(() => setStatus(e.target.value as typeof status))} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
              <option value="todos">Qualquer</option><option value="ativos">Ativos</option><option value="pausados">Pausados</option>
            </select>
          </label>
          <div><span className={rotuloFiltroCamp}>Período de Visualização</span><SeletorPeriodo className={`${inp} ${campoCamp} w-full`} /></div>
          <label><span className={rotuloFiltroCamp}>Conta de Anúncio</span>
            <select value={conta} onChange={(e) => filtro(() => setConta(e.target.value))} className={`${inp} ${campoCamp} w-full cursor-pointer`}>
              <option value="">Qualquer</option>
              {[...new Set((dados?.linhas || []).map((l) => l.conta))].sort().map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </label>
        </div>

        {(err || (dados && dados.erros.length > 0) || semVendasLigadas) && (
          <div className="px-[18px] pb-[14px] space-y-1">
            {err && <p className="text-xs text-[#EE4542]">{err}</p>}
            {dados && dados.erros.length > 0 && (
              <p className="text-xs text-[#e38e37]">{dados.erros.length} conta(s) não responderam: {dados.erros.slice(0, 3).join(' · ')}{dados.erros.length > 3 ? ' …' : ''}</p>
            )}
            {semVendasLigadas && (
              <p className="text-xs text-[#b4b7bd]">
                Nenhuma venda ficou ligada a {t.varios} neste período. Elas só aparecem quando o link do anúncio leva o <b>{t.utm}</b> (modelo de UTM da TAG TrueTrack); gasto, cliques e CTR vêm direto do Google.
              </p>
            )}
          </div>
        )}

        <div className="overflow-auto max-h-[78vh] rounded-b-md">
          <table className={tabelaCamp}>
            <thead className="sticky top-0 z-10">
              <tr>
                <ThCamp rotulo="Status" ativo={ordem.col === 'status'} desc={ordem.desc} onClick={() => setOrdem({ col: 'status', desc: false })} className="sticky left-0 z-20 w-[127px] min-w-[127px]" />
                <ThCamp rotulo={t.titulo} ativo={ordem.col === 'nome'} desc={ordem.desc} onClick={() => ordenar('nome')} className="sticky left-[127px] z-20 min-w-[240px]" />
                <ThCamp rotulo={nivel === 'palavras' ? 'Correspondência' : 'Tipo'} />
                {COLS.map((c) => <ThCamp key={c.id} rotulo={c.rotulo} title={c.dica} ativo={ordem.col === c.id} desc={ordem.desc} onClick={() => ordenar(c.id)} />)}
              </tr>
            </thead>
            <tbody>
              {!dados && !err && <tr><td colSpan={COLS.length + 3} className="py-8 text-center text-[#676d7d]">Buscando {t.varios} no Google Ads… (uma consulta por conta, pode levar alguns segundos)</td></tr>}
              {dados && visiveis.length === 0 && (
                <tr><td colSpan={COLS.length + 3} className="py-8 text-center text-[#676d7d]">
                  {dados.linhas.length === 0 && nivel === 'palavras' ? 'Nenhuma palavra-chave teve impressão neste período. Campanhas de Demand Gen, Vídeo e Performance Max não usam palavras-chave; só as de Pesquisa.' : `Nenhum ${t.um} com estes filtros neste período.`}
                </td></tr>
              )}
              {daPagina.map((l) => {
                const ativo = l.status === 'ENABLED';
                return (
                  <tr key={`${l.conta}:${l.campanhaId}:${l.grupo}:${l.id}`} className={trCamp}>
                    <td className={`${tdCamp} sticky left-0 z-[5] w-[127px] min-w-[127px] bg-[#283046]`}>
                      <Interruptor ligado={ativo} soLeitura title={`${ativo ? 'Ativo' : l.status === 'REMOVED' ? 'Removido' : 'Pausado'} no Google (mude no Google Ads)`} />
                    </td>
                    <td className={`${tdCamp} sticky left-[127px] z-[5] min-w-[240px] max-w-[320px] bg-[#283046] shadow-[4px_0_6px_-4px_rgba(0,0,0,0.45)]`}>
                      <p className={nomeCamp} title={l.nome}>{l.nome}</p>
                      <span className={`${subCamp} truncate`} title={`${l.conta} · ${l.campanha}${l.grupo ? ' › ' + l.grupo : ''}`}>{l.campanha}{l.grupo ? ` › ${l.grupo}` : ''} · {l.conta}</span>
                    </td>
                    <td className={`${tdCamp} whitespace-nowrap`}>{tipoDe(l)}</td>
                    {COLS.map((c) => <td key={c.id} className={tdNum}>{c.celula(l)}</td>)}
                  </tr>
                );
              })}
            </tbody>
            {visiveis.length > 0 && (
              <tfoot className="sticky bottom-0 z-10">
                <tr>
                  <td className={`${totCamp} sticky left-0 z-20`}>N/A</td>
                  <td className={`${totCamp} sticky left-[127px] z-20`}>{visiveis.length} {visiveis.length === 1 ? t.um : t.varios}</td>
                  <td className={totCamp}>{new Set(visiveis.map((l) => l.detalhe)).size} tipos</td>
                  {COLS.map((c) => <td key={c.id} className={`${totCamp} text-right`}>{c.total(total)}</td>)}
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
      <p className="text-[11px] text-[#676d7d]">
        Gasto, impressões e cliques vêm do Google Ads (só {t.varios} com impressão no período). Vendas, CPA, ROAS e lucro são os reais da plataforma de pagamento, ligados pelo {t.utm}.
      </p>
    </div>
  );
}
