'use client';

import { useEffect, useState } from 'react';
import { HeartHandshake, RefreshCw } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { brl, card } from '@/lib/ui';

// LTV da oferta: quanto um comprador vale em 30/60/90 dias, contando bump, upsell, outro produto e
// tirando reembolso. O número que muda o CPA máximo que você pode pagar.

type Media = { valor: number | null; base: number };
type Dados = {
  produto: string; dias: number; compradores: number; vazio?: boolean;
  ticket_primeira_compra: number; ltv: { d30: Media; d60: Media; d90: Media }; multiplicador_90: number | null;
  recompra_pct: number; com_bump_upsell_pct: number; comprou_outro_produto_pct: number; reembolso_pct: number;
  cpa_maximo: { margem_30: number | null; margem_50: number | null };
};
const PERIODOS = [[90, '90 dias'], [180, '180 dias'], [365, '1 ano']] as const;
const pct = (v: number) => `${v.toFixed(0)}%`;

export function LtvDoProduto({ produtoFixo }: { produtoFixo: string }) {
  const [dias, setDias] = useState<number>(90);
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);

  useEffect(() => {
    setCarregando(true); setErro(null);
    fetchAuthJson<Dados>(`/api/products/ltv?product=${encodeURIComponent(produtoFixo)}&days=${dias}`)
      .then(setD).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  }, [produtoFixo, dias]);

  const Tile = ({ t, v, sub, forte }: { t: string; v: string; sub?: string; forte?: boolean }) => (
    <div className="rounded-lg bg-black/20 border border-white/5 p-3">
      <p className="text-[11px] uppercase tracking-wider text-zinc-500">{t}</p>
      <p className={`text-xl font-bold tabular-nums ${forte ? 'text-[#28C76F]' : 'text-zinc-100'}`}>{v}</p>
      {sub && <p className="text-[11px] text-zinc-500 mt-0.5">{sub}</p>}
    </div>
  );
  const ltv = (m: Media) => (m.valor == null ? '—' : brl(m.valor));
  const base = (m: Media) => (m.base ? `${m.base} comprador(es) com essa idade` : 'ninguém com essa idade ainda');

  return (
    <div className={`${card} space-y-4`}>
      <div className="flex flex-wrap items-center gap-2">
        <HeartHandshake className="w-4 h-4 text-[#E4E6EB]" />
        <h3 className="text-sm font-semibold text-zinc-100">Quanto vale um comprador de {produtoFixo}</h3>
        <div className="ml-auto flex items-center gap-1">
          {PERIODOS.map(([v, l]) => (
            <button key={v} onClick={() => setDias(v)} className={`px-2 py-1 rounded-md text-[11px] border cursor-pointer ${dias === v ? 'bg-[#E4E6EB]/15 border-[#E4E6EB]/40 text-[#E4E6EB]' : 'border-white/10 text-zinc-400 hover:text-zinc-200'}`}>{l}</button>
          ))}
          {carregando && <RefreshCw className="w-3.5 h-3.5 animate-spin text-zinc-500 ml-1" />}
        </div>
      </div>
      {erro && <p className="text-xs text-red-400">{erro}</p>}
      {d?.vazio && <p className="text-xs text-zinc-500">Nenhuma primeira compra desta oferta nos últimos {d.dias} dias.</p>}
      {d && !d.vazio && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Tile t="Primeira compra" v={brl(d.ticket_primeira_compra)} sub={`${d.compradores} compradores no período`} />
            <Tile t="LTV 30 dias" v={ltv(d.ltv.d30)} sub={base(d.ltv.d30)} />
            <Tile t="LTV 60 dias" v={ltv(d.ltv.d60)} sub={base(d.ltv.d60)} />
            <Tile t="LTV 90 dias" v={ltv(d.ltv.d90)} sub={d.multiplicador_90 ? `${d.multiplicador_90.toFixed(2).replace('.', ',')}× a primeira compra` : base(d.ltv.d90)} forte />
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            <Tile t="Comprou de novo" v={pct(d.recompra_pct)} sub="mais de 1 pedido" />
            <Tile t="Levou bump/upsell" v={pct(d.com_bump_upsell_pct)} />
            <Tile t="Comprou outra oferta" v={pct(d.comprou_outro_produto_pct)} />
            <Tile t="Devolveu" v={pct(d.reembolso_pct)} sub="reembolso + chargeback, em R$" />
          </div>
          {d.cpa_maximo.margem_30 != null && (
            <div className="rounded-lg border border-[#E4E6EB]/20 bg-[#E4E6EB]/5 px-4 py-3 text-xs text-zinc-200">
              Com LTV de 90 dias em <b>{brl(d.ltv.d90.valor || 0)}</b>, dá pra pagar até <b className="text-[#28C76F]">{brl(d.cpa_maximo.margem_30)}</b> por venda mantendo 30% de margem, ou <b className="text-[#28C76F]">{brl(d.cpa_maximo.margem_50 ?? 0)}</b> com 50%.
              <span className="block text-[11px] text-zinc-500 mt-1">Antes de taxa da plataforma e imposto. Use como teto de CPA na campanha, não como meta.</span>
            </div>
          )}
          <p className="text-[10px] text-zinc-500">Comprador = e-mail. Coorte = quem fez a primeira compra desta oferta no período. LTV conta tudo que a pessoa comprou depois (qualquer produto), menos devoluções. Valores em real pela cotação atual.</p>
        </>
      )}
    </div>
  );
}
