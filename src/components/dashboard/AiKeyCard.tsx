'use client';

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { fetchAuth } from '@/lib/auth';

/** Campo pra colar a chave da Anthropic (fica no servidor, nunca volta pra tela). */
export function AiKeyCard({ onSaved }: { onSaved: () => void }) {
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const save = async () => {
    setSaving(true);
    setMsg(null);
    const res = await fetchAuth('/api/ai/key', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
    const body = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMsg(body.error ?? 'Erro');
    setKey('');
    onSaved();
  };
  return (
    <div className="rounded-lg border border-amber-400/20 bg-amber-400/5 p-4">
      <p className="text-xs text-amber-200 flex items-center gap-1.5 mb-2">
        <KeyRound className="w-3.5 h-3.5" /> Para a IA gerar hooks, conecte a chave da Anthropic (console.anthropic.com → API Keys). Ela fica guardada no servidor.
      </p>
      <div className="flex gap-2">
        <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="sk-ant-…"
          className="flex-1 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
        <button onClick={save} disabled={saving || key.length < 20}
          className="px-4 py-2 rounded-lg bg-[#005AE3] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer">
          {saving ? 'Testando…' : 'Salvar'}
        </button>
      </div>
      {msg && <p className="text-xs text-red-400 mt-2">{msg}</p>}
    </div>
  );
}
