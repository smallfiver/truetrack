'use client';

import { useCallback, useEffect, useState } from 'react';
import { Wand2 } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { post } from '@/lib/ui';

// "Configurar Google Ads desta oferta": mostra o plano (só leitura) e aplica com 1 clique + confirmação.
// O que aplica: ação de conversão (secundária) onde falta, modelo de UTM nas campanhas sem etiqueta, conta ↔ produto.
type Plano = {
  produto: string; template: string;
  contas: { customerId: string; nome: string; criarAcao: boolean; acaoAtual: string | null; etiquetar: boolean; campanhas: { id: string; nome: string; atual: string }[]; erro?: string }[];
};
type Resultado = { conta: string; acao?: string; utm?: number; etiqueta?: boolean; erro?: string };

export function ConfigurarGoogleDaOferta({ produto, rotulo, onAplicado }: { produto: string; rotulo: string; onAplicado?: () => void }) {
  const [plano, setPlano] = useState<Plano | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aplicando, setAplicando] = useState(false);
  const [res, setRes] = useState<Resultado[] | null>(null);
  const carregar = useCallback(() => {
    fetchAuthJson<Plano>(`/api/products/configurar-google?product_id=${encodeURIComponent(produto)}`).then(setPlano).catch((e) => setErro(String(e?.message || e)));
  }, [produto]);
  useEffect(() => { carregar(); }, [carregar]);

  const pendencias = plano ? plano.contas.reduce((n, c) => n + (c.criarAcao ? 1 : 0) + c.campanhas.length + (c.etiquetar ? 1 : 0), 0) : 0;
  const aplicar = async () => {
    if (!plano) return;
    const resumo = plano.contas.map((c) => `• ${c.nome}: ${[c.criarAcao && 'criar ação de conversão', c.campanhas.length && `UTM em ${c.campanhas.length} campanha(s)`, c.etiquetar && 'ligar ao produto'].filter(Boolean).join(', ') || 'nada a fazer'}`).join('\n');
    if (!window.confirm(`Isto mexe nas contas do Google Ads de ${rotulo}:\n\n${resumo}\n\nA ação de conversão nasce SECUNDÁRIA (não muda o lance). Nada é pausado nem tem orçamento alterado. Confirmar?`)) return;
    setAplicando(true); setRes(null); setErro(null);
    const r = await post('/api/products/configurar-google', { product: produto });
    const j = await r.json().catch(() => ({}));
    setAplicando(false);
    if (!r.ok) { setErro(j.error || 'Não consegui aplicar.'); return; }
    setRes(j.resultados || []);
    carregar(); onAplicado?.();
  };

  return (
    <div className="rounded-lg border border-[#E4E6EB]/25 bg-[#E4E6EB]/5 p-3 space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px]">
          <p className="text-sm text-zinc-100 flex items-center gap-2"><Wand2 className="w-4 h-4 text-[#E4E6EB]" /> Configurar Google Ads desta oferta</p>
          <p className="text-[11px] text-zinc-400">Nas contas ligadas a {rotulo}: cria a ação &quot;TAG TrueTrack - Compra&quot; onde falta (principal só se a conta não tem outra ação de compra principal), põe o modelo de UTM nas campanhas sem etiqueta e liga conta ↔ produto. Só isso.</p>
        </div>
        <button onClick={aplicar} disabled={!plano || pendencias === 0 || aplicando} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold cursor-pointer disabled:opacity-40">
          {aplicando ? 'Aplicando…' : !plano ? 'Conferindo…' : pendencias === 0 ? 'Tudo configurado' : `Aplicar (${pendencias})`}
        </button>
      </div>
      {erro && <p className="text-[11px] text-red-400">{erro}</p>}
      {plano && plano.contas.length === 0 && <p className="text-[11px] text-amber-300">Nenhuma conta ligada a {rotulo} ainda — ligue uma em &quot;Outras contas já conectadas&quot; abaixo.</p>}
      {plano && plano.contas.length > 0 && (
        <ul className="text-[11px] text-zinc-300 space-y-0.5">
          {plano.contas.map((c) => (
            <li key={c.customerId}>
              <b className="text-zinc-200">{c.nome}</b>:{' '}
              {c.erro ? <span className="text-red-400">{c.erro}</span> : [
                c.criarAcao ? 'criar ação de conversão' : `ação ok (${c.acaoAtual})`,
                c.campanhas.length ? `UTM em ${c.campanhas.length} campanha(s): ${c.campanhas.map((k) => k.nome).join(', ').slice(0, 120)}` : 'UTM ok',
                c.etiquetar ? 'ligar ao produto' : 'ligada',
              ].join(' · ')}
            </li>
          ))}
        </ul>
      )}
      {res && (
        <ul className="text-[11px] space-y-0.5">
          {res.map((r, i) => <li key={i} className={r.erro ? 'text-red-400' : 'text-[#28C76F]'}>{r.conta}: {r.erro || [r.acao && `ação ${r.acao}`, r.utm && `UTM em ${r.utm}`, r.etiqueta && 'ligada ao produto'].filter(Boolean).join(' · ') || 'nada a fazer'}</li>)}
        </ul>
      )}
    </div>
  );
}
