'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronDown, ChevronRight, Copy, Link2, Search } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, card, post } from '@/lib/ui';
import { haQuanto } from '@/lib/frescor';
import { useAgora } from '@/lib/useFrescor';
import { INTERVALOS, useAutoAtualizar } from '@/lib/useAutoAtualizar';
import { IdadeDoDado } from '@/components/dashboard/IdadeDoDado';
import { GoogleAdsLogo } from '@/components/ui/GoogleAdsLogo';
import { type BlocoDeContas, type ContaControle, type ListaContas, type OrdemContas, PESO_SITUACAO, SITUACAO, blocosDeContas, caida, erroDeLogin, numeroDaConta, ordenarContas } from '@/lib/contas-controle';
import { NomeDaConta } from '@/components/dashboard/NomeDaConta';
import { DetalheDaConta, dia, dinheiro } from './ControleDeContasDetalhe';

// CONTROLE DE CONTAS — o painel único das contas do Google Ads: quantas são, quais estão vivas, quais caíram (e quando),
// quanto cada uma gasta e o que há de errado. A lista só lê o banco (atualiza sozinha a cada 60 s, sem gastar cota do Google);
// o Google só é consultado no painel lateral, a pedido, uma conta por vez.
// Visual no padrão de "Contas & Permissões": cartões grandes no topo e cada conta numa linha-cartão (nome, selos, gasto, ação).
// Dois modos: POR CONTA PRINCIPAL (padrão: a principal é o título do bloco, as subcontas ficam recuadas dentro)
// e LISTA CORRIDA (uma conta por linha). O agrupamento e a soma de cada grupo vêm de lib/contas-controle.ts.
// As ações da linha não alteram nada no Google: reconectar gera o mesmo link de "Contas & Permissões"; as outras são atalhos.

type Filtro = 'todas' | 'ativas' | 'gastando' | 'suspensas' | 'semlogin' | 'problema';
type Ordem = 'padrao' | OrdemContas;
type Modo = 'grupos' | 'lista';
type Secao = 'gastando' | 'paradas' | 'recentes' | 'antigas';

const FILTROS: { chave: Filtro; rotulo: string; passa: (c: ContaControle) => boolean }[] = [
  { chave: 'todas', rotulo: 'Todas', passa: () => true },
  { chave: 'ativas', rotulo: 'Ativas', passa: (c) => c.situacao === 'ativa' },
  { chave: 'gastando', rotulo: 'Gastando', passa: (c) => c.gastoHoje > 0 },
  { chave: 'suspensas', rotulo: 'Suspensas', passa: (c) => caida(c.situacao) },
  { chave: 'semlogin', rotulo: 'Sem login', passa: (c) => !c.comLogin },
  { chave: 'problema', rotulo: 'Com problema', passa: (c) => !caida(c.situacao) && c.problemas.length > 0 },
];
const ORDENS: { chave: Ordem; rotulo: string }[] = [
  { chave: 'padrao', rotulo: 'Gastando primeiro' },
  { chave: 'd30', rotulo: 'Gasto de 30 dias' },
  { chave: 'total', rotulo: 'Gasto total' },
  { chave: 'situacao', rotulo: 'Situação' },
  { chave: 'novas', rotulo: 'Mais novas no painel' },
  { chave: 'queda', rotulo: 'Caíram por último' },
];
// Ordem padrão: quem gasta hoje, depois as vivas sem gasto, depois as que caíram há pouco, por último as caídas antigas (recolhidas).
const SECOES: { chave: Secao; titulo: string; tom: string }[] = [
  { chave: 'gastando', titulo: 'Gastando hoje', tom: 'bg-emerald-400' },
  { chave: 'paradas', titulo: 'Sem gasto hoje', tom: 'bg-zinc-500' },
  { chave: 'recentes', titulo: 'Caíram nos últimos 7 dias', tom: 'bg-red-500' },
  { chave: 'antigas', titulo: 'Suspensas antigas', tom: 'bg-zinc-600' },
];
const ORDEM_DAS_SECOES = SECOES.map((s) => s.chave);
const SETE_DIAS = 7 * 86400_000;
const secaoDaConta = (c: ContaControle, agora: number): Secao =>
  c.gastoHoje > 0 ? 'gastando' : !caida(c.situacao) ? 'paradas' : c.caiuEm && agora - Date.parse(c.caiuEm) < SETE_DIAS ? 'recentes' : 'antigas';
