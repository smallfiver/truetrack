'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, RefreshCw, X } from 'lucide-react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, moeda } from '@/lib/ui';
import { haQuanto, horaBrt } from '@/lib/frescor';
import { type Bloco, type ContaControle, type DetalheBanco, type DetalheGoogle, NIVEL_DE_RISCO, SITUACAO, caida, motivoEmPortugues, termo } from '@/lib/contas-controle';
import type { GrupoDeContas } from '@/lib/hierarquia-contas';
import { NomeDaConta, SeloPrincipal } from '@/components/dashboard/NomeDaConta';

// PAINEL LATERAL DE UMA CONTA. Em cima, o que está no banco (não gasta cota). Embaixo, o botão "Ler do Google agora":
// 8 consultas ao vivo só desta conta, guardadas por 10 min. Cada bloco só aparece se o Google devolveu dado;
// consulta que falhou vira "o Google não informou". Tudo é leitura: nenhuma ação altera a conta.

export const selo = 'inline-block px-1.5 py-0.5 rounded-md text-[11px] leading-tight whitespace-nowrap';
/** ISO (UTC) → "08/10/26" no horário de Brasília. */
export const dia = (iso: string | null) => {
  if (!iso) return '—';
  const b = new Date(Date.parse(iso) - 3 * 3600_000).toISOString();
  return `${b.slice(8, 10)}/${b.slice(5, 7)}/${b.slice(2, 4)}`;
};
export const dinheiro = (v: number) => (v > 0 ? brl(v) : '—');
/** "2026-10-08" ou "2026-10-08 12:41:07" (hora da conta) → "08/10/26" ou "08/10/26 12:41". */
const dataDaConta = (s: string | null | undefined) => {
  if (!s) return '—';
  const d = `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(2, 4)}`;
  return s.length > 10 ? `${d} ${s.slice(11, 16)}` : d;
};

function Dado({ rotulo, children }: { rotulo: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-zinc-500">{rotulo}</p>
      <div className="text-xs text-zinc-200 break-words">{children}</div>
    </div>
  );
}
function Secao({ titulo, nota, children }: { titulo: string; nota?: string; children: React.ReactNode }) {
  return (
    <section className="bg-[#1E263B] border border-white/8 rounded-xl p-3 space-y-2">
      <h3 className="text-xs font-semibold text-zinc-100">{titulo}{nota && <span className="font-normal text-zinc-500"> · {nota}</span>}</h3>
      {children}
    </section>
  );
}
const simNao = (v: boolean) => (v ? 'sim' : 'não');

/** Bloco da leitura ao vivo: some se veio vazio; avisa se o Google não informou. */
function BlocoGoogle<T>({ titulo, bloco, children }: { titulo: string; bloco: Bloco<T[]>; children: (dados: T[]) => React.ReactNode }) {
  if (!bloco.ok) return <Secao titulo={titulo}><p className="text-xs text-zinc-500" title={bloco.erro}>O Google não informou.</p></Secao>;
  if (bloco.dados.length === 0) return null;
  return <Secao titulo={titulo} nota={bloco.dados.length > 1 ? String(bloco.dados.length) : undefined}>{children(bloco.dados)}</Secao>;
}

