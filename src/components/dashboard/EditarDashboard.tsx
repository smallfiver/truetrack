'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { inp, post } from '@/lib/ui';
import { fetchAuthJson } from '@/lib/auth';
import type { ConfigProduto } from '@/lib/produto-config';
import { FUSOS, MOEDAS } from './NovoDashboard';

// "Editar dashboard" em Avançado → Dashboards: tudo que personaliza o dash de um produto num lugar só —
// nome exibido, descrição, moeda, fuso, meta de CPA, meta de entrega em canais e como os avisos aparecem.
// O nome interno (chave das vendas, do GTM e do GA4) não muda: só o rótulo.
type Props = { id: string; nome: string; cpaTarget: number | null; onFechar: (mudou: boolean) => void };

function Chave({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => onChange(!on)} aria-pressed={on}
      className={`w-9 h-5 rounded-full shrink-0 relative transition-colors cursor-pointer ${on ? 'bg-[#005AE3]' : 'bg-zinc-600'}`}>
      <span className="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all" style={{ left: on ? 18 : 2 }} />
    </button>
  );
}
const rot = (t: string) => <span className="text-[11px] uppercase tracking-wide text-zinc-500">{t}</span>;

export function EditarDashboard({ id, nome, cpaTarget, onFechar }: Props) {
  const [label, setLabel] = useState(nome);
  const [cpa, setCpa] = useState(cpaTarget ? String(cpaTarget) : '');
  const [cfg, setCfg] = useState<ConfigProduto | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  useEffect(() => {
    fetchAuthJson<{ config: ConfigProduto }>(`/api/products/config?product_id=${encodeURIComponent(id)}`).then((r) => setCfg(r.config)).catch((e) => setErro(String(e?.message || e)));
  }, [id]);

  const salvar = async () => {
    if (!cfg) return;
    setSalvando(true); setErro(null);
    try {
      const novoLabel = label.trim();
      const cpaNum = Number(cpa.replace(',', '.'));
      const r1 = await post('/api/products', { action: 'update', product: id, ...(novoLabel && novoLabel !== nome ? { label: novoLabel } : {}), cpa_target: cpaNum > 0 ? cpaNum : null });
      if (!r1.ok) throw new Error('Não consegui salvar nome/meta.');
      const r2 = await post('/api/products/config', { product: id, config: cfg });
      if (!r2.ok) throw new Error('Não consegui salvar a configuração.');
      onFechar(true);
    } catch (e) { setErro(String((e as Error).message || e)); }
    finally { setSalvando(false); }
  };

  const n = cfg?.notificacoes;
  const setN = (parte: Partial<ConfigProduto['notificacoes']>) => cfg && setCfg({ ...cfg, notificacoes: { ...cfg.notificacoes, ...parte } });
  const previa = n ? `Venda aprovada${n.produto ? ` | ${label.trim() || nome}` : ''}${n.valor ? ` — Valor ${cfg?.exibicao.moeda === 'BRL' ? 'R$' : cfg?.exibicao.moeda} 197,00` : ''}${n.campanha ? ' — Campanha: PF330 - 07' : ''}` : '';

  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-40" onClick={() => onFechar(false)} />
      <aside className="fixed right-0 top-0 h-full w-full max-w-md z-50 bg-[#161D31] border-l border-white/10 shadow-2xl flex flex-col">
        <div className="flex items-center gap-2 px-5 py-4 border-b border-white/8">
          <h3 className="text-sm font-semibold text-zinc-100 flex-1">Editar dashboard</h3>
          <button onClick={() => onFechar(false)} className="text-zinc-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {!cfg && !erro && <p className="text-xs text-zinc-500">Carregando…</p>}
          {cfg && (
            <>
              <label className="block space-y-1">{rot('Nome exibido')}<input autoFocus value={label} onChange={(e) => setLabel(e.target.value)} className={`${inp} w-full`} />
                <span className="text-[11px] text-zinc-500">Nome interno: <code>{id}</code> — não muda (vendas, GTM e GA4 usam ele).</span></label>
              <label className="block space-y-1">{rot('Descrição')}<input value={cfg.exibicao.descricao} onChange={(e) => setCfg({ ...cfg, exibicao: { ...cfg.exibicao, descricao: e.target.value } })} className={`${inp} w-full`} /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">{rot('Moeda (exibição)')}
                  <select value={cfg.exibicao.moeda} onChange={(e) => setCfg({ ...cfg, exibicao: { ...cfg.exibicao, moeda: e.target.value } })} className={`${inp} w-full`}>{MOEDAS.map((m) => <option key={m} value={m} className="bg-[#283046]">{m}</option>)}</select>
                </label>
                <label className="block space-y-1">{rot('Meta de CPA (R$)')}<input value={cpa} onChange={(e) => setCpa(e.target.value)} inputMode="decimal" placeholder="45" className={`${inp} w-full`} /></label>
              </div>
              <label className="block space-y-1">{rot('Fuso horário (exibição)')}
                <select value={cfg.exibicao.fuso} onChange={(e) => setCfg({ ...cfg, exibicao: { ...cfg.exibicao, fuso: e.target.value } })} className={`${inp} w-full`}>{FUSOS.map(([v, l]) => <option key={v} value={v} className="bg-[#283046]">{l}</option>)}</select>
              </label>
              <label className="block space-y-1">{rot('Meta de entrega em canais (regra 60/40)')}
                <span className="flex items-center gap-2"><input type="number" min={0} max={100} value={cfg.canais.meta_pct} onChange={(e) => setCfg({ ...cfg, canais: { meta_pct: Number(e.target.value) } })} className={`${inp} w-24`} /><span className="text-xs text-zinc-400">% do gasto em canais do YouTube</span></span>
              </label>

              <div className="rounded-lg border border-white/10 p-3 space-y-2">
                <p className="text-xs font-semibold text-zinc-100">Avisos de venda</p>
                <label className="flex items-center gap-2 text-xs text-zinc-300"><Chave on={cfg.painel} onChange={(v) => setCfg({ ...cfg, painel: v })} /> No painel (Notificações)</label>
                <label className="flex items-center gap-2 text-xs text-zinc-300"><Chave on={cfg.whatsapp} onChange={(v) => setCfg({ ...cfg, whatsapp: v })} /> No WhatsApp do grupo</label>
                <div className="border-t border-white/6 pt-2 space-y-2">
                  <label className="flex items-center gap-2 text-xs text-zinc-300"><Chave on={n!.aprovadas} onChange={(v) => setN({ aprovadas: v })} /> Avisar vendas aprovadas</label>
                  <label className="flex items-center gap-2 text-xs text-zinc-300"><Chave on={n!.pendentes} onChange={(v) => setN({ pendentes: v })} /> Avisar pendentes (Pix gerado, boleto)</label>
                  <label className="flex items-center gap-2 text-xs text-zinc-300"><Chave on={n!.produto} onChange={(v) => setN({ produto: v })} /> Mostrar o nome do dashboard</label>
                  <label className="flex items-center gap-2 text-xs text-zinc-300"><Chave on={n!.valor} onChange={(v) => setN({ valor: v })} /> Mostrar o valor</label>
                  <label className="flex items-center gap-2 text-xs text-zinc-300"><Chave on={n!.campanha} onChange={(v) => setN({ campanha: v })} /> Mostrar a campanha</label>
                </div>
                <div className="rounded-lg bg-[#283046] border border-white/8 p-2.5">
                  <p className="text-[10px] uppercase tracking-wide text-zinc-500 mb-1">Prévia</p>
                  <p className="text-xs text-zinc-200">{n!.aprovadas || n!.pendentes ? previa : 'Nenhum aviso de venda ligado.'}</p>
                </div>
                <div className="border-t border-white/6 pt-2">
                  <p className="text-[11px] text-zinc-500 mb-1.5">Resumo do dia no WhatsApp</p>
                  <div className="flex flex-wrap gap-3">
                    {(['h09', 'h12', 'h18', 'h23'] as const).map((h) => (
                      <label key={h} className="flex items-center gap-1.5 text-xs text-zinc-300"><Chave on={n!.relatorios[h]} onChange={(v) => setN({ relatorios: { ...n!.relatorios, [h]: v } })} /> {h.slice(1)}:00</label>
                    ))}
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-zinc-500">Alertas (CPA acima da meta, sem venda, reembolso alto…) e taxas ficam dentro do dashboard → Notificações e Config.</p>
            </>
          )}
          {erro && <p className="text-xs text-red-400">{erro}</p>}
        </div>
        <div className="p-5 border-t border-white/8 flex gap-2">
          <button onClick={salvar} disabled={salvando || !cfg || label.trim().length < 2} className="flex-1 py-2.5 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer disabled:opacity-40">{salvando ? 'Salvando…' : 'Salvar'}</button>
          <button onClick={() => onFechar(false)} className="py-2.5 px-4 rounded-lg border border-white/15 text-sm text-zinc-200 cursor-pointer">Cancelar</button>
        </div>
      </aside>
    </>
  );
}
