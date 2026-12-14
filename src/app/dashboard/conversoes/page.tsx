'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Target, RefreshCw, AlertTriangle, CheckCircle2, Clock, ArrowRightLeft } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, post, card } from '@/lib/ui';

type Acao = { id: string; nome: string; tipo: string; principal: boolean; nossa: boolean; conversoes: number; todas: number; valor: number };
type Conta = {
  conta: string; customerId: string; plataforma: number; plataformaComClique: number; receita: number;
  entregues: number; recusadas: number; esperando: number; acoes: Acao[]; contadoPeloGuia: number;
  veredito: string; nivel: 'ok' | 'pronta' | 'atencao' | 'espera' | 'problema'; erro: string | null;
};
type Dados = {
  periodo: { startDate: string; endDate: string; days: number };
  contas: Conta[];
  resumo: { plataforma: number; contadoHoje: number; entregues: number; prontas: number; emDobro: number };
};

const TIPO: Record<string, string> = { WEBPAGE: 'tag do site', UPLOAD_CLICKS: 'envio por sistema', UPLOAD_CALLS: 'ligações' };

const SELO: Record<Conta['nivel'], { l: string; c: string; icone: React.ReactNode }> = {
  problema: { l: 'contando em dobro', c: 'bg-red-500/10 text-red-400', icone: <AlertTriangle className="w-3.5 h-3.5" /> },
  pronta: { l: 'pronta para virar', c: 'bg-[#E4E6EB]/10 text-[#E4E6EB]', icone: <ArrowRightLeft className="w-3.5 h-3.5" /> },
  atencao: { l: 'ainda não confiável', c: 'bg-amber-500/10 text-amber-300', icone: <AlertTriangle className="w-3.5 h-3.5" /> },
  espera: { l: 'juntando dados', c: 'bg-white/5 text-zinc-400', icone: <Clock className="w-3.5 h-3.5" /> },
  ok: { l: 'lance com 100% das vendas', c: 'bg-[#28C76F]/10 text-[#28C76F]', icone: <CheckCircle2 className="w-3.5 h-3.5" /> },
};

function Barra({ rotulo, valor, max, cor, nota }: { rotulo: string; valor: number; max: number; cor: string; nota?: string }) {
  return (
    <div className="flex items-center gap-3">
      <span className="w-40 sm:w-52 text-[11px] text-zinc-400 shrink-0 truncate">{rotulo}</span>
      <div className="flex-1 h-4 bg-white/5 rounded overflow-hidden">
        <div className={`h-full ${cor}`} style={{ width: `${max > 0 ? Math.min(100, (valor / max) * 100) : 0}%` }} />
      </div>
      <span className="w-20 text-right text-xs tabular-nums text-zinc-200">{valor}{nota ? <span className="text-zinc-500"> {nota}</span> : null}</span>
    </div>
  );
}