/** Na lista corrida cada conta é um bloco sozinho, com os números dela. */
const blocoDeUmaConta = (c: ContaControle): BlocoDeContas => ({
  chave: c.customerId, grupo: null, contas: [c], nome: c.nome, situacao: c.situacao, gastoHoje: c.gastoHoje, gasto7: c.gasto7, gasto30: c.gasto30, gastoTotal: c.gastoTotal,
  campAtivas: c.campAtivas, campTotal: c.campTotal, criadaEm: c.criadaEm, caiuEm: c.caiuEm, comProblema: 0,
});

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const selo = 'px-2 py-0.5 rounded-md text-xs whitespace-nowrap';
const parar = (e: { stopPropagation: () => void }) => e.stopPropagation();

/** Cartão grande do topo: número colorido, rótulo em negrito e uma linha de dica. */
function Cartao({ valor, rotulo, dica, cor, borda, ativo, onClick }: { valor: string | number; rotulo: string; dica: string; cor: string; borda: string; ativo?: boolean; onClick?: () => void }) {
  const corpo = (
    <>
      <p className={`text-2xl font-bold tabular-nums ${cor}`}>{valor}</p>
      <p className="text-xs font-semibold text-zinc-200">{rotulo}</p>
      <p className="text-[11px] text-zinc-500 truncate" title={dica}>{dica}</p>
    </>
  );
  const base = `${card} py-3! text-left min-w-0 ${ativo ? 'border-[#E4E6EB]/50' : borda}`;
  return onClick
    ? <button type="button" onClick={onClick} aria-pressed={!!ativo} className={`${base} cursor-pointer hover:border-white/25`}>{corpo}</button>
    : <div className={base}>{corpo}</div>;
}

/** O gasto em destaque, à direita: hoje grande (verde quando há gasto) e 30 dias embaixo. */
function Gasto({ hoje, d30, total, extra }: { hoje: number; d30: number; total: number; extra?: string }) {
  return (
    <div className="text-left sm:text-right text-[11px] tabular-nums basis-full sm:basis-auto sm:w-52 shrink-0">
      <p><b className={`text-base ${hoje > 0 ? 'text-emerald-300' : 'text-zinc-600'}`}>{brl(hoje)}</b><span className="text-zinc-500"> hoje</span></p>
      <p className="text-zinc-500">30 dias <span className="text-zinc-300">{dinheiro(d30)}</span> · total {dinheiro(total)}</p>
      {extra && <p className="text-zinc-500">{extra}</p>}
    </div>
  );
}

