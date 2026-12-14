'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, card } from '@/lib/ui';

type Canal = { enviados: number; abriram: number; pessoas: number; valor: number; pelolink?: { n: number; valor: number } };
type Dados = {
  pendentes: { n: number; valor: number };
  reembolsadas: { n: number; v: number };
  chargeback: { n: number; v: number };
  recuperadas: { email: Canal; whatsapp: Canal };
};

// Pendentes, reembolsadas e recuperadas (e-mail × WhatsApp) — Dash Geral (todos os produtos) ou um produto.
export function SituacaoDasVendas({ dateRange, produto }: { dateRange: string; produto?: string }) {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  useEffect(() => {
    setErro(null);
    fetchAuthJson<Dados>(`/api/dashboard/situacao-vendas?range=${dateRange}${produto ? `&product_id=${encodeURIComponent(produto)}` : ''}`)
      .then(setD).catch((e) => setErro(String(e?.message || e)));
  }, [dateRange, produto]);

  if (erro) return null;
  if (!d) return <div className={`${card} p-4 text-xs text-zinc-500`}>Carregando pendentes, reembolsos e recuperação…</div>;
  const rec = d.recuperadas;
  const totalRec = rec.email.valor + rec.whatsapp.valor;
  const pessoasRec = rec.email.pessoas + rec.whatsapp.pessoas;
  const abertura = rec.email.enviados > 0 ? `${rec.email.abriram} abriram (${Math.round((rec.email.abriram / rec.email.enviados) * 100)}%)` : null;
  const reembTotal = d.reembolsadas.n + d.chargeback.n;

  return (
    <div className={`${card} p-4`}>
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <h3 className="text-sm font-semibold text-zinc-100">Pendentes, reembolsos e recuperadas</h3>
        <Link href={produto ? `/dashboard/products/${encodeURIComponent(produto)}/email` : '/dashboard/funis'} className="ml-auto text-[11px] text-zinc-400 hover:text-zinc-200">Ver funis →</Link>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg border border-white/8 bg-[#161D31] p-3">
          <p className="text-[11px] uppercase tracking-wide text-zinc-500">Pendentes (Pix não pago)</p>
          <p className="text-xl font-bold text-amber-300 tabular-nums">{d.pendentes.n}</p>
          <p className="text-[11px] text-zinc-400">{brl(d.pendentes.valor)} esperando pagamento</p>
        </div>
        <div className="rounded-lg border border-white/8 bg-[#161D31] p-3">
          <p className="text-[11px] uppercase tracking-wide text-zinc-500">Reembolsadas</p>
          <p className={`text-xl font-bold tabular-nums ${reembTotal > 0 ? 'text-red-300' : 'text-zinc-200'}`}>{d.reembolsadas.n}</p>
          <p className="text-[11px] text-zinc-400">{brl(d.reembolsadas.v)}{d.chargeback.n > 0 ? ` · + ${d.chargeback.n} chargeback (${brl(d.chargeback.v)})` : ''}</p>
        </div>
        <div className="rounded-lg border border-white/8 bg-[#161D31] p-3">
          <p className="text-[11px] uppercase tracking-wide text-zinc-500">Recuperadas pelo funil</p>
          <p className="text-xl font-bold text-[#28C76F] tabular-nums">{pessoasRec}</p>
          <p className="text-[11px] text-zinc-400">{brl(totalRec)} recuperados</p>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3 text-xs">
        <div className="rounded-lg border border-white/8 p-3">
          <p className="text-zinc-300 font-semibold mb-1">E-mail</p>
          <p className="text-zinc-400">{rec.email.enviados} enviados{abertura ? ` · ${abertura}` : ''} · <b className="text-[#28C76F]">{rec.email.pessoas}</b> compraram · {brl(rec.email.valor)}{(rec.email.pelolink?.n ?? 0) > 0 ? ` · ${rec.email.pelolink!.n} pelo link (${brl(rec.email.pelolink!.valor)})` : ''}</p>
        </div>
        <div className="rounded-lg border border-white/8 p-3">
          <p className="text-zinc-300 font-semibold mb-1">WhatsApp</p>
          <p className="text-zinc-400">{rec.whatsapp.enviados} enviados · <b className="text-[#28C76F]">{rec.whatsapp.pessoas}</b> compraram · {brl(rec.whatsapp.valor)}{(rec.whatsapp.pelolink?.n ?? 0) > 0 ? ` · ${rec.whatsapp.pelolink!.n} pelo link (${brl(rec.whatsapp.pelolink!.valor)})` : ''}</p>
        </div>
      </div>
      <p className="text-[10px] text-zinc-500 mt-2">Pendente = Pix gerado sem compra aprovada depois. Recuperada = a pessoa recebeu a mensagem do funil e comprou depois. "Pelo link" = a compra veio do link da mensagem (confirmado pela marca no link). Abertura de e-mail é aproximada (quem bloqueia imagem não conta).</p>
    </div>
  );
}
