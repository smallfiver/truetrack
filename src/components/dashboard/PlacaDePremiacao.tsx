'use client';

import { Trophy, Star } from 'lucide-react';
import { LogoMark } from '@/components/ui/Logo';
import { formatCurrency } from '@/lib/utils';

// Placa de premiação — celebra quando a operação bate uma marca redonda de
// faturamento (R$ 1M, 5M...). Reaproveita a mesma cor âmbar do selo de meta
// do TopBar (SeloDeMeta), só que como uma peça grande pra mostrar/compartilhar.
export function PlacaDePremiacao({ valor }: { valor: number }) {
  return (
    <div className="relative max-w-sm mx-auto">
      <div className="absolute -inset-8 bg-amber-500/20 blur-3xl rounded-full" aria-hidden="true" />

      <div className="relative bg-gradient-to-b from-[#20242b] to-[#16181c] border border-amber-500/25 rounded-3xl p-8 text-center shadow-2xl shadow-black/50">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-gradient-to-br from-amber-300 to-amber-600 flex items-center justify-center shadow-lg shadow-amber-500/30 mb-5">
          <Trophy className="w-8 h-8 text-[#16181c]" />
        </div>

        <p className="text-[11px] font-semibold tracking-[0.25em] text-amber-400 uppercase mb-2">
          Meta conquistada
        </p>
        <p className="text-4xl font-extrabold text-zinc-50 tracking-tight tabular-nums mb-1">
          {formatCurrency(valor)}
        </p>
        <p className="text-sm text-zinc-400 mb-5">faturados na plataforma</p>

        <div className="flex items-center justify-center gap-1.5 mb-5">
          {Array.from({ length: 5 }).map((_, i) => (
            <Star key={i} className="w-3.5 h-3.5 text-amber-400 fill-amber-400" />
          ))}
        </div>

        <div className="h-px bg-gradient-to-r from-transparent via-amber-500/30 to-transparent mb-5" />

        <p className="text-xs text-zinc-500 leading-relaxed mb-5">
          Parabéns! Sua operação alcançou essa marca em vendas rastreadas pela TrueTrack.
        </p>

        <div className="flex items-center justify-center gap-1.5 opacity-70">
          <LogoMark size={16} />
          <span className="text-[11px] font-semibold text-zinc-400 tracking-wide">TrueTrack</span>
        </div>
      </div>
    </div>
  );
}