function ContaBox({ c, reload }: { c: Conta; reload: () => void }) {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const selo = SELO[c.nivel];
  const max = Math.max(c.plataforma, ...c.acoes.map((a) => a.todas), 1);
  const atuais = c.acoes.filter((a) => a.principal && !a.nossa);

  const virar = async () => {
    const lista = atuais.map((a) => a.nome).join(', ') || 'nenhuma';
    if (!window.confirm(
      `Virar o lance da conta ${c.conta} para a NOSSA conversão?\n\n` +
      `• A ação da TrueTrack (TAG TrueTrack ou TAG UPFIY - Compra) vira a única principal\n• Viram secundárias: ${lista}\n\n` +
      `Isso muda o que o lance automático usa para otimizar. As campanhas podem oscilar por alguns dias enquanto o Google reaprende. Confirmar?`
    )) return;
    setBusy(true); setMsg('Alterando no Google Ads…');
    const res = await post('/api/conversoes/comparativo', { action: 'virar', customer_id: c.customerId });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(res.ok ? 'Feito — o lance desta conta agora usa a nossa conversão.' : b.error);
    if (res.ok) reload();
  };

  // Venda contada em dobro: mais de uma ação de compra guiando o lance. Cada uma pode virar secundária (uma por vez, sempre com confirmação).
  const principais = c.acoes.filter((a) => a.principal);
  const duplicada = principais.length > 1;
  // Sugestão para manter: a principal cuja contagem fica mais perto das vendas reais da plataforma.
  // Só sugere quando a candidata realmente contou vendas (duas ações com 0 não dão base nenhuma pra escolher).
  const candidata = duplicada ? [...principais].sort((a, b) => Math.abs(a.todas - c.plataforma) - Math.abs(b.todas - c.plataforma))[0] : null;
  const manter = candidata && candidata.todas > 0 ? candidata : null;
  const rebaixar = async (a: Acao) => {
    const ficam = principais.filter((x) => x.id !== a.id).map((x) => x.nome).join(', ');
    if (!window.confirm(
      `Tornar "${a.nome}" secundária na conta ${c.conta}?` + '\n\n' +
      `• Ela continua registrando as vendas, mas para de guiar o lance` + '\n' +
      `• Continuam principais: ${ficam}` + '\n\n' +
      'Muda o que o lance automático usa para otimizar; as campanhas podem oscilar por alguns dias. Confirmar?'
    )) return;
    setBusy(true); setMsg('Alterando no Google Ads…');
    const res = await post('/api/conversoes/comparativo', { action: 'rebaixar', customer_id: c.customerId, action_id: a.id });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(res.ok ? `Feito: "${a.nome}" agora é secundária.` : b.error);
    if (res.ok) reload();
  };

  return (
    <div className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-zinc-100">{c.conta}</h3>
        <span className="text-xs text-zinc-500">{c.customerId}</span>
        <span className={`text-xs px-2 py-0.5 rounded-md flex items-center gap-1 ${selo.c}`}>{selo.icone} {selo.l}</span>
        {c.receita > 0 && <span className="ml-auto text-xs text-zinc-400">{brl(c.receita)} em vendas</span>}
      </div>
      <p className="text-xs text-zinc-300">{c.veredito}</p>
      {c.erro && <p className="text-[11px] text-red-400">{c.erro}</p>}

      <div className="space-y-1.5">
        <Barra rotulo="Vendeu na plataforma (a verdade)" valor={c.plataforma} max={max} cor="bg-zinc-300/60" />
        {c.acoes.map((a) => (
          <Barra key={a.id}
            rotulo={`${a.nossa ? '★ ' : ''}${a.nome} · ${TIPO[a.tipo] || a.tipo}`}
            valor={a.todas} max={max}
            cor={a.nossa ? 'bg-[#005AE3]' : a.principal ? 'bg-sky-400/70' : 'bg-white/20'}
            nota={a.principal ? '· guia o lance' : ''} />
        ))}
      </div>

      {duplicada && (
        <div className="rounded-lg border border-red-500/25 bg-red-500/5 p-3 space-y-2">
          <p className="text-xs text-red-300"><b>{principais.length} ações principais de compra</b>: cada venda está sendo contada {principais.length}x. Deixe só uma guiando o lance.</p>
          {principais.map((a) => (
            <div key={a.id} className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-zinc-200 min-w-[200px] flex-1">{a.nossa ? '★ ' : ''}{a.nome} <span className="text-zinc-500">· contou {a.todas} de {c.plataforma} vendas</span></span>
              {manter?.id === a.id
                ? <span className="text-[11px] px-2 py-1 rounded-md bg-emerald-500/15 text-emerald-300">sugestão: manter (mais perto das vendas reais)</span>
                : <button onClick={() => rebaixar(a)} disabled={busy} className="text-[11px] px-2.5 py-1.5 rounded-md border border-red-400/40 text-red-300 hover:bg-red-500/10 disabled:opacity-40 cursor-pointer">Tornar secundária</button>}
            </div>
          ))}
        </div>
      )}

      <p className="text-[11px] text-zinc-500">
        Nosso envio no período: <b className="text-zinc-300">{c.entregues}</b> entregue(s)
        {c.recusadas > 0 && <> · <span className="text-red-400">{c.recusadas} recusada(s)</span></>}
        {c.esperando > 0 && <> · {c.esperando} esperando</>}
        {c.plataforma > 0 && <> · {c.plataformaComClique} de {c.plataforma} vendas chegaram com o clique do Google</>}
      </p>

      {(c.nivel === 'pronta' || (c.nivel === 'problema' && c.acoes.some((a) => a.nossa))) && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button onClick={virar} disabled={busy}
            className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1">
            <ArrowRightLeft className="w-3.5 h-3.5" /> Deixar só a nossa guiando o lance
          </button>
          <span className="text-[11px] text-zinc-500">as outras viram secundárias — continuam registrando, só param de guiar</span>
        </div>
      )}
      {msg && <p className="text-xs text-zinc-300">{msg}</p>}
    </div>
  );
}

