'use client';

import { useEffect, useMemo, useState } from 'react';
import { Ban, ExternalLink, RefreshCw, MapPin, Info } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { useProduct } from '@/contexts/ProductContext';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl, card } from '@/lib/ui';

/**
 * Onde o anúncio apareceu: canais do YouTube, vídeos, apps e sites em que cada campanha gastou.
 * Só gasto, cliques, impressões, CTR e as conversões que a conta do Google registra. Venda por canal não existe
 * em Demand Gen (o Google não informa): a tela diz isso em vez de inventar número.
 * O botão "Excluir" cria o critério negativo no Google Ads (na campanha, ou na conta inteira), com confirmação na própria tela.
 */

type Item = {
  chave: string; customerId: string; conta: string; campaignId: string; campanha: string; tipoCampanha: string; produto: string | null;
  tipo: string; id: string; nome: string; url: string; canalDoVideo: string | null;
  gasto: number; cliques: number; impressoes: number; ctr: number; cpc: number | null; conversoesGoogle: number; valorConversoesGoogle: number;
  excluido: boolean;
};
type Dados = {
  itens: Item[];
  campanhas: { customerId: string; campaignId: string; nome: string; conta: string; produto: string | null; gasto: number }[];
  contas: { customerId: string; label: string; lida: boolean }[];
  erros: string[];
  totais: { gasto: number; cliques: number; impressoes: number; conversoesGoogle: number };
  tipos: Record<string, string>;
  avisoVendas: string;
  lidoEm: string;
  period: { startDate: string; endDate: string; days: number };
};