/** Uma conta numa linha-cartão. Clicar na linha abre o painel lateral; os botões da direita são as ações. */
function LinhaConta({ c, agora, abrir, noGrupo }: { c: ContaControle; agora: number; abrir: () => void; noGrupo?: boolean }) {
  const [link, setLink] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const morta = caida(c.situacao);
  const s = SITUACAO[c.situacao];
  const reconectar = !c.comLogin || erroDeLogin(c.erro);
  const criarTag = c.temTagNativa === false && !morta && c.gasto7 > 0; // sem tag nativa + META COMPRA
  const ligarProduto = c.produtos.length === 0 && !morta;

  // O mesmo link de reconexão da tela "Contas & Permissões" (uso único; não gasta cota do Google).
  const gerarLink = async () => {
    setMsg('Gerando o link…');
    const res = await post('/api/contas', { action: 'link', id: c.id });
    const b = await res.json().catch(() => ({}));
    if (!res.ok || !b.url) { setMsg(b.error || 'Não consegui gerar o link.'); return; }
    setLink(String(b.url)); setMsg(null);
  };

  const terceira = [
    c.email ? `login ${c.email}` : 'sem e-mail de login',
    `projeto ${c.oauth}`,
    c.mcc ? `administradora ${c.mcc}` : '',
    c.criadaEm ? `no painel desde ${dia(c.criadaEm)}` : '',
    c.lidaEm ? `lida ${haQuanto(agora - Date.parse(c.lidaEm))}` : 'nunca lida',
  ].filter(Boolean).join(' · ');
  const quarta = [c.produtos.join(', '), c.gestor ? `gestor ${c.gestor}` : '', c.enviadas30 > 0 ? `${plural(c.enviadas30, 'venda enviada', 'vendas enviadas')} em 30 dias` : ''].filter(Boolean).join(' · ');
  const queda = c.caiuEm
    ? `${c.caidaAoConectar ? 'já entrou caída' : `caiu em ${dia(c.caiuEm)}`}${c.durouDias != null ? ` · durou ${c.durouAprox ? '~' : ''}${c.durouDias} d` : ''}`
    : morta ? 'queda sem data' : null;

  return (
    <div role="button" tabIndex={0} onClick={abrir} onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) abrir(); }}
      className="px-3.5 py-3 space-y-1.5 cursor-pointer hover:bg-white/[0.03] outline-none focus-visible:bg-white/[0.05]">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-2 text-xs">
        <span className={`w-9 h-9 rounded-lg bg-white/[0.06] flex items-center justify-center shrink-0 ${morta ? 'opacity-50' : ''}`}><GoogleAdsLogo className="w-5 h-5" /></span>
        <div className="min-w-0 flex-1 basis-52">
          <p className={`text-sm font-semibold truncate ${morta ? 'text-zinc-400' : 'text-zinc-100'}`} title={c.nome}><NomeDaConta nome={c.nome} papel={c.papel} semPrincipal={noGrupo} /></p>
          <p className="text-[11px] text-zinc-500 tabular-nums">{c.numero}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 basis-64 flex-1 min-w-0">
          <span className={`${selo} ${s.cor}`}>{s.rotulo}</span>
          {!c.comLogin && c.situacao !== 'sem_login' && <span className={`${selo} ${SITUACAO.sem_login.cor}`}>sem login</span>}
          {c.desativada && c.situacao !== 'desativada' && <span className={`${selo} ${SITUACAO.desativada.cor}`}>desativada</span>}
          {queda && <span className={`${selo} bg-white/5 text-zinc-300`} title={c.caidaAoConectar ? 'Entrou no painel já caída: o dia real da queda não é conhecido.' : 'Dia em que o monitor viu a queda.'}>{queda}</span>}
          {c.motivoQueda && <span className={`${selo} bg-red-500/10 text-red-300 max-w-full truncate`} title={c.motivoQueda}>{c.motivoQueda}</span>}
          {c.problemas.map((p) => (
            <span key={p.texto} title={p.dica} className={`${selo} ${p.grave ? 'bg-red-500/15 text-red-300 ring-1 ring-red-400/30' : 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-400/30'}`}>{p.texto}</span>
          ))}
          {ligarProduto && <span className={`${selo} bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/30`}>sem produto</span>}
        </div>
        <Gasto hoje={c.gastoHoje} d30={c.gasto30} total={c.gastoTotal}
          extra={c.campTotal ? `${plural(c.campAtivas, 'ativa', 'ativas')} de ${plural(c.campTotal, 'campanha', 'campanhas')}` : 'sem campanha'} />
        {(reconectar || criarTag || ligarProduto) && (
          <div className="flex flex-wrap items-center gap-1.5 shrink-0" onClick={parar} onKeyDown={parar}>
            {reconectar && (
              <button type="button" onClick={gerarLink}
                className={`px-3 py-1.5 rounded-lg font-semibold cursor-pointer flex items-center gap-1.5 ${morta ? 'border border-white/15 text-zinc-200 hover:bg-white/10' : 'bg-[#005AE3] text-white hover:bg-[#004BC0]'}`}>
                <Link2 className="w-3.5 h-3.5" /> Reconectar
              </button>
            )}
            {criarTag && <Link href="/dashboard/integrations" className="px-3 py-1.5 rounded-lg border border-white/15 text-zinc-200 hover:bg-white/10 font-semibold">Criar tag nativa</Link>}
            {ligarProduto && <Link href="/dashboard/geral/integracoes?aba=contas" className="px-3 py-1.5 rounded-lg border border-white/15 text-zinc-200 hover:bg-white/10 font-semibold">Ligar a produto</Link>}
          </div>
        )}
      </div>
      <p className="text-[11px] text-zinc-500 truncate sm:pl-[50px]" title={terceira}>{terceira}</p>
      {quarta && <p className="text-[11px] text-zinc-500 truncate sm:pl-[50px]" title={quarta}>{quarta}</p>}
      {msg && <p className="text-[11px] text-zinc-300 sm:pl-[50px]">{msg}</p>}
      {link && (
        <div className="flex flex-wrap items-center gap-2 bg-[#161D31] border border-white/10 rounded-lg p-2 sm:ml-[50px] cursor-default" onClick={parar} onKeyDown={parar}>
          <code className="text-[11px] font-mono text-zinc-300 break-all flex-1 min-w-0">{link}</code>
          <button type="button" aria-label="Copiar o link" onClick={() => { void navigator.clipboard?.writeText(link); setCopiado(true); setTimeout(() => setCopiado(false), 1500); }} className="text-zinc-400 hover:text-white cursor-pointer">
            {copiado ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
          </button>
          <a href={link} target="_blank" rel="noreferrer" className="px-2.5 py-1 rounded-lg bg-white/10 text-zinc-100 text-xs">Abrir</a>
        </div>
      )}
    </div>
  );
}