export default function ConversoesPage() {
  return <ConversoesConteudo />;
}

const NIVEIS = [
  { k: 'todas', l: 'Todas' },
  { k: 'problema', l: 'Em dobro' },
  { k: 'pronta', l: 'Prontas para virar' },
  { k: 'atencao', l: 'Não confiável' },
  { k: 'espera', l: 'Juntando dados' },
  { k: 'ok', l: 'Lance 100%' },
] as const;
type FiltroNivel = (typeof NIVEIS)[number]['k'];

// Uma linha por conta (compacta); clicar abre o detalhe completo (barras, ações e botões).
function LinhaConta({ c, reload }: { c: Conta; reload: () => void }) {
  const [aberta, setAberta] = useState(false);
  const selo = SELO[c.nivel];
  const google = Math.round(c.contadoPeloGuia);
  const perdaPct = c.plataforma > 0 ? Math.max(0, Math.round((1 - google / c.plataforma) * 100)) : null;
  const cobertura = c.plataforma > 0 ? Math.min(100, Math.round((c.entregues / c.plataforma) * 100)) : null;
  return (
    <>
      <tr onClick={() => setAberta((v) => !v)} className="border-b border-white/5 hover:bg-white/[0.03] cursor-pointer align-middle">
        <td className="px-4 py-3">
          <p className="text-zinc-100 font-medium">{c.conta}</p>
          <p className="text-[11px] text-zinc-500 tabular-nums">{c.customerId}</p>
        </td>
        <td className="px-4 py-3"><span className={`text-[11px] px-2 py-0.5 rounded-md inline-flex items-center gap-1 whitespace-nowrap ${selo.c}`}>{selo.icone} {selo.l}</span></td>
        <td className="px-4 py-3 text-right tabular-nums text-zinc-200">{c.plataforma}</td>
        <td className="px-4 py-3 text-right tabular-nums text-sky-300">{google}</td>
        <td className={`px-4 py-3 text-right tabular-nums ${perdaPct !== null && perdaPct > 15 ? 'text-red-400' : 'text-zinc-300'}`}>{perdaPct === null ? '—' : `${perdaPct}%`}</td>
        <td className="px-4 py-3 text-right tabular-nums text-[#E4E6EB]">{c.entregues}{cobertura !== null && <span className="text-zinc-500"> · {cobertura}%</span>}{c.recusadas > 0 && <span className="text-red-400"> · {c.recusadas} rec.</span>}</td>
        <td className="px-4 py-3 text-right tabular-nums text-zinc-300">{c.receita > 0 ? brl(c.receita) : '—'}</td>
        <td className="px-4 py-3 text-right text-[11px] text-zinc-500">{aberta ? 'fechar ▴' : 'detalhes ▾'}</td>
      </tr>
      {aberta && (
        <tr className="border-b border-white/5 bg-black/20">
          <td colSpan={8} className="px-4 py-4"><ContaBox c={c} reload={reload} /></td>
        </tr>
      )}
    </>
  );
}

