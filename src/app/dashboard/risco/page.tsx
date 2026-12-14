'use client';

import { useEffect, useState } from 'react';
import { ShieldAlert, ScanSearch, Globe } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { AiKeyCard } from '@/components/dashboard/AiKeyCard';

type Risk = { customer_id: string; label: string; score: number; level: 'baixo' | 'medio' | 'alto' | 'suspensa'; reasons: string[] };
type Review = {
  score: number; verdict: string; summary: string; missing: string[]; pageNote?: string;
  issues: { severity: string; where: string; quote: string; why: string; fix: string }[];
  history: { account_label: string; kind: string; policy_label: string; first_seen: string }[];
};

const LEVEL: Record<string, { l: string; cls: string }> = {
  baixo: { l: 'Baixo', cls: 'bg-[#E4E6EB]/10 text-[#E4E6EB]' },
  medio: { l: 'Médio', cls: 'bg-amber-400/10 text-amber-300' },
  alto: { l: 'ALTO', cls: 'bg-red-500/15 text-red-400' },
  suspensa: { l: 'Suspensa', cls: 'bg-white/5 text-zinc-500' },
};
const SEV: Record<string, string> = { alta: 'text-red-400', media: 'text-amber-300', baixa: 'text-zinc-400' };

function ReviewBox() {
  const [url, setUrl] = useState('');
  const [ad, setAd] = useState('');
  const [busy, setBusy] = useState(false);
  const [r, setR] = useState<Review | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [aiReady, setAiReady] = useState(true);
  const loadAi = () => fetchAuthJson<{ configured: boolean }>('/api/ai/key').then((x) => setAiReady(x.configured)).catch(() => {});
  useEffect(() => { loadAi(); }, []);

  const run = async () => {
    setBusy(true);
    setErr(null);
    setR(null);
    const res = await fetchAuth('/api/review', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, ad_text: ad }) });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setErr(b.error === 'NO_AI_KEY' ? 'Conecte a chave da Anthropic acima.' : b.error);
    setR(b);
  };

  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-3">
      <div className="flex items-center gap-2">
        <ScanSearch className="w-4 h-4 text-violet-400" />
        <h3 className="text-sm font-semibold text-zinc-100">Revisar antes de subir (IA)</h3>
      </div>
      <p className="text-xs text-zinc-400">Cole a URL da página e o texto do anúncio/roteiro. A IA aponta o que pode reprovar ou suspender a conta e como reescrever, e eu mostro se esse domínio já teve problema.</p>
      {!aiReady && <AiKeyCard onSaved={loadAi} />}
      <input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://suapagina.com"
        className="w-full bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
      <textarea value={ad} onChange={(e) => setAd(e.target.value)} rows={4} placeholder="Títulos, descrição e/ou roteiro do vídeo"
        className="w-full bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
      <button onClick={run} disabled={busy || !aiReady || (!url && ad.length < 10)}
        className="px-4 py-2 rounded-lg bg-violet-500 text-white text-sm font-semibold disabled:opacity-40 cursor-pointer">
        {busy ? 'Revisando…' : 'Revisar'}
      </button>
      {err && <p className="text-xs text-red-400">{err}</p>}

      {r && (
        <div className="space-y-3 pt-2">
          <div className="flex items-center gap-3">
            <span className={`text-2xl font-bold ${r.score >= 60 ? 'text-red-400' : r.score >= 30 ? 'text-amber-300' : 'text-[#28C76F]'}`}>{r.score}/100</span>
            <span className="text-sm text-zinc-200 font-semibold uppercase">{r.verdict}</span>
          </div>
          <p className="text-xs text-zinc-300">{r.summary}</p>
          {r.pageNote && <p className="text-[11px] text-amber-300">{r.pageNote}</p>}
          {r.history.length > 0 && (
            <div className="rounded-lg border border-red-500/20 bg-red-500/5 p-3 text-xs text-red-300">
              Esse domínio já teve problema: {r.history.slice(0, 4).map((h) => `${h.account_label} (${h.policy_label})`).join(' · ')}
            </div>
          )}
          {r.issues.map((i, n) => (
            <div key={n} className="rounded-lg border border-white/6 p-3 text-xs space-y-1">
              <p className={`font-semibold ${SEV[i.severity] ?? 'text-zinc-300'}`}>{i.severity.toUpperCase()} · {i.where} · {i.why}</p>
              {i.quote && <p className="text-zinc-400">&ldquo;{i.quote}&rdquo;</p>}
              <p className="text-[#E4E6EB]">→ {i.fix}</p>
            </div>
          ))}
          {r.missing.length > 0 && <p className="text-xs text-amber-300">Falta na página: {r.missing.join(' · ')}</p>}
        </div>
      )}
    </div>
  );
}

type PageRow = { accounts: string[]; score?: number; lcp?: number; error?: string; runtime_error?: string; threat?: string };

