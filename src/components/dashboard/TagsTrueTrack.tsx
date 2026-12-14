'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Tag, RefreshCw, Search, AlertTriangle, CheckCircle2, Pencil, ChevronDown, PlugZap } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';
import { card } from '@/lib/ui';

type TagInfo = { id: string; nome: string; tipo: string; principal: boolean; envioPorSistema: boolean; janelaDias: number | null; contou: number; nomeAntigo: boolean; comData: boolean };
type Aviso = { nivel: 'erro' | 'atencao' | 'info'; texto: string };
type ContaTag = { customerId: string; conta: string; enviadas: number; recusadas: number; ultimaEntrega: string | null; tags: TagInfo[]; avisos: Aviso[]; erro: string | null };
type Dados = {
  periodo: { days: number }; novoNome: string; contas: ContaTag[];
  resumo: { contas: number; comTag: number; semTag: number; principais: number; nomeAntigo: number; comAviso: number; comErro: number };
};
type LinhaRenome = { customerId: string; conta: string; nome: string | null; plano: string; detalhe?: string };
type RespRenome = { renomeadas?: number; resumo: Record<string, number>; linhas: LinhaRenome[] };

const DIAS = [7, 30, 90] as const;

// Erro do Google em português claro, com o que fazer.
function erroAmigavel(msg: string): { titulo: string; acao: string } {
  if (/CLIENT_ID_2|SECRET_2/i.test(msg)) return { titulo: 'Conectada pelo 2º projeto OAuth', acao: 'Esse projeto não está configurado no servidor. Reconecte a conta pelo link normal de conexão.' };
  if (/CLOUD_PROJECT_NOT_APPROVED/i.test(msg)) return { titulo: 'Projeto do Google ainda sem acesso de produção', acao: 'Reconecte a conta pelo link normal de conexão (projeto antigo).' };
  if (/bad request|invalid_grant|unauthorized|401|revoked/i.test(msg)) return { titulo: 'O Google recusou a leitura', acao: 'O acesso expirou ou foi revogado. Reconecte esta conta.' };
  if (/permission|403/i.test(msg)) return { titulo: 'Sem permissão nesta conta', acao: 'Confirme se o seu usuário ainda tem acesso à conta no Google Ads.' };
  return { titulo: 'Não consegui ler esta conta', acao: msg.slice(0, 140) };
}

