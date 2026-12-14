'use client';

import { useEffect, useState } from 'react';
import { Table2 } from 'lucide-react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';

/** Planilha do time (Google Sheets), preenchida todo dia às 8h pelo monitor. */
export function SheetBox() {
  const [d, setD] = useState<{ robot: string; url: string | null; last: string | null } | null>(null);
  const [url, setUrl] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => fetchAuthJson<any>('/api/sheet').then(setD).catch(() => {});
  useEffect(() => { load(); }, []);
  const save = async () => {
    const res = await fetchAuth('/api/sheet', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Salvo. A planilha é preenchida na próxima rodada do monitor (até 15 min).' : b.error);
    if (res.ok) { setUrl(''); load(); }
  };
  if (!d) return null;
  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl p-4 space-y-2">
      <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><Table2 className="w-4 h-4 text-[#E4E6EB]" /> Planilha do time
        {d.url && <a href={d.url} target="_blank" rel="noreferrer" className="ml-auto text-xs text-[#E4E6EB] hover:underline">abrir planilha →</a>}</h3>
      {d.url ? (
        <p className="text-xs text-zinc-400">Atualizada todo dia às 8h (abas Diário, Campanhas, Páginas e Canais). Última: {d.last ?? 'aguardando a primeira rodada'}.</p>
      ) : (
        <>
          <ol className="text-xs text-zinc-400 list-decimal pl-4 space-y-0.5">
            <li>Crie uma planilha vazia no Google Planilhas</li>
            <li>Compartilhe como <b>Editor</b> com: <span className="text-zinc-200 select-all">{d.robot}</span></li>
            <li>Cole o link da planilha aqui</li>
          </ol>
          <div className="flex gap-2">
            <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" className="flex-1 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-100 outline-none" />
            <button onClick={save} disabled={!url} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">Salvar</button>
          </div>
        </>
      )}
      {msg && <p className="text-xs text-zinc-300">{msg}</p>}
    </div>
  );
}
