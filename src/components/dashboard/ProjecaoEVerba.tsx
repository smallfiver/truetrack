'use client';

import { useCallback, useEffect, useState } from 'react';
import { TrendingUp, ArrowRightLeft, Undo2, RefreshCw } from 'lucide-react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl0, card } from '@/lib/ui';

// Projeção ("no ritmo de hoje você fecha o dia/mês com X") + Realocar verba ("tira de quem perde,
// põe em quem está presa pelo orçamento"). Duas perguntas que o gestor faz todo dia e hoje responde
// na calculadora. A projeção usa só receita ligada a campanha conectada — mesma régua do ranking de ROI.

type Proj = {
  hora: number; confianca: 'baixa' | 'media' | 'alta';
  hoje: { receita: number; gasto: number; lucro: number; vendas: number; faturamento_total: number; reembolso?: number; taxa?: number; projecao: { receita: number; gasto: number; lucro: number; roas: number | null } };
  mes: { ate_ontem: { receita: number; gasto: number; lucro: number }; projecao: { receita: number; gasto: number; lucro: number; roas: number | null }; dias_restantes: number };
  base: { media_7d: { receita: number; gasto: number }; teto_gasto_dia: number; parte_do_dia_vendida: number };
};
type Lado = { id: string; nome: string; conta: string; produto: string | null; orcamento: number; novo: number; roas: number; lucro7d: number; vendas: number };
type Par = { de: Lado; para: Lado & { cpa: number; cpa_target: number | null }; valor: number; mesma_oferta: boolean; ganho_estimado_dia: number };
type Realoc = {
  pares: Par[]; perdendo: number; presas: number;
  historico: { id: number; created_at: string; user_email: string; de_nome: string; de_antes: number; de_depois: number; para_nome: string; para_antes: number; para_depois: number; desfeito_em: string | null }[];
};