function PagesBox() {
  const [d, setD] = useState<{ at: string | null; pages: Record<string, PageRow>; keyConfigured: boolean; keyHint: string | null } | null>(null);
  const [key, setKey] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const load = () => fetchAuthJson<any>('/api/pages').then(setD).catch(() => {});
  useEffect(() => { load(); }, []);
  const save = async () => {
    setSaving(true);
    setMsg(null);
    const res = await fetchAuth('/api/pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }) });
    const b = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMsg(b.error ?? 'Erro');
    setKey('');
    setMsg('Chave salva. A checagem roda na próxima rodada do monitor (até 15 min).');
    load();
  };
  const pages = Object.entries(d?.pages ?? {});
  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden xl:col-span-2">
      <div className="px-5 py-3.5 border-b border-white/6 flex items-center gap-2">
        <Globe className="w-4 h-4 text-sky-400" />
        <h3 className="text-sm font-semibold text-zinc-100">Páginas dos anúncios</h3>
        <span className="text-[11px] text-zinc-500 ml-auto">velocidade no celular + sites perigosos (Google) · 1x por dia</span>
      </div>
      {d && !d.keyConfigured && (
        <div className="p-4 border-b border-white/6 space-y-2">
          <p className="text-xs text-zinc-400">
            Cole uma chave de API do Google Cloud (projeto MCP ads → APIs e serviços → Credenciais → Criar chave de API), com a
            &quot;PageSpeed Insights API&quot; e a &quot;Safe Browsing API&quot; ativadas. A chave fica no servidor.
          </p>
          <div className="flex gap-2">
            <input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="AIza…"
              className="flex-1 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
            <button onClick={save} disabled={saving || key.length < 20}
              className="px-4 py-2 rounded-lg bg-[#005AE3] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer">
              {saving ? 'Testando…' : 'Salvar'}
            </button>
          </div>
        </div>
      )}
      {msg && <p className="text-xs text-zinc-300 px-5 pt-3">{msg}</p>}
      {pages.length === 0 ? (
        <p className="text-xs text-zinc-500 px-5 py-4">Ainda sem checagem. As páginas vêm dos anúncios ativos das contas conectadas.</p>
      ) : (
        <div className="divide-y divide-white/[0.04]">
          {pages.map(([url, p]) => (
            <div key={url} className="px-5 py-2.5 text-xs flex flex-wrap items-center gap-3">
              <a href={url} target="_blank" rel="noreferrer" className="text-zinc-200 hover:text-[#E4E6EB] truncate max-w-[360px]">{url.replace('https://', '')}</a>
              <span className="text-zinc-500">{p.accounts?.join(', ')}</span>
              <span className="ml-auto">
                {p.threat ? <span className="text-red-400 font-semibold">PERIGOSA ({p.threat})</span>
                  : p.runtime_error ? <span className="text-red-400">não carregou</span>
                  : p.score != null ? <span className={p.score >= 50 ? 'text-[#28C76F]' : p.score >= 35 ? 'text-amber-300' : 'text-red-400'}>nota {p.score}/100 · {p.lcp}s</span>
                  : <span className="text-zinc-500">{p.error ?? '—'}</span>}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default function RiscoPage() {
  const [data, setData] = useState<{ at: string | null; accounts: Risk[] } | null>(null);
  useEffect(() => { fetchAuthJson<any>('/api/risk').then(setData).catch(() => {}); }, []);

  return (
    <div className="flex flex-col min-h-full">
      <TopBar title="Risco das Contas" subtitle="Qual conta está perto de cair, e revisão de página/anúncio antes de subir" showDateFilter={false} />
      <div className="flex-1 p-4 md:p-6 grid grid-cols-1 xl:grid-cols-2 gap-5 items-start">
        <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-white/6 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-red-400" />
            <h3 className="text-sm font-semibold text-zinc-100">Nota de risco (0–100)</h3>
            {data?.at && <span className="text-[11px] text-zinc-500 ml-auto">atualizada {new Date(data.at).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>}
          </div>
          {!data ? (
            <p className="text-xs text-zinc-500 px-5 py-4">Carregando…</p>
          ) : data.accounts.length === 0 ? (
            <p className="text-xs text-zinc-500 px-5 py-4">A primeira nota sai na próxima rodada do monitor (até 15 min).</p>
          ) : (
            <div className="divide-y divide-white/[0.04]">
              {data.accounts.map((a) => (
                <div key={a.customer_id} className="px-5 py-3">
                  <div className="flex items-center gap-3">
                    <span className="text-sm text-zinc-100 flex-1">{a.label}</span>
                    {a.level !== 'suspensa' && <span className="text-sm font-bold text-zinc-200">{a.score}</span>}
                    <span className={`text-xs px-2 py-0.5 rounded-md ${LEVEL[a.level]?.cls}`}>{LEVEL[a.level]?.l}</span>
                  </div>
                  {a.level !== 'suspensa' && a.reasons.length > 0 && (
                    <ul className="mt-1 text-[11px] text-zinc-400 list-disc pl-4">
                      {a.reasons.map((r) => <li key={r}>{r}</li>)}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
        <ReviewBox />
        <PagesBox />
      </div>
    </div>
  );
}
