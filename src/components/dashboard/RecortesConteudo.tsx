'use client';

import { useEffect, useMemo, useState } from 'react';
import { RefreshCw, ArrowDown, ArrowUp, AlertTriangle, Info } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { card } from '@/lib/ui';
import { usePeriodo } from '@/contexts/PeriodoContext';
import type { RecortesResposta, AbaRecorte, LinhaRecorte, TipoRecorte } from '@/lib/recortes';

// LUCRO POR RECORTE: onde o dinheiro dos anúncios dá lucro e onde dá prejuízo — por estado, aparelho, hora, dia da semana, idade e sexo.
// Estado, aparelho e hora (e dia) cruzam o gasto do Google com as vendas reais. Idade e sexo NÃO existem na venda: mostram só o que o Google registra.
const brl = (v: number | null | undefined) => (v == null ? '—' : (v < 0 ? '−' : '') + 'R$ ' + Math.abs(Math.round(v)).toLocaleString('pt-BR'));
const num = (v: number | null | undefined) => (v == null ? '—' : Math.round(v).toLocaleString('pt-BR'));
const roasTxt = (v: number | null) => (v == null || !isFinite(v) ? '—' : v.toFixed(2).replace('.', ',') + 'x');
const conv = (v: number) => (Math.round(v * 10) / 10).toLocaleString('pt-BR');

type Aba = 'estado' | 'pais' | 'aparelho' | 'hora' | 'diaSemana' | 'idadeSexo';
const ABAS: [Aba, string][] = [['estado', 'Estado'], ['pais', 'País'], ['aparelho', 'Aparelho'], ['hora', 'Hora do dia'], ['diaSemana', 'Dia da semana'], ['idadeSexo', 'Idade e sexo']];
const chip = (ativo: boolean) => `px-3 py-1.5 rounded-lg text-xs cursor-pointer transition-colors ${ativo ? 'bg-[#005AE3] text-white font-semibold' : 'bg-white/5 text-zinc-300 hover:bg-white/10'}`;

type Coluna = { chave: keyof LinhaRecorte | 'rotulo'; titulo: string; ajuda?: string };
const COL_VENDA: Coluna[] = [
  { chave: 'rotulo', titulo: '' },
  { chave: 'gasto', titulo: 'Gasto' },
  { chave: 'vendas', titulo: 'Vendas', ajuda: 'Vendas reais do rastreamento, ligadas a campanha do Google' },
  { chave: 'faturamento', titulo: 'Faturamento' },
  { chave: 'lucro', titulo: 'Lucro', ajuda: 'Faturamento − gasto − taxa da plataforma de pagamento − impostos ativos' },
  { chave: 'roas', titulo: 'ROAS' },
  { chave: 'cpa', titulo: 'Custo por venda' },
  { chave: 'cliques', titulo: 'Cliques' },
  { chave: 'conversoesGoogle', titulo: 'Conv. no Google', ajuda: 'Conversões que o Google registrou (pode diferir das vendas reais)' },
];
const COL_GOOGLE: Coluna[] = [
  { chave: 'rotulo', titulo: '' },
  { chave: 'gasto', titulo: 'Gasto' },
  { chave: 'cliques', titulo: 'Cliques' },
  { chave: 'impressoes', titulo: 'Impressões' },
  { chave: 'conversoesGoogle', titulo: 'Conv. no Google', ajuda: 'Conversões que o Google registrou' },
  { chave: 'cpa', titulo: 'Custo por conversão' },
];

function celula(c: Coluna, l: LinhaRecorte) {
  switch (c.chave) {
    case 'gasto': case 'faturamento': case 'cpa': return brl(l[c.chave] as number | null);
    case 'lucro': return brl(l.lucro);
    case 'roas': return roasTxt(l.roas);
    case 'conversoesGoogle': return conv(l.conversoesGoogle);
    default: return num(l[c.chave as keyof LinhaRecorte] as number | null);
  }
}