const x = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(2).replace('.', ',')}x`);
const sinal = (v: number) => (v >= 0 ? 'text-[#28C76F]' : 'text-red-400');
const CONF = { baixa: 'ainda cedo — poucas vendas do dia pra projetar', media: 'meio do dia — projeção razoável', alta: 'fim do dia — projeção firme' };

export function ProjecaoEVerba({ recolhida = false }: { recolhida?: boolean } = {}) {
  // No Resumo a projeção chega FECHADA: o que aparece é o resultado real do dia; a estimativa abre com um clique (a escolha fica salva no navegador).
  const [aberta, setAberta] = useState(() => { if (!recolhida) return true; try { return localStorage.getItem('tt_projecao_aberta') === '1'; } catch { return false; } });
  const alternar = () => setAberta((v) => { try { localStorage.setItem('tt_projecao_aberta', v ? '0' : '1'); } catch { /* sem armazenamento: só não lembra */ } return !v; });
  const [p, setP] = useState<Proj | null>(null);
  const [r, setR] = useState<Realoc | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [confirmando, setConfirmando] = useState<number | null>(null);
  const [aplicando, setAplicando] = useState<number | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const carregar = useCallback(() => {
    setCarregando(true); setErro(null);
    Promise.all([fetchAuthJson<Proj>('/api/dashboard/projecao'), fetchAuthJson<Realoc>('/api/dashboard/realocar')])
      .then(([a, b]) => { setP(a); setR(b); })
      .catch((e) => setErro(String(e?.message || e)))
      .finally(() => setCarregando(false));
  }, []);
  useEffect(() => { carregar(); }, [carregar]);

  const aplicar = async (i: number, par: Par) => {
    if (confirmando !== i) { setConfirmando(i); return; }
    setConfirmando(null); setAplicando(i); setMsg(null);
    const res = await fetchAuth('/api/dashboard/realocar', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ de_id: par.de.id, de_novo: par.de.novo, para_id: par.para.id, para_novo: par.para.novo }),
    });
    const j = await res.json().catch(() => ({}));
    setAplicando(null);
    setMsg(res.ok && j.ok ? `Feito: ${brl0(par.valor)}/dia saiu de "${par.de.nome}" e entrou em "${par.para.nome}". Grupo avisado.` : `Não consegui aplicar: ${j.error || 'erro'}`);
    if (res.ok && j.ok) carregar();
  };
  const desfazer = async (id: number) => {
    setMsg(null);
    const res = await fetchAuth('/api/dashboard/realocar', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ desfazer: id }) });
    const j = await res.json().catch(() => ({}));
    setMsg(res.ok && j.ok ? 'Orçamentos voltaram ao que eram.' : `Não consegui desfazer: ${j.error || 'erro'}`);
    if (res.ok && j.ok) carregar();
  };

  if (recolhida && !aberta) {
    return (
      <div className={`${card} flex flex-wrap items-center gap-x-4 gap-y-2`}>
        <TrendingUp className="w-4 h-4 text-zinc-400" />
        <p className="text-xs text-zinc-300">
          {p ? <>Hoje até agora (real): {p.hoje.vendas} venda(s) · {brl0(p.hoje.receita)} − {brl0(p.hoje.gasto)}{(p.hoje.taxa ?? 0) > 0 ? ` − ${brl0(p.hoje.taxa ?? 0)} de taxa e imposto` : ''} = <b className={sinal(p.hoje.lucro)}>{brl0(p.hoje.lucro)}</b></> : erro ? <span className="text-red-400">{erro}</span> : 'Calculando…'}
        </p>
        <button onClick={alternar} className="ml-auto text-xs text-zinc-400 hover:text-white border border-white/10 rounded-md px-3 py-1.5 cursor-pointer">Ver projeção e realocar verba</button>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
      {/* ---- Projeção ---- */}
      <div className={`${card} space-y-4`}>
        <div className="flex items-center gap-2">
          <TrendingUp className="w-4 h-4 text-[#28C76F]" />
          <h3 className="text-sm font-semibold text-zinc-100">No ritmo de hoje, você fecha com…</h3>
          {recolhida && <button onClick={alternar} className="ml-auto text-[11px] text-zinc-500 hover:text-white cursor-pointer">fechar</button>}
          <button onClick={carregar} title="Atualizar" className={`${recolhida ? '' : 'ml-auto '}p-1.5 rounded-md border border-white/10 text-zinc-400 hover:text-white cursor-pointer`}>
            <RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} />
          </button>
        </div>
        {erro && <p className="text-xs text-red-400">{erro}</p>}
        {!p && !erro && <p className="text-xs text-zinc-500">Calculando…</p>}
        {p && (
          <>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg bg-black/20 border border-white/5 p-3">
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">Hoje</p>
                <p className={`text-2xl font-bold tabular-nums ${sinal(p.hoje.projecao.lucro)}`}>{brl0(p.hoje.projecao.lucro)}</p>
                <p className="text-[11px] text-zinc-400">lucro projetado · ROAS {x(p.hoje.projecao.roas)}</p>
                <p className="text-[11px] text-zinc-500 mt-1.5">até agora: {p.hoje.vendas} venda(s) · {brl0(p.hoje.receita)} − {brl0(p.hoje.gasto)}{(p.hoje.taxa ?? 0) > 0 ? ` − ${brl0(p.hoje.taxa ?? 0)} de taxa e imposto` : ''} = <span className={sinal(p.hoje.lucro)}>{brl0(p.hoje.lucro)}</span>{(p.hoje.reembolso ?? 0) > 0 ? ` · já sem ${brl0(p.hoje.reembolso ?? 0)} de reembolso` : ''}</p>
                <p className="text-[11px] text-zinc-500">projeção: {brl0(p.hoje.projecao.receita)} − {brl0(p.hoje.projecao.gasto)}</p>
              </div>
              <div className="rounded-lg bg-black/20 border border-white/5 p-3">
                <p className="text-[11px] uppercase tracking-wider text-zinc-500">Mês</p>
                <p className={`text-2xl font-bold tabular-nums ${sinal(p.mes.projecao.lucro)}`}>{brl0(p.mes.projecao.lucro)}</p>
                <p className="text-[11px] text-zinc-400">lucro projetado · ROAS {x(p.mes.projecao.roas)}</p>
                <p className="text-[11px] text-zinc-500 mt-1.5">até ontem: <span className={sinal(p.mes.ate_ontem.lucro)}>{brl0(p.mes.ate_ontem.lucro)}</span> · faltam {p.mes.dias_restantes} dia(s)</p>
                <p className="text-[11px] text-zinc-500">média 7d: {brl0(p.base.media_7d.receita)}/dia − {brl0(p.base.media_7d.gasto)}/dia</p>
              </div>
            </div>
            <p className="text-[10px] text-zinc-500">
              Confiança <b className={p.confianca === 'alta' ? 'text-[#28C76F]' : p.confianca === 'media' ? 'text-amber-300' : 'text-zinc-400'}>{p.confianca}</b>: {CONF[p.confianca]}.
              {' '}Só receita ligada a campanha conectada (faturamento total de hoje: {brl0(p.hoje.faturamento_total)}). Gasto do dia limitado pelos orçamentos ativos ({brl0(p.base.teto_gasto_dia)}).
            </p>
          </>
        )}
      </div>

      {/* ---- Realocar verba ---- */}
      <div className={`${card} space-y-3`}>
        <div className="flex items-center gap-2">
          <ArrowRightLeft className="w-4 h-4 text-amber-300" />
          <h3 className="text-sm font-semibold text-zinc-100">Realocar verba</h3>
          {r && <span className="ml-auto text-[11px] text-zinc-500">{r.perdendo} perdendo · {r.presas} presa(s) pelo orçamento</span>}
        </div>
        {msg && <p className="text-xs text-zinc-300">{msg}</p>}
        {r && r.pares.length === 0 && (
          <p className="text-xs text-zinc-500">
            {r.presas === 0 ? 'Nenhuma campanha lucrativa presa pelo orçamento agora — não tem pra onde mover verba.' : 'Nenhuma campanha perdendo dinheiro com verba pra tirar.'}
          </p>
        )}
        {r?.pares.map((par, i) => (
          <div key={par.de.id + par.para.id} className="rounded-lg border border-white/8 bg-black/20 p-3 space-y-2">
            <p className="text-xs text-zinc-200">
              Tirar <b className="text-amber-300">{brl0(par.valor)}/dia</b> de <b>{par.de.nome}</b>
              <span className="text-zinc-500"> ({par.de.conta} · ROAS {x(par.de.roas)} · {brl0(par.de.lucro7d)} em 7d)</span>
            </p>
            <p className="text-xs text-zinc-200">
              e pôr em <b>{par.para.nome}</b>
              <span className="text-zinc-500"> ({par.para.conta} · ROAS {x(par.para.roas)} · limitada pelo orçamento{par.para.cpa_target ? ` · CPA ${brl0(par.para.cpa)} vs meta ${brl0(par.para.cpa_target)}` : ''})</span>
            </p>
            <p className="text-[11px] text-zinc-500">
              {brl0(par.de.orcamento)} → {brl0(par.de.novo)} · {brl0(par.para.orcamento)} → {brl0(par.para.novo)} · ganho estimado ≈ <b className="text-[#28C76F]">{brl0(par.ganho_estimado_dia)}/dia</b>
              {!par.mesma_oferta && <span className="text-amber-300"> · ofertas diferentes</span>}
            </p>
            {confirmando === i ? (
              <span className="inline-flex items-center gap-2">
                <button onClick={() => aplicar(i, par)} className="px-3 py-1.5 rounded-lg bg-[#005AE3] text-white text-xs font-semibold cursor-pointer">Confirmar no Google Ads</button>
                <button onClick={() => setConfirmando(null)} className="text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
              </span>
            ) : (
              <button onClick={() => aplicar(i, par)} disabled={aplicando === i} className="px-3 py-1.5 rounded-lg border border-white/10 text-xs text-zinc-200 hover:border-[#E4E6EB]/40 cursor-pointer disabled:opacity-40">
                {aplicando === i ? 'Aplicando…' : 'Aplicar os 2 orçamentos'}
              </button>
            )}
          </div>
        ))}
        {r && r.historico.length > 0 && (
          <details className="text-[11px] text-zinc-500">
            <summary className="cursor-pointer hover:text-zinc-300">Últimas realocações ({r.historico.length})</summary>
            <ul className="mt-2 space-y-1.5">
              {r.historico.map((h) => (
                <li key={h.id} className="flex flex-wrap items-center gap-x-2">
                  <span className="text-zinc-400">{new Date(h.created_at.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                  <span>{h.de_nome.slice(0, 28)} {brl0(h.de_antes)}→{brl0(h.de_depois)} · {h.para_nome.slice(0, 28)} {brl0(h.para_antes)}→{brl0(h.para_depois)}</span>
                  {h.desfeito_em ? <span className="text-zinc-600">desfeita</span> : (
                    <button onClick={() => desfazer(h.id)} className="inline-flex items-center gap-1 text-zinc-400 hover:text-amber-300 cursor-pointer"><Undo2 className="w-3 h-3" /> desfazer</button>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
        <p className="text-[10px] text-zinc-500">Perde = vende, mas ROAS &lt; 0,8 em 7 dias. Presa = lucrativa e o Google marca como limitada pelo orçamento. A perdedora nunca fica abaixo de 30% ou R$ 20/dia; a ganhadora sobe no máximo 50% por vez.</p>
      </div>
    </div>
  );
}
