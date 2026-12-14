'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Copy } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { inp } from '@/lib/ui';
import type { FilaResposta, ItemFila, TipoFila } from '@/lib/fila-do-dia';
import { roasReal, sugerir, type Acao } from '@/lib/escala-sugestao';
import { LancarContaNova } from '@/components/dashboard/LancarContaNova';
import {
  AtualizadoHa, BotaoFiltros, btnContorno, btnPrincipal, cartao, CabecalhoCartao, JanelaColunas, MenuEngrenagem,
  rotuloFiltro, td, ThOrdenavel, theadCls, useColunas, useOrdem,
} from '@/components/dashboard/PecasUtmify';
import { useToast } from '@/components/ui/Toast';

// FILA DO DIA no desenho da UTMify (09/11/2026): o que o gestor precisa fazer hoje, numa tabela com a SUGESTÃO
// (escalar · segurar · cortar · corrigir) e o porquê em uma linha (regras em src/lib/escala-sugestao.ts).
// Entra sozinha (tela "Fila do dia") e embutida na tela Escala. Nada muda sozinho: o botão leva à ferramenta.
const TIPOS: Record<TipoFila, { rotulo: string; emoji: string }> = {
  conta_caiu: { rotulo: 'Conta caiu', emoji: '🚨' },
  sem_vender: { rotulo: 'Gastando sem vender', emoji: '🔥' },
  campanha_ruim: { rotulo: 'ROAS baixo', emoji: '📉' },
  reprovado: { rotulo: 'Anúncio reprovado', emoji: '⛔' },
  escalar: { rotulo: 'Pode escalar', emoji: '🚀' },
  conta_nova: { rotulo: 'Conta nova', emoji: '🆕' },
  sem_produto: { rotulo: 'Conta sem produto', emoji: '🔗' },
  conta_erro: { rotulo: 'Erro na conta', emoji: '⚠️' },
};
const ACOES: Record<Acao, { rotulo: string; cls: string; dica: string }> = {
  escalar: { rotulo: 'Escalar', cls: 'bg-[#28C76F]/15 text-[#28C76F]', dica: 'ROAS ≥ 1,20, ≥ 5 conversões e orçamento de ontem ≥ 90% usado; a venda real não está abaixo do empate.' },
  segurar: { rotulo: 'Segurar', cls: 'bg-[#FF9F43]/15 text-[#FF9F43]', dica: 'Não pôr mais verba: ROAS baixo, ou o Google e a venda real não batem.' },
  cortar: { rotulo: 'Cortar', cls: 'bg-[#EA5455]/15 text-[#EA5455]', dica: '≥ R$ 150 em 3 dias sem conversão no Google e sem venda real.' },
  corrigir: { rotulo: 'Corrigir', cls: 'bg-[#00CFE8]/15 text-[#00CFE8]', dica: 'Conta caiu, anúncio reprovado, conta sem produto, erro ou conta nova.' },
};
const COR: Record<number, string> = { 1: 'bg-[#EA5455]', 2: 'bg-[#FF9F43]', 3: 'bg-[#28C76F]' };
const ROTULO_PRIO: Record<number, string> = { 1: 'Urgente', 2: 'Hoje', 3: 'Quando der' };
const NA = 'N/A';
const reais = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const vezes = (v: number | null | undefined) => (v == null ? NA : v.toFixed(2).replace('.', ',') + 'x');
const corRoas = (v: number | null | undefined) => (v == null ? '' : v >= 1 ? 'text-[#28C76F]' : 'text-[#EA5455]');
const botaoAcao = 'px-3 py-1.5 rounded-[5px] border border-[#d0d2d6]/70 text-[12px] font-semibold text-[#d0d2d6] hover:bg-white/5 whitespace-nowrap cursor-pointer';

