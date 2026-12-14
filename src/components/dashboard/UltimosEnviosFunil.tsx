'use client';

import { useMemo, useState } from 'react';
import { Mail, MessageCircle } from 'lucide-react';
import { brl0 as brl, card } from '@/lib/ui';

export type Envio = {
  id: number; kind: string; product: string; product_label?: string | null; channel: string; status: string; error: string | null;
  sent_at: string; opened_at?: string | null; opens?: number | null; recovered_at?: string | null; recovered_value: number | null;
  dest?: string | null; delay_min: number;
};

const ETAPA: Record<string, string> = {
  pix: 'Pix não pago', payment_refused: 'Cartão recusado', abandoned_checkout: 'Checkout abandonado',
  purchase: 'Compra aprovada', refund: 'Reembolso', chargeback: 'Chargeback',
};
const utc = (s: string) => new Date(s.replace(' ', 'T') + 'Z');
const dia = (s: string) => utc(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const atraso = (m: number) => (m >= 1440 ? `${Math.round(m / 1440)} dia` : m >= 60 ? `${Math.round(m / 60)} h` : `${m} min`);
function depois(a: string, b: string) {
  const m = Math.max(0, Math.round((utc(b).getTime() - utc(a).getTime()) / 60000));
  return m < 60 ? `${m} min depois` : m < 1440 ? `${Math.round(m / 60)} h depois` : `${Math.round(m / 1440)} d depois`;
}

type Filtro = 'todos' | 'abriram' | 'compraram' | 'erros';

// Últimos envios do funil: quem recebeu (mascarado), em qual etapa, por qual canal e o que aconteceu depois.
export function UltimosEnviosFunil({ envios, mostrarProduto = true }: { envios: Envio[]; mostrarProduto?: boolean }) {
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const n = useMemo(() => ({
    todos: envios.length,
    abriram: envios.filter((e) => e.opened_at).length,
    compraram: envios.filter((e) => e.recovered_value != null).length,
    erros: envios.filter((e) => e.status !== 'enviado').length,
  }), [envios]);
  const lista = envios.filter((e) =>
    filtro === 'abriram' ? e.opened_at : filtro === 'compraram' ? e.recovered_value != null : filtro === 'erros' ? e.status !== 'enviado' : true);
  const valor = envios.reduce((a, e) => a + (e.recovered_value != null ? Number(e.recovered_value) : 0), 0);

  const aba = (f: Filtro, rotulo: string) => (
    <button key={f} onClick={() => setFiltro(f)}
      className={`px-3 py-1 rounded-lg text-xs border cursor-pointer ${filtro === f ? 'bg-white/10 border-white/20 text-white' : 'border-white/10 text-zinc-400 hover:text-zinc-200'}`}>
      {rotulo} <span className="tabular-nums text-zinc-500">{n[f]}</span>
    </button>
  );

  return (
    <div className={`${card} !p-0 overflow-hidden`}>
      <div className="px-5 py-3 border-b border-white/6 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-zinc-100 mr-2">Últimos envios</h3>
        {aba('todos', 'Todos')}{aba('abriram', 'Abriram')}{aba('compraram', 'Compraram')}{aba('erros', 'Com problema')}
        {valor > 0 && <span className="ml-auto text-xs text-[#28C76F]">{brl(valor)} recuperados nestes envios</span>}
      </div>
      <div className="overflow-x-auto max-h-[28rem] overflow-y-auto">
        <table className="w-full text-xs">
          <thead className="sticky top-0 bg-[#283046] text-[10px] uppercase tracking-wide text-zinc-500">
            <tr className="border-b border-white/6">
              <th className="text-left font-medium px-5 py-2">Quando</th>
              <th className="text-left font-medium px-3 py-2">Para</th>
              {mostrarProduto && <th className="text-left font-medium px-3 py-2">Produto</th>}
              <th className="text-left font-medium px-3 py-2">Etapa</th>
              <th className="text-left font-medium px-3 py-2">Canal</th>
              <th className="text-left font-medium px-3 py-2">O que aconteceu</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.04]">
            {lista.length === 0 && <tr><td colSpan={mostrarProduto ? 6 : 5} className="px-5 py-6 text-center text-zinc-500">Nenhum envio neste filtro.</td></tr>}
            {lista.map((r) => (
              <tr key={r.id} className="hover:bg-white/[0.02]">
                <td className="px-5 py-2 text-zinc-400 whitespace-nowrap tabular-nums">{dia(r.sent_at)}</td>
                <td className="px-3 py-2 text-zinc-300 whitespace-nowrap">{r.dest || '—'}</td>
                {mostrarProduto && <td className="px-3 py-2 text-zinc-200 whitespace-nowrap">{r.product_label || r.product || 'Padrão'}</td>}
                <td className="px-3 py-2 text-zinc-300 whitespace-nowrap">{ETAPA[r.kind] || r.kind} <span className="text-zinc-500">· {atraso(r.delay_min || 0)}</span></td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {r.channel === 'email'
                    ? <span className="inline-flex items-center gap-1 text-sky-300"><Mail className="w-3.5 h-3.5" />E-mail</span>
                    : <span className="inline-flex items-center gap-1 text-emerald-300"><MessageCircle className="w-3.5 h-3.5" />WhatsApp</span>}
                </td>
                <td className="px-3 py-2">
                  <div className="flex flex-wrap gap-1.5">
                    {r.status === 'enviado'
                      ? <span className="px-2 py-0.5 rounded-md bg-white/5 text-zinc-300">Enviado</span>
                      : <span title={r.error || ''} className="px-2 py-0.5 rounded-md bg-red-500/10 text-red-300">{r.status === 'erro' ? 'Erro' : r.status}{r.error ? ` · ${r.error.slice(0, 40)}` : ''}</span>}
                    {r.opened_at && <span title={`Abriu ${dia(r.opened_at)}`} className="px-2 py-0.5 rounded-md bg-sky-500/10 text-sky-300">Abriu · {depois(r.sent_at, r.opened_at)}{(r.opens || 0) > 1 ? ` · ${r.opens}×` : ''}</span>}
                    {r.recovered_value != null && <span title={r.recovered_at ? `Comprou ${dia(r.recovered_at)}` : ''} className="px-2 py-0.5 rounded-md bg-[#28C76F]/10 text-[#28C76F] font-semibold">Comprou · {brl(Number(r.recovered_value))}{r.recovered_at ? ` · ${depois(r.sent_at, r.recovered_at)}` : ''}</span>}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="px-5 py-2 text-[10px] text-zinc-500 border-t border-white/6">Contato mascarado de propósito. &quot;Abriu&quot; é aproximado: o Gmail e o Apple Mail podem carregar a imagem sozinhos, então parte das aberturas é automática, e quem bloqueia imagens não aparece.</p>
    </div>
  );
}
