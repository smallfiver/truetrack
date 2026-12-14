'use client';

import { useEffect, useState } from 'react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import {
  CheckCircle2, XCircle, AlertCircle, ChevronDown, ExternalLink,
  Shield, Zap, Tag, Target, Cookie, Server, Globe, Copy, CheckCircle,
} from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';

// ─── Types ─────────────────────────────────────────────────────────────────

type Severity = 'critical' | 'high' | 'medium' | 'low';
type ItemStatus = 'ok' | 'warning' | 'error' | 'pending';

interface TrackingItem {
  id: string;
  title: string;
  description: string;
  status: ItemStatus;
  severity: Severity;
  impact: string;
  guide: string[];
  code?: string;
  metric?: string;
}

// ─── Config ─────────────────────────────────────────────────────────────────

const severityConfig: Record<Severity, { label: string; color: string; bg: string }> = {
  critical: { label: 'Crítico', color: 'text-red-300',    bg: 'bg-red-500/10 border-red-500/20' },
  high:     { label: 'Alto',    color: 'text-amber-300',  bg: 'bg-amber-500/10 border-amber-500/20' },
  medium:   { label: 'Médio',   color: 'text-sky-300',    bg: 'bg-sky-500/10 border-sky-500/20' },
  low:      { label: 'Baixo',   color: 'text-zinc-300',  bg: 'bg-white/5 border-white/10' },
};

const statusConfig: Record<ItemStatus, { icon: React.ReactNode; label: string; color: string }> = {
  ok:      { icon: <CheckCircle2 className="w-5 h-5 text-green-400" />, label: 'Funcionando', color: 'text-green-400' },
  warning: { icon: <AlertCircle className="w-5 h-5 text-amber-400" />, label: 'Atenção', color: 'text-amber-400' },
  error:   { icon: <XCircle className="w-5 h-5 text-red-400" />, label: 'Com problema', color: 'text-red-400' },
  pending: { icon: <AlertCircle className="w-5 h-5 text-zinc-500" />, label: 'Sem dados', color: 'text-zinc-500' },
};

// ─── Summary stats ────────────────────────────────────────────────────────────

function getSummary(items: TrackingItem[]) {
  const ok = items.filter((i) => i.status === 'ok').length;
  const warn = items.filter((i) => i.status === 'warning').length;
  const err = items.filter((i) => i.status === 'error').length;
  const pending = items.filter((i) => i.status === 'pending').length;
  const score = items.length ? Math.round((ok / items.length) * 100) : 0;
  return { ok, warn, err, pending, score };
}

// ─── Component ────────────────────────────────────────────────────────────────