/** Bloco de uma conta principal: título com a soma do grupo e, dentro, as contas recuadas (a principal primeiro). */
function BlocoDoGrupo({ b, agora, aberto, alternar, abrirConta }: { b: BlocoDeContas; agora: number; aberto: boolean; alternar: () => void; abrirConta: (id: string) => void }) {
  const g = b.grupo;
  const total = g?.contas.length ?? b.contas.length;
  // Quantas contas em cada situação, da melhor para a pior: "1 ativa · 2 suspensas".
  const situacoes = [...new Set(b.contas.map((c) => c.situacao))].sort((x, y) => PESO_SITUACAO[x] - PESO_SITUACAO[y])
    .map((s) => { const n = b.contas.filter((c) => c.situacao === s).length; return `${n} ${(n === 1 ? SITUACAO[s].rotulo : SITUACAO[s].plural).toLowerCase()}`; }).join(' · ');
  const Seta = aberto ? ChevronDown : ChevronRight;
  return (
    <div className="rounded-xl border border-white/8 bg-[#283046] overflow-hidden">
      <button type="button" onClick={alternar} aria-expanded={aberto} className="w-full flex flex-wrap items-center gap-x-3.5 gap-y-1.5 px-3.5 py-3 text-left cursor-pointer hover:bg-white/[0.03]">
        <Seta className="w-4 h-4 text-zinc-400 shrink-0" aria-hidden />
        <div className="min-w-0 flex-1 basis-52">
          <p className="text-sm font-semibold text-zinc-100 truncate" title={b.nome}>{b.nome}</p>
          <p className="text-[11px] text-zinc-400 truncate">
            {b.contas.length < total ? `${b.contas.length} de ${plural(total, 'conta', 'contas')}` : plural(total, 'conta', 'contas')} · {situacoes}
            {b.comProblema > 0 && <span className="text-amber-300"> · {b.comProblema} com problema</span>}
          </p>
          <p className="text-[11px] text-zinc-500 truncate tabular-nums" title={g?.email || undefined}>
            {g?.principalNumero ? `principal ${numeroDaConta(g.principalNumero)}` : 'sem conta principal marcada'}{g?.email ? ` · login ${g.email}` : ''}
          </p>
        </div>
        <Gasto hoje={b.gastoHoje} d30={b.gasto30} total={b.gastoTotal} />
      </button>
      {aberto && (
        <div className="ml-4 sm:ml-6 border-l border-l-white/15 border-t border-t-white/5 divide-y divide-white/5 bg-[#1E263B]">
          {b.contas.map((c) => <LinhaConta key={c.customerId} c={c} agora={agora} abrir={() => abrirConta(c.customerId)} noGrupo />)}
        </div>
      )}
    </div>
  );
}

