'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { post } from '@/lib/ui';

// LANÇAR EM CONTA NOVA: escolhe o produto, o painel sugere a campanha de maior sucesso dele (lucro dos últimos 14 dias) e a recria nesta conta
// pela MESMA rota de duplicar — com a tag nativa (META COMPRA) criada se faltar, e a conta já ligada ao produto. Nasce pausada, salvo se você marcar ativar.
type Modelo = { id: string; nome: string; conta: string; tipo: string; orcamento: number; gasto: number; conv: number; roas: number; lucro: number; fixado?: boolean };
type Dados = { produtos: { name: string; label: string }[]; gestores: { id: string; nome: string }[]; modelos: Modelo[] };
const brl = (v: number) => 'R$ ' + Math.round(v).toLocaleString('pt-BR');
const x = (v: number) => v.toFixed(2).replace('.', ',') + 'x';

export function LancarContaNova({ customerId, contaLabel, onFechar, onFeito }: { customerId: string; contaLabel: string; onFechar: () => void; onFeito: () => void }) {
  const [d, setD] = useState<Dados | null>(null);
  const [produto, setProduto] = useState('');
  const [modeloId, setModeloId] = useState('');
  const [orcamento, setOrcamento] = useState('');
  const [gestorId, setGestorId] = useState('');
  const [criarTag, setCriarTag] = useState(true);
  const [ativar, setAtivar] = useState(false);
  const [carregando, setCarregando] = useState(false);
  const [confirmando, setConfirmando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState<{ nome: string; resumo: string; tagCriada: boolean; ligada: boolean; identica: boolean | null; difs: string[]; avisos: string[] } | null>(null);

  useEffect(() => { fetchAuthJson<Dados>('/api/dashboard/lancar').then(setD).catch((e) => setErro(String(e?.message || e))); }, []);
  useEffect(() => {
    if (!produto) return;
    setCarregando(true); setModeloId(''); setConfirmando(false);
    fetchAuthJson<Dados>(`/api/dashboard/lancar?product_id=${encodeURIComponent(produto)}`)
      .then((r) => { setD((a) => (a ? { ...a, modelos: r.modelos } : r)); setModeloId(r.modelos[0]?.id || ''); })
      .catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  }, [produto]);

  const modelo = d?.modelos.find((m) => m.id === modeloId);
  const orcNum = orcamento.trim() ? Number(orcamento.replace(',', '.')) : null;
  const orcInvalido = orcNum != null && !(orcNum >= 1);
  const pronto = !!modelo && !orcInvalido && !ocupado;

  // ⭐ Fixa a campanha como o modelo do produto (vai sempre em primeiro nas próximas contas novas); clicar de novo solta.
  async function fixar(m: Modelo) {
    const r = await post('/api/dashboard/lancar', m.fixado ? { acao: 'desafixar', produto } : { acao: 'fixar', produto, id: m.id });
    if (!r.ok) { setErro('Não consegui fixar o modelo.'); return; }
    const novo = await fetchAuthJson<Dados>(`/api/dashboard/lancar?product_id=${encodeURIComponent(produto)}`).catch(() => null);
    if (novo) { setD((a) => (a ? { ...a, modelos: novo.modelos } : novo)); setModeloId(m.id); }
  }

  async function lancar() {
    if (!modelo) return;
    if (!confirmando) { setConfirmando(true); return; }
    setConfirmando(false); setOcupado(true); setErro(null);
    const [custOrigem, campOrigem] = modelo.id.split(':');
    const r = await post('/api/products/duplicar-campanha', {
      product: produto, customer_id: custOrigem, campaign_id: campOrigem, para_customer_id: customerId, nome: `${modelo.nome} | NOVA CONTA`.slice(0, 120),
      ativar, criar_tag: criarTag, ...(orcNum != null ? { orcamento: String(orcNum) } : {}), ...(gestorId ? { gestor_id: gestorId, gestor_conta: true } : {}),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) { setOcupado(false); setErro(j.error || `Erro ${r.status}`); return; }
    // Com a campanha criada, liga a conta ao produto (só se ela ainda não tinha) para o gasto aparecer no dash dele.
    const l = await post('/api/dashboard/lancar', { customer_id: customerId, produto }).then((z) => z.json()).catch(() => ({}));
    setOcupado(false);
    setFeito({ nome: j.nome, resumo: j.resumo || '', tagCriada: !!j.tag?.criada, ligada: !!l.ligada, identica: j.conferencia ? !!j.conferencia.identica : null, difs: j.conferencia?.diferencas || [], avisos: j.avisos || [] });
    onFeito();
  }

  return (
    <>
      <div className="fixed inset-0 bg-black/60 z-40" onClick={() => !ocupado && onFechar()} />
      <div className="fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[min(540px,94vw)] max-h-[90vh] overflow-y-auto rounded-xl border border-white/10 bg-[#161D31] shadow-2xl">
        <div className="flex items-center px-5 py-3.5 border-b border-white/8">
          <h3 className="text-sm font-semibold text-zinc-100 flex-1">Lançar campanha em {contaLabel}</h3>
          <button onClick={onFechar} disabled={ocupado} className="text-zinc-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-4">
          {feito ? (
            <div className="rounded-lg border border-[#E4E6EB]/30 bg-[#E4E6EB]/5 p-4 space-y-1.5">
              <p className="text-sm text-zinc-100">✓ Campanha criada: <b>{feito.nome}</b>{feito.resumo ? <span className="text-zinc-400"> · {feito.resumo}</span> : null}</p>
              <p className="text-xs text-zinc-300">{ativar ? 'Ativa — o Google ainda vai aprovar os anúncios (minutos a horas).' : 'Criada pausada. Revise em Google (campanhas) e ative quando quiser.'}</p>
              {feito.tagCriada && <p className="text-xs text-emerald-300">✓ tag nativa (META COMPRA) criada nesta conta.</p>}
              {feito.ligada && <p className="text-xs text-emerald-300">✓ Conta ligada ao produto: o gasto passa a aparecer no dash dele.</p>}
              {feito.identica === true && <p className="text-xs text-emerald-300">✓ Conferida: a campanha nova está idêntica ao modelo.</p>}
              {feito.identica === false && <p className="text-xs text-amber-300">⚠ A conferência achou diferença(s): {feito.difs.slice(0, 3).join('; ')}</p>}
              {feito.avisos.length > 0 && <ul className="text-xs text-amber-300 list-disc pl-4">{feito.avisos.map((a) => <li key={a}>{a}</li>)}</ul>}
              <button onClick={onFechar} className="text-xs text-[#E4E6EB] cursor-pointer">fechar</button>
            </div>
          ) : (
            <>
              <label className="block text-[11px] text-zinc-500">Produto
                <select value={produto} onChange={(e) => setProduto(e.target.value)} className="mt-1 w-full bg-white/5 border border-white/10 rounded-md px-2 py-1.5 text-[12px] text-zinc-100 [color-scheme:dark]">
                  <option value="" className="bg-[#283046]">Escolha o produto desta conta…</option>
                  {(d?.produtos || []).map((p) => <option key={p.name} value={p.name} className="bg-[#283046]">{p.label}</option>)}
                </select>
              </label>

              {produto && (
                <div className="space-y-1.5">
                  <p className="text-[11px] text-zinc-500">Campanha modelo <span className="text-zinc-600">(as de maior sucesso do produto, lucro dos últimos 14 dias)</span></p>
                  {carregando && <p className="text-xs text-zinc-500">Procurando…</p>}
                  {!carregando && d?.modelos.length === 0 && <p className="text-xs text-amber-300">Nenhuma campanha desse produto tem sucesso suficiente ainda (precisa de R$ 100+ gastos, 3+ conversões e ROAS de 1,00x ou mais). Use o botão Duplicar campanha para escolher uma na mão.</p>}
                  {d?.modelos.map((m) => (
                    <label key={m.id} className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 cursor-pointer ${modeloId === m.id ? 'border-[#E4E6EB] bg-[#E4E6EB]/10' : 'border-white/10 hover:border-white/25'}`}>
                      <input type="radio" name="modelo" checked={modeloId === m.id} onChange={() => { setModeloId(m.id); setConfirmando(false); }} className="mt-1 accent-[#005AE3]" />
                      <button type="button" title={m.fixado ? 'Modelo fixo deste produto (clique para soltar)' : 'Fixar como o modelo deste produto'} onClick={(e) => { e.preventDefault(); void fixar(m); }} className={`text-base leading-none cursor-pointer ${m.fixado ? 'text-yellow-300' : 'text-zinc-600 hover:text-zinc-300'}`}>{m.fixado ? '★' : '☆'}</button>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[12px] text-zinc-100 truncate">{m.nome}{m.fixado ? <span className="ml-1.5 text-[10px] text-yellow-300">modelo fixo</span> : null}</span>
                        <span className="block text-[11px] text-zinc-500">{m.conta} · ROAS {x(m.roas)} · lucro {brl(m.lucro)} · {m.conv.toFixed(0)} conv · orçamento {brl(m.orcamento)}/dia</span>
                      </span>
                    </label>
                  ))}
                </div>
              )}

              {modelo && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="block text-[11px] text-zinc-500">Orçamento por dia
                      <input value={orcamento} onChange={(e) => setOrcamento(e.target.value)} placeholder={`igual ao modelo (${brl(modelo.orcamento)})`} className={`mt-1 w-full bg-white/5 border rounded-md px-2 py-1.5 text-[12px] text-zinc-100 ${orcInvalido ? 'border-red-500/60' : 'border-white/10'}`} />
                    </label>
                    <label className="block text-[11px] text-zinc-500">Gestor (opcional)
                      <select value={gestorId} onChange={(e) => setGestorId(e.target.value)} className="mt-1 w-full bg-white/5 border border-white/10 rounded-md px-2 py-1.5 text-[12px] text-zinc-100 [color-scheme:dark]">
                        <option value="" className="bg-[#283046]">Sem gestor</option>
                        {(d?.gestores || []).map((g) => <option key={g.id} value={g.id} className="bg-[#283046]">{g.nome}</option>)}
                      </select>
                    </label>
                  </div>
                  <label className="flex items-start gap-2 text-[11px] text-zinc-300 cursor-pointer rounded-lg border border-white/10 p-2.5">
                    <input type="checkbox" checked={criarTag} onChange={(e) => setCriarTag(e.target.checked)} className="accent-[#005AE3] mt-0.5" />
                    <span><b className="block">Criar a tag nativa (META COMPRA) nesta conta (se ainda não tiver)</b>Cria/reaproveita a tag nativa + META COMPRA: é por ela que a campanha nova otimiza.</span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
                    <input type="checkbox" checked={ativar} onChange={(e) => setAtivar(e.target.checked)} className="accent-[#005AE3] mt-0.5" />
                    <span>Ativar ao criar <span className="text-zinc-500">(padrão: nasce pausada para você revisar)</span></span>
                  </label>
                  <div className="rounded-lg border border-white/10 bg-[#1E263B] px-3 py-2.5 space-y-1">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-zinc-500">O que vai acontecer</p>
                    <p className="text-[12px] text-zinc-300">• Cria em <b>{contaLabel}</b> uma cópia de "{modelo.nome.slice(0, 50)}": anúncios, vídeos, públicos e UTM iguais. O modelo não muda.</p>
                    <p className="text-[12px] text-zinc-300">• Nasce {ativar ? 'ATIVA' : 'PAUSADA'} com {orcNum != null ? brl(orcNum) : brl(modelo.orcamento)}/dia.</p>
                    <p className="text-[12px] text-zinc-300">• {criarTag ? 'Cria a tag nativa (META COMPRA) na conta se faltar. ' : ''}Liga a conta ao produto, para o gasto aparecer no dash dele. Sai um aviso no grupo.</p>
                  </div>
                </>
              )}
              {erro && <p className="text-xs text-red-400 break-words">{erro}</p>}
            </>
          )}
        </div>
        {!feito && (
          <div className="px-5 py-3.5 border-t border-white/8 space-y-2">
            <button onClick={lancar} disabled={!pronto} className={`w-full py-2.5 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-40 ${confirmando ? 'bg-amber-400 text-[#161D31]' : 'bg-[#005AE3] text-white'}`}>
              {ocupado ? 'Criando no Google Ads…' : confirmando ? 'Confirmar' : 'Lançar campanha'}
            </button>
            {confirmando && <button onClick={() => setConfirmando(false)} className="w-full text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>}
          </div>
        )}
      </div>
    </>
  );
}