// `produtoFixo`: embutido no dash do produto — só as vendas e contas dele, sem TopBar.
export function ConversoesConteudo({ produtoFixo }: { produtoFixo?: string }) {
  const { periodo: range } = usePeriodo(); // período global do painel
  const [d, setD] = useState<Dados | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  const load = useCallback((fresh = false) => {
    setCarregando(true); setErr(null);
    fetchAuthJson<Dados>(`/api/conversoes/comparativo?range=${range}${fresh ? '&fresh=1' : ''}${produtoFixo ? `&product_id=${encodeURIComponent(produtoFixo)}` : ''}`)
      .then(setD).catch((e) => setErr(String(e?.message || e))).finally(() => setCarregando(false));
  }, [range, produtoFixo]);
  useEffect(() => { load(); }, [load]);

  const perda = d && d.resumo.plataforma > 0 ? Math.round((1 - d.resumo.contadoHoje / d.resumo.plataforma) * 100) : 0;
  const [filtro, setFiltro] = useState<FiltroNivel>('todas');
  const [busca, setBusca] = useState('');
  const [ordem, setOrdem] = useState<'perda' | 'vendas' | 'nome'>('perda');
  const lista = useMemo(() => {
    if (!d) return [];
    const q = busca.trim().toLowerCase();
    const perdaDe = (c: Conta) => (c.plataforma > 0 ? 1 - c.contadoPeloGuia / c.plataforma : -1);
    return d.contas
      .filter((c) => (filtro === 'todas' || c.nivel === filtro) && (!q || `${c.conta} ${c.customerId}`.toLowerCase().includes(q)))
      .sort((a, b) => (ordem === 'nome' ? a.conta.localeCompare(b.conta) : ordem === 'vendas' ? b.plataforma - a.plataforma : perdaDe(b) - perdaDe(a)));
  }, [d, filtro, busca, ordem]);
  const contagem = (k: FiltroNivel) => (!d ? 0 : k === 'todas' ? d.contas.length : d.contas.filter((c) => c.nivel === k).length);
  const cobertura = d && d.resumo.plataforma > 0 ? Math.min(100, Math.round((d.resumo.entregues / d.resumo.plataforma) * 100)) : 0;
  const googlePct = d && d.resumo.plataforma > 0 ? Math.min(100, Math.round((d.resumo.contadoHoje / d.resumo.plataforma) * 100)) : 0;

  return (
    <div className={produtoFixo ? '' : 'min-h-screen'}>
      {!produtoFixo && <TopBar title="Conversões no Google" subtitle="O que você vendeu × o que o Google ficou sabendo — conta por conta" />}
      <div className={`space-y-4 ${produtoFixo ? '' : 'p-4 sm:p-6'}`}>
        {produtoFixo && <p className="text-[11px] text-amber-300/90">Aqui a barra cinza e a verde são só de {produtoFixo}; as azuis (o que o Google contou) são da conta inteira — o Google não separa por produto.</p>}
        <details className={`${card} !py-3 group`}>
          <summary className="text-sm font-semibold text-zinc-100 flex items-center gap-2 cursor-pointer list-none">
            <Target className="w-4 h-4 text-[#E4E6EB]" /> Como ler esta tela <span className="ml-auto text-[11px] font-normal text-zinc-500 group-open:hidden">abrir</span>
          </summary>
          <p className="text-xs text-zinc-300 leading-relaxed mt-2">
            O lance automático do Google só aprende com as vendas que <b>chegam até ele</b>. <b>Vendas</b> é o que a plataforma de pagamento vendeu;
            <b className="text-sky-300"> Google contou</b> é o que a tag do site ou a UTMify registraram (é o que guia o lance hoje); <b className="text-[#E4E6EB]">Nosso envio</b> é o que o TrueTrack entregou.
            Quando o nosso envio encosta nas vendas e passa do que o Google contou, a conta está <b>pronta para virar</b>. Clique numa conta para ver o detalhe e agir.
          </p>
        </details>

        <div className="flex flex-wrap items-center gap-2">
          <SeletorPeriodo />
          <button onClick={() => load(true)} disabled={carregando} className="ml-auto text-xs text-zinc-400 hover:text-white cursor-pointer flex items-center gap-1">
            <RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} /> atualizar do Google
          </button>
        </div>

        {err && <p className="text-sm text-red-400">{err}</p>}
        {!d && !err && <p className="text-sm text-zinc-400">Lendo as conversões de cada conta no Google Ads…</p>}

        {d && (
          <>
            <div className="grid gap-3 lg:grid-cols-[1.4fr_1fr]">
              <div className={`${card} space-y-3`}>
                <p className="text-[11px] uppercase tracking-wide text-zinc-500">Do pagamento ao lance — todas as contas, {d.periodo.days} dias</p>
                {[
                  { l: 'Vendas na plataforma', v: d.resumo.plataforma, w: 100, cor: 'bg-zinc-300/60' },
                  { l: 'Google contou', v: d.resumo.contadoHoje, w: googlePct, cor: 'bg-sky-400/70' },
                  { l: 'Nosso envio', v: d.resumo.entregues, w: cobertura, cor: 'bg-[#005AE3]' },
                ].map((b) => (
                  <div key={b.l} className="flex items-center gap-3">
                    <span className="w-36 text-xs text-zinc-400 shrink-0">{b.l}</span>
                    <div className="flex-1 h-3 bg-white/5 rounded-full overflow-hidden"><div className={`h-full rounded-full ${b.cor}`} style={{ width: `${b.w}%` }} /></div>
                    <span className="w-14 text-right text-sm font-semibold tabular-nums text-zinc-100">{b.v}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-3">
                {[
                  { l: 'Vendas que o lance não vê', v: `${Math.max(0, perda)}%`, c: perda > 15 ? 'text-red-400' : 'text-[#28C76F]' },
                  { l: 'Cobertura do nosso envio', v: `${cobertura}%`, c: cobertura >= 80 ? 'text-[#28C76F]' : 'text-amber-300' },
                  { l: 'Prontas para virar', v: d.resumo.prontas, c: d.resumo.prontas ? 'text-[#E4E6EB]' : 'text-zinc-400' },
                  { l: 'Contando em dobro', v: d.resumo.emDobro, c: d.resumo.emDobro ? 'text-red-400' : 'text-zinc-400' },
                ].map((s) => (
                  <div key={s.l} className="bg-white/[0.03] border border-white/8 rounded-xl px-4 py-3">
                    <p className="text-[11px] uppercase tracking-wide text-zinc-500">{s.l}</p>
                    <p className={`text-2xl font-bold tabular-nums mt-0.5 ${s.c}`}>{s.v}</p>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {NIVEIS.map((f) => (
                <button key={f.k} onClick={() => setFiltro(f.k)}
                  className={`text-xs px-3 py-1.5 rounded-lg border cursor-pointer transition-colors ${filtro === f.k ? 'bg-[#E4E6EB] text-black border-[#E4E6EB] font-semibold' : 'border-white/10 text-zinc-300 hover:bg-white/5'}`}>
                  {f.l} <span className={filtro === f.k ? 'text-black/60' : 'text-zinc-500'}>{contagem(f.k)}</span>
                </button>
              ))}
              <div className="ml-auto flex items-center gap-2">
                <select value={ordem} onChange={(e) => setOrdem(e.target.value as typeof ordem)} className="bg-white/5 border border-white/10 rounded-lg px-2 py-1.5 text-xs text-zinc-200 outline-none cursor-pointer">
                  <option value="perda">Maior perda primeiro</option>
                  <option value="vendas">Mais vendas primeiro</option>
                  <option value="nome">Nome A–Z</option>
                </select>
                <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar conta…"
                  className="w-40 bg-white/5 border border-white/10 rounded-lg px-3 py-1.5 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-white/25" />
              </div>
            </div>

            <div className={`${card} !p-0 overflow-hidden`}>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-left text-[11px] uppercase tracking-wide text-zinc-500 border-b border-white/8">
                      <th className="px-4 py-3 font-medium">Conta</th>
                      <th className="px-4 py-3 font-medium">Situação</th>
                      <th className="px-4 py-3 font-medium text-right">Vendas</th>
                      <th className="px-4 py-3 font-medium text-right">Google contou</th>
                      <th className="px-4 py-3 font-medium text-right">Perda</th>
                      <th className="px-4 py-3 font-medium text-right">Nosso envio</th>
                      <th className="px-4 py-3 font-medium text-right">Receita</th>
                      <th className="px-4 py-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {lista.length === 0 && <tr><td colSpan={8} className="px-4 py-8 text-center text-zinc-500">Nenhuma conta neste filtro.</td></tr>}
                    {lista.map((c) => <LinhaConta key={c.customerId} c={c} reload={() => load(true)} />)}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="text-[11px] text-zinc-500">
              Só entram as vendas de campanhas de contas conectadas. O Google leva algumas horas para mostrar uma conversão enviada, então o dia de hoje sempre parece menor do que é.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