/** A tela, já com os dados. Separada da carga para poder ser montada com dados prontos. */
export function PainelDeContas({ dados, agora, rodape }: { dados: ListaContas; agora: number; rodape?: React.ReactNode }) {
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [ordem, setOrdem] = useState<Ordem>('padrao');
  const [busca, setBusca] = useState('');
  const [aberta, setAberta] = useState<string | null>(null);
  const [modo, setModo] = useState<Modo>('grupos');
  // Grupo que a pessoa abriu ou fechou à mão. Sem escolha: aberto se tem conta ativa ou gastando hoje (ou se há busca).
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});
  const [verAntigas, setVerAntigas] = useState(false);
  const r = dados.resumo;
  const buscando = busca.trim() !== '';

  const visiveis = useMemo(() => {
    const termo = busca.trim().toLowerCase();
    const digitos = termo.replace(/\D/g, '');
    const passa = FILTROS.find((f) => f.chave === filtro)!.passa;
    // O nome da principal também vale: buscar "PF100" traz todas as contas dela.
    const achou = (c: ContaControle) => !termo || c.nome.toLowerCase().includes(termo) || (c.email || '').toLowerCase().includes(termo)
      || (c.papel.grupoNome || '').toLowerCase().includes(termo)
      || (digitos.length >= 3 && c.customerId.includes(digitos)) || c.produtos.some((p) => p.toLowerCase().includes(termo));
    return dados.contas.filter((c) => passa(c) && achou(c));
  }, [dados.contas, filtro, busca]);

  // Os blocos da lista, já em ordem. Na ordem padrão vêm separados em seções (a seção de um grupo é a da melhor conta dele).
  // O dia de referência das seções é o da leitura (dados.agora): a lista não precisa ser refeita a cada minuto.
  const secoes = useMemo(() => {
    const criterio: OrdemContas = ordem === 'padrao' ? 'hoje' : ordem;
    const blocos = modo === 'grupos' ? blocosDeContas(visiveis, dados.grupos, criterio) : ordenarContas(visiveis, criterio).map(blocoDeUmaConta);
    if (ordem !== 'padrao') return [{ secao: null, blocos }];
    const lidoEm = Date.parse(dados.agora);
    const secaoDoBloco = (b: BlocoDeContas) => ORDEM_DAS_SECOES[Math.min(...b.contas.map((c) => ORDEM_DAS_SECOES.indexOf(secaoDaConta(c, lidoEm))))];
    return SECOES.map((s) => ({ secao: s, blocos: blocos.filter((b) => secaoDoBloco(b) === s.chave) })).filter((s) => s.blocos.length > 0);
  }, [modo, visiveis, dados.grupos, dados.agora, ordem]);

  const comVida = useMemo(() => new Set(dados.contas.filter((c) => c.papel.grupo && (c.situacao === 'ativa' || c.gastoHoje > 0)).map((c) => c.papel.grupo!)), [dados.contas]);
  const estaAberto = (chave: string) => abertos[chave] ?? (buscando || comVida.has(chave));
  const todosOsBlocos = secoes.flatMap((s) => s.blocos);
  const nGrupos = todosOsBlocos.filter((b) => b.grupo).length;
  const algumAberto = todosOsBlocos.some((b) => b.grupo && estaAberto(b.chave));
  const contaAberta = aberta ? dados.contas.find((c) => c.customerId === aberta) || null : null;
  const grupoDaAberta = contaAberta?.papel.grupo ? dados.grupos.find((g) => g.chave === contaAberta.papel.grupo) || null : null;
  const alternar = (f: Filtro) => setFiltro((atual) => (atual === f ? 'todas' : f));
  const fechar = useCallback(() => setAberta(null), []);

  const desenhar = (b: BlocoDeContas) => (b.grupo
    ? <BlocoDoGrupo key={b.chave} b={b} agora={agora} aberto={estaAberto(b.chave)} alternar={() => setAbertos((a) => ({ ...a, [b.chave]: !estaAberto(b.chave) }))} abrirConta={setAberta} />
    : b.contas.map((c) => (
      <div key={c.customerId} className="rounded-xl border border-white/8 bg-[#1E263B] overflow-hidden">
        <LinhaConta c={c} agora={agora} abrir={() => setAberta(c.customerId)} />
      </div>
    )));

  return (
    <div className="space-y-4 min-w-0">
      <p className="text-xs text-zinc-400 tabular-nums">
        <b className="text-zinc-200">{plural(r.total, 'conta', 'contas')}</b> · {plural(r.principais, 'principal', 'principais')} com {r.emGrupo} contas dentro · {plural(r.avulsas, 'avulsa', 'avulsas')}
        {r.nuncaLidas > 0 && <> · {plural(r.nuncaLidas, 'nunca lida', 'nunca lidas')}</>}{r.desativadas > 0 && <> · {plural(r.desativadas, 'desativada', 'desativadas')}</>}
      </p>

      <div className="space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Cartao valor={r.ativas} rotulo="Ativas" dica="rodando no Google" cor="text-emerald-300" borda="border-emerald-400/30" ativo={filtro === 'ativas'} onClick={() => alternar('ativas')} />
          <Cartao valor={r.suspensas} rotulo="Suspensas" dica="caíram ou foram encerradas" cor={r.suspensas ? 'text-red-300' : 'text-zinc-300'} borda={r.suspensas ? 'border-red-400/25' : 'border-white/10'} ativo={filtro === 'suspensas'} onClick={() => alternar('suspensas')} />
          <Cartao valor={r.semLogin} rotulo="Sem login" dica={r.semLogin ? 'o painel não lê: reconectar' : 'todas conectadas'} cor={r.semLogin ? 'text-amber-300' : 'text-zinc-300'} borda={r.semLogin ? 'border-amber-400/30' : 'border-white/10'} ativo={filtro === 'semlogin'} onClick={() => alternar('semlogin')} />
          <Cartao valor={r.comProblema} rotulo="Com problema" dica={r.comProblema ? 'contas vivas com algo em aberto' : 'nada em aberto'} cor={r.comProblema ? 'text-amber-300' : 'text-emerald-300'} borda={r.comProblema ? 'border-amber-400/30' : 'border-emerald-400/20'} ativo={filtro === 'problema'} onClick={() => alternar('problema')} />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Cartao valor={r.gastandoHoje} rotulo="Gastando hoje" dica="contas com gasto hoje" cor="text-zinc-100" borda="border-white/10" ativo={filtro === 'gastando'} onClick={() => alternar('gastando')} />
          <Cartao valor={brl(r.gastoHoje)} rotulo="Gasto de hoje" dica="todas as contas somadas" cor="text-emerald-300" borda="border-white/10" />
          <Cartao valor={brl(r.gasto30)} rotulo="Gasto de 30 dias" dica="todas as contas somadas" cor="text-zinc-100" borda="border-white/10" />
          <Cartao valor={r.cairam7} rotulo="Caíram em 7 dias" dica={r.entraramCaidas7 ? `mais ${r.entraramCaidas7} que já entraram caídas` : 'quedas vistas pelo monitor'} cor={r.cairam7 ? 'text-red-300' : 'text-zinc-300'} borda={r.cairam7 ? 'border-red-400/25' : 'border-white/10'}
            onClick={() => { setFiltro('suspensas'); setOrdem('queda'); }} />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {FILTROS.map((f) => (
          <button key={f.chave} type="button" onClick={() => setFiltro(f.chave)}
            className={`px-2.5 py-1.5 rounded-lg text-xs border cursor-pointer ${filtro === f.chave ? 'bg-[#E4E6EB]/15 border-[#E4E6EB]/40 text-[#E4E6EB]' : 'border-white/10 text-zinc-400 hover:text-zinc-200'}`}>
            {f.rotulo} <span className="tabular-nums text-zinc-500">{dados.contas.filter(f.passa).length}</span>
          </button>
        ))}
        <label className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-white/5 border border-white/10 text-xs text-zinc-300 min-w-0 flex-1 sm:flex-none sm:w-64 sm:ml-auto">
          <Search className="w-3.5 h-3.5 text-zinc-500 shrink-0" aria-hidden />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Conta, principal, número ou e-mail" aria-label="Buscar conta"
            className="bg-transparent outline-none flex-1 min-w-0 placeholder:text-zinc-600" />
        </label>
        <select value={ordem} onChange={(e) => setOrdem(e.target.value as Ordem)} aria-label="Ordenar por"
          className="bg-[#161D31] border border-white/10 rounded-lg px-2 py-1.5 text-xs text-zinc-300 outline-none cursor-pointer">
          {ORDENS.map((o) => <option key={o.chave} value={o.chave}>{o.rotulo}</option>)}
        </select>
        <div className="flex rounded-lg border border-white/10 overflow-hidden" role="group" aria-label="Modo da lista">
          {([['grupos', 'Por conta principal'], ['lista', 'Lista corrida']] as const).map(([m, rotulo]) => (
            <button key={m} type="button" onClick={() => setModo(m)} aria-pressed={modo === m}
              className={`px-2.5 py-1.5 text-xs cursor-pointer ${modo === m ? 'bg-[#E4E6EB]/15 text-[#E4E6EB]' : 'text-zinc-400 hover:text-zinc-200'}`}>{rotulo}</button>
          ))}
        </div>
      </div>

      {secoes.map(({ secao, blocos }) => {
        const contas = blocos.flatMap((b) => b.contas);
        // As suspensas antigas ficam recolhidas, a não ser que a pessoa esteja olhando justamente para elas.
        const podeRecolher = secao?.chave === 'antigas' && !buscando && filtro !== 'suspensas';
        const recolhida = podeRecolher && !verAntigas;
        return (
          <section key={secao?.chave || 'unica'} className="space-y-2">
            {secao && (
              <h2 className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold text-zinc-100">
                <span className={`w-2.5 h-2.5 rounded-full ${secao.tom}`} aria-hidden />
                {secao.titulo}
                <span className="text-xs font-normal text-zinc-400 tabular-nums">
                  {plural(contas.length, 'conta', 'contas')}
                  {contas.some((c) => c.gastoHoje > 0) && <> · {brl(contas.reduce((s, c) => s + c.gastoHoje, 0))} hoje</>}
                  {contas.some((c) => c.gasto30 > 0) && <> · {brl(contas.reduce((s, c) => s + c.gasto30, 0))} em 30 dias</>}
                </span>
              </h2>
            )}
            {recolhida
              ? <button type="button" onClick={() => setVerAntigas(true)} className="text-xs text-zinc-400 hover:text-zinc-200 underline underline-offset-2 cursor-pointer">ver as {plural(contas.length, 'suspensa antiga', 'suspensas antigas')}</button>
              : <div className="space-y-2">{blocos.map(desenhar)}</div>}
            {podeRecolher && verAntigas && (
              <button type="button" onClick={() => setVerAntigas(false)} className="text-xs text-zinc-500 hover:text-zinc-300 underline underline-offset-2 cursor-pointer">esconder as suspensas antigas</button>
            )}
          </section>
        );
      })}
      {visiveis.length === 0 && <p className="text-sm text-zinc-400">Nenhuma conta neste filtro.</p>}

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-zinc-500">
        <span>
          {visiveis.length} de {plural(r.total, 'conta', 'contas')}{modo === 'grupos' ? ` · ${plural(nGrupos, 'principal', 'principais')}` : ''} · clique numa conta para ver tudo
          {modo === 'grupos' && nGrupos > 0 && (
            <button type="button" onClick={() => setAbertos(Object.fromEntries(dados.grupos.map((g) => [g.chave, !algumAberto])))} className="ml-2 underline underline-offset-2 hover:text-zinc-300 cursor-pointer">{algumAberto ? 'fechar todos' : 'abrir todos'}</button>
          )}
        </span>
        {rodape}
      </div>

      {contaAberta && (
        <DetalheDaConta c={contaAberta} agora={agora} fechar={fechar} grupo={grupoDaAberta} abrirConta={setAberta}
          doGrupo={grupoDaAberta ? grupoDaAberta.contas.map((id) => dados.contas.find((x) => x.customerId === id)).filter((x): x is ContaControle => !!x) : []} />
      )}
    </div>
  );
}