type Linha = ItemFila & { sug: { acao: Acao; porque: string }; roasR: number | null };
type Col = { id: string; rotulo: string; dica?: string; n: (l: Linha) => number | string | null; v: (l: Linha) => React.ReactNode; cor?: (l: Linha) => string };
const COLS: Col[] = [
  { id: 'prioridade', rotulo: 'Prioridade', n: (l) => -l.prioridade,
    v: (l) => <span className="inline-flex items-center gap-1.5"><span className={`w-2 h-2 rounded-full ${COR[l.prioridade]}`} />{ROTULO_PRIO[l.prioridade]}</span> },
  { id: 'conta', rotulo: 'Conta', n: (l) => l.conta, v: (l) => l.conta },
  { id: 'produto', rotulo: 'Produto', n: (l) => l.produto, v: (l) => l.produto || NA },
  { id: 'gestor', rotulo: 'Gestor', n: (l) => l.gestor, v: (l) => l.gestor || 'sem gestor' },
  { id: 'gasto', rotulo: 'Em jogo', dica: 'Gasto dos 3 últimos dias fechados (conta caiu: 14 dias; erro de conta: 7 dias).', n: (l) => l.gasto, v: (l) => reais(l.gasto) },
  { id: 'vendas', rotulo: 'Vendas reais', dica: 'Vendas principais do webhook nos mesmos 3 dias, ligadas por utm_campaign = id da campanha.', n: (l) => l.vendasReais ?? null, v: (l) => (l.vendasReais == null ? NA : l.vendasReais) },
  { id: 'roasreal', rotulo: 'ROAS real', dica: 'Faturamento real (webhook) ÷ gasto, 3 dias.', n: (l) => l.roasR, v: (l) => vezes(l.roasR), cor: (l) => corRoas(l.roasR) },
  { id: 'roasgoogle', rotulo: 'ROAS Google', dica: 'Valor de conversão que o Google conta ÷ gasto, 3 dias.', n: (l) => l.roasGoogle ?? null, v: (l) => vezes(l.roasGoogle), cor: (l) => corRoas(l.roasGoogle) },
  { id: 'conv', rotulo: 'Conv. Google', n: (l) => l.convGoogle ?? null, v: (l) => (l.convGoogle == null ? NA : Math.round(l.convGoogle)) },
];

