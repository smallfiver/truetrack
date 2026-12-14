'use client';

import { useEffect, useState } from 'react';
import { Mail } from 'lucide-react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl } from '@/lib/ui';

type Data = {
  keyConfigured: boolean; keyHint: string | null; from: string; enabled: boolean;
  stats: { kind: string; sent: number; recovered: number; revenue: number }[];
  recent: { id: number; kind: string; customer_name: string; product_name: string; status: string; error: string | null; sent_at: string; recovered_value: number | null }[];
};
const KIND: Record<string, string> = { pix: 'Pix não pago', abandoned_checkout: 'Checkout abandonado', payment_refused: 'Cartão recusado' };

/** Recuperação por e-mail (Resend) — mesmo modelo pra todos os produtos. */
export function EmailRecoveryBox() {
  const [d, setD] = useState<Data | null>(null);
  const [key, setKey] = useState('');
  const [from, setFrom] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const load = () => fetchAuthJson<Data>('/api/recovery/email').then((x) => { setD(x); setFrom(x.from); }).catch(() => {});
  useEffect(() => { load(); }, []);

  const save = async (body: Record<string, any>) => {
    setMsg(null);
    const res = await fetchAuth('/api/recovery/email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg(b.error ?? 'Erro');
    setKey('');
    setMsg('Salvo');
    load();
  };

  const rec = (d?.stats ?? []).reduce((a, s) => ({ sent: a.sent + Number(s.sent || 0), rec: a.rec + Number(s.recovered || 0), v: a.v + Number(s.revenue || 0) }), { sent: 0, rec: 0, v: 0 });
  const ready = d?.keyConfigured && d?.from;

  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Mail className="w-4 h-4 text-sky-400" />
        <h3 className="text-sm font-semibold text-zinc-100">Recuperação por e-mail (Resend)</h3>
        {d && (
          <label className={`ml-auto flex items-center gap-2 text-sm ${ready ? 'text-zinc-100 cursor-pointer' : 'text-zinc-500'}`}>
            <input type="checkbox" disabled={!ready} checked={d.enabled} onChange={(e) => save({ enabled: e.target.checked })} /> E-mail ligado
          </label>
        )}
      </div>
      <p className="text-xs text-zinc-400">
        Serve para <b>todos os produtos</b> automaticamente: cada e-mail sai com o nome da pessoa, o nome do produto, o botão para o checkout dela e, no Pix,
        o código copia e cola. Alcança quem não deixou telefone. Travas: 1 e-mail por pessoa a cada 24h, não manda para quem já comprou, até 300 por dia.
      </p>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
        <div className="flex gap-2">
          <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)}
            placeholder={d?.keyConfigured ? `chave salva ${d.keyHint}` : 'Chave do Resend (re_…)'}
            className="flex-1 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
          <button onClick={() => save({ key })} disabled={key.length < 10} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">Salvar</button>
        </div>
        <div className="flex gap-2">
          <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="Nome <contato@seudominio.com>"
            className="flex-1 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
          <button onClick={() => save({ from })} disabled={!from} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">Salvar</button>
        </div>
      </div>
      <p className="text-[11px] text-zinc-500">O remetente precisa ser de um domínio verificado no Resend (Resend → Domains).</p>
      {msg && <p className="text-xs text-zinc-300">{msg}</p>}

      {d && (
        <p className="text-xs text-zinc-400">
          Últimos 7 dias: <b className="text-zinc-200">{rec.sent}</b> e-mails · <b className="text-[#28C76F]">{rec.rec}</b> compraram depois · <b className="text-[#28C76F]">{brl(rec.v)}</b>
        </p>
      )}
      {d && d.recent.length > 0 && (
        <div className="max-h-56 overflow-y-auto divide-y divide-white/[0.04] border border-white/6 rounded-lg">
          {d.recent.map((r) => (
            <div key={r.id} className="px-3 py-1.5 text-xs flex flex-wrap gap-x-3">
              <span className="text-zinc-500">{new Date(r.sent_at.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
              <span className="text-zinc-300">{KIND[r.kind]}</span>
              <span className="text-zinc-200">{String(r.customer_name || '').split(' ')[0]} · {r.product_name}</span>
              <span className={r.status === 'enviado' ? 'text-sky-300' : r.status === 'erro' ? 'text-red-400' : 'text-zinc-500'}>{r.status}{r.error ? ` (${r.error})` : ''}</span>
              {r.recovered_value != null && <span className="text-[#28C76F]">comprou</span>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