function TrackingCard({ item }: { item: TrackingItem }) {
  const [expanded, setExpanded] = useState(false);
  const [copied, setCopied] = useState(false);
  const st = statusConfig[item.status];
  const sv = severityConfig[item.severity];

  const handleCopy = async () => {
    if (!item.code) return;
    await navigator.clipboard.writeText(item.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div className={`border rounded-xl overflow-hidden transition-all ${item.status === 'ok' ? 'border-green-500/20 bg-green-500/3' : item.status === 'error' ? 'border-red-500/15 bg-[#283046]' : 'border-white/8 bg-[#283046]'}`}>
      <button
        onClick={() => setExpanded((v) => !v)}
        className="w-full flex items-center gap-4 px-5 py-4 text-left cursor-pointer"
      >
        <div className="flex-shrink-0">{st.icon}</div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-zinc-200">{item.title}</span>
            <span className={`text-[10px] font-medium px-2 py-0.5 rounded-full border ${sv.bg} ${sv.color}`}>
              {sv.label}
            </span>
            <span className={`text-xs font-medium ${st.color}`}>{st.label}</span>
          </div>
          <p className="text-xs text-zinc-500 mt-0.5 truncate">{item.description}</p>
          {item.metric && <p className="text-xs text-zinc-300 mt-1 font-medium">{item.metric}</p>}
        </div>
        <ChevronDown className={`w-4 h-4 text-zinc-500 flex-shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
      </button>

      {expanded && (
        <div className="px-5 pb-5 space-y-4 border-t border-white/6 pt-4">
          {/* Impact */}
          <div className="flex items-start gap-2.5 p-3 bg-[#E4E6EB]/8 border border-[#E4E6EB]/20 rounded-xl">
            <Zap className="w-4 h-4 text-[#E4E6EB] flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-xs font-semibold text-[#E4E6EB] mb-0.5">Impacto</p>
              <p className="text-xs text-zinc-300">{item.impact}</p>
            </div>
          </div>

          {/* Guide */}
          <div>
            <p className="text-xs font-semibold text-zinc-400 mb-2 uppercase tracking-wider">Como implementar</p>
            <ol className="space-y-2">
              {item.guide.map((step, i) => (
                <li key={i} className="flex items-start gap-2.5 text-xs text-zinc-400">
                  <span className="w-5 h-5 rounded-full bg-white/8 text-zinc-500 text-[10px] font-bold flex items-center justify-center flex-shrink-0 mt-0.5">
                    {i + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </div>

          {/* Code snippet */}
          {item.code && (
            <div className="relative">
              <div className="flex items-center justify-between mb-1.5">
                <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Código de exemplo</p>
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 text-xs text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
                >
                  {copied ? <><CheckCircle className="w-3.5 h-3.5 text-green-400" />Copiado</> : <><Copy className="w-3.5 h-3.5" />Copiar</>}
                </button>
              </div>
              <pre className="bg-[#161D31] border border-white/8 rounded-xl p-4 text-xs text-zinc-300 overflow-x-auto font-mono leading-relaxed whitespace-pre-wrap">
                {item.code}
              </pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export default function TrackingPage() {
  return <TrackingConteudo />;
}

// Limpeza de visitas antigas (tabela events) para o D1 não chegar nos 10 GB. Vendas nunca são apagadas.
function LimpezaBanco() {
  const [days, setDays] = useState(90);
  const [info, setInfo] = useState<{ antigos: number; total: number; primeiro: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const ler = () => fetchAuthJson<{ antigos: number; total: number; primeiro: string | null }>(`/api/tracking/limpeza?days=${days}`).then(setInfo).catch(() => setInfo(null));
  useEffect(() => { ler(); }, [days]); // eslint-disable-line react-hooks/exhaustive-deps
  const limpar = async () => {
    if (!info || !window.confirm(`Apagar ${info.antigos.toLocaleString('pt-BR')} visitas/cliques com mais de ${days} dias?\nVendas e conversões NÃO são apagadas. As jornadas dessas visitas antigas somem da tela "Vendas Rastreadas".`)) return;
    setBusy(true); setMsg(null);
    let total = 0, restantes = info.antigos;
    while (restantes > 0) {
      const res = await fetchAuth('/api/tracking/limpeza', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ days, confirm: true }) });
      const b = await res.json().catch(() => ({}));
      if (!res.ok) { setMsg(`Erro: ${b.error || res.status}`); break; }
      total += Number(b.apagados || 0); restantes = Number(b.restantes || 0);
      setMsg(`Apagando… ${total.toLocaleString('pt-BR')} feitas, ${restantes.toLocaleString('pt-BR')} restantes.`);
      if (!b.apagados) break;
    }
    setBusy(false);
    if (restantes === 0) setMsg(`${total.toLocaleString('pt-BR')} visitas antigas apagadas. O espaço fica livre para gravações novas.`);
    ler();
  };
  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-3">
      <h3 className="text-sm font-semibold text-zinc-200 flex items-center gap-2"><Server className="w-4 h-4 text-[#E4E6EB]" /> Limpeza do banco (visitas antigas)</h3>
      <p className="text-xs text-zinc-400">O banco tem 10 GB. Visitas e cliques (tabela <code>events</code>) são o que mais cresce; vendas e conversões ficam para sempre.</p>
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="text-zinc-400">Apagar visitas com mais de</span>
        <select value={days} onChange={(e) => setDays(Number(e.target.value))} className="bg-[#161D31] border border-white/10 rounded-lg text-zinc-200 px-2 py-1.5">
          {[30, 60, 90, 180].map((n) => <option key={n} value={n}>{n} dias</option>)}
        </select>
        <span className="text-zinc-500">{info ? `${info.antigos.toLocaleString('pt-BR')} de ${info.total.toLocaleString('pt-BR')} visitas${info.primeiro ? ` · mais antiga ${String(info.primeiro).slice(0, 10)}` : ''}` : '…'}</span>
        <button onClick={limpar} disabled={busy || !info || info.antigos === 0} className="ml-auto px-3 py-1.5 rounded-lg bg-red-500/80 text-white font-semibold disabled:opacity-40 cursor-pointer">{busy ? 'Apagando…' : 'Apagar'}</button>
      </div>
      {msg && <p className="text-xs text-zinc-200">{msg}</p>}
    </div>
  );
}

// `produtoFixo`: embutido no dash do produto — só os checks que existem por produto, sem TopBar.
export function TrackingConteudo({ produtoFixo }: { produtoFixo?: string }) {
  const [items, setItems] = useState<TrackingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  useEffect(() => {
    fetchAuthJson<{ items: TrackingItem[] }>(`/api/tracking/status${produtoFixo ? `?product_id=${encodeURIComponent(produtoFixo)}` : ''}`)
      .then((d) => setItems(d.items ?? []))
      .catch((e) => setLoadError(e.message))
      .finally(() => setLoading(false));
  }, [produtoFixo]);
  const { ok, warn, err, pending, score } = getSummary(items);
  const [filter, setFilter] = useState<ItemStatus | 'all'>('all');

  const filtered = items.filter((i) => filter === 'all' || i.status === filter);

  const scoreColor = score >= 80 ? 'text-green-400' : score >= 50 ? 'text-amber-400' : 'text-red-400';
  const scoreRingColor = score >= 80 ? '#4ade80' : score >= 50 ? '#fbbf24' : '#f87171';

  return (
    <div className="flex flex-col min-h-full">
      {!produtoFixo && <TopBar
        title="Tracking & Conversões"
        subtitle={loading ? "Conferindo o rastreamento…" : loadError ? `Erro: ${loadError}` : "Saúde do rastreamento medida nos dados reais"}
        showDateFilter={false}
      />}
      {produtoFixo && loadError && <p className="text-sm text-red-400">{loadError}</p>}

      <div className={`flex-1 space-y-6 ${produtoFixo ? '' : 'p-6'}`}>
        {/* Score overview */}
        <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
          {/* Score ring */}
          <div className="md:col-span-1 bg-[#283046] border border-white/8 rounded-xl p-5 flex flex-col items-center justify-center">
            <div className="relative w-20 h-20 mb-2">
              <svg className="w-20 h-20 -rotate-90" viewBox="0 0 80 80">
                <circle cx="40" cy="40" r="32" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="8" />
                <circle
                  cx="40" cy="40" r="32" fill="none"
                  stroke={scoreRingColor} strokeWidth="8"
                  strokeDasharray={`${(score / 100) * 201} 201`}
                  strokeLinecap="round"
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className={`text-xl font-bold tabular-nums ${scoreColor}`}>{score}%</span>
              </div>
            </div>
            <p className="text-xs text-zinc-400 text-center">Score de Tracking</p>
          </div>

          {[
            { label: 'Implementados', value: ok, color: 'text-green-400', icon: <CheckCircle2 className="w-5 h-5" /> },
            { label: 'Parciais', value: warn, color: 'text-amber-400', icon: <AlertCircle className="w-5 h-5" /> },
            { label: 'Não implementados', value: err, color: 'text-red-400', icon: <XCircle className="w-5 h-5" /> },
            { label: 'Planejados', value: pending, color: 'text-zinc-400', icon: <AlertCircle className="w-5 h-5" /> },
          ].map((s) => (
            <div key={s.label} className="bg-[#283046] border border-white/8 rounded-xl p-5 flex items-center gap-3">
              <span className={s.color}>{s.icon}</span>
              <div>
                <p className={`text-2xl font-bold tabular-nums ${s.color}`}>{s.value}</p>
                <p className="text-xs text-zinc-500">{s.label}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Critical alert */}
        {err > 0 && (
          <div className="flex items-start gap-3 p-4 bg-red-500/8 border border-red-500/20 rounded-xl">
            <XCircle className="w-5 h-5 text-red-400 flex-shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-red-300">
                {err} itens críticos não implementados
              </p>
              <p className="text-xs text-zinc-400 mt-0.5">
                Implemente gclid, Consent Mode e Enhanced Conversions para garantir precisão nos dados do Google Ads.
                Dados incompletos levam a otimizações incorretas e ROAS impreciso.
              </p>
            </div>
          </div>
        )}

        {/* Filter tabs */}
        <div className="flex items-center gap-1 bg-[#283046] border border-white/8 rounded-xl p-1 w-fit">
          {(['all', 'error', 'warning', 'ok', 'pending'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                filter === f ? 'bg-[#005AE3] text-white' : 'text-zinc-400 hover:text-zinc-200'
              }`}
            >
              {f === 'all' ? 'Todos' : f === 'error' ? 'Não implementados' : f === 'warning' ? 'Parciais' : f === 'ok' ? 'Implementados' : 'Planejados'}
            </button>
          ))}
        </div>

        {/* Items list */}
        <div className="space-y-3">
          {filtered.map((item) => (
            <TrackingCard key={item.id} item={item} />
          ))}
        </div>

        {!produtoFixo && <LimpezaBanco />}

        {/* Resources */}
        <div className="bg-[#283046] border border-white/8 rounded-xl p-5">
          <h3 className="text-sm font-semibold text-zinc-200 mb-3 flex items-center gap-2">
            <Globe className="w-4 h-4 text-[#E4E6EB]" />
            Documentação oficial
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {[
              { label: 'Google Consent Mode v2', href: '#' },
              { label: 'Enhanced Conversions for Web', href: '#' },
              { label: 'Google Ads Offline Conversions API', href: '#' },
              { label: 'GTM Server-side Tagging', href: '#' },
            ].map((r) => (
              <a
                key={r.label}
                href={r.href}
                className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-white/3 border border-white/6 hover:bg-white/6 transition-colors text-xs text-zinc-400 hover:text-zinc-200"
              >
                <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
                {r.label}
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