export function ControleDeContas() {
  const [dados, setDados] = useState<ListaContas | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const agora = useAgora();
  // `silencioso` = atualização automática: troca os números sem apagar a tela nem mostrar erro. A rota só lê do banco.
  const marcarRef = useRef<() => void>(() => {});
  const buscar = useCallback((silencioso: boolean) =>
    fetchAuthJson<ListaContas>('/api/geral/contas-controle')
      .then((r) => { setDados(r); setErro(null); if (!silencioso) marcarRef.current(); })
      .catch((e) => { if (silencioso) throw e; setErro(String(e?.message || e)); }), []);
  const recarregar = useCallback(() => buscar(true), [buscar]);
  const auto = useAutoAtualizar(recarregar, { intervalo: INTERVALOS.pesada });
  useEffect(() => { marcarRef.current = auto.marcar; }, [auto.marcar]);
  useEffect(() => { void buscar(false); }, [buscar]);

  if (erro && !dados) return <p className="text-xs text-red-400">Não consegui carregar as contas: {erro}</p>;
  if (!dados) return <p className="text-xs text-zinc-500">Carregando contas…</p>;
  return (
    <PainelDeContas dados={dados} agora={agora}
      rodape={<IdadeDoDado telaEm={auto.atualizadoEm} falhas={auto.falhas} emPausa={auto.emPausa} intervalo={INTERVALOS.pesada} />} />
  );
}
