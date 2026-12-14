'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ChevronDown, ChevronRight, Plug, RefreshCw, Search } from 'lucide-react';
import { brl0 as brl, card } from '@/lib/ui';
import { GoogleIcon } from './GoogleAdsSync';
import { NomeDaConta } from './NomeDaConta';
import { ConfigurarGoogleDaOferta } from './ConfigurarGoogleDaOferta';
import { GoogleConversionConfig } from '@/app/dashboard/integrations/_components/GoogleConversionConfig';
import { disponivel, useContasGoogleDoProduto, type ContaGoogleProduto as Conta } from './useContasGoogleDoProduto';

type ContasDoProduto = ReturnType<typeof useContasGoogleDoProduto>;

/** Contas que apareceram depois de "Conectar": marcar e ligar ao produto num clique. */
export function ContasRecentesGoogle({ g, rotulo }: { g: ContasDoProduto; rotulo: string }) {
  if (!g.recentes.length) return null;
  return (
    <div className="rounded-lg border border-[#E4E6EB]/40 bg-[#E4E6EB]/5 p-3 space-y-2">
      <p className="text-xs text-zinc-200">
        <b>{g.recentes.length} conta(s) encontrada(s) neste login.</b> Esse e-mail do Google costuma ter várias contas de anúncio — marque só as que são de {rotulo}.
      </p>
      <div className="space-y-1.5">
        {g.recentes.map((c) => (
          <label key={c.customerId} className={`flex items-center gap-2 text-xs rounded-lg px-2 py-1.5 cursor-pointer ${c.suspensa ? 'bg-red-500/5 text-zinc-400' : 'bg-black/20 text-zinc-200'}`}>
            <input type="checkbox" checked={g.selecionadas.has(c.customerId)} onChange={() => g.alternarSelecao(c.customerId)} />
            <span className="flex-1 min-w-0"><NomeDaConta nome={c.nome} papel={c.papel} /> <span className="text-zinc-500">· {c.conta}</span></span>
            {c.suspensa && <span className="text-red-400 flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> suspensa</span>}
          </label>
        ))}
      </div>
      <div className="flex items-center gap-3">
        <button type="button" onClick={g.ligarRecentes} disabled={g.ocupado === 'recentes' || g.selecionadas.size === 0} className="text-xs px-3 py-2 rounded-lg bg-[#005AE3] text-white font-semibold cursor-pointer disabled:opacity-40">{g.ocupado === 'recentes' ? 'Ligando…' : `Ligar ${g.selecionadas.size} a este produto`}</button>
        <button type="button" onClick={g.descartarRecentes} className="text-xs text-zinc-400 hover:text-white cursor-pointer">agora não</button>
      </div>
    </div>
  );
}

export function ContasGoogleDoProduto({ produto, rotulo }: { produto: string; rotulo: string }) {
  const g = useContasGoogleDoProduto(produto, rotulo);
  const { d, erro, ocupado, atualizandoLogin, link, gerando, atualizando, msgAtt, alternar, atualizar, atualizarLogin, conectar, copiarLink, load } = g;
  const [busca, setBusca] = useState('');
  const [mostrarOutras, setMostrarOutras] = useState(false);
  const [grupoAberto, setGrupoAberto] = useState<Record<string, boolean>>({}); // e-mail → aberto/fechado (sem valor: abre se tiver conta ligada)
  const [suspensasAbertas, setSuspensasAbertas] = useState(true); // suspensa não some da lista do produto: fica à vista, marcada
  const [verLink, setVerLink] = useState(false);
  const [detalhes, setDetalhes] = useState<Set<string>>(new Set());

  const alternarDetalhe = (cid: string) => setDetalhes((st) => { const n = new Set(st); if (n.has(cid)) n.delete(cid); else n.add(cid); return n; });

  // Toggle verde (padrão UTMify): ligado = conta ativa neste produto. Muda direto, sem confirmação —
  // desligar não apaga campanha nem conversão, só tira do CPA/gasto deste produto; dá pra ligar de novo.
  const Toggle = ({ c, ligada }: { c: Conta; ligada: boolean }) => (
    <button type="button" onClick={() => alternar(c, !ligada)} disabled={ocupado === c.customerId} title={ligada ? 'Desligar deste produto' : 'Ligar a este produto'}
      className={`w-9 h-5 rounded-full shrink-0 relative transition-colors cursor-pointer disabled:opacity-40 ${ligada ? 'bg-[#005AE3]' : 'bg-zinc-600'}`}>
      <span className="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all" style={{ left: ligada ? 18 : 2 }} />
    </button>
  );

  const ehNova = (c: Conta) => !!c.criadaEm && Date.now() - new Date(c.criadaEm.replace(' ', 'T') + 'Z').getTime() < 3 * 86400_000;

  // Linha curta: só o essencial. Erro, campanhas, etiquetas e a ação de conversão ficam atrás do clique.
  // `noGrupo`: a linha está embaixo do título da principal dela (não repete o nome da principal).
  const linha = (c: Conta, ligada: boolean, noGrupo = false) => {
    const aberta = detalhes.has(c.customerId);
    return (
      <div key={c.customerId} className="rounded-lg bg-[#161D31] border border-white/8">
        <div className="flex items-center gap-3 px-3 py-2.5">
          {c.suspensa && !ligada ? <span className="w-9 shrink-0" /> : <Toggle c={c} ligada={ligada} />}
          <GoogleIcon className="w-4 h-4 shrink-0" />
          <button type="button" onClick={() => alternarDetalhe(c.customerId)} className="flex-1 min-w-0 text-left cursor-pointer">
            <span className="text-sm text-zinc-100"><NomeDaConta nome={c.nome} papel={c.papel} semPrincipal={noGrupo} /></span>
            <span className="text-[11px] text-zinc-500 ml-2">{c.conta}</span>
            {ehNova(c) && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">nova</span>}
            {ligada && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-[#E4E6EB]/15 text-[#E4E6EB]">ligada</span>}
            {c.suspensa && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-red-500/15 text-red-300">suspensa</span>}
            {!c.conectada && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300" title="O login desta conta saiu do painel. Reconecte em Contas e Permissões.">desconectada</span>}
          </button>
          {ligada && !c.suspensa && c.conectada && (c.erro ? <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-300">erro</span>
            : <span className={`text-[10px] px-1.5 py-0.5 rounded ${c.temAcaoDeConversao ? 'bg-emerald-500/10 text-emerald-300' : 'bg-amber-500/15 text-amber-300'}`}>{c.temAcaoDeConversao ? 'recebe conversões' : 'sem ação de conversão'}</span>)}
          <span className="text-[11px] text-zinc-400 tabular-nums w-24 text-right shrink-0" title="Gasto dos últimos 30 dias">{c.gasto30d > 0 ? brl(c.gasto30d) : '—'}</span>
          <button type="button" onClick={() => alternarDetalhe(c.customerId)} title="Detalhes" className="text-zinc-500 hover:text-zinc-200 cursor-pointer">{aberta ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</button>
        </div>
        {aberta && (
          <div className="border-t border-white/5 px-3 py-2.5 space-y-1.5">
            <p className="text-[11px] text-zinc-500">{c.email || 'sem e-mail'}{c.suspensa ? ' · conta suspensa no Google' : c.status ? ' · ' + c.status.toLowerCase() : ''}{!c.ativa ? ' · desativada' : ''}</p>
            <p className="text-[11px] text-zinc-400">{c.campanhasDoProduto > 0 ? c.campanhasDoProduto + ' campanha(s) deste produto' : 'sem campanha deste produto'}</p>
            {c.outrasEtiquetas.length > 0 && <p className="text-[11px] text-zinc-500">Também ligada a: {c.outrasEtiquetas.join(', ')}</p>}
            {c.erro && !c.suspensa && <p className="text-[11px] text-amber-300">Último erro: {c.erro}</p>}
            {ligada && !c.suspensa && c.conectada && <GoogleConversionConfig accountId={String(c.id)} semCriar />}
          </div>
        )}
      </div>
    );
  };

  // Agrupa pela conta principal (principal › subcontas; conta avulsa fica sozinha, com o e-mail do login). Aqui só entram as contas LIGADAS a este produto;
  // as outras já conectadas ficam atrás de "Ligar outra conta já conectada". Suspensas vão pra uma seção só.
  const { grupos, suspensas, outrasGrupos, outrasOcultas } = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const passa = ({ c }: { c: Conta }) => !q || (`${c.nome} ${c.papel?.grupoNome || ''} ${c.conta} ${c.customerId} ${c.email || ''}`).toLowerCase().includes(q);
    const agrupar = (lista: { c: Conta; ligada: boolean }[]) => {
      const m = new Map<string, { c: Conta; ligada: boolean }[]>();
      for (const x of lista) { const k = x.c.papel?.grupo || x.c.email || 'Sem e-mail'; m.set(k, [...(m.get(k) || []), x]); }
      return [...m.entries()].map(([chave, itens]) => ({
        chave, principal: itens[0].c.papel?.grupoNome || null, email: itens[0].c.email || 'Sem e-mail',
        itens: itens.sort((a, b) => Number(!!b.c.papel?.principal) - Number(!!a.c.papel?.principal) || b.c.gasto30d - a.c.gasto30d), ligadas: itens.filter((i) => i.ligada).length,
      })).sort((a, b) => (a.principal || a.email).localeCompare(b.principal || b.email));
    };
    const lig = (d?.ligadas || []).map((c) => ({ c, ligada: true }));
    const out = (d?.outras || []).map((c) => ({ c, ligada: false })).filter(passa);
    return {
      grupos: agrupar(lig.filter(({ c }) => !c.suspensa)), suspensas: lig.filter(({ c }) => c.suspensa),
      outrasGrupos: agrupar(out.filter(({ c }) => disponivel(c))), outrasOcultas: out.filter(({ c }) => !disponivel(c)).length,
    };
  }, [d, busca]);

  const renderGrupos = (lista: typeof grupos, pref: string) => lista.map((g) => {
    const chave = pref + g.chave;
    const aberto = pref === 'o:' && busca.trim() ? true : (grupoAberto[chave] ?? g.ligadas > 0);
    const primeira = g.itens[0]?.c.customerId;
    return (
      <div key={chave} className="space-y-1.5">
        <div className="flex items-center gap-2">
          <button type="button" onClick={() => setGrupoAberto((o) => ({ ...o, [chave]: !aberto }))} className="flex-1 flex items-center gap-2 text-left cursor-pointer py-1">
            {aberto ? <ChevronDown className="w-4 h-4 text-zinc-400" /> : <ChevronRight className="w-4 h-4 text-zinc-400" />}
            <span className="text-sm font-medium text-zinc-100">{g.principal || g.email}</span>
            <span className="text-[11px] text-zinc-500">{g.principal ? `${g.email} · ` : ''}{g.itens.length} conta(s){g.ligadas > 0 ? ` · ${g.ligadas} ligada(s) a ${rotulo}` : ''}</span>
          </button>
          {g.email !== 'Sem e-mail' && primeira && (
            <button type="button" onClick={() => atualizarLogin(g.email, primeira)} disabled={atualizandoLogin === g.email} title="Busca contas novas só deste e-mail" className="text-[11px] px-2 py-1 rounded-md border border-white/10 text-zinc-300 hover:text-white cursor-pointer disabled:opacity-40 flex items-center gap-1">
              <RefreshCw className={`w-3 h-3 ${atualizandoLogin === g.email ? 'animate-spin' : ''}`} /> atualizar
            </button>
          )}
        </div>
        {aberto && <div className="space-y-1.5 pl-6">{g.itens.map(({ c, ligada }) => linha(c, ligada, !!g.principal))}</div>}
      </div>
    );
  });

  return (
    <div className={`${card} space-y-3`}>
      <div className="flex items-start gap-3">
        <Plug className="w-4 h-4 text-[#E4E6EB] mt-1 shrink-0" />
        <div className="flex-1">
          <h2 className="text-sm font-semibold text-zinc-100">Contas do Google Ads de {rotulo}</h2>
          <p className="text-[11px] text-zinc-500">As contas de anúncio que trabalham para este produto: gasto, campanhas e envio de conversão.</p>
        </div>
        <div className="flex flex-wrap gap-2 justify-end">
          <button onClick={atualizar} disabled={atualizando || (!d?.ligadas.length && !d?.outras.length)} title="Busca contas e sub-contas novas dos logins já conectados, sem pedir permissão de novo"
            className="text-xs px-3 py-2 rounded-lg border border-white/15 text-zinc-200 font-semibold cursor-pointer disabled:opacity-40 flex items-center gap-1.5">
            <RefreshCw className={`w-3.5 h-3.5 ${atualizando ? 'animate-spin' : ''}`} /> {atualizando ? 'Atualizando…' : 'Atualizar contas'}
          </button>
          <button onClick={copiarLink} disabled={gerando} className="text-xs px-3 py-2 rounded-lg border border-[#28C76F]/40 text-[#28C76F] font-semibold cursor-pointer disabled:opacity-40">{gerando ? 'Gerando…' : link?.copiado ? '✓ Link copiado' : 'Copiar link (Multilogin)'}</button>
          <button onClick={conectar} className="text-xs px-3 py-2 rounded-lg bg-[#005AE3] text-white font-semibold cursor-pointer flex items-center gap-1.5"><GoogleIcon /> Conectar conta do Google</button>
        </div>
        {msgAtt && <p className="text-xs text-[#E4E6EB] w-full">{msgAtt}</p>}
      </div>
      <ConfigurarGoogleDaOferta produto={produto} rotulo={rotulo} onAplicado={load} />
      {link && (
        <div className="rounded-lg bg-[#161D31] border border-[#E4E6EB]/25 px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-xs text-zinc-200">{link.copiado ? '✓ Link copiado.' : 'Não deu pra copiar sozinho: copie abaixo.'} Cole no perfil do Multilogin onde a conta está logada e autorize; depois volte e clique em Atualizar contas.</p>
          <button type="button" onClick={() => setVerLink((v) => !v)} className="text-[11px] text-zinc-400 hover:text-white underline cursor-pointer">{verLink ? 'esconder link' : 'ver link'}</button>
          <button type="button" onClick={() => { g.setLink(null); setVerLink(false); }} className="text-[11px] text-zinc-500 hover:text-white cursor-pointer ml-auto">fechar</button>
          {(verLink || !link.copiado) && <code className="block w-full text-[10px] text-zinc-400 break-all select-all">{link.url}</code>}
        </div>
      )}
      {erro && <p className="text-xs text-red-400">{erro}</p>}
      <ContasRecentesGoogle g={g} rotulo={rotulo} />
      {!d && !erro && <p className="text-xs text-zinc-500">Carregando contas…</p>}
      {d && d.ligadas.length === 0 && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
          <p className="text-xs text-amber-200 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Nenhuma conta ligada a {rotulo}</p>
          <p className="text-xs text-zinc-300 mt-1">Sem conta ligada, o gasto aparece zerado e o lucro fica maior do que é. Ligue uma conta que já está conectada (abaixo) ou conecte uma nova.</p>
        </div>
      )}
      {renderGrupos(grupos, 'l:')}
      {suspensas.length > 0 && (
        <div className="space-y-1.5">
          <button type="button" onClick={() => setSuspensasAbertas((v) => !v)} className="flex items-center gap-2 text-xs text-zinc-400 hover:text-white cursor-pointer py-1">
            {suspensasAbertas ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />} Suspensas ligadas a {rotulo} ({suspensas.length}) — não rodam anúncio
          </button>
          {suspensasAbertas && <div className="space-y-1.5 pl-6 opacity-70">{suspensas.map(({ c, ligada }) => linha(c, ligada))}</div>}
        </div>
      )}
      {d && d.outras.length > 0 && (
        <div className="space-y-2 pt-1">
          <button type="button" onClick={() => setMostrarOutras((v) => !v)} className="text-xs px-3 py-2 rounded-lg border border-white/15 text-zinc-200 hover:text-white cursor-pointer flex items-center gap-1.5">
            {mostrarOutras ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />} Ligar conta disponível a {rotulo} ({d.outras.filter(disponivel).length})
          </button>
          {mostrarOutras && (
            <div className="space-y-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="buscar por nome, ID ou e-mail" className="w-full bg-[#161D31] border border-white/10 rounded-lg pl-8 pr-3 py-2 text-xs text-zinc-200 placeholder:text-zinc-600" />
              </div>
              {renderGrupos(outrasGrupos, 'o:')}
              {outrasGrupos.length === 0 && <p className="text-xs text-zinc-500">{busca.trim() ? 'Nenhuma conta com essa busca.' : 'Nenhuma conta disponível: todas estão suspensas ou já têm campanha.'}</p>}
              {outrasOcultas > 0 && <p className="text-[11px] text-zinc-600">{outrasOcultas} conta(s) não aparecem aqui: suspensas, desativadas ou sem dash e já com campanha ativa ou pausada.</p>}
            </div>
          )}
        </div>
      )}
      <p className="text-[11px] text-zinc-500">Aqui aparecem todas as contas ligadas a este produto, inclusive suspensas e sem gasto. Para ligar várias de uma vez, use <Link href="/dashboard/geral/integracoes?aba=contas" className="underline hover:text-zinc-300">Geral → Contas do Google</Link>.</p>
    </div>
  );
}
