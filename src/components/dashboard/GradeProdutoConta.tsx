'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, Search, Check } from 'lucide-react';
import { fetchAuthJson, getUser } from '@/lib/auth';
import { brl0 as brl, card, inp, post } from '@/lib/ui';
import { caixaInput } from './BarraFiltros';
import { GoogleIcon, atualizarContasGoogle } from './GoogleAdsSync';
import { NomeDaConta } from './NomeDaConta';
import type { PapelDaConta } from '@/lib/hierarquia-contas';

type Conta = {
  customerId: string; conta: string; nome: string; email: string | null; ativa: boolean; suspensa: boolean; desconectada?: boolean; temAcaoDeConversao: boolean; gasto30d: number;
  porProduto: Record<string, { etiqueta: boolean; campanhas: number }>; semProduto: boolean; produtosLigados?: string[]; criadaEm?: string | null;
  enviadas30d?: number; ultimoEnvio?: string | null;
  /** Conta principal e subcontas (regra em lib/hierarquia-contas.ts). */
  papel?: PapelDaConta;
};
type Resp = { produtos: string[]; contas: Conta[]; semProduto: number };
type Filtro = 'ativas' | 'semproduto' | 'suspensas' | 'todas';

// CONTAS DO GOOGLE (DASH GERAL) — aqui se CONECTA a conta, sem escolher produto, e depois se LIGA ao produto.
// Duas partes: "Sem produto" no topo, em destaque (é o que pede ação), e "Com produto", agrupada pela conta principal
// (principal › subcontas; o e-mail do login fica ao lado). Conta avulsa continua sozinha, com o e-mail no título.
// Ligar = etiqueta na conta (POST /api/products/contas), a MESMA ligação que o painel do produto lê:
// ligou aqui, a conta aparece no dash do produto. Dá para ligar na linha ou várias de uma vez (seleção).
function quandoEnviou(iso: string | null | undefined) {
  if (!iso) return null;
  const h = (Date.now() - new Date(iso).getTime()) / 3600_000;
  return h < 1 ? 'há minutos' : h < 24 ? `há ${Math.round(h)} h` : `há ${Math.round(h / 24)} d`;
}
const ehNova = (c: Conta) => !!c.criadaEm && Date.now() - new Date(c.criadaEm.replace(' ', 'T') + 'Z').getTime() < 3 * 86400_000;

