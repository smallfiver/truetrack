'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { KeyRound, RefreshCw, Copy, Check, Link2, Search } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { GoogleAdsLogo } from '@/components/ui/GoogleAdsLogo';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, post, card } from '@/lib/ui';
import { NomeDaConta } from '@/components/dashboard/NomeDaConta';
import type { PapelDaConta } from '@/lib/hierarquia-contas';
import { numeroDaConta, termo } from '@/lib/contas-controle';

type Permissao = { scope: 'ok' | 'falta' | 'quebrado'; em: string; erro?: string } | null;
type Conta = {
  id: number; label: string; customerId: string; conectada: boolean; ativa: boolean; temAcaoDeConversao: boolean;
  email: string | null; erro: string | null; emEspera: boolean; permissao: Permissao;
  statusConta: string | null; gasto30d: number; ultimoGasto: string | null; vendas30d: number;
  veredito: 'vale' | 'depois' | 'pular';
  /** Conta principal e subcontas (regra em lib/hierarquia-contas.ts). */
  papel?: PapelDaConta;
};
type Resumo = { valeReconectar: number; gastoEmJogo: number; suspensas: number; semMovimento: number; desativadas: number };
type Cota = { usadasHoje: number; limite: number | null; pausadaAte: string | null };
type Dados = { workerUrl: string; cota: Cota; resumo: Resumo; contas: Conta[] };

