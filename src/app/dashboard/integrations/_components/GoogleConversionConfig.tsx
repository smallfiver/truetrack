'use client';

import { useEffect, useState } from 'react';
import { Plus, Send } from 'lucide-react';
import { fetchAuth } from '@/lib/auth';

type Action = { id: string; name: string; type: string; primary: boolean; uploadable: boolean };

// Para qual ação de conversão do Google Ads o tracking manda as vendas desta conta.
export function GoogleConversionConfig({ accountId, semCriar = false }: { accountId: string; semCriar?: boolean }) {
  const [actions, setActions] = useState<Action[] | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    const res = await fetchAuth(`/api/google-ads/conversion-actions?accountId=${accountId}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(d.error ?? 'Não consegui ler as ações de conversão.');
      setActions([]);
      return;
    }
    setActions(d.actions ?? []);
    setSelected(d.selected ?? null);
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountId]);

  const post = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetchAuth('/api/google-ads/conversion-actions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId, ...body }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setError(d.error ?? 'Erro ao salvar.');
      else await load();
    } finally {
      setBusy(false);
    }
  };

  if (actions === null) return <p className="text-[11px] text-zinc-500 mt-2">Lendo ações de conversão…</p>;

  const uploadable = actions.filter((a) => a.uploadable);
  const current = actions.find((a) => a.id === selected);

  return (
    <div className="mt-2 rounded-lg border border-white/6 bg-white/[0.02] px-3 py-2">
      <div className="flex flex-wrap items-center gap-2">
        <Send className={`w-3.5 h-3.5 ${selected ? 'text-[#28C76F]' : 'text-amber-400'}`} />
        <span className="text-[11px] text-zinc-400">Enviar vendas para:</span>
        <select
          disabled={busy}
          value={selected ?? ''}
          onChange={(e) => void post(e.target.value ? { action: 'select', conversionActionId: e.target.value } : { action: 'clear' })}
          className="bg-[#161D31] border border-white/10 rounded-md px-2 py-1 text-[11px] text-zinc-200 max-w-[260px]"
        >
          <option value="">— não enviar —</option>
          {uploadable.map((a) => (
            <option key={a.id} value={a.id}>
              {a.name}
              {a.primary ? ' (primária)' : ' (secundária)'}
            </option>
          ))}
        </select>
        {!semCriar && (
        <button
          disabled={busy}
          onClick={() => void post({ action: 'create', primary: false })}
          className="flex items-center gap-1 text-[11px] text-zinc-300 hover:text-[#E4E6EB] disabled:opacity-40 cursor-pointer"
          title="Cria no Google Ads a ação da TAG TrueTrack (todas as conversões por clique, janela de 90 dias). Nasce principal só se a conta não tem outra ação de compra principal."
        >
          <Plus className="w-3 h-3" /> Criar TAG TrueTrack
        </button>
        )}
        {current && (
          <button
            disabled={busy}
            onClick={() => void post({ action: 'set_primary', conversionActionId: current.id, primary: !current.primary })}
            className="text-[11px] text-zinc-400 hover:text-zinc-200 underline disabled:opacity-40 cursor-pointer"
            title="Primária = o Google usa essa conversão para dar lances. Secundária = só registra."
          >
            {current.primary ? 'Tornar secundária' : 'Tornar primária (usar nos lances)'}
          </button>
        )}
      </div>
      {!selected && !error && (
        <p className="text-[11px] text-amber-400/90 mt-1">
          Nenhuma venda desta conta está chegando no Google Ads.
          {uploadable.length === 0 && (semCriar ? ' Esta conta só tem conversão por tag do site — use “Criar tudo de uma vez” acima.' : ' Esta conta só tem conversão por tag do site — crie a TAG TrueTrack.')}
        </p>
      )}
      {current?.name.toUpperCase().includes('UTMIFY') && (
        <p className="text-[11px] text-amber-400/90 mt-1">
          Atenção: esta ação também recebe vendas do UTMify. Usar a mesma nas duas ferramentas conta cada venda duas vezes.
        </p>
      )}
      {error && <p className="text-[11px] text-red-400 mt-1">{error}</p>}
    </div>
  );
}