function DoGoogle({ g, agora }: { g: DetalheGoogle; agora: number }) {
  const c = g.conta;
  const m = (v: number) => moeda(v, c.moeda || 'BRL');
  return (
    <div className="space-y-2">
      <p className="text-[11px] text-zinc-500">Lido do Google {haQuanto(agora - Date.parse(g.lidoEm))} · vale por 10 min</p>
      <Secao titulo="Conta no Google">
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2">
          <Dado rotulo="Nome no Google">{c.nome || '—'}</Dado>
          <Dado rotulo="Situação"><span className={c.situacao === 'ENABLED' ? 'text-emerald-300' : 'text-red-300'}>{termo(c.situacao)}</span></Dado>
          <Dado rotulo="Moeda · fuso">{c.moeda} · {c.fuso.replace('America/', '').replace('_', ' ')}</Dado>
          <Dado rotulo="Nota de otimização">{c.notaOtimizacao != null ? `${Math.round(c.notaOtimizacao * 100)}%` : '—'}</Dado>
          <Dado rotulo="Marcação automática (gclid)"><span className={c.marcacaoAutomatica ? '' : 'text-red-300'}>{c.marcacaoAutomatica ? 'ligada' : 'desligada'}</span></Dado>
          <Dado rotulo="Rastreamento de conversões">{termo(c.rastreamento) || '—'}{c.idRastreamento ? ` · AW-${c.idRastreamento}` : ''}</Dado>
          <Dado rotulo="Aceitou termos de dados do cliente"><span className={c.aceitouTermosDeDados ? '' : 'text-amber-300'}>{simNao(c.aceitouTermosDeDados)}</span></Dado>
          <Dado rotulo="Conta de teste · administradora">{simNao(c.teste)} · {simNao(c.administradora)}</Dado>
          {c.inelegivel.length > 0 && <Dado rotulo="Sem pagar por conversão porque">{c.inelegivel.map((x) => termo(x)).join(', ')}</Dado>}
          {(c.modeloDeUrl || c.sufixoDeUrl) && <Dado rotulo="Modelo · sufixo de URL">{c.modeloDeUrl || '—'} · {c.sufixoDeUrl || '—'}</Dado>}
        </div>
      </Secao>

      <BlocoGoogle titulo="Faturamento" bloco={g.faturamento}>
        {(l) => l.map((f, i) => (
          <div key={i} className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2">
            <Dado rotulo="Situação"><span className={f.situacao === 'APPROVED' ? 'text-emerald-300' : 'text-amber-300'}>{termo(f.situacao)}</span></Dado>
            <Dado rotulo="Conta de pagamentos">{f.nomeDaConta || '—'}<span className="text-zinc-500"> {f.contaDePagamentos}</span></Dado>
            <Dado rotulo="Perfil de pagamentos">{f.nomeDoPerfil || '—'}<span className="text-zinc-500"> {f.perfil}</span></Dado>
            <Dado rotulo="Desde">{dataDaConta(f.desde)}{f.ate ? ` até ${dataDaConta(f.ate)}` : ''}</Dado>
          </div>
        ))}
      </BlocoGoogle>

      <BlocoGoogle titulo="Orçamento da conta" bloco={g.orcamentoDaConta}>
        {(l) => l.map((o, i) => (
          <div key={i} className="grid grid-cols-2 sm:grid-cols-4 gap-x-3 gap-y-2">
            <Dado rotulo="Situação">{termo(o.situacao)}</Dado>
            <Dado rotulo="Limite aprovado">{o.semLimite ? 'sem limite' : o.limite != null ? m(o.limite) : '—'}</Dado>
            <Dado rotulo="Já servido">{m(o.servido)}</Dado>
            <Dado rotulo="Desde">{dataDaConta(o.desde)}{o.ate ? ` até ${dataDaConta(o.ate)}` : ''}</Dado>
          </div>
        ))}
      </BlocoGoogle>

      <BlocoGoogle titulo="Ações de conversão" bloco={g.conversoes}>
        {(l) => (
          <ul className="space-y-1.5">
            {l.map((a) => (
              <li key={a.id} className="text-xs">
                <span className="text-zinc-100">{a.nome}</span>{' '}
                {a.nossa && <span className={`${selo} bg-emerald-500/15 text-emerald-300`}>TrueTrack</span>}{' '}
                {a.usadaPeloPainel && !a.nossa && <span className={`${selo} bg-amber-500/15 text-amber-300`} title="O painel envia as vendas para esta ação, que não é a TAG TrueTrack.">recebe as vendas do painel</span>}{' '}
                <span className={`${selo} ${a.principal ? 'bg-sky-500/15 text-sky-300' : 'bg-white/5 text-zinc-400'}`}>{a.principal ? 'principal' : 'secundária'}</span>
                <p className="text-[11px] text-zinc-500">
                  {termo(a.tipo)} · {termo(a.categoria)} · {termo(a.contagem) || '—'} · janela {a.janelaDias ?? '—'} d{a.situacao !== 'ENABLED' ? ` · ${termo(a.situacao)}` : ''}
                  {a.nossa && !a.noPadrao && <span className="text-amber-300"> · fora do padrão (todas por clique, 90 d)</span>}
                </p>
              </li>
            ))}
          </ul>
        )}
      </BlocoGoogle>

      <BlocoGoogle titulo="Campanhas agora" bloco={g.campanhas}>
        {(l) => (
          <ul className="space-y-1.5">
            {l.map((x) => (
              <li key={x.id} className="flex items-start gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="text-zinc-100 truncate" title={x.nome}>{x.nome}</p>
                  <p className="text-[11px] text-zinc-500">
                    {termo(x.situacao)}{x.situacaoPrincipal && x.situacaoPrincipal !== x.situacao ? ` · ${termo(x.situacaoPrincipal)}` : ''}
                    {x.motivos.length ? ` (${x.motivos.map((y) => termo(y)).join(', ')})` : ''} · {termo(x.canal)} · {x.orcamentoDia != null ? `${m(x.orcamentoDia)}/dia` : 'sem orçamento'}
                  </p>
                </div>
                <div className="text-right tabular-nums shrink-0">
                  <p className={x.gastoHoje > 0 ? 'text-emerald-300 font-semibold' : 'text-zinc-600'}>{x.gastoHoje > 0 ? m(x.gastoHoje) : '—'}</p>
                  {x.gastoHoje > 0 && <p className="text-[11px] text-zinc-500">{x.cliques} cliques · {x.conversoes} conv.</p>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </BlocoGoogle>

      <BlocoGoogle titulo="Anúncios reprovados ou limitados" bloco={g.reprovados}>
        {(l) => (
          <ul className="space-y-1.5">
            {l.map((a) => (
              <li key={a.id} className="text-xs">
                <span className={`${selo} ${a.aprovacao === 'DISAPPROVED' ? 'bg-red-500/15 text-red-300' : 'bg-amber-500/15 text-amber-300'}`}>{termo(a.aprovacao)}</span>{' '}
                <span className="text-zinc-100">{[...new Set(a.motivos.map((y) => motivoEmPortugues(y)))].join(', ') || 'sem motivo informado'}</span>
                <p className="text-[11px] text-zinc-500 truncate">{a.campanha}{a.grupo ? ` · ${a.grupo}` : ''}{a.nome ? ` · ${a.nome}` : ''}</p>
              </li>
            ))}
          </ul>
        )}
      </BlocoGoogle>

      <BlocoGoogle titulo="Últimas alterações" bloco={g.alteracoes}>
        {(l) => (
          <ul className="space-y-1">
            {l.map((a, i) => (
              <li key={i} className="text-xs">
                <span className="text-zinc-500 tabular-nums">{dataDaConta(a.quando)}</span>{' '}
                <span className="text-zinc-200">{termo(a.operacao)} {termo(a.oQue)}</span>
                {a.campos.length > 0 && a.operacao === 'UPDATE' && <span className="text-zinc-500"> ({a.campos.length} {a.campos.length === 1 ? 'campo' : 'campos'})</span>}
                <p className="text-[11px] text-zinc-500 truncate">{a.quem || 'sem autor'} · {termo(a.por)}{a.campanha ? ` · ${a.campanha}` : ''}</p>
              </li>
            ))}
          </ul>
        )}
      </BlocoGoogle>

      <BlocoGoogle titulo="Quem tem acesso" bloco={g.acessos}>
        {(l) => (
          <ul className="space-y-1">
            {l.map((u, i) => <li key={i} className="text-xs text-zinc-200">{u.email || 'sem e-mail'} <span className="text-zinc-500">· {termo(u.papel)} · desde {dataDaConta(u.desde)}</span></li>)}
          </ul>
        )}
      </BlocoGoogle>
    </div>
  );
}

function DoBanco({ b }: { b: DetalheBanco }) {
  const maior = Math.max(1, ...b.dias.map((d) => d.gasto));
  const temGasto = b.dias.some((d) => d.gasto > 0);
  return (
    <>
      {temGasto && (
        <Secao titulo="Gasto por dia" nota="14 dias">
          <div className="flex items-end gap-1 h-14">
            {b.dias.map((d) => (
              <div key={d.data} className="flex-1 h-full flex items-end" title={`${dataDaConta(d.data)}: ${brl(d.gasto)}`}>
                <div className={`w-full rounded-sm ${d.gasto > 0 ? 'bg-[#E4E6EB]/70' : 'bg-white/10'}`} style={{ height: `${d.gasto > 0 ? Math.max(6, (d.gasto / maior) * 100) : 3}%` }} />
              </div>
            ))}
          </div>
          <div className="flex justify-between text-[10px] text-zinc-600 tabular-nums"><span>{dataDaConta(b.dias[0].data).slice(0, 5)}</span><span>hoje</span></div>
        </Secao>
      )}
      {b.campanhas.length > 0 && (
        <Secao titulo="Campanhas" nota={`${b.campanhas.length} no banco`}>
          <ul className="space-y-1.5">
            {b.campanhas.slice(0, 12).map((x) => (
              <li key={x.id} className="flex items-start gap-2 text-xs">
                <div className="min-w-0 flex-1">
                  <p className="text-zinc-100 truncate" title={x.nome}>{x.nome}</p>
                  <p className="text-[11px] text-zinc-500">
                    {termo(x.situacao)}{x.situacaoPrincipal && x.situacaoPrincipal !== x.situacao ? ` · ${termo(x.situacaoPrincipal)}` : ''}
                    {x.orcamentoDia ? ` · ${brl(x.orcamentoDia)}/dia` : ''}
                  </p>
                </div>
                <div className="text-right tabular-nums shrink-0 text-[11px] text-zinc-500">
                  <p className={x.gastoHoje > 0 ? 'text-xs text-emerald-300 font-semibold' : 'text-xs text-zinc-600'}>{dinheiro(x.gastoHoje)}</p>
                  <p>30 d {dinheiro(x.gasto30)}</p>
                </div>
              </li>
            ))}
          </ul>
          {b.campanhas.length > 12 && <p className="text-[11px] text-zinc-500">e mais {b.campanhas.length - 12}</p>}
        </Secao>
      )}
      {b.ocorrencias.length > 0 && (
        <Secao titulo="Ocorrências de política" nota={String(b.ocorrencias.length)}>
          <ul className="space-y-1.5">
            {b.ocorrencias.map((o, i) => (
              <li key={i} className="text-xs">
                <span className="text-zinc-500 tabular-nums">{dia(o.desde)}</span>{' '}
                <span className={`${selo} ${o.resolvidaEm ? 'bg-white/5 text-zinc-400' : o.grave ? 'bg-red-500/15 text-red-300' : 'bg-amber-500/15 text-amber-300'}`}>
                  {o.tipo === 'account_suspended' ? 'conta suspensa' : o.tipo === 'ad_disapproved' ? 'anúncio reprovado' : 'anúncio limitado'}{o.resolvidaEm ? ' · resolvido' : ''}
                </span>{' '}
                <span className="text-zinc-200">{motivoEmPortugues(o.rotulo) || 'motivo não identificado'}</span>
                {(o.campanha || o.dominio) && <p className="text-[11px] text-zinc-500 truncate">{[o.campanha, o.dominio].filter(Boolean).join(' · ')}</p>}
                {o.antes.length > 0 && <p className="text-[11px] text-zinc-500">Antes da queda: {o.antes.join(' · ')}</p>}
              </li>
            ))}
          </ul>
        </Secao>
      )}
    </>
  );
}

const ATALHOS = [
  ['Reconectar / desativar', '/dashboard/contas'],
  ['Ligar a um produto', '/dashboard/geral/integracoes'],
  ['Saúde', '/dashboard/health'],
  ['Risco', '/dashboard/risco'],
  ['Padrões de bloqueio', '/dashboard/policy'],
] as const;

/** De qual principal a conta é e quem são as irmãs; na principal, as subcontas. Clicar troca a conta do painel. */
function DoGrupo({ c, grupo, contas, abrirConta }: { c: ContaControle; grupo: GrupoDeContas; contas: ContaControle[]; abrirConta?: (customerId: string) => void }) {
  const principal = contas.find((x) => x.papel.principal) || null;
  const outras = contas.filter((x) => x.customerId !== c.customerId && !x.papel.principal);
  const botao = (x: ContaControle) => (
    <button key={x.customerId} type="button" onClick={() => abrirConta?.(x.customerId)} disabled={!abrirConta} title={`${x.nome} · ${x.numero}`}
      className="flex items-center gap-1.5 max-w-full px-2 py-1 rounded-lg border border-white/10 text-xs text-zinc-200 hover:border-white/25 cursor-pointer disabled:cursor-default">
      <span className="truncate">{x.nome}</span>
      <span className={`${selo} ${SITUACAO[x.situacao].cor}`}>{SITUACAO[x.situacao].rotulo}</span>
      {x.gastoHoje > 0 && <span className="text-emerald-300 tabular-nums shrink-0">{brl(x.gastoHoje)}</span>}
    </button>
  );
  return (
    <Secao titulo={c.papel.principal ? 'Subcontas desta principal' : 'Conta principal e irmãs'} nota={`${grupo.nome} · ${grupo.contas.length} contas`}>
      {!c.papel.principal && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[11px] text-zinc-500">Principal</span>
          {principal ? <>{botao(principal)}<SeloPrincipal /></> : (
            <span className="text-xs text-zinc-300">{grupo.nome}<span className="text-zinc-500"> · {grupo.tipo === 'login' ? `login ${grupo.email}, sem conta principal marcada` : 'administradora fora do painel'}</span></span>
          )}
        </div>
      )}
      {outras.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {!c.papel.principal && <span className="text-[11px] text-zinc-500">Irmãs</span>}
          {outras.map(botao)}
        </div>
      ) : <p className="text-xs text-zinc-500">{c.papel.principal ? 'Nenhuma subconta no painel.' : 'Nenhuma outra conta desta principal no painel.'}</p>}
    </Secao>
  );
}

export function DetalheDaConta({ c, agora, fechar, bancoInicial = null, googleInicial = null, grupo = null, doGrupo = [], abrirConta }: {
  c: ContaControle; agora: number; fechar: () => void; bancoInicial?: DetalheBanco | null; googleInicial?: DetalheGoogle | null;
  /** O grupo da conta (principal + subcontas) e as contas dele, para navegar entre elas. */
  grupo?: GrupoDeContas | null; doGrupo?: ContaControle[]; abrirConta?: (customerId: string) => void;
}) {
  const [banco, setBanco] = useState<DetalheBanco | null>(bancoInicial);
  const [google, setGoogle] = useState<DetalheGoogle | null>(googleInicial);
  const [lendo, setLendo] = useState(false);
  const [erroGoogle, setErroGoogle] = useState<string | null>(null);
  const s = SITUACAO[c.situacao];

  useEffect(() => {
    let vivo = true;
    fetchAuthJson<DetalheBanco>(`/api/geral/contas-controle/detalhe?conta=${c.customerId}`).then((r) => { if (vivo) setBanco(r); }).catch(() => { /* fica só o resumo da lista */ });
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    window.addEventListener('keydown', esc);
    return () => { vivo = false; window.removeEventListener('keydown', esc); };
  }, [c.customerId, fechar]);

  const lerDoGoogle = async () => {
    setLendo(true); setErroGoogle(null);
    try {
      const res = await fetchAuth(`/api/geral/contas-controle/detalhe?conta=${c.customerId}&fonte=google`);
      const j = await res.json().catch(() => ({}));
      if (!res.ok) setErroGoogle(j.error || 'O Google não respondeu.');
      else setGoogle(j as DetalheGoogle);
    } catch { setErroGoogle('Não consegui falar com o painel.'); }
    setLendo(false);
  };

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={`Conta ${c.nome}`}>
      <div className="absolute inset-0 bg-black/60" onClick={fechar} />
      <aside className="absolute right-0 top-0 h-full w-full max-w-2xl bg-[#161D31] border-l border-white/10 overflow-y-auto">
        <header className="sticky top-0 z-10 bg-[#161D31] border-b border-white/8 px-4 py-3 flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-zinc-100 truncate"><NomeDaConta nome={c.nome} papel={c.papel} /></p>
            <p className="text-[11px] text-zinc-500 tabular-nums">
              {c.numero} <span className={`${selo} ml-1 ${s.cor}`}>{s.rotulo}</span>
              {!c.comLogin && c.situacao !== 'sem_login' && <span className={`${selo} ml-1 ${SITUACAO.sem_login.cor}`}>sem login</span>}
              {c.desativada && c.situacao !== 'desativada' && <span className={`${selo} ml-1 ${SITUACAO.desativada.cor}`}>desativada</span>}
            </p>
          </div>
          <button type="button" onClick={fechar} aria-label="Fechar" className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-white/10 cursor-pointer"><X className="w-4 h-4" /></button>
        </header>

        <div className="p-4 space-y-2">
          <div className="grid grid-cols-4 gap-2">
            {([['Hoje', c.gastoHoje], ['7 dias', c.gasto7], ['30 dias', c.gasto30], ['Total', c.gastoTotal]] as const).map(([r, v]) => (
              <div key={r} className="bg-[#1E263B] border border-white/8 rounded-xl px-3 py-2">
                <p className="text-[11px] text-zinc-500">{r}</p>
                <p className={`text-sm font-semibold tabular-nums ${v > 0 ? 'text-zinc-100' : 'text-zinc-600'}`}>{dinheiro(v)}</p>
              </div>
            ))}
          </div>

          {grupo && <DoGrupo c={c} grupo={grupo} contas={doGrupo} abrirConta={abrirConta} />}

          {c.problemas.length > 0 && (
            <Secao titulo="Problemas em aberto">
              <ul className="space-y-1">
                {c.problemas.map((p) => (
                  <li key={p.texto} className="text-xs text-zinc-300">
                    <span className={`${selo} ${p.grave ? 'bg-red-500/15 text-red-300' : 'bg-amber-500/15 text-amber-300'}`}>{p.texto}</span> {p.dica}
                  </li>
                ))}
              </ul>
            </Secao>
          )}

          <Secao titulo="No painel">
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-2">
              <Dado rotulo="No painel desde">{dia(c.criadaEm)}</Dado>
              <Dado rotulo="Primeiro · último gasto">{dataDaConta(c.primeiroGasto)} · {dataDaConta(c.ultimoGasto)}</Dado>
              <Dado rotulo="Campanhas ativas / todas">{c.campAtivas} / {c.campTotal}</Dado>
              {caida(c.situacao) && (
                <Dado rotulo="Queda">
                  <span className="text-red-300">{c.caiuEm ? (c.caidaAoConectar ? `já entrou caída (vista em ${dia(c.caiuEm)})` : horaBrt(c.caiuEm)) : 'sem data'}</span>
                  {c.durouDias != null && ` · durou ${c.durouAprox ? '~' : ''}${c.durouDias} d`}
                  {c.motivoQueda && <p className="text-zinc-400">{c.motivoQueda}</p>}
                </Dado>
              )}
              <Dado rotulo="Última leitura do monitor"><span className={c.leituraAtrasada ? 'text-amber-300' : ''}>{c.lidaEm ? `${haQuanto(agora - Date.parse(c.lidaEm))} (${horaBrt(c.lidaEm)})` : 'nunca'}</span></Dado>
              <Dado rotulo="Login do Google">{c.email || '—'}<p className="text-zinc-500">projeto OAuth {c.oauth}{c.mcc ? ` · MCC ${c.mcc}` : ''}</p></Dado>
              <Dado rotulo="Produto">{c.produtos.join(', ') || 'sem produto'}</Dado>
              <Dado rotulo="Gestor">{c.gestor || 'sem gestor'}</Dado>
              <Dado rotulo="TAG TrueTrack">
                <span className={c.temTag ? 'text-emerald-300' : 'text-zinc-400'}>{c.temTag ? 'tem' : 'não tem'}</span>
                {c.temTag && ` · ${c.enviadas30} venda${c.enviadas30 === 1 ? '' : 's'} em 30 d`}{c.ultimoEnvio && <p className="text-zinc-500">última {horaBrt(c.ultimoEnvio)}</p>}
              </Dado>
              {c.risco && c.risco.nivel !== 'suspensa' && <Dado rotulo="Risco">{c.risco.nota} · {NIVEL_DE_RISCO[c.risco.nivel] || 'não classificado'}{c.risco.motivos.length > 0 && <p className="text-zinc-500">{c.risco.motivos.join(' · ')}</p>}</Dado>}
              {c.esperaAte && <Dado rotulo="Em espera até">{horaBrt(c.esperaAte)}</Dado>}
            </div>
          </Secao>

          {banco && <DoBanco b={banco} />}

          <div className="flex flex-wrap gap-1.5 pt-1">
            {ATALHOS.map(([r, h]) => <Link key={h} href={h} className="px-2.5 py-1.5 rounded-lg text-[11px] border border-white/10 text-zinc-400 hover:text-zinc-200 hover:border-white/20">{r} →</Link>)}
          </div>

          <div className="border-t border-white/8 pt-3 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={lerDoGoogle} disabled={lendo || !c.comLogin}
                className="px-3 py-2 rounded-lg text-xs font-semibold bg-[#005AE3] text-white hover:bg-[#004BC0] disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed flex items-center gap-1.5">
                {lendo ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} {lendo ? 'Lendo…' : 'Ler do Google agora'}
              </button>
              <span className="text-[11px] text-zinc-500">{c.comLogin ? '8 consultas, só desta conta' : 'Sem login: reconecte a conta para ler.'}</span>
            </div>
            {erroGoogle && <p className="text-xs text-amber-300">{erroGoogle}</p>}
            {google && <DoGoogle g={google} agora={agora} />}
          </div>
        </div>
      </aside>
    </div>
  );
}
