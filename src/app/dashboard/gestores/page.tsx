'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Users, Plus, Trash2, Pencil, MessageCircle, AlertTriangle } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';
import { brl0, card, inp, post } from '@/lib/ui';

// GESTORES — quem cuida de qual conta e como cada um está indo, lado a lado.
// Ranking por lucro (receita ligada a campanha − gasto, mesma régua do resto do painel).
// Cada gestor pode ter o WhatsApp cadastrado: o monitor manda os alertas das contas dele no privado.

type Camp = { id: string; nome: string; conta: string; lucro: number; roas: number; veredito?: string };
type Gestor = {
  id: number | null; nome: string; whatsapp: string | null; ativo: boolean;
  contas: { id: number; customer_id: string; label: string; suspensa: boolean }[];
  gasto: number; receita: number; lucro: number; roas: number | null; vendas: number; ativas: number; cpa: number | null;
  piores: Camp[]; melhores: Camp[];
};
type Conta = { id: number; customer_id: string; label: string; email: string | null; gestor_id: number | null; suspensa: boolean };
type Dados = { period: { days: number }; gestores: Gestor[]; sem_gestor: Gestor; contas: Conta[] };

const x = (v: number | null | undefined) => (v == null ? '—' : `${v.toFixed(2).replace('.', ',')}x`);
const sinal = (v: number) => (v >= 0 ? 'text-[#28C76F]' : 'text-red-400');
const fmtWa = (w: string | null) => (w ? `+${w.slice(0, 2)} ${w.slice(2, 4)} ${w.slice(4)}` : null);

