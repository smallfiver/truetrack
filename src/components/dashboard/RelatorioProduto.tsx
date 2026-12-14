'use client';

import { useEffect, useState } from 'react';
import { FileText } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { card } from '@/lib/ui';

// Relatório diário do produto — o mesmo texto que o monitor manda no grupo do WhatsApp. Só aparece se o produto tem relatório ligado.
type Relatorio = { produto: string; mercado: string; flag: string; gerado_em: string; destaque: string | null; secoes: { titulo: string; linhas: string[] }[]; nota: string };

export function RelatorioProduto({ produto }: { produto: string }) {
  const [r, setR] = useState<Relatorio | null>(null);
  useEffect(() => {
    let vivo = true;
    fetchAuthJson<{ relatorio: Relatorio | null }>(`/api/dashboard/relatorio-produto?product_id=${encodeURIComponent(produto)}`)
      .then((d) => { if (vivo) setR(d.relatorio); }).catch(() => { /* sem relatório: não mostra nada */ });
    return () => { vivo = false; };
  }, [produto]);
  if (!r) return null;
  return (
    <div className={`${card} space-y-3`}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><FileText className="w-4 h-4 text-[#E4E6EB]" /> Relatório do dia {r.flag} <span className="text-zinc-500 font-normal">· {r.mercado}</span></h3>
        <span className="text-[11px] text-zinc-500">atualizado {r.gerado_em.slice(8, 10)}/{r.gerado_em.slice(5, 7)} às {r.gerado_em.slice(11)} · todo dia no grupo</span>
      </div>
      {r.destaque && <p className="text-[14px] font-semibold text-zinc-100">{r.destaque}</p>}
      <div className="grid gap-x-8 gap-y-3 md:grid-cols-2">
        {r.secoes.map((s) => (
          <div key={s.titulo} className="min-w-0">
            <p className="text-[11px] uppercase tracking-wide text-zinc-500 mb-1">{s.titulo}</p>
            <ul className="space-y-0.5">
              {s.linhas.map((l, i) => (
                <li key={i} className={`text-[12px] leading-snug ${l.startsWith('  ') ? 'pl-4 text-zinc-300' : l.startsWith('⚠') ? 'text-amber-300' : 'text-zinc-200'}`}>{l.trim()}</li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <p className="text-[10px] text-zinc-600">{r.nota}</p>
    </div>
  );
}