const fmtData = (iso: string | null) => {
  if (!iso) return null;
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  return isNaN(d.getTime()) ? null : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

function Kpi({ rotulo, valor, tom, ativo, onClick }: { rotulo: string; valor: number; tom: 'neutro' | 'ok' | 'alerta' | 'erro'; ativo?: boolean; onClick?: () => void }) {
  const cor = { neutro: 'text-zinc-100', ok: 'text-[#28C76F]', alerta: 'text-amber-300', erro: 'text-red-400' }[valor === 0 && tom !== 'ok' && tom !== 'neutro' ? 'neutro' : tom];
  return (
    <button onClick={onClick} className={`text-left rounded-xl px-4 py-3 border transition-colors cursor-pointer ${ativo ? 'bg-white/[0.07] border-white/25' : 'bg-white/[0.03] border-white/8 hover:bg-white/[0.05]'}`}>
      <p className="text-[11px] uppercase tracking-wide text-zinc-500">{rotulo}</p>
      <p className={`text-3xl font-bold tabular-nums mt-0.5 ${cor}`}>{valor}</p>
    </button>
  );
}

function Selo({ children, tom }: { children: React.ReactNode; tom: 'ok' | 'neutro' | 'alerta' | 'erro' | 'azul' }) {
  const c = { ok: 'bg-[#28C76F]/10 text-[#28C76F]', neutro: 'bg-white/5 text-zinc-400', alerta: 'bg-amber-500/10 text-amber-300', erro: 'bg-red-500/10 text-red-400', azul: 'bg-sky-400/10 text-sky-300' }[tom];
  return <span className={`inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md whitespace-nowrap ${c}`}>{children}</span>;
}

// Troca "TAG UPFIY - Compra" / "Tracking CRM - Compra" pelo nome novo dentro das contas do Google Ads. Prévia primeiro; só aplica com confirmação.
function RenomearTag({ aoTerminar }: { aoTerminar: () => void }) {
  const [r, setR] = useState<RespRenome | null>(null);
  const [aplicado, setAplicado] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirma, setConfirma] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const previa = async () => {
    setBusy(true); setErro(null); setAplicado(false); setConfirma(false);
    try { setR(await fetchAuthJson<RespRenome>('/api/google-ads/renomear-tag')); }
    catch (e) { setErro(String((e as Error)?.message || e)); }
    finally { setBusy(false); }
  };
  const aplicar = async () => {
    setBusy(true); setErro(null);
    try {
      const res = await fetchAuthJson<RespRenome>('/api/google-ads/renomear-tag', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ aplicar: true }) });
      setR(res); setAplicado(true); setConfirma(false); aoTerminar();
    } catch (e) { setErro(String((e as Error)?.message || e)); }
    finally { setBusy(false); }
  };

  const n = r?.resumo?.renomear ?? 0;
  const problemas = (r?.linhas || []).filter((l) => ['varias', 'duplicada', 'erro'].includes(l.plano));
  return (
    <div className="space-y-2">
      <p className="text-xs text-zinc-400">Troca “TAG UPFIY - Compra” e “Tracking CRM - Compra” por “TAG TrueTrack - Compra” nas contas do Google. Só muda o nome: o histórico e as vendas continuam iguais.</p>
      <button onClick={previa} disabled={busy} className="text-xs px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 cursor-pointer disabled:opacity-50">
        {busy && !confirma ? 'Lendo…' : 'Ver prévia'}
      </button>
      {erro && <p className="text-xs text-red-400">{erro}</p>}
      {r && (
        <div className="space-y-2">
          <p className="text-xs text-zinc-300">
            {aplicado ? <>Pronto: <b className="text-[#28C76F]">{r.renomeadas ?? 0}</b> renomeada(s). </> : <>Vão ser renomeadas: <b className="text-[#E4E6EB]">{n}</b> conta(s). </>}
            Já estão certas: {r.resumo.jaNovo} · Sem tag: {r.resumo.semAcao} · Pedem atenção: {problemas.length}
          </p>
          {problemas.length > 0 && (
            <ul className="text-[11px] text-amber-300/90 space-y-0.5">
              {problemas.map((l) => <li key={l.customerId}>{l.conta}: {l.detalhe || l.plano}</li>)}
            </ul>
          )}
          {!aplicado && n > 0 && (confirma ? (
            <div className="flex items-center gap-2">
              <button onClick={aplicar} disabled={busy} className="text-xs px-3 py-1.5 rounded-lg bg-[#E4E6EB] text-black font-semibold cursor-pointer disabled:opacity-50">{busy ? 'Renomeando…' : `Confirmar: renomear ${n}`}</button>
              <button onClick={() => setConfirma(false)} className="text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
            </div>
          ) : (
            <button onClick={() => setConfirma(true)} className="text-xs px-3 py-1.5 rounded-lg bg-[#E4E6EB] text-black font-semibold cursor-pointer">Renomear {n} conta(s)</button>
          ))}
        </div>
      )}
    </div>
  );
}

type Grupo = 'atencao' | 'funcionando' | 'sem' | 'erro';
const grupoDe = (c: ContaTag): Grupo => {
  if (c.erro) return 'erro';
  if (c.tags.length === 0) return 'sem';
  return c.avisos.some((a) => a.nivel !== 'info') ? 'atencao' : 'funcionando';
};