function CardGestor({ g, onEditar, onRemover }: { g: Gestor; onEditar?: () => void; onRemover?: () => void }) {
  const [confirmando, setConfirmando] = useState(false);
  return (
    <div className={`${card} space-y-3 ${g.id == null ? 'border-dashed' : ''}`}>
      <div className="flex flex-wrap items-center gap-2">
        <Users className={`w-4 h-4 ${g.id == null ? 'text-zinc-500' : 'text-[#E4E6EB]'}`} />
        <h3 className="text-sm font-semibold text-zinc-100">{g.nome}</h3>
        {g.whatsapp ? <span className="text-[11px] text-zinc-500 flex items-center gap-1"><MessageCircle className="w-3 h-3" /> {fmtWa(g.whatsapp)}</span>
          : g.id != null && <span className="text-[11px] text-amber-300 flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> sem WhatsApp — não recebe alerta no privado</span>}
        {g.id != null && (
          <span className="ml-auto flex items-center gap-2">
            <button onClick={onEditar} className="text-zinc-500 hover:text-sky-300 cursor-pointer" title="Editar"><Pencil className="w-3.5 h-3.5" /></button>
            {confirmando ? (
              <span className="inline-flex items-center gap-1 text-[11px]">
                <button onClick={() => { setConfirmando(false); onRemover?.(); }} className="px-1.5 py-0.5 rounded bg-red-500/80 text-white cursor-pointer">remover</button>
                <button onClick={() => setConfirmando(false)} className="text-zinc-400 hover:text-white cursor-pointer">não</button>
              </span>
            ) : <button onClick={() => setConfirmando(true)} className="text-zinc-500 hover:text-red-400 cursor-pointer" title="Remover"><Trash2 className="w-3.5 h-3.5" /></button>}
          </span>
        )}
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {[
          ['Lucro', <span key="l" className={`font-bold ${sinal(g.lucro)}`}>{brl0(g.lucro)}</span>],
          ['ROAS', <span key="r" className={g.roas == null ? 'text-zinc-500' : g.roas >= 1 ? 'text-[#28C76F]' : 'text-red-400'}>{x(g.roas)}</span>],
          ['Gasto', brl0(g.gasto)],
          ['Vendas', `${g.vendas}${g.cpa != null ? ` · CPA ${brl0(g.cpa)}` : ''}`],
        ].map(([l, v]) => (
          <div key={String(l)} className="rounded-lg bg-black/20 border border-white/5 px-3 py-2">
            <p className="text-[10px] uppercase tracking-wider text-zinc-500">{l}</p>
            <p className="text-sm text-zinc-100 tabular-nums">{v}</p>
          </div>
        ))}
      </div>

      <p className="text-[11px] text-zinc-400">
        {g.contas.length} conta(s) · {g.ativas} campanha(s) ativa(s)
        {g.contas.length > 0 && <>: {g.contas.map((c) => <span key={c.id} className={c.suspensa ? 'text-red-400 line-through mr-1.5' : 'text-zinc-300 mr-1.5'}>{c.label}</span>)}</>}
      </p>

      {(g.piores.length > 0 || g.melhores.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-[11px]">
          <div>
            <p className="text-zinc-500 mb-1">Piores</p>
            {g.piores.length === 0 ? <p className="text-zinc-600">nenhuma no prejuízo</p> : g.piores.map((c) => (
              <p key={c.id} className="truncate"><span className="text-red-400">{brl0(c.lucro)}</span> <span className="text-zinc-300">{c.nome}</span> <span className="text-zinc-600">{x(c.roas)}</span></p>
            ))}
          </div>
          <div>
            <p className="text-zinc-500 mb-1">Melhores</p>
            {g.melhores.length === 0 ? <p className="text-zinc-600">nenhuma no lucro</p> : g.melhores.map((c) => (
              <p key={c.id} className="truncate"><span className="text-[#28C76F]">{brl0(c.lucro)}</span> <span className="text-zinc-300">{c.nome}</span> <span className="text-zinc-600">{x(c.roas)}</span></p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default function GestoresPage() {
  const { periodo } = usePeriodo(); // período global do painel
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);
  const [editando, setEditando] = useState<Gestor | null>(null);
  const [form, setForm] = useState({ nome: '', whatsapp: '' });
  const [ocupado, setOcupado] = useState(false);

  const carregar = useCallback(() => {
    fetchAuthJson<Dados>(`/api/gestores?range=${periodo}`).then(setD).catch((e) => setErro(String(e?.message || e)));
  }, [periodo]);
  useEffect(() => { carregar(); }, [carregar]);

  const chamar = async (body: object) => {
    setOcupado(true); setMsg(null);
    const r = await post('/api/gestores', body);
    const j = await r.json().catch(() => ({}));
    setOcupado(false);
    if (!r.ok) { setMsg(j.error || 'Não consegui salvar.'); return false; }
    carregar();
    return true;
  };
  const salvar = async () => {
    const ok = editando
      ? await chamar({ action: 'editar', id: editando.id, nome: form.nome, whatsapp: form.whatsapp })
      : await chamar({ action: 'criar', nome: form.nome, whatsapp: form.whatsapp });
    if (ok) { setNovo(false); setEditando(null); setForm({ nome: '', whatsapp: '' }); setMsg(editando ? 'Gestor atualizado.' : 'Gestor criado. Agora escolha as contas dele na lista abaixo.'); }
  };

  return (
    <div className="min-h-screen flex flex-col">
      <TopBar title="Gestores" subtitle="Quem cuida de qual conta, e como cada um está indo" />
      <div className="flex-1 p-4 md:p-6 space-y-5">
        <div className="flex flex-wrap items-center gap-2">
          <SeletorPeriodo />
          <button onClick={() => { setNovo(true); setEditando(null); setForm({ nome: '', whatsapp: '' }); }} className="ml-auto px-3 py-1.5 rounded-lg bg-[#005AE3] text-white text-xs font-semibold cursor-pointer flex items-center gap-1"><Plus className="w-3.5 h-3.5" /> Novo gestor</button>
        </div>

        {(novo || editando) && (
          <div className={`${card} space-y-3 border-[#E4E6EB]/25`}>
            <p className="text-xs font-semibold text-zinc-100">{editando ? `Editar ${editando.nome}` : 'Novo gestor'}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-xs text-zinc-400 space-y-1 block">Nome
                <input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} placeholder="ex.: João" className={`${inp} w-full`} />
              </label>
              <label className="text-xs text-zinc-400 space-y-1 block">WhatsApp (DDI + DDD + número, só dígitos)
                <input value={form.whatsapp} onChange={(e) => setForm({ ...form, whatsapp: e.target.value })} placeholder="5511999999999" inputMode="numeric" className={`${inp} w-full font-mono`} />
              </label>
            </div>
            <p className="text-[11px] text-zinc-500">Com o WhatsApp cadastrado, o monitor manda no privado dele os furos e o ranking de ROI só das contas dele (o grupo continua recebendo tudo).</p>
            <div className="flex gap-2">
              <button onClick={salvar} disabled={ocupado || form.nome.trim().length < 2} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">{editando ? 'Salvar' : 'Criar'}</button>
              <button onClick={() => { setNovo(false); setEditando(null); }} className="px-3 py-2 rounded-lg text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
            </div>
          </div>
        )}
        {msg && <p className="text-xs text-zinc-300">{msg}</p>}
        {erro && <p className="text-xs text-red-400">{erro}</p>}
        {!d && !erro && <p className="text-xs text-zinc-500">Carregando…</p>}

        {d && (
          <>
            {d.gestores.length === 0 && <p className="text-xs text-zinc-500">Nenhum gestor cadastrado ainda. Crie um e escolha as contas dele na lista abaixo.</p>}
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {d.gestores.map((g) => (
                <CardGestor key={g.id} g={g}
                  onEditar={() => { setEditando(g); setNovo(false); setForm({ nome: g.nome, whatsapp: g.whatsapp || '' }); }}
                  onRemover={() => chamar({ action: 'remover', id: g.id })} />
              ))}
              {d.sem_gestor.contas.length > 0 && <CardGestor g={d.sem_gestor} />}
            </div>

            <div className={`${card} space-y-3`}>
              <p className="text-xs font-semibold text-zinc-100">Quem cuida de cada conta</p>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead className="text-zinc-500"><tr className="border-b border-white/5">
                    <th className="text-left font-medium py-2 pr-3">Conta</th><th className="text-left font-medium py-2 px-2">Login</th><th className="text-left font-medium py-2 px-2">Gestor</th>
                  </tr></thead>
                  <tbody>
                    {d.contas.map((c) => (
                      <tr key={c.id} className="border-b border-white/[0.03]">
                        <td className="py-1.5 pr-3"><span className={c.suspensa ? 'text-red-400 line-through' : 'text-zinc-200'}>{c.label}</span> <span className="text-zinc-600">{c.customer_id}</span></td>
                        <td className="py-1.5 px-2 text-zinc-500">{c.email || '—'}</td>
                        <td className="py-1.5 px-2">
                          <select value={c.gestor_id ?? ''} disabled={ocupado} onChange={(e) => chamar({ action: 'atribuir', conta_id: c.id, gestor_id: e.target.value || null })} className={`${inp} !py-1 !text-xs`}>
                            <option value="">— sem gestor —</option>
                            {d.gestores.map((g) => <option key={g.id!} value={g.id!}>{g.nome}</option>)}
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-zinc-500">Lucro = receita que chegou com o número da campanha − gasto (antes de taxa e imposto), no período escolhido. <Link href="/dashboard/geral/google" className="text-[#28C76F] hover:underline">Ver campanhas por conta →</Link></p>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