export function GradeProdutoConta() {
  const [d, setD] = useState<Resp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [tirando, setTirando] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [atualizando, setAtualizando] = useState(false);
  const [msgAtt, setMsgAtt] = useState<string | null>(null);
  const [busca, setBusca] = useState('');
  const [filtro, setFiltro] = useState<Filtro>('ativas');
  const [fechados, setFechados] = useState<Set<string>>(new Set());
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [produtoLote, setProdutoLote] = useState('');
  const [esperandoGoogle, setEsperandoGoogle] = useState(false);

  const load = useCallback(() => { fetchAuthJson<Resp>('/api/geral/contas').then(setD).catch((e) => setErro(String(e?.message || e))); }, []);
  useEffect(() => { load(); }, [load]);

  // Voltou da aba do Google: relê a lista sozinho. A conta nova chega em "Sem produto".
  useEffect(() => {
    if (!esperandoGoogle) return;
    const aoVoltar = () => load();
    window.addEventListener('focus', aoVoltar);
    return () => window.removeEventListener('focus', aoVoltar);
  }, [esperandoGoogle, load]);

  const alternar = async (c: Conta, produto: string, ligar: boolean) => {
    setOcupado(`${c.customerId}|${produto}`); setErro(null); setTirando(null); setMsgAtt(null);
    const res = await post('/api/products/contas', { product: produto, customer_id: c.customerId, ligar });
    setOcupado(null);
    if (!res.ok) { const j = await res.json().catch(() => ({})); setErro(j.error || 'Não consegui salvar.'); return; }
    setMsgAtt(ligar ? `${c.nome} ligada a ${produto}. Já aparece no dash do produto.` : `${c.nome} desligada de ${produto}.`);
    load();
  };
  // Várias contas de uma vez, numa chamada só.
  const emLote = async (ligar: boolean) => {
    if (!produtoLote || sel.size === 0) return;
    const n = sel.size;
    setOcupado('lote'); setErro(null); setMsgAtt(null);
    const res = await post('/api/products/contas', { product: produtoLote, customer_ids: [...sel], ligar });
    const j = await res.json().catch(() => ({}));
    setOcupado(null);
    if (!res.ok) { setErro(j.error || 'Não consegui salvar.'); return; }
    setMsgAtt(ligar ? `${n} conta(s) ligada(s) a ${produtoLote}. Já aparecem no dash do produto.` : `${n} conta(s) desligada(s) de ${produtoLote}.`);
    setSel(new Set());
    load();
  };
  const alternarSel = (cid: string) => setSel((s) => { const n = new Set(s); if (n.has(cid)) n.delete(cid); else n.add(cid); return n; });
  const marcarTodas = (lista: Conta[], marcar: boolean) => setSel((s) => { const n = new Set(s); for (const c of lista) { if (marcar) n.add(c.customerId); else n.delete(c.customerId); } return n; });

  const atualizar = async () => {
    setAtualizando(true); setMsgAtt(null); setErro(null);
    const r = await atualizarContasGoogle(d?.contas || []);
    setAtualizando(false);
    if (!r.ok) { setErro(r.erro || 'Não consegui atualizar.'); return; }
    const partes = [r.novas > 0 ? `${r.novas} conta(s) nova(s)` : '', r.subContas > 0 ? `${r.subContas} sub-conta(s) de MCC` : ''].filter(Boolean);
    setMsgAtt(partes.length ? `${partes.join(' e ')} encontrada(s). Veja em "Sem produto".` : 'Nenhuma conta nova — já está tudo aqui.');
    if (r.avisos?.length) setErro(`Alguns logins falharam: ${r.avisos.join(' · ')}`);
    load();
  };
  // Conectar NÃO pede produto: a conta entra na lista geral e você liga depois, aqui mesmo.
  // Quem autoriza é você, na tela do Google (abre em outra aba).
  const urlDoGoogle = async () => {
    const u = await getUser().catch(() => null);
    if (!u?.id) { setErro('Sessão não encontrada. Entre de novo no painel.'); return null; }
    const j = await fetch(`/api/auth/google?mode=link&state=${u.id}`).then((x) => x.json()).catch(() => null);
    if (!j?.url) { setErro('Não consegui abrir a conexão com o Google.'); return null; }
    return String(j.url);
  };
  const conectar = async () => {
    setErro(null);
    const url = await urlDoGoogle();
    if (!url) return;
    window.open(url, '_blank', 'noopener');
    setEsperandoGoogle(true);
    setMsgAtt('Autorize na aba do Google e volte aqui. A conta nova aparece em "Sem produto".');
  };
  const copiarLink = async () => {
    setErro(null);
    const url = await urlDoGoogle();
    if (!url) return;
    try { await navigator.clipboard.writeText(url); } catch { /* mostra abaixo */ }
    setLink(url); setEsperandoGoogle(true);
  };

  const contas = useMemo(() => d?.contas ?? [], [d]);
  const cont = useMemo(() => ({
    ativas: contas.filter((c) => !c.suspensa).length,
    semproduto: contas.filter((c) => !c.suspensa && c.semProduto).length,
    suspensas: contas.filter((c) => c.suspensa).length,
    todas: contas.length,
  }), [contas]);
  const gastoTotal = contas.filter((c) => !c.suspensa).reduce((s, c) => s + c.gasto30d, 0);
  const gastoSemProduto = contas.filter((c) => !c.suspensa && c.semProduto).reduce((s, c) => s + c.gasto30d, 0);

  if (erro && !d) return <p className="text-sm text-red-400">{erro}</p>;
  if (!d) return <div className={`${card} text-sm text-zinc-400`}>Carregando contas…</div>;

  const q = busca.trim().toLowerCase();
  const visiveis = contas.filter((c) => {
    if (filtro === 'ativas' && c.suspensa) return false;
    if (filtro === 'semproduto' && (c.suspensa || !c.semProduto)) return false;
    if (filtro === 'suspensas' && !c.suspensa) return false;
    if (q && !`${c.nome} ${c.papel?.grupoNome || ''} ${c.conta} ${c.customerId} ${c.email || ''} ${(c.produtosLigados || []).join(' ')}`.toLowerCase().includes(q)) return false;
    return true;
  });
  // Sem produto: conta nova primeiro, depois quem mais gasta (gasto que hoje não entra em dash nenhum).
  const semProduto = visiveis.filter((c) => c.semProduto).sort((a, b) => Number(a.suspensa) - Number(b.suspensa) || Number(ehNova(b)) - Number(ehNova(a)) || b.gasto30d - a.gasto30d);
  const comProduto = visiveis.filter((c) => !c.semProduto);
  // Grupo = a conta principal (com as subcontas). Conta avulsa fica no grupo do e-mail dela, como antes.
  const grupos = [...comProduto.reduce((m, c) => { const k = c.papel?.grupo || c.email || 'sem login'; m.set(k, [...(m.get(k) || []), c]); return m; }, new Map<string, Conta[]>()).entries()]
    .map(([chave, lista]) => ({
      chave, principal: lista[0].papel?.grupoNome || null, email: lista[0].email || 'sem login',
      lista: [...lista].sort((a, b) => Number(!!b.papel?.principal) - Number(!!a.papel?.principal) || b.gasto30d - a.gasto30d), gasto: lista.reduce((s, c) => s + c.gasto30d, 0),
      // Todas as contas desta principal que estão na tela, inclusive as que ainda estão em "Sem produto".
      todas: lista[0].papel?.grupo ? visiveis.filter((c) => c.papel?.grupo === chave) : lista,
    }))
    .sort((a, b) => b.gasto - a.gasto);
  const todasMarcadas = (lista: Conta[]) => lista.length > 0 && lista.every((c) => sel.has(c.customerId));

  const chip = (f: Filtro, rotulo: string, n: number, alerta = false) => (
    <button key={f} onClick={() => setFiltro(f)}
      className={`px-3 py-1.5 rounded-full text-xs cursor-pointer border ${filtro === f ? 'border-[#E4E6EB]/60 bg-[#E4E6EB]/12 text-[#E4E6EB]' : 'border-white/10 text-zinc-400 hover:text-zinc-200'}`}>
      {rotulo} <span className={`tabular-nums ${alerta && n > 0 && filtro !== f ? 'text-amber-300' : 'opacity-70'}`}>{n}</span>
    </button>
  );

  // Uma linha por conta: caixa de seleção, nome, gasto, os produtos dela (× desliga) e o seletor para ligar.
  const linha = (c: Conta) => {
    const funis = d.produtos.filter((p) => c.porProduto[p]?.etiqueta || c.porProduto[p]?.campanhas);
    const outros = (c.produtosLigados || []).filter((p) => !d.produtos.includes(p));
    const env = quandoEnviou(c.ultimoEnvio);
    const livres = d.produtos.filter((p) => !c.porProduto[p]?.etiqueta);
    return (
      <div key={c.customerId} className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 ${c.suspensa ? 'opacity-60' : ''}`}>
        <input type="checkbox" checked={sel.has(c.customerId)} onChange={() => alternarSel(c.customerId)} aria-label={`Selecionar ${c.nome}`} className="w-4 h-4 accent-[#005AE3] cursor-pointer shrink-0" />
        <div className="min-w-[170px] w-52">
          <p className="text-sm text-zinc-100 truncate" title={c.nome}>
            <NomeDaConta nome={c.nome} papel={c.papel} semPrincipal={!c.semProduto} />
            {ehNova(c) && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">nova</span>}
          </p>
          <p className="text-[11px] text-zinc-500 truncate">
            {c.conta}
            {c.desconectada ? <span className="ml-2 px-1.5 py-0.5 rounded bg-white/10 text-zinc-300" title="Perdeu o login no painel. O histórico de gasto continua; para agir nela, reconecte.">sem login</span> : c.suspensa && <span className="ml-2 px-1.5 py-0.5 rounded bg-red-500/15 text-red-300">suspensa</span>}
            {!c.ativa && <span className="ml-2 px-1.5 py-0.5 rounded bg-white/8 text-zinc-400">desativada</span>}
            {c.semProduto && c.email ? ` · ${c.email}` : ''}
          </p>
        </div>
        <div className="w-24 text-right" title={c.enviadas30d ? `${c.enviadas30d} vendas enviadas ao Google nos últimos 30 dias${env ? ` · última ${env}` : ''}` : 'Nenhuma venda enviada por esta conta em 30 dias'}>
          <p className="text-xs tabular-nums text-zinc-200">{c.gasto30d ? brl(c.gasto30d) : '—'}</p>
          <p className="text-[10px] text-zinc-500">{c.enviadas30d ? `${c.enviadas30d} vendas enviadas` : 'gasto 30d'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-[220px]">
          {funis.map((p) => {
            const x = c.porProduto[p];
            const k = `${c.customerId}|${p}`;
            return (
              <span key={p} className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md ${x.etiqueta ? 'bg-[#E4E6EB]/15 text-[#E4E6EB]' : 'bg-sky-500/10 text-sky-300'}`}
                title={x.etiqueta ? 'Conta ligada a este produto' : 'Só campanhas ligadas a este produto. A conta já aparece no dash dele.'}>
                {p.length > 24 ? p.slice(0, 23) + '…' : p}{x.campanhas ? <span className="opacity-70">· {x.campanhas} camp.</span> : null}
                {x.etiqueta && (tirando === k ? (
                  <span className="inline-flex items-center gap-1 ml-1 text-[10px]">
                    <button onClick={() => alternar(c, p, false)} disabled={ocupado === k} className="px-1.5 rounded bg-red-500/80 text-white cursor-pointer">desligar</button>
                    <button onClick={() => setTirando(null)} className="opacity-70 hover:opacity-100 cursor-pointer">não</button>
                  </span>
                ) : (
                  <button onClick={() => setTirando(k)} className="ml-0.5 opacity-70 hover:opacity-100 cursor-pointer" title="Desligar a conta deste produto">×</button>
                ))}
              </span>
            );
          })}
          {outros.map((p) => <span key={p} className="text-[11px] px-2 py-0.5 rounded-md bg-white/8 text-zinc-400" title="Produto que não é principal">{p.length > 24 ? p.slice(0, 23) + '…' : p}</span>)}
          {livres.length > 0 && (
            <select value="" disabled={ocupado !== null} onChange={(e) => { if (e.target.value) alternar(c, e.target.value, true); }} aria-label={`Ligar ${c.nome} a um produto`}
              className={c.semProduto ? `${caixaInput} !h-8 !text-xs cursor-pointer` : 'text-[11px] bg-transparent border border-dashed border-white/15 rounded-md px-2 py-0.5 text-zinc-400 hover:text-white cursor-pointer'}>
              <option value="" className="bg-[#283046]">{c.semProduto ? 'Ligar a um produto…' : '+ produto'}</option>
              {livres.map((p) => <option key={p} value={p} className="bg-[#283046]">{p}</option>)}
            </select>
          )}
        </div>
        {!c.temAcaoDeConversao && c.gasto30d > 0 && !c.suspensa && (
          <span className="text-[11px] text-amber-300 flex items-center gap-1 shrink-0"><AlertTriangle className="w-3 h-3" /> sem TAG</span>
        )}
      </div>
    );
  };

  return (
    <div id="contas-do-google" className={`${card} space-y-4 scroll-mt-4`}>
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[240px]">
          <h2 className="text-sm font-semibold text-zinc-100">Contas do Google</h2>
          <p className="text-[11px] text-zinc-500 mt-0.5">
            Conecte a conta aqui, sem escolher produto. Depois ligue ao produto.{' '}
            Gasto em 30 dias: <b className="text-zinc-200">{brl(gastoTotal)}</b>
            {gastoSemProduto > 0 && <> · <span className="text-amber-300">{brl(gastoSemProduto)} em contas sem produto</span></>}
          </p>
        </div>
        <button onClick={atualizar} disabled={atualizando} title="Busca contas e sub-contas novas dos logins já conectados, sem pedir permissão de novo"
          className="text-xs px-3 py-2 rounded-lg border border-white/15 text-zinc-200 font-semibold cursor-pointer disabled:opacity-40 flex items-center gap-1.5">
          <RefreshCw className={`w-3.5 h-3.5 ${atualizando ? 'animate-spin' : ''}`} /> {atualizando ? 'Atualizando…' : 'Atualizar contas'}
        </button>
        <button onClick={copiarLink} title="Para abrir no perfil do Multilogin ou AdsPower onde a conta está logada" className="text-xs px-3 py-2 rounded-lg border border-[#E4E6EB]/40 text-[#E4E6EB] font-semibold cursor-pointer">Copiar link</button>
        <button onClick={conectar} className="text-xs px-3 py-2 rounded-lg bg-[#005AE3] text-white font-semibold cursor-pointer flex items-center gap-1.5"><GoogleIcon /> Conectar conta do Google</button>
      </div>
      {msgAtt && <p className="text-xs text-[#28C76F] flex items-center gap-1.5"><Check className="w-3.5 h-3.5 shrink-0" /> {msgAtt}</p>}
      {link && (
        <div className="rounded-lg bg-[#161D31] border border-[#E4E6EB]/25 p-3 space-y-1">
          <p className="text-xs text-zinc-200">Link copiado. Abra no perfil onde a conta está logada e autorize lá. Depois volte e clique em Atualizar contas.</p>
          <code className="block text-[10px] text-zinc-500 break-all select-all">{link}</code>
          <button onClick={() => setLink(null)} className="text-[11px] text-zinc-500 hover:text-zinc-300 cursor-pointer">esconder link</button>
        </div>
      )}
      {erro && <p className="text-xs text-red-400">{erro}</p>}

      <div className="flex flex-wrap items-center gap-2">
        {chip('ativas', 'Ativas', cont.ativas)}
        {chip('semproduto', 'Sem produto', cont.semproduto, true)}
        {chip('suspensas', 'Suspensas e sem login', cont.suspensas)}
        {chip('todas', 'Todas', cont.todas)}
        <label className="ml-auto relative min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="conta, id, e-mail ou produto" className={`${inp} w-full !pl-8 !py-1.5 text-xs`} />
        </label>
      </div>

      {sel.size > 0 && (
        <div className="rounded-lg border border-[#E4E6EB]/40 bg-[#E4E6EB]/5 px-3 py-2.5 flex flex-wrap items-center gap-2">
          <span className="text-xs text-zinc-100 font-semibold">{sel.size} selecionada(s)</span>
          <select value={produtoLote} onChange={(e) => setProdutoLote(e.target.value)} aria-label="Produto" className={`${caixaInput} !h-8 !text-xs cursor-pointer`}>
            <option value="" className="bg-[#283046]">Escolha o produto…</option>
            {d.produtos.map((p) => <option key={p} value={p} className="bg-[#283046]">{p}</option>)}
          </select>
          <button onClick={() => emLote(true)} disabled={!produtoLote || ocupado === 'lote'} className="text-xs px-3 py-1.5 rounded-lg bg-[#005AE3] text-white font-semibold cursor-pointer disabled:opacity-40">{ocupado === 'lote' ? 'Salvando…' : 'Ligar'}</button>
          <button onClick={() => emLote(false)} disabled={!produtoLote || ocupado === 'lote'} className="text-xs px-3 py-1.5 rounded-lg border border-white/15 text-zinc-200 cursor-pointer disabled:opacity-40">Desligar</button>
          <button onClick={() => setSel(new Set())} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer ml-auto">limpar seleção</button>
        </div>
      )}

      {semProduto.length > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/[0.04] overflow-hidden">
          <label className="flex items-center gap-2 px-4 py-2 text-xs cursor-pointer">
            <input type="checkbox" checked={todasMarcadas(semProduto)} onChange={(e) => marcarTodas(semProduto, e.target.checked)} className="w-4 h-4 accent-[#005AE3] cursor-pointer" />
            <AlertTriangle className="w-3.5 h-3.5 text-amber-300" />
            <span className="text-amber-200 font-semibold">Sem produto · {semProduto.length}</span>
            <span className="text-zinc-500">não aparecem em dash de produto nenhum</span>
          </label>
          <div className="divide-y divide-white/6 border-t border-amber-500/20">{semProduto.map(linha)}</div>
        </div>
      )}

      <div className="space-y-3">
        {grupos.map((g) => {
          const fechado = fechados.has(g.chave);
          return (
            <div key={g.chave} className="rounded-xl border border-white/8 overflow-hidden">
              <div className="flex items-center gap-2 px-4 py-2 bg-white/[0.03] text-xs">
                <input type="checkbox" checked={todasMarcadas(g.lista)} onChange={(e) => marcarTodas(g.lista, e.target.checked)} aria-label={`Selecionar as contas de ${g.principal || g.email}`} className="w-4 h-4 accent-[#005AE3] cursor-pointer shrink-0" />
                <button onClick={() => setFechados((s) => { const n = new Set(s); if (n.has(g.chave)) n.delete(g.chave); else n.add(g.chave); return n; })}
                  className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer">
                  <GoogleIcon />
                  {g.principal
                    ? <span className="min-w-0 truncate"><span className="text-zinc-100 font-semibold">{g.principal}</span><span className="text-zinc-500"> · {g.email}</span></span>
                    : <span className="text-zinc-200 font-medium truncate">{g.email}</span>}
                  <span className="text-zinc-500 shrink-0">· {g.lista.length} conta{g.lista.length > 1 ? 's' : ''}</span>
                  <span className="ml-auto tabular-nums text-zinc-300 shrink-0">{g.gasto ? brl(g.gasto) : ''}</span>
                </button>
                {g.principal && (
                  <button onClick={() => marcarTodas(g.todas, !todasMarcadas(g.todas))} title={`Marca as ${g.todas.length} contas de ${g.principal} que estão na tela, também as que estão em "Sem produto"`}
                    className="shrink-0 text-[11px] text-zinc-400 hover:text-white underline underline-offset-2 cursor-pointer">
                    {todasMarcadas(g.todas) ? 'desmarcar as subcontas' : 'marcar todas as subcontas'}
                  </button>
                )}
              </div>
              {!fechado && <div className="divide-y divide-white/6">{g.lista.map(linha)}</div>}
            </div>
          );
        })}
        {visiveis.length === 0 && <p className="text-xs text-zinc-500 py-4 text-center">Nenhuma conta neste filtro.</p>}
      </div>
    </div>
  );
}