function CartaoConta({ c }: { c: ContaTag }) {
  const g = grupoDe(c);
  const ult = fmtData(c.ultimaEntrega);
  const contou = c.tags.reduce((s, t) => s + t.contou, 0);
  const err = c.erro ? erroAmigavel(c.erro) : null;
  return (
    <div className="flex flex-wrap items-start gap-x-6 gap-y-2 px-4 py-3.5 border-b border-white/5 last:border-0 hover:bg-white/[0.02]">
      <div className="w-56 min-w-[180px]">
        <p className="text-sm font-medium text-zinc-100">{c.conta}</p>
        <p className="text-[11px] text-zinc-500 tabular-nums">{c.customerId}</p>
      </div>

      <div className="flex-1 min-w-[220px] space-y-1">
        {err ? (
          <>
            <p className="text-xs text-red-300 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5 shrink-0" /> {err.titulo}</p>
            <p className="text-[11px] text-zinc-400 flex items-center gap-1.5"><PlugZap className="w-3 h-3 shrink-0" /> {err.acao}</p>
          </>
        ) : c.tags.length === 0 ? (
          <p className="text-xs text-zinc-400">Esta conta ainda não tem a nossa tag. Crie em <Link href="/dashboard/geral/tag" className="text-[#28C76F] hover:underline">TAG TrueTrack</Link>.</p>
        ) : (
          c.tags.map((t) => (
            <div key={t.id} className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-zinc-100 flex items-center gap-1.5"><Tag className="w-3.5 h-3.5 text-zinc-500" /> {t.nome}</span>
              {t.principal ? <Selo tom="ok"><CheckCircle2 className="w-3 h-3" /> guia o lance</Selo> : <Selo tom="azul">secundária</Selo>}
              {t.nomeAntigo && <Selo tom="alerta">nome antigo</Selo>}
            </div>
          ))
        )}
        {!err && c.avisos.filter((a) => a.texto !== 'Esta conta ainda não tem a nossa tag.').map((a, i) => (
          <p key={i} className={`text-[11px] flex items-start gap-1.5 ${a.nivel === 'erro' ? 'text-red-400' : a.nivel === 'atencao' ? 'text-amber-300' : 'text-zinc-500'}`}>
            <AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" /> {a.texto}
          </p>
        ))}
      </div>

      {g !== 'erro' && g !== 'sem' && (
        <div className="flex gap-6 text-right">
          <div><p className="text-[10px] uppercase tracking-wide text-zinc-500">Google contou</p><p className="text-sm tabular-nums text-zinc-100">{contou > 0 ? contou : '—'}</p></div>
          <div><p className="text-[10px] uppercase tracking-wide text-zinc-500">Nosso envio</p><p className="text-sm tabular-nums text-zinc-100">{c.enviadas > 0 ? c.enviadas : '—'}{c.recusadas > 0 && <span className="text-red-400 text-[11px]"> · {c.recusadas} recusada(s)</span>}</p></div>
          <div className="min-w-[88px]"><p className="text-[10px] uppercase tracking-wide text-zinc-500">Última entrega</p><p className="text-sm tabular-nums text-zinc-300">{ult || '—'}</p></div>
        </div>
      )}
    </div>
  );
}

const SECOES: { k: Grupo; titulo: string; dica: string; tom: 'erro' | 'ok' | 'alerta' | 'neutro' }[] = [
  { k: 'atencao', titulo: 'Precisam de atenção', dica: 'Tag com duplicidade, venda em dobro ou entrega recusada.', tom: 'erro' },
  { k: 'funcionando', titulo: 'Funcionando', dica: 'Tag nossa presente e sem problema.', tom: 'ok' },
  { k: 'sem', titulo: 'Sem a nossa tag', dica: 'Contas lidas que ainda não têm a ação de conversão do TrueTrack.', tom: 'alerta' },
  { k: 'erro', titulo: 'Não consegui ler', dica: 'O Google recusou a leitura. Quase sempre é só reconectar a conta.', tom: 'neutro' },
];