function Tabela({ aba, ordenaInicial }: { aba: AbaRecorte; ordenaInicial?: keyof LinhaRecorte }) {
  const colunas = aba.temVenda ? COL_VENDA : COL_GOOGLE;
  const [ord, setOrd] = useState<{ k: keyof LinhaRecorte | null; desc: boolean }>({ k: ordenaInicial ?? null, desc: true });
  const linhas = useMemo(() => {
    const base = aba.linhas.filter((l) => l.gasto > 0 || (l.vendas || 0) > 0 || l.conversoesGoogle > 0);
    if (!ord.k) return base;
    const k = ord.k;
    return [...base].sort((a, b) => {
      const x = a[k] as number | null, y = b[k] as number | null;
      if (x == null && y == null) return 0;
      if (x == null) return 1;
      if (y == null) return -1;
      return ord.desc ? y - x : x - y;
    });
  }, [aba, ord]);
  if (!linhas.length) return <p className="text-xs text-zinc-500">Sem gasto nem venda neste recorte, neste período.</p>;
  const clicar = (k: Coluna['chave']) => { if (k === 'rotulo') return setOrd({ k: null, desc: true }); setOrd((o) => ({ k, desc: o.k === k ? !o.desc : true })); };
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[12px] tabular-nums">
        <thead>
          <tr className="text-zinc-500">
            {colunas.map((c, i) => (
              <th key={c.titulo || 'nome'} title={c.ajuda} onClick={() => clicar(c.chave)} className={`font-medium py-2 pr-3 cursor-pointer select-none whitespace-nowrap ${i === 0 ? 'text-left' : 'text-right'}`}>
                {c.titulo || 'Recorte'}
                {ord.k === c.chave && (ord.desc ? <ArrowDown className="inline w-3 h-3 ml-0.5" /> : <ArrowUp className="inline w-3 h-3 ml-0.5" />)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => {
            const lucra = aba.temVenda && l.lucro != null && l.lucro > 0 && !l.amostraPequena;
            const perde = aba.temVenda && l.lucro != null && l.lucro < 0 && l.gasto > 0 && !l.amostraPequena;
            return (
              <tr key={l.chave} className={`border-t border-white/[0.05] ${lucra ? 'bg-emerald-500/[0.07]' : perde ? 'bg-red-500/[0.07]' : ''} ${l.amostraPequena ? 'text-zinc-500' : 'text-zinc-200'}`}>
                {colunas.map((c, i) => (
                  <td key={c.titulo || 'nome'} className={`py-1.5 pr-3 whitespace-nowrap ${i === 0 ? 'text-left font-medium' : 'text-right'} ${c.chave === 'lucro' ? (lucra ? 'text-emerald-400 font-semibold' : perde ? 'text-red-400 font-semibold' : '') : ''}`}>
                    {i === 0 ? <>{l.rotulo}{l.amostraPequena && <span className="ml-2 text-[10px] text-zinc-600 font-normal">poucos dados</span>}</> : celula(c, l)}
                  </td>
                ))}
              </tr>
            );
          })}
          <tr className="border-t border-white/15 text-zinc-100 font-semibold">
            {colunas.map((c, i) => <td key={c.titulo || 'nome'} className={`py-2 pr-3 whitespace-nowrap ${i === 0 ? 'text-left' : 'text-right'}`}>{i === 0 ? 'Total' : celula(c, aba.total)}</td>)}
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Cartao({ titulo, valor, cor }: { titulo: string; valor: string; cor?: string }) {
  return (
    <div className="bg-white/[0.03] border border-white/8 rounded-lg px-3 py-2 min-w-[120px]">
      <p className="text-[10px] uppercase tracking-wide text-zinc-500">{titulo}</p>
      <p className={`text-base font-semibold tabular-nums ${cor || 'text-zinc-100'}`}>{valor}</p>
    </div>
  );
}

export function RecortesConteudo({ produtoFixo = null }: { produtoFixo?: string | null }) {
  const { periodo } = usePeriodo(); // período global do painel
  const [produto, setProduto] = useState<string>('');
  const [aba, setAba] = useState<Aba>('estado');
  const [d, setD] = useState<RecortesResposta | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [contasAbertas, setContasAbertas] = useState(false);
  const prod = produtoFixo || produto;

  const carregar = (atualizar = false) => {
    setCarregando(true); setErro(null);
    fetchAuthJson<RecortesResposta>(`/api/dashboard/recortes?range=${periodo}${prod ? '&product_id=' + encodeURIComponent(prod) : ''}${atualizar ? '&atualizar=1' : ''}`)
      .then(setD).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  };
  useEffect(() => { carregar(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, [periodo, prod]);

  const ref = d?.abas.estado.total;
  const tipo: Record<Exclude<Aba, 'idadeSexo'>, TipoRecorte> = { estado: 'estado', pais: 'pais', aparelho: 'aparelho', hora: 'hora', diaSemana: 'diaSemana' };

  return (
    <div className="space-y-4">
      <div className={`${card} space-y-3`}>
        <div className="flex flex-wrap items-center gap-2">
          {ABAS.map(([k, nome]) => <button key={k} onClick={() => setAba(k)} className={chip(aba === k)}>{nome}</button>)}
          {!produtoFixo && (
            <select value={produto} onChange={(e) => setProduto(e.target.value)} className="bg-[#161D31] border border-white/10 rounded-lg text-xs text-zinc-200 px-2 py-1.5 ml-2">
              <option value="">Todos os produtos</option>
              {(d?.produtos || []).map((p) => <option key={p} value={p}>{p}</option>)}
            </select>
          )}
          <button onClick={() => carregar()} title="Recarregar" className="p-1 rounded text-zinc-500 hover:text-zinc-200 cursor-pointer ml-auto"><RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} /></button>
        </div>
        <p className="text-[11px] text-zinc-500">
          {d ? `${d.periodo.desde.split('-').reverse().join('/')} a ${d.periodo.ate.split('-').reverse().join('/')}` : 'Carregando…'} · período do painel (mude no topo)
          {d ? ` · lucro = vendas ligadas a campanha do Google − gasto − taxas · lido do Google ${d.operacoesGoogle > 0 ? `agora (${d.operacoesGoogle} consultas)` : 'do que já estava guardado hoje'}` : ''}
          {' · '}<button onClick={() => { if (window.confirm('Reler Estado, Aparelho, Idade e Sexo no Google agora? Gasta 4 consultas por conta (da cota diária do Google).')) carregar(true); }} className="underline hover:text-zinc-300 cursor-pointer">Atualizar do Google</button>
        </p>
      </div>

      {erro && <p className="text-xs text-red-400">{erro}</p>}
      {!d && !erro && <p className="text-xs text-zinc-500">Carregando…</p>}

      {d && ref && (
        <div className="flex flex-wrap gap-2">
          <Cartao titulo="Gasto" valor={brl(d.gastoTotal)} />
          <Cartao titulo="Vendas" valor={num(d.vendas.total)} />
          <Cartao titulo="Faturamento" valor={brl(d.vendas.faturamento)} />
          <Cartao titulo="Lucro" valor={brl(d.resumo.lucro)} cor={d.resumo.lucro >= 0 ? 'text-emerald-400' : 'text-red-400'} />
          <Cartao titulo="ROAS" valor={roasTxt(d.resumo.roas)} />
        </div>
      )}

      {d && d.avisos.length > 0 && (
        <div className="space-y-1.5">
          {d.avisos.map((a, i) => (
            <p key={i} className={`text-[12px] flex gap-2 items-start rounded-lg px-3 py-2 ${a.nivel === 'atencao' ? 'bg-amber-500/10 text-amber-200' : 'bg-white/[0.03] text-zinc-400'}`}>
              {a.nivel === 'atencao' ? <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> : <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />}<span>{a.texto}</span>
            </p>
          ))}
        </div>
      )}

      {d && aba !== 'idadeSexo' && (
        <div className={`${card} space-y-2`}>
          <p className="text-[11px] text-zinc-500">{d.abas[tipo[aba]].nota}</p>
          <p className="text-[11px] text-zinc-600">Verde = dá lucro · vermelho = dá prejuízo · clique no título da coluna para ordenar.</p>
          <Tabela key={aba} aba={d.abas[tipo[aba]]} ordenaInicial={aba === 'estado' || aba === 'pais' || aba === 'aparelho' ? 'lucro' : undefined} />
        </div>
      )}

      {d && aba === 'idadeSexo' && (
        <div className="space-y-4">
          <p className="text-[12px] rounded-lg px-3 py-2 bg-amber-500/10 text-amber-200 flex gap-2 items-start">
            <AlertTriangle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
            <span>A venda não guarda a idade nem o sexo de quem comprou. Aqui aparece só o que o Google registrou (gasto, cliques e conversões dele). Não dá para calcular lucro por idade ou por sexo.</span>
          </p>
          <div className={`${card} space-y-2`}><p className="text-sm font-semibold text-zinc-100">Idade</p><Tabela aba={d.abas.idade} /></div>
          <div className={`${card} space-y-2`}><p className="text-sm font-semibold text-zinc-100">Sexo</p><Tabela aba={d.abas.sexo} /></div>
        </div>
      )}

      {d && d.contas.length > 0 && (
        <div className={`${card} space-y-2`}>
          <button onClick={() => setContasAbertas((v) => !v)} className="text-xs text-zinc-300 hover:text-white cursor-pointer text-left">
            {contasAbertas ? '▾' : '▸'} Contas com gasto neste período ({d.contas.length})
          </button>
          {contasAbertas && (
            <ul className="text-[12px] space-y-1">
              {d.contas.map((c) => (
                <li key={c.customerId} className="flex gap-3 text-zinc-300">
                  <span className="w-40 truncate">{c.rotulo}</span>
                  <span className="w-20 tabular-nums text-right">{brl(c.gasto)}</span>
                  <span className={c.situacao === 'lida' || c.situacao === 'cache' ? 'text-zinc-500' : 'text-amber-300'}>
                    {c.situacao === 'lida' ? 'lida no Google agora' : c.situacao === 'cache' ? 'lida hoje (guardada)' : c.situacao === 'nao_conectada' ? 'conta não conectada: sem estado, aparelho, idade e sexo' : c.situacao === 'suspensa' ? 'conta suspensa ou sem permissão: sem estado, aparelho, idade e sexo' : `erro ao ler: ${c.detalhe || ''}`}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