type Coluna = 'gasto' | 'cliques' | 'impressoes' | 'ctr' | 'cpc' | 'conversoesGoogle';
const COLUNAS: { id: Coluna; titulo: string }[] = [
  { id: 'gasto', titulo: 'Gasto' }, { id: 'impressoes', titulo: 'Impressões' }, { id: 'cliques', titulo: 'Cliques' },
  { id: 'ctr', titulo: 'CTR' }, { id: 'cpc', titulo: 'CPC' }, { id: 'conversoesGoogle', titulo: 'Conv. (Google)' },
];
const SELO: Record<string, string> = {
  YOUTUBE_CHANNEL: 'bg-red-500/15 text-red-300', YOUTUBE_VIDEO: 'bg-red-500/10 text-red-200/80',
  WEBSITE: 'bg-sky-500/15 text-sky-300', MOBILE_APPLICATION: 'bg-emerald-500/15 text-emerald-300',
};
const num = (v: number) => Math.round(v || 0).toLocaleString('pt-BR');
const pct = (v: number) => `${(v || 0).toFixed(2).replace('.', ',')}%`;
const linkDe = (p: Item) => {
  if (p.tipo === 'YOUTUBE_CHANNEL') return `https://www.youtube.com/channel/${p.id}`;
  if (p.tipo === 'YOUTUBE_VIDEO') return `https://youtu.be/${p.id}`;
  if (p.tipo === 'MOBILE_APPLICATION') return p.url ? `https://${p.url.replace(/^https?:\/\//, '')}` : null;
  return p.url ? `https://${p.url.replace(/^https?:\/\//, '')}` : p.id.includes('.') ? `https://${p.id}` : null;
};
/** Excluir youtube.com/google.com inteiros derrubaria a entrega: a tela nem oferece. */
const podeExcluir = (p: Item) => !(p.tipo === 'WEBSITE' && /(^|\.)(youtube\.com|google\.com|youtu\.be)$/.test(p.id.replace(/^https?:\/\//, '').split('/')[0]));

export default function PosicionamentosPage() {
  const { periodo } = usePeriodo();
  const { pq, activeProduct } = useProduct();
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [conta, setConta] = useState('');
  const [campanha, setCampanha] = useState('');
  const [tipo, setTipo] = useState('TODOS');
  const [busca, setBusca] = useState('');
  const [soSemConversao, setSoSemConversao] = useState(false);
  const [ordem, setOrdem] = useState<{ col: Coluna; desc: boolean }>({ col: 'gasto', desc: true });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [confirmando, setConfirmando] = useState<{ itens: Item[]; nivel: 'campanha' | 'conta' } | null>(null);
  const [excluindo, setExcluindo] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const carregar = (atualizar = false) => {
    setCarregando(true);
    setErro(null);
    fetchAuthJson<Dados>(`/api/google-ads/posicionamentos?range=${periodo}${conta ? `&account=${conta}` : ''}${pq}${atualizar ? '&atualizar=1' : ''}`)
      .then((x) => { setD(x); setSel(new Set()); })
      .catch((e) => setErro(e.message))
      .finally(() => setCarregando(false));
  };
  useEffect(() => { carregar(); }, [periodo, conta, pq]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setCampanha(''); }, [conta, activeProduct?.id]);

  const campanhasDaConta = useMemo(() => (d?.campanhas ?? []).filter((c) => !conta || c.customerId === conta), [d, conta]);
  const tiposVistos = useMemo(() => Array.from(new Set((d?.itens ?? []).map((p) => p.tipo))), [d]);

  const lista = useMemo(() => {
    let l = d?.itens ?? [];
    if (campanha) l = l.filter((p) => p.campaignId === campanha);
    if (tipo !== 'TODOS') l = l.filter((p) => p.tipo === tipo);
    if (soSemConversao) l = l.filter((p) => p.conversoesGoogle === 0);
    if (busca.trim()) {
      const b = busca.trim().toLowerCase();
      l = l.filter((p) => p.nome.toLowerCase().includes(b) || p.id.toLowerCase().includes(b) || p.campanha.toLowerCase().includes(b) || p.conta.toLowerCase().includes(b));
    }
    const dir = ordem.desc ? -1 : 1;
    return [...l].sort((a, b) => ((Number(a[ordem.col] ?? -1) - Number(b[ordem.col] ?? -1)) * dir));
  }, [d, campanha, tipo, soSemConversao, busca, ordem]);

  const totais = useMemo(() => lista.reduce((a, p) => ({ gasto: a.gasto + p.gasto, cliques: a.cliques + p.cliques, impressoes: a.impressoes + p.impressoes, conv: a.conv + p.conversoesGoogle }), { gasto: 0, cliques: 0, impressoes: 0, conv: 0 }), [lista]);
  const selecionaveis = lista.filter((p) => !p.excluido && podeExcluir(p));
  const selecionados = selecionaveis.filter((p) => sel.has(p.chave));

  const ordenarPor = (col: Coluna) => setOrdem((o) => (o.col === col ? { col, desc: !o.desc } : { col, desc: true }));
  const alternar = (chave: string) => setSel((s) => { const n = new Set(s); if (n.has(chave)) n.delete(chave); else n.add(chave); return n; });
  const alternarTodos = () => setSel((s) => (s.size === selecionaveis.length ? new Set() : new Set(selecionaveis.map((p) => p.chave))));

  const excluir = async () => {
    if (!confirmando) return;
    setExcluindo(true);
    setMsg(null);
    const itens = confirmando.itens.map((p) => ({ customer_id: p.customerId, campaign_id: p.campaignId, tipo: p.tipo, id: p.id, nome: p.nome, nivel: confirmando.nivel }));
    let ok = 0, falhas: string[] = [];
    for (let i = 0; i < itens.length; i += 30) {
      const res = await fetchAuth('/api/google-ads/posicionamentos', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ itens: itens.slice(i, i + 30) }) });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) { falhas.push(b.error || `erro ${res.status}`); continue; }
      for (const r of b.resultados || []) { if (r.ok) ok++; else falhas.push(r.erro); }
    }
    setExcluindo(false);
    setConfirmando(null);
    setSel(new Set());
    setMsg(`${ok} exclusão(ões) feita(s) no Google Ads${falhas.length ? `; ${falhas.length} com erro: ${falhas.slice(0, 3).join(' · ')}` : ''}. Para desfazer: Tráfego de Robô → Exclusão automática.`);
    // Marca como excluído na tela sem gastar cota de novo (a leitura fica guardada 24 h).
    if (ok && d) {
      const feitas = new Set(confirmando.itens.map((p) => p.chave));
      const contasFeitas = new Set(confirmando.nivel === 'conta' ? confirmando.itens.map((p) => `${p.customerId}|${p.id}`) : []);
      setD({ ...d, itens: d.itens.map((p) => (feitas.has(p.chave) || contasFeitas.has(`${p.customerId}|${p.id}`) ? { ...p, excluido: true } : p)) });
    }
  };

  const lidas = d?.contas.filter((c) => c.lida).length ?? 0;

  return (
    <div className="flex flex-col min-h-full">
      <TopBar title="Onde o anúncio apareceu" subtitle="Canais do YouTube, vídeos, apps e sites em que cada campanha gastou — e o botão para excluir os que só gastam" filtraProduto />
      <div className="flex-1 p-4 md:p-6 space-y-4">
        {/* Filtros */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select value={conta} onChange={(e) => setConta(e.target.value)} className="bg-[#283046] border border-white/10 rounded-lg px-2.5 py-1.5 text-zinc-200 max-w-[220px]">
            <option value="">Todas as contas{d ? ` (${lidas}/${d.contas.length} lidas)` : ''}</option>
            {(d?.contas ?? []).map((c) => <option key={c.customerId} value={c.customerId}>{c.label}{c.lida ? '' : ' (não lida)'}</option>)}
          </select>
          <select value={campanha} onChange={(e) => setCampanha(e.target.value)} className="bg-[#283046] border border-white/10 rounded-lg px-2.5 py-1.5 text-zinc-200 max-w-[320px]">
            <option value="">Todas as campanhas ({campanhasDaConta.length})</option>
            {campanhasDaConta.map((c) => <option key={`${c.customerId}|${c.campaignId}`} value={c.campaignId}>{conta ? '' : `${c.conta} · `}{c.nome} · {brl(c.gasto)}</option>)}
          </select>
          <div className="flex items-center gap-1">
            {['TODOS', ...tiposVistos].map((t) => (
              <button key={t} onClick={() => setTipo(t)}
                className={`px-2.5 py-1.5 rounded-lg border cursor-pointer ${tipo === t ? 'bg-[#E4E6EB]/15 border-[#E4E6EB]/40 text-[#E4E6EB]' : 'border-white/10 text-zinc-400'}`}>
                {t === 'TODOS' ? 'Todos os tipos' : d?.tipos[t] || t}
              </button>
            ))}
          </div>
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar canal, vídeo, site, campanha…" className="bg-[#283046] border border-white/10 rounded-lg px-2.5 py-1.5 text-zinc-200 w-56" />
          <label className="flex items-center gap-1.5 text-zinc-400 cursor-pointer">
            <input type="checkbox" checked={soSemConversao} onChange={(e) => setSoSemConversao(e.target.checked)} /> só os que gastaram sem conversão no Google
          </label>
          <button onClick={() => carregar(true)} disabled={carregando} title="Lê o Google de novo (gasta 2 consultas da cota por conta)"
            className="ml-auto flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-white/10 text-zinc-300 hover:bg-white/5 cursor-pointer disabled:opacity-50">
            <RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} /> Atualizar do Google
          </button>
        </div>

        {/* Aviso honesto sobre vendas */}
        {d && (
          <div className="flex items-start gap-2 text-xs text-amber-200/90 bg-amber-400/10 border border-amber-400/20 rounded-lg px-3 py-2">
            <Info className="w-4 h-4 mt-0.5 shrink-0" />
            <span>{d.avisoVendas} Leitura guardada por 24 horas (última: {new Date(d.lidoEm).toLocaleString('pt-BR')}).</span>
          </div>
        )}
        {erro && <div className="text-sm text-red-400">{erro}</div>}
        {msg && <div className="text-sm text-zinc-200 bg-white/5 border border-white/10 rounded-lg px-3 py-2">{msg}</div>}
        {d && d.erros.length > 0 && (
          <details className="text-xs text-zinc-500">
            <summary className="cursor-pointer">{d.erros.length} conta(s) não lida(s) (mostrar)</summary>
            <ul className="mt-1 space-y-0.5">{d.erros.map((e, i) => <li key={i}>{e}</li>)}</ul>
          </details>
        )}

        {/* Totais do recorte */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            { t: 'Posicionamentos', v: num(lista.length) }, { t: 'Gasto', v: brl(totais.gasto) }, { t: 'Impressões', v: num(totais.impressoes) },
            { t: 'Cliques', v: num(totais.cliques) }, { t: 'Conversões (Google)', v: num(totais.conv) },
          ].map((c) => (
            <div key={c.t} className={card + ' !p-4'}>
              <p className="text-[11px] uppercase tracking-wide text-zinc-500">{c.t}</p>
              <p className="text-xl font-bold text-zinc-100 mt-1">{c.v}</p>
            </div>
          ))}
        </div>

        {/* Confirmação na própria tela */}
        {confirmando && (
          <div className="bg-red-500/10 border border-red-500/30 rounded-xl p-4 space-y-2">
            <p className="text-sm text-red-200 font-semibold">Confirmar exclusão no Google Ads</p>
            <p className="text-xs text-zinc-300">
              {confirmando.itens.length} posicionamento(s), que gastaram {brl(confirmando.itens.reduce((a, p) => a + p.gasto, 0))} no período.
              {confirmando.nivel === 'campanha'
                ? ' Vai entrar como critério negativo SÓ na campanha de cada linha.'
                : ' Vai entrar como exclusão da CONTA inteira: vale para todas as campanhas dessa conta, inclusive de outro produto.'}
              {' '}Dá para desfazer em Tráfego de Robô → Exclusão automática.
            </p>
            <ul className="text-xs text-zinc-400 max-h-32 overflow-y-auto space-y-0.5">
              {confirmando.itens.slice(0, 40).map((p) => <li key={p.chave}>• {p.nome} <span className="text-zinc-600">({d?.tipos[p.tipo] || p.tipo} · {p.conta} · {p.campanha})</span></li>)}
              {confirmando.itens.length > 40 && <li>… e mais {confirmando.itens.length - 40}</li>}
            </ul>
            <div className="flex gap-2">
              <button onClick={excluir} disabled={excluindo} className="px-3 py-1.5 rounded-lg bg-red-500/20 border border-red-500/40 text-red-200 text-xs cursor-pointer disabled:opacity-50">
                {excluindo ? 'Excluindo…' : 'Sim, excluir no Google Ads'}
              </button>
              <button onClick={() => setConfirmando(null)} disabled={excluindo} className="px-3 py-1.5 rounded-lg border border-white/10 text-zinc-300 text-xs cursor-pointer">Cancelar</button>
            </div>
          </div>
        )}

        {/* Tabela */}
        <div className={card + ' !p-0 overflow-hidden'}>
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-b border-white/5">
            <div className="flex items-center gap-2 text-sm text-zinc-200 font-semibold"><MapPin className="w-4 h-4" /> {lista.length} posicionamento(s) · ordenado por {COLUNAS.find((c) => c.id === ordem.col)?.titulo}</div>
            <div className="flex items-center gap-2">
              <button disabled={!selecionados.length || excluindo} onClick={() => setConfirmando({ itens: selecionados, nivel: 'campanha' })}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 text-red-300 text-xs cursor-pointer disabled:opacity-40">
                <Ban className="w-3.5 h-3.5" /> Excluir na campanha ({selecionados.length})
              </button>
              <button disabled={!selecionados.length || excluindo} onClick={() => setConfirmando({ itens: selecionados, nivel: 'conta' })}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-white/10 text-zinc-300 text-xs cursor-pointer disabled:opacity-40">
                <Ban className="w-3.5 h-3.5" /> Excluir na conta inteira ({selecionados.length})
              </button>
            </div>
          </div>
          {!d && !erro && <p className="px-4 py-6 text-sm text-zinc-500">Lendo o Google Ads… (na primeira abertura do dia pode levar alguns segundos)</p>}
          {d && lista.length === 0 && <p className="px-4 py-6 text-sm text-zinc-500">Nenhum posicionamento com gasto neste recorte.</p>}
          {d && lista.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="text-zinc-500 border-b border-white/5">
                  <tr>
                    <th className="px-3 py-2 text-left"><input type="checkbox" checked={selecionaveis.length > 0 && sel.size === selecionaveis.length} onChange={alternarTodos} /></th>
                    <th className="px-3 py-2 text-left">Onde apareceu</th>
                    <th className="px-3 py-2 text-left">Tipo</th>
                    <th className="px-3 py-2 text-left">Campanha</th>
                    {COLUNAS.map((c) => (
                      <th key={c.id} onClick={() => ordenarPor(c.id)} className={`px-3 py-2 text-right cursor-pointer select-none hover:text-zinc-300 ${ordem.col === c.id ? 'text-zinc-200' : ''}`}>
                        {c.titulo}{ordem.col === c.id ? (ordem.desc ? ' ↓' : ' ↑') : ''}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {lista.slice(0, 500).map((p) => {
                    const link = linkDe(p);
                    const bloqueado = p.excluido || !podeExcluir(p);
                    return (
                      <tr key={p.chave} className={`border-b border-white/[0.03] hover:bg-white/[0.02] ${p.excluido ? 'opacity-50' : ''}`}>
                        <td className="px-3 py-2">{!bloqueado && <input type="checkbox" checked={sel.has(p.chave)} onChange={() => alternar(p.chave)} />}</td>
                        <td className="px-3 py-2 max-w-[360px]">
                          <div className="flex items-center gap-1.5">
                            <span className="truncate text-zinc-200" title={p.nome}>{p.nome}</span>
                            {link && <a href={link} target="_blank" rel="noreferrer" className="text-zinc-500 hover:text-zinc-300 shrink-0"><ExternalLink className="w-3 h-3" /></a>}
                          </div>
                          <div className="text-[11px] text-zinc-600 truncate">{p.id}{p.excluido ? ' · excluído' : ''}</div>
                        </td>
                        <td className="px-3 py-2"><span className={`px-2 py-0.5 rounded-md whitespace-nowrap ${SELO[p.tipo] || 'bg-white/5 text-zinc-400'}`}>{d.tipos[p.tipo] || p.tipo}</span></td>
                        <td className="px-3 py-2 max-w-[260px]">
                          <div className="truncate text-zinc-300" title={p.campanha}>{p.campanha}</div>
                          <div className="text-[11px] text-zinc-600 truncate">{p.conta}{p.produto ? ` · ${p.produto}` : ''}</div>
                        </td>
                        <td className="px-3 py-2 text-right text-zinc-100 font-medium">{brl(p.gasto)}</td>
                        <td className="px-3 py-2 text-right text-zinc-300">{num(p.impressoes)}</td>
                        <td className="px-3 py-2 text-right text-zinc-300">{num(p.cliques)}</td>
                        <td className="px-3 py-2 text-right text-zinc-300">{pct(p.ctr)}</td>
                        <td className="px-3 py-2 text-right text-zinc-300">{p.cpc == null ? '—' : brl(p.cpc)}</td>
                        <td className="px-3 py-2 text-right text-zinc-300">{p.conversoesGoogle ? p.conversoesGoogle.toFixed(1).replace('.', ',') : '0'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {lista.length > 500 && <p className="px-4 py-2 text-[11px] text-zinc-600">Mostrando os 500 maiores. Use os filtros para achar o resto.</p>}
            </div>
          )}
        </div>
        <p className="text-[11px] text-zinc-600">
          "Conv. (Google)" é a conversão que a conta do Google Ads registra (ação de conversão da conta), não a venda do rastreamento.
          O Google devolve até 500 posicionamentos por consulta e por conta: os muito pequenos podem ficar de fora.
          Vídeo do YouTube aparece separado do canal dele; excluir o canal já cobre todos os vídeos.
        </p>
      </div>
    </div>
  );
}