export function TagsConteudo({ semTopBar }: { semTopBar?: boolean }) {
  const [dias, setDias] = useState<(typeof DIAS)[number]>(30);
  const [d, setD] = useState<Dados | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [foco, setFoco] = useState<Grupo | 'todas'>('todas');
  const [busca, setBusca] = useState('');
  const [fechadas, setFechadas] = useState<Record<string, boolean>>({ erro: true });

  const load = useCallback((fresh = false) => {
    setCarregando(true); setErr(null);
    fetchAuthJson<Dados>(`/api/google-ads/tags?days=${dias}${fresh ? '&fresh=1' : ''}`)
      .then(setD).catch((e) => setErr(String(e?.message || e))).finally(() => setCarregando(false));
  }, [dias]);
  useEffect(() => { load(); }, [load]);

  const grupos = useMemo(() => {
    const out: Record<Grupo, ContaTag[]> = { atencao: [], funcionando: [], sem: [], erro: [] };
    if (!d) return out;
    const q = busca.trim().toLowerCase();
    for (const c of d.contas) {
      if (q && !`${c.conta} ${c.customerId}`.toLowerCase().includes(q)) continue;
      out[grupoDe(c)].push(c);
    }
    return out;
  }, [d, busca]);
  const total = (k: Grupo) => (d ? d.contas.filter((c) => grupoDe(c) === k).length : 0);

  return (
    <div className={semTopBar ? '' : 'min-h-screen'}>
      {!semTopBar && <TopBar title="Tags TrueTrack" subtitle="Todas as nossas tags de conversão, em qual conta do Google está cada uma e como ela está" />}
      <div className="space-y-4 p-4 sm:p-6">
        {d && (
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <Kpi rotulo="Contas lidas" valor={d.resumo.contas} tom="neutro" ativo={foco === 'todas'} onClick={() => setFoco('todas')} />
            <Kpi rotulo="Funcionando" valor={total('funcionando')} tom="ok" ativo={foco === 'funcionando'} onClick={() => setFoco('funcionando')} />
            <Kpi rotulo="Precisam de atenção" valor={total('atencao')} tom="erro" ativo={foco === 'atencao'} onClick={() => setFoco('atencao')} />
            <Kpi rotulo="Sem a nossa tag" valor={total('sem')} tom="alerta" ativo={foco === 'sem'} onClick={() => setFoco('sem')} />
            <Kpi rotulo="Não consegui ler" valor={total('erro')} tom="alerta" ativo={foco === 'erro'} onClick={() => { setFoco('erro'); setFechadas((f) => ({ ...f, erro: false })); }} />
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-white/10 overflow-hidden">
            {DIAS.map((n) => (
              <button key={n} onClick={() => setDias(n)} className={`text-xs px-3 py-1.5 cursor-pointer ${dias === n ? 'bg-[#E4E6EB] text-black font-semibold' : 'text-zinc-300 hover:bg-white/5'}`}>{n} dias</button>
            ))}
          </div>
          <span className="text-[11px] text-zinc-500">período do “Google contou” e do “Nosso envio”</span>
          <div className="ml-auto flex items-center gap-2">
            <label className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar conta…"
                className="w-44 bg-white/5 border border-white/10 rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/25" />
            </label>
            <button onClick={() => load(true)} disabled={carregando} className="text-xs text-zinc-400 hover:text-white cursor-pointer flex items-center gap-1">
              <RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} /> atualizar
            </button>
          </div>
        </div>

        {err && <p className="text-sm text-red-400">{err}</p>}
        {!d && !err && <p className="text-sm text-zinc-400">Lendo as tags de cada conta no Google Ads…</p>}

        {d && SECOES.filter((s) => foco === 'todas' || foco === s.k).map((s) => {
          const lista = grupos[s.k];
          if (lista.length === 0 && foco === 'todas') return null;
          const aberta = !fechadas[s.k];
          const corTit = { erro: 'text-red-300', ok: 'text-[#28C76F]', alerta: 'text-amber-300', neutro: 'text-zinc-300' }[s.tom];
          return (
            <section key={s.k} className={`${card} !p-0 overflow-hidden`}>
              <button onClick={() => setFechadas((f) => ({ ...f, [s.k]: aberta }))} className="w-full flex items-center gap-3 px-4 py-3 text-left cursor-pointer hover:bg-white/[0.02]">
                <span className={`text-sm font-semibold ${corTit}`}>{s.titulo}</span>
                <span className="text-xs text-zinc-500 tabular-nums">{lista.length}</span>
                <span className="text-[11px] text-zinc-500 hidden sm:inline">{s.dica}</span>
                <ChevronDown className={`w-4 h-4 text-zinc-500 ml-auto transition-transform ${aberta ? '' : '-rotate-90'}`} />
              </button>
              {aberta && (lista.length === 0
                ? <p className="px-4 py-6 text-xs text-zinc-500 border-t border-white/5">Nenhuma conta aqui.</p>
                : <div className="border-t border-white/5">{lista.map((c) => <CartaoConta key={c.customerId} c={c} />)}</div>)}
            </section>
          );
        })}

        {d && (
          <details className={`${card} !py-3`} open={d.resumo.nomeAntigo > 0}>
            <summary className="text-sm font-semibold text-zinc-100 flex items-center gap-2 cursor-pointer list-none">
              <Pencil className="w-4 h-4 text-zinc-400" /> Padronizar o nome da tag
              {d.resumo.nomeAntigo > 0 ? <Selo tom="alerta">{d.resumo.nomeAntigo} com nome antigo</Selo> : <Selo tom="ok">todas no nome novo</Selo>}
            </summary>
            <div className="mt-3"><RenomearTag aoTerminar={() => load(true)} /></div>
          </details>
        )}
        <p className="text-[11px] text-zinc-500">Só leitura, exceto o botão de padronizar o nome. “Google contou” é o que o Google registrou nessa tag no período; “Nosso envio” é o que o TrueTrack entregou à conta.</p>
      </div>
    </div>
  );
}