export function FilaDoDia({ produtoFixo = null }: { produtoFixo?: string | null }) {
  const toast = useToast();
  const [d, setD] = useState<FilaResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [atualizadoEm, setAtualizadoEm] = useState<Date | null>(null);
  const [gestor, setGestor] = useState<string>('');            // '' = todos, 'sem', ou id
  const [tipo, setTipo] = useState<TipoFila | ''>('');
  const [acao, setAcao] = useState<Acao | ''>('');
  const [busca, setBusca] = useState('');
  const [filtrosAbertos, setFiltrosAbertos] = useState(true);
  const [janelaColunas, setJanelaColunas] = useState(false);
  const [lancar, setLancar] = useState<{ customerId: string; conta: string } | null>(null);   // janela "lançar em conta nova"
  const colunas = useColunas('fila-do-dia', COLS, ['conv']);

  const url = useMemo(() => {
    const q = new URLSearchParams();
    if (produtoFixo) q.set('product_id', produtoFixo);
    if (gestor) q.set('gestor', gestor);
    return `/api/dashboard/fila-do-dia?${q.toString()}`;
  }, [produtoFixo, gestor]);

  const carregar = useCallback(() => {
    setCarregando(true); setErro(null);
    fetchAuthJson<FilaResposta>(url).then((r) => { setD(r); setAtualizadoEm(new Date()); }).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  }, [url]);
  useEffect(() => { carregar(); }, [carregar]);

  const todas: Linha[] = useMemo(() => (d?.itens || []).map((i) => ({ ...i, sug: sugerir(i), roasR: i.vendasReais == null ? null : roasReal(i) })), [d]);
  const contaAcao = useMemo(() => todas.reduce<Record<string, number>>((n, l) => ({ ...n, [l.sug.acao]: (n[l.sug.acao] || 0) + 1 }), {}), [todas]);
  const filtradas = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return todas.filter((l) => (!tipo || l.tipo === tipo) && (!acao || l.sug.acao === acao)
      && (!t || `${l.titulo} ${l.conta} ${l.campanha || ''} ${l.campaignId || ''}`.toLowerCase().includes(t)));
  }, [todas, tipo, acao, busca]);
  const ordem = useOrdem<Linha>((l, c) => (c === 'acao' ? l.sug.acao : c === 'item' ? l.titulo : COLS.find((x) => x.id === c)?.n(l) ?? null));
  // Sem coluna escolhida, fica a ordem da fila: urgente primeiro, maior dinheiro em jogo primeiro.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const linhas = useMemo(() => ordem.ordenar(filtradas), [filtradas, ordem.coluna, ordem.desc]);
  const cols = colunas.ligadas.map((id) => COLS.find((c) => c.id === id)!).filter(Boolean);

  const tot = linhas.reduce((t, l) => ({ gasto: t.gasto + l.gasto, vendas: t.vendas + (l.vendasReais || 0), fat: t.fat + (l.fatReal || 0), conv: t.conv + (l.convGoogle || 0) }), { gasto: 0, vendas: 0, fat: 0, conv: 0 });
  const totalCel: Record<string, React.ReactNode> = { gasto: reais(tot.gasto), vendas: tot.vendas, conv: Math.round(tot.conv) };

  const copiar = (id: string) => void navigator.clipboard?.writeText(id).then(() => toast.success('ID da campanha copiado'), () => toast.error('Não consegui copiar'));
  const exportar = () => {
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const cab = ['Sugestão', 'Item', 'Porquê', 'ID da campanha', ...cols.map((c) => c.rotulo)];
    const corpo = linhas.map((l) => [ACOES[l.sug.acao].rotulo, l.titulo, l.sug.porque, l.campaignId || '', ...cols.map((c) => c.n(l) ?? '')]);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + [cab, ...corpo].map((r) => r.map(esc).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' }));
    a.download = `fila-do-dia-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const colSpan = cols.length + 3;
  return (
    <div className={cartao}>
      <CabecalhoCartao titulo="Fila do dia" subtitulo="O que fazer hoje: escalar, segurar, cortar ou corrigir, com o porquê. Nada muda sozinho."
        dica="Baseado nos 3 últimos dias fechados e nos avisos do Google, com a venda real (webhook) ao lado. Até 12 itens por tipo, o maior dinheiro em jogo primeiro." />

      <div className="flex flex-wrap items-center gap-3 px-[14px] py-[21px] border-b border-[#3b4253]">
        <div className="flex gap-px">
          <MenuEngrenagem onColunas={() => setJanelaColunas(true)} />
          <BotaoFiltros abertos={filtrosAbertos} onTrocar={() => setFiltrosAbertos(!filtrosAbertos)} />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(Object.keys(ACOES) as Acao[]).filter((k) => contaAcao[k]).map((k) => (
            <button key={k} onClick={() => setAcao(acao === k ? '' : k)} title={ACOES[k].dica}
              className={`px-2.5 py-1 rounded-full text-[12px] font-semibold cursor-pointer ${ACOES[k].cls} ${acao && acao !== k ? 'opacity-40' : ''}`}>
              {ACOES[k].rotulo} · {contaAcao[k]}
            </button>
          ))}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-6">
          <AtualizadoHa quando={atualizadoEm} />
          <button onClick={exportar} disabled={!linhas.length} className={btnContorno}>Exportar</button>
          <button onClick={carregar} disabled={carregando} className={btnPrincipal}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
        </div>
      </div>
      <JanelaColunas aberta={janelaColunas} onFechar={() => setJanelaColunas(false)} titulo="Item" todas={COLS} ligadas={colunas.ligadas} onSalvar={colunas.salvar} />

      {filtrosAbertos && (
        <div className="grid gap-x-7 gap-y-4 px-[18px] pt-[14px] pb-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Nome</span>
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Campanha, conta ou id" className={`${inp} w-full`} />
          </label>
          <label className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Sugestão</span>
            <select value={acao} onChange={(e) => setAcao(e.target.value as Acao | '')} className={`${inp} w-full cursor-pointer`}>
              <option value="">Qualquer</option>
              {(Object.keys(ACOES) as Acao[]).map((k) => <option key={k} value={k}>{ACOES[k].rotulo} ({contaAcao[k] || 0})</option>)}
            </select>
          </label>
          <label className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Tipo</span>
            <select value={tipo} onChange={(e) => setTipo(e.target.value as TipoFila | '')} className={`${inp} w-full cursor-pointer`}>
              <option value="">Qualquer</option>
              {(Object.keys(TIPOS) as TipoFila[]).filter((t) => d?.contagem[t]).map((t) => <option key={t} value={t}>{TIPOS[t].rotulo} ({d!.contagem[t]})</option>)}
            </select>
          </label>
          <label className="space-y-1.5 min-w-0"><span className={rotuloFiltro}>Gestor</span>
            <select value={gestor} onChange={(e) => setGestor(e.target.value)} className={`${inp} w-full cursor-pointer`}>
              <option value="">Todos os gestores</option>
              {(d?.gestores || []).map((g) => <option key={g.id} value={String(g.id)}>{g.nome}</option>)}
              <option value="sem">Sem gestor</option>
            </select>
          </label>
        </div>
      )}
      {erro && <p className="px-[14px] pb-4 text-sm text-[#EA5455]">{erro}</p>}

      {d && todas.length === 0 ? (
        <div className="flex items-center gap-3 px-[18px] py-6 border-t border-[#3b4253]">
          <CheckCircle2 className="w-5 h-5 text-[#28C76F]" />
          <p className="text-sm text-[#d0d2d6]">Nada pedindo ação{gestor ? ' para esse gestor' : ''}.</p>
        </div>
      ) : (
        <div className="overflow-auto max-h-[70vh] border-t border-[#3b4253]">
          <table className="w-full text-[13px] text-[#b4b7bd]">
            <thead className={theadCls}>
              <tr>
                <ThOrdenavel rotulo="Sugestão" dica="Escalar · Segurar · Cortar · Corrigir. Passe o mouse no selo para ver a regra." {...ordem.props('acao')} />
                <ThOrdenavel rotulo="Item e porquê" className="min-w-[340px]" {...ordem.props('item')} />
                {cols.map((c) => <ThOrdenavel key={c.id} rotulo={c.rotulo} dica={c.dica} alinhar="right" {...ordem.props(c.id)} />)}
                <th className="py-3.5 px-7 text-[12px] uppercase font-semibold text-[#d0d2d6] text-right">Ação</th>
              </tr>
              {linhas.length > 0 && (
                <tr className="bg-[#283046] text-[#d0d2d6]">
                  <td className={`${td} border-t`}>{NA}</td>
                  <td className={`${td} border-t`}>{linhas.length} item(ns)</td>
                  {cols.map((c) => (
                    <td key={c.id} className={`${td} border-t text-right tabular-nums ${c.id === 'roasreal' && tot.gasto > 0 ? corRoas(tot.fat / tot.gasto) : ''}`}>
                      {c.id === 'roasreal' ? (tot.gasto > 0 ? vezes(tot.fat / tot.gasto) : NA) : totalCel[c.id] ?? NA}
                    </td>
                  ))}
                  <td className={`${td} border-t text-right`}>{NA}</td>
                </tr>
              )}
            </thead>
            <tbody>
              {!d && !erro && <tr><td colSpan={colSpan} className="py-8 text-center text-[#676d7d]">Carregando…</td></tr>}
              {d && !linhas.length && <tr><td colSpan={colSpan} className="py-8 text-center text-[#676d7d]">Nenhum item com estes filtros.</td></tr>}
              {linhas.map((l) => (
                <tr key={l.id} className="border-t border-[#3b4253] hover:bg-white/[0.02]">
                  <td className={td}>
                    <span title={ACOES[l.sug.acao].dica} className={`px-2.5 py-1 rounded-full text-[12px] font-semibold ${ACOES[l.sug.acao].cls}`}>{ACOES[l.sug.acao].rotulo}</span>
                  </td>
                  <td className={`${td} whitespace-normal`}>
                    <p className="text-[#d0d2d6] font-medium"><span className="mr-1.5">{TIPOS[l.tipo].emoji}</span>{l.titulo}</p>
                    <p className="text-[12px] text-[#b4b7bd] leading-snug mt-0.5">{l.sug.porque}</p>
                  </td>
                  {cols.map((c) => <td key={c.id} className={`${td} text-right tabular-nums ${c.cor ? c.cor(l) : ''}`}>{c.v(l)}</td>)}
                  <td className={`${td} text-right`}>
                    <span className="inline-flex items-center gap-2">
                      {l.campaignId && (
                        <button onClick={() => copiar(l.campaignId!)} title="Copiar id da campanha" aria-label="Copiar id da campanha" className="text-[#676d7d] hover:text-white cursor-pointer"><Copy className="w-3.5 h-3.5" /></button>
                      )}
                      {l.acao.modal === 'lancar' && l.acao.customerId
                        ? <button onClick={() => setLancar({ customerId: l.acao.customerId!, conta: l.conta })} className={botaoAcao}>{l.acao.rotulo} →</button>
                        : <Link href={l.acao.href} className={botaoAcao}>{l.acao.rotulo} →</Link>}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {lancar && <LancarContaNova customerId={lancar.customerId} contaLabel={lancar.conta} onFechar={() => setLancar(null)} onFeito={carregar} />}
    </div>
  );
}