const SELO: Record<string, { l: string; c: string }> = {
  ok: { l: 'pronta para enviar conversão', c: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30' },
  falta: { l: 'precisa reconectar', c: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/30' },
  quebrado: { l: 'token inválido — reconectar', c: 'bg-red-500/15 text-red-300 ring-1 ring-red-400/30' },
};

// Interruptor ativa/desativa: verde ligado, cinza desligado. Desativada = painel e monitor param de ler a conta.
function Interruptor({ ligado, onChange, rotulo }: { ligado: boolean; onChange: (v: boolean) => void; rotulo: string }) {
  return (
    <button type="button" role="switch" aria-checked={ligado} aria-label={rotulo} title={ligado ? 'Ativa — clique para desativar' : 'Desativada — clique para ativar'}
      onClick={() => onChange(!ligado)}
      className={`relative w-10 h-[22px] rounded-full transition-colors cursor-pointer shrink-0 ${ligado ? 'bg-emerald-500' : 'bg-white/15'}`}>
      <span className={`absolute top-[3px] left-[3px] w-4 h-4 rounded-full bg-white shadow transition-transform ${ligado ? 'translate-x-[18px]' : ''}`} />
    </button>
  );
}

function Linha({ c, reload, destaque }: { c: Conta; reload: () => void; destaque: boolean }) {
  const [link, setLink] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const gerar = async () => {
    setMsg('Gerando…');
    const res = await post('/api/contas', { action: 'link', id: c.id });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg(b.error);
    setLink(b.url); setMsg(null);
  };
  const desconectar = async () => {
    if (!window.confirm(`Desconectar ${c.label}?\n\nO painel para de puxar campanhas, gastos e métricas dessa conta até você reconectar. Para trocar a permissão você NÃO precisa desconectar — basta reconectar por cima.`)) return;
    await post('/api/contas', { action: 'desconectar', id: c.id });
    reload();
  };
  const ativar = async (v: boolean) => {
    if (!v && !window.confirm(`Desativar ${c.label}?\n\nO painel e o monitor param de ler essa conta. O cadastro e a autorização ficam guardados: dá para ativar de novo quando quiser.`)) return;
    await post('/api/contas', { action: 'ativar', id: c.id, ativa: v });
    reload();
  };

  const selo = c.permissao ? SELO[c.permissao.scope] : null;

  return (
    <div className={`px-3.5 py-3 space-y-1.5 ${c.ativa ? '' : 'opacity-60'}`}>
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-xs">
        <span className="w-9 h-9 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0"><GoogleAdsLogo className="w-5 h-5" /></span>
        <div className="min-w-0 flex-1 basis-48">
          <p className="text-sm text-zinc-100 font-semibold truncate" title={c.label}><NomeDaConta nome={c.label} papel={c.papel} /></p>
          <p className="text-[11px] text-zinc-500 tabular-nums">{numeroDaConta(c.customerId)}{c.statusConta ? <> · conta {termo(c.statusConta, 'em outra situação')}</> : null}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 basis-64 flex-1">
          {!c.conectada
            ? <span className="px-2 py-0.5 rounded-md bg-white/5 text-zinc-400">não conectada</span>
            : selo ? <span className={`px-2 py-0.5 rounded-md ${selo.c}`}>{selo.l}</span>
            : <span className="px-2 py-0.5 rounded-md bg-white/5 text-zinc-400">permissão não verificada</span>}
          {!c.temAcaoDeConversao && <span className="px-2 py-0.5 rounded-md bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/30">sem ação de conversão</span>}
          {c.emEspera && <span className="px-2 py-0.5 rounded-md bg-red-500/15 text-red-300 ring-1 ring-red-400/30">em espera (erro de permissão)</span>}
        </div>
        <div className="text-right text-[11px] tabular-nums w-36 shrink-0">
          {c.gasto30d > 0
            ? <><b className="text-zinc-100 text-sm">{brl(c.gasto30d)}</b><p className="text-zinc-500">{c.vendas30d} venda(s) · 30 dias</p></>
            : <span className="text-zinc-500">sem gasto em 30 dias</span>}
        </div>
        <label className="flex items-center gap-2 shrink-0 cursor-pointer select-none" title={c.ativa ? 'Ativa' : 'Desativada'}>
          <Interruptor ligado={c.ativa} onChange={ativar} rotulo={`Ativar ${c.label}`} />
          <span className={`text-[11px] font-medium w-14 ${c.ativa ? 'text-emerald-300' : 'text-zinc-500'}`}>{c.ativa ? 'Ativa' : 'Desativada'}</span>
        </label>
        <button onClick={gerar}
          className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 shrink-0 transition-colors ${destaque
            ? 'bg-[#005AE3] text-white hover:bg-[#004BC0] shadow-[0_0_0_1px_rgba(0,90,227,0.5)]'
            : 'border border-white/15 text-zinc-200 hover:bg-white/10'}`}>
          <Link2 className="w-3.5 h-3.5" /> {c.conectada ? 'Reconectar' : 'Conectar'}
        </button>
        {c.conectada && <button onClick={desconectar} className="text-[11px] text-zinc-500 hover:text-red-400 cursor-pointer shrink-0">Desconectar</button>}
      </div>
      {(c.email || c.ultimoGasto) && (
        <p className="text-[11px] text-zinc-500 truncate pl-[46px]">
          {c.email ? <>autorizada por {c.email}</> : null}{c.email && c.ultimoGasto ? ' · ' : ''}{c.ultimoGasto ? <>último gasto {c.ultimoGasto.slice(5).split('-').reverse().join('/')}</> : null}
        </p>
      )}
      {c.erro && <p className="text-[11px] text-red-400 line-clamp-2 break-words pl-[46px]" title={c.erro}>último erro: {c.erro}</p>}
      {msg && <p className="text-[11px] text-zinc-300 pl-[46px]">{msg}</p>}
      {link && (
        <div className="flex flex-wrap items-center gap-2 bg-[#161D31] border border-white/10 rounded-lg p-2 ml-[46px]">
          <code className="text-[11px] font-mono text-zinc-300 break-all flex-1 min-w-0">{link}</code>
          <button onClick={() => { navigator.clipboard?.writeText(link); setCopiado(true); setTimeout(() => setCopiado(false), 1500); }}
            className="text-zinc-400 hover:text-white cursor-pointer">
            {copiado ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <a href={link} target="_blank" rel="noreferrer" className="px-2.5 py-1 rounded-lg bg-white/10 text-zinc-100 text-xs cursor-pointer">Abrir</a>
        </div>
      )}
    </div>
  );
}

// Um bloco da tela: título + quantas contas + quanto gastaram, aberto ou recolhido, com a explicação do bloco uma vez só.
function Bloco({ titulo, nota, contas, aberto, tom, destaque, reload }: { titulo: string; nota: ReactNode; contas: Conta[]; aberto: boolean; tom: string; destaque: boolean; reload: () => void }) {
  if (contas.length === 0) return null;
  const gasto = contas.reduce((s, c) => s + c.gasto30d, 0);
  return (
    <details open={aberto} className={`${card} p-0! overflow-hidden`}>
      <summary className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3.5 py-3 cursor-pointer select-none hover:bg-white/[0.02]">
        <span className={`w-2.5 h-2.5 rounded-full ${tom}`} />
        <span className="text-sm font-semibold text-zinc-100">{titulo}</span>
        <span className="text-xs text-zinc-400 tabular-nums">{contas.length} conta(s){gasto > 0 ? <> · {brl(gasto)} em 30 dias</> : null}</span>
      </summary>
      <p className="px-3.5 pb-2.5 text-[11px] text-zinc-500">{nota}</p>
      <div className="divide-y divide-white/5 border-t border-white/5">
        {contas.map((c) => <Linha key={c.id} c={c} reload={reload} destaque={destaque} />)}
      </div>
    </details>
  );
}

export default function ContasPage() {
  const [d, setD] = useState<Dados | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [verificando, setVerificando] = useState(false);
  const [busca, setBusca] = useState('');
  const load = useCallback(() => { fetchAuthJson<Dados>('/api/contas').then(setD).catch((e) => setMsg(String(e?.message || e))); }, []);
  useEffect(() => { load(); }, [load]);

  const verificar = async () => {
    setVerificando(true); setMsg('Conferindo a permissão de cada conta…');
    const res = await post('/api/contas', { action: 'verificar' });
    const b = await res.json().catch(() => ({}));
    setVerificando(false);
    if (!res.ok) return setMsg(b.error);
    const c = b.contagem || {};
    setMsg(`Conferido: ${c.ok || 0} prontas · ${c.falta || 0} precisam reconectar · ${c.quebrado || 0} com token inválido.`);
    load();
  };

  // Cinco blocos: o que precisa de ação agora, o que já está pronto, o que está parado, o que está suspenso e o que você desativou.
  const blocos = useMemo(() => {
    const q = busca.trim().toLowerCase();
    const todas = (d?.contas || []).filter((c) => !q || `${c.label} ${c.papel?.grupoNome || ''} ${c.customerId} ${c.email || ''}`.toLowerCase().includes(q));
    // Dentro de cada bloco: quem mais gasta primeiro; com o mesmo gasto, as contas da mesma principal ficam juntas (a principal na frente).
    const porGasto = (a: Conta, b: Conta) => b.gasto30d - a.gasto30d || (a.papel?.grupoNome || '').localeCompare(b.papel?.grupoNome || '') || Number(!!b.papel?.principal) - Number(!!a.papel?.principal);
    const ativas = todas.filter((c) => c.ativa);
    return {
      agir: ativas.filter((c) => c.veredito === 'vale' && c.permissao?.scope !== 'ok').sort(porGasto),
      prontas: ativas.filter((c) => c.veredito === 'vale' && c.permissao?.scope === 'ok').sort(porGasto),
      paradas: ativas.filter((c) => c.veredito === 'depois').sort(porGasto),
      suspensas: ativas.filter((c) => c.veredito === 'pular').sort(porGasto),
      desativadas: todas.filter((c) => !c.ativa).sort(porGasto),
    };
  }, [d, busca]);

  const todasAtivas = (d?.contas || []).filter((c) => c.ativa);
  const agirAll = todasAtivas.filter((c) => c.veredito === 'vale' && c.permissao?.scope !== 'ok');
  const nAgir = agirAll.length;
  const gastoAgir = agirAll.reduce((s, c) => s + c.gasto30d, 0);
  const totalVisivel = blocos.agir.length + blocos.prontas.length + blocos.paradas.length + blocos.suspensas.length + blocos.desativadas.length;

  return (
    <div className="min-h-screen">
      <TopBar title="Contas & Permissões" subtitle="Quais contas já podem mandar a venda de volta para o Google" />
      <div className="p-4 sm:p-6 space-y-4">
        {d && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { n: nAgir, t: 'Reconectar agora', s: gastoAgir > 0 ? `${brl(gastoAgir)} em 30 dias` : 'nenhuma pendente', c: nAgir ? 'text-amber-300' : 'text-emerald-300', b: nAgir ? 'border-amber-400/30' : 'border-emerald-400/20' },
              { n: todasAtivas.filter((c) => c.veredito === 'vale' && c.permissao?.scope === 'ok').length, t: 'Ativas e prontas', s: 'nada a fazer', c: 'text-emerald-300', b: 'border-emerald-400/30' },
              { n: d.resumo.semMovimento, t: 'Sem movimento', s: 'só quando voltarem a rodar', c: 'text-zinc-300', b: 'border-white/10' },
              { n: d.resumo.suspensas, t: 'Suspensas', s: 'reconectar não traz nada', c: 'text-red-300', b: 'border-red-400/25' },
            ].map((k) => (
              <div key={k.t} className={`${card} py-3! ${k.b}`}>
                <p className={`text-2xl font-bold tabular-nums ${k.c}`}>{k.n}</p>
                <p className="text-xs font-semibold text-zinc-200">{k.t}</p>
                <p className="text-[11px] text-zinc-500">{k.s}</p>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button onClick={verificar} disabled={verificando} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1.5">
            <RefreshCw className={`w-3.5 h-3.5 ${verificando ? 'animate-spin' : ''}`} /> Conferir permissões
          </button>
          <label className="flex items-center gap-2 px-3 py-2 rounded-lg bg-white/5 border border-white/10 text-xs text-zinc-300 min-w-0 flex-1 sm:flex-none sm:w-72">
            <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar conta, ID ou e-mail" className="bg-transparent outline-none flex-1 min-w-0 placeholder:text-zinc-600" />
          </label>
          {d && (
            <span className="text-[11px] text-zinc-500 tabular-nums">
              Cota do Google Ads hoje: <b className="text-zinc-300">{d.cota.usadasHoje.toLocaleString('pt-BR')}</b>{d.cota.limite ? <> de {d.cota.limite.toLocaleString('pt-BR')}</> : null}
              {d.cota.pausadaAte ? <span className="text-red-400"> · acabou, volta às {d.cota.pausadaAte.slice(11, 16)} (conectar conta nova falha agora; reconectar continua)</span> : <span className="text-emerald-300"> · liberada</span>}
            </span>
          )}
          {msg && <span className="text-xs text-zinc-300 w-full">{msg}</span>}
        </div>

        {d && (
          <>
            <Bloco titulo="Reconectar agora" tom="bg-amber-400" aberto destaque reload={load} contas={blocos.agir}
              nota="Contas que rodam de verdade e ainda não autorizaram o caminho novo do Google para receber as vendas. Reconectar não gasta cota da API e substitui a autorização antiga, sem o painel ficar sem dados." />
            <Bloco titulo="Ativas e prontas" tom="bg-emerald-400" aberto={blocos.agir.length === 0} destaque={false} reload={load} contas={blocos.prontas}
              nota="Rodando e já autorizadas: mandam a venda de volta ao Google. Não precisa fazer nada." />
            <Bloco titulo="Sem movimento" tom="bg-zinc-500" aberto={false} destaque={false} reload={load} contas={blocos.paradas}
              nota="Sem gasto recente. Reconecte só quando voltarem a rodar." />
            <Bloco titulo="Suspensas" tom="bg-red-500" aberto={false} destaque={false} reload={load} contas={blocos.suspensas}
              nota="Conta suspensa não roda anúncio, então não há conversão para mandar. Tudo o que o painel já coletou continua guardado; reconectar não traz nada de volta. Se ela voltar do bloqueio e gastar de novo, ela sobe sozinha para os blocos de cima." />
            <Bloco titulo="Desativadas por você" tom="bg-zinc-600" aberto={false} destaque={false} reload={load} contas={blocos.desativadas}
              nota="O painel e o monitor não leem estas contas. O cadastro e a autorização ficam guardados: ligue o interruptor para voltar a usar." />
            {totalVisivel === 0 && <p className="text-sm text-zinc-400">Nenhuma conta encontrada para &quot;{busca}&quot;.</p>}

            <details className={`${card} py-3!`}>
              <summary className="text-xs font-semibold text-zinc-200 cursor-pointer select-none flex items-center gap-2"><KeyRound className="w-3.5 h-3.5 text-[#E4E6EB]" /> Por que reconectar?</summary>
              <div className="mt-2 space-y-1.5 text-xs text-zinc-300 leading-relaxed">
                <p>O Google mudou o caminho para receber as vendas que acontecem fora do site (as que chegam pelo webhook da plataforma de pagamento). O caminho antigo foi fechado para integrações novas — por isso a conta mostrava menos vendas do que a Kirvano. O sistema já usa o caminho novo, mas cada conta precisa <b>autorizar de novo</b>, porque a autorização antiga não cobre ele.</p>
                <p><b>Reconectar não gasta cota da API</b> — é só uma tela de autorização do Google, e você <b>não precisa desconectar antes</b>. Conectar uma conta nova custa 1 + 1 por conta que aquele login enxergar (um MCC com 30 contas custa 31 de uma vez).</p>
              </div>
            </details>
          </>
        )}
        {!d && !msg && <p className="text-sm text-zinc-400">Carregando…</p>}
      </div>
    </div>
  );
}
