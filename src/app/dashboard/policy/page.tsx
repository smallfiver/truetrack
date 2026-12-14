'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';

import { useEffect, useState } from 'react';
import { ShieldAlert, Ban, CheckCircle2, AlertTriangle, History, Globe, Package } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';

type PolicyEvent = {
  id: number;
  customer_id: string;
  account_label: string;
  kind: 'ad_disapproved' | 'ad_limited' | 'account_suspended';
  severity: string;
  policy_label: string;
  campaign_name: string | null;
  domain: string | null;
  product_name: string | null;
  evidence: string | null;
  suspension_reason: string | null;
  changes_before: string[];
  first_seen: string;
  resolved_at: string | null;
};

type Data = {
  days: number;
  totals: Record<string, number>;
  by_topic: { policy_label: string; n: number; contas: number; abertos: number }[];
  by_domain: { domain: string; n: number; contas: number; motivos: string }[];
  by_product: { product: string; n: number; contas: number }[];
  by_account: { customer_id: string; account_label: string; reprovados: number; suspensoes: number; suspensa_agora: boolean }[];
  suspension_reasons: { reason: string; n: number }[];
  changes_before_suspension: { change: string; n: number }[];
  events: PolicyEvent[];
};

const KIND = {
  ad_disapproved: { label: 'Anúncio reprovado', cls: 'bg-red-500/10 text-red-300 border-red-500/20' },
  ad_limited: { label: 'Anúncio limitado', cls: 'bg-amber-500/10 text-amber-300 border-amber-500/20' },
  account_suspended: { label: 'Conta suspensa', cls: 'bg-red-600/20 text-red-200 border-red-500/30' },
} as const;

function fmtDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function Bars({ rows, empty }: { rows: { label: string; n: number; hint?: string }[]; empty: string }) {
  if (!rows.length) return <p className="text-xs text-zinc-500 py-4">{empty}</p>;
  const max = Math.max(...rows.map((r) => r.n));
  return (
    <div className="space-y-2.5">
      {rows.map((r) => (
        <div key={r.label}>
          <div className="flex justify-between text-xs mb-1 gap-3">
            <span className="text-zinc-200 truncate">{r.label}</span>
            <span className="text-zinc-400 flex-shrink-0">{r.n}{r.hint ? ` · ${r.hint}` : ''}</span>
          </div>
          <div className="h-1.5 rounded-full bg-white/5 overflow-hidden">
            <div className="h-full rounded-full bg-red-400/70" style={{ width: `${(r.n / max) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Card({ title, icon, children }: { title: string; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl p-5">
      <div className="flex items-center gap-2 mb-4">
        {icon}
        <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
      </div>
      {children}
    </div>
  );
}

export default function PolicyPatternsPage() {
  const { query, rotulo } = usePeriodo(); // período global do painel
  // Periodo escolhido no calendario (vazio = usa os dias do botao).
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [onlyOpen, setOnlyOpen] = useState(false);

  useEffect(() => {
    setData(null);
    setError(null);
    fetchAuthJson<Data>(`/api/policy/patterns?${query}`)
      .then(setData)
      .catch((e) => setError(e.message));
  }, [query]);

  const t = data?.totals ?? {};
  const events = (data?.events ?? []).filter((e) => !onlyOpen || !e.resolved_at);

  return (
    <div className="flex flex-col min-h-full">
      <TopBar
        title="Padrões de Bloqueio"
        subtitle="Por que anúncios reprovam e contas caem — Google Ads API + e-mails lidos pelo Contestador"
      />

      <div className="flex-1 p-4 md:p-6 space-y-6">

        {error && <div className="text-sm text-red-400">{error}</div>}
        {!data && !error && <div className="text-sm text-zinc-500">Carregando…</div>}

        {data && (
          <>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: 'Anúncios com política proibida', v: t.reprovados_abertos, icon: <Ban className="w-4 h-4 text-red-400" /> },
                { label: 'Contas suspensas agora', v: t.suspensas_agora, icon: <ShieldAlert className="w-4 h-4 text-red-400" /> },
                { label: `Suspensões · ${rotulo.toLowerCase()}`, v: t.suspensoes_total, icon: <AlertTriangle className="w-4 h-4 text-amber-400" /> },
                { label: 'Resolvidos', v: t.resolvidos, icon: <CheckCircle2 className="w-4 h-4 text-[#28C76F]" /> },
              ].map((k) => (
                <div key={k.label} className="bg-[#283046] border border-white/8 rounded-xl p-4">
                  <div className="flex items-center gap-2 text-xs text-zinc-400">{k.icon}{k.label}</div>
                  <p className="text-2xl font-bold text-zinc-100 mt-2">{k.v ?? 0}</p>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <Card title="Motivos que mais reprovam anúncios" icon={<Ban className="w-4 h-4 text-red-400" />}>
                <Bars
                  rows={data.by_topic.map((r) => ({ label: r.policy_label, n: r.n, hint: `${r.contas} conta(s)` }))}
                  empty="Nenhum anúncio reprovado no período."
                />
              </Card>
              <Card title="Motivos de suspensão (e-mail do Google)" icon={<ShieldAlert className="w-4 h-4 text-red-400" />}>
                <Bars rows={data.suspension_reasons.map((r) => ({ label: r.reason, n: r.n }))} empty="Nenhuma suspensão no período." />
              </Card>
              <Card title="Domínios mais atingidos" icon={<Globe className="w-4 h-4 text-sky-400" />}>
                <Bars
                  rows={data.by_domain.map((r) => ({ label: r.domain, n: r.n, hint: r.motivos }))}
                  empty="Sem domínio nas ocorrências do período."
                />
              </Card>
              <Card title="Produtos mais atingidos" icon={<Package className="w-4 h-4 text-violet-400" />}>
                <Bars
                  rows={data.by_product.map((r) => ({ label: r.product, n: r.n, hint: `${r.contas} conta(s)` }))}
                  empty="Sem ocorrências no período."
                />
                <p className="text-[11px] text-zinc-500 mt-3">
                  Produto vem da campanha ligada a ele em Google Ads → Campanhas.
                </p>
              </Card>
              <Card title="O que foi alterado nas 48h antes de uma suspensão" icon={<History className="w-4 h-4 text-amber-400" />}>
                <Bars
                  rows={data.changes_before_suspension.map((r) => ({ label: r.change, n: r.n }))}
                  empty="Ainda sem suspensão registrada com histórico (começa a contar a partir das próximas)."
                />
              </Card>
              <Card title="Contas" icon={<AlertTriangle className="w-4 h-4 text-zinc-400" />}>
                {data.by_account.length === 0 ? (
                  <p className="text-xs text-zinc-500 py-4">Sem ocorrências no período.</p>
                ) : (
                  <div className="space-y-2">
                    {data.by_account.map((a) => (
                      <div key={a.customer_id} className="flex items-center justify-between text-xs gap-3">
                        <span className="text-zinc-200 truncate">{a.account_label}</span>
                        <span className="flex-shrink-0 text-zinc-400">
                          {a.reprovados} alerta(s) de anúncio · {a.suspensoes} suspensão(ões)
                          {a.suspensa_agora && <span className="ml-2 text-red-400">suspensa</span>}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>

            <div className="bg-[#283046] border border-white/8 rounded-xl">
              <div className="px-5 py-4 border-b border-white/6 flex items-center justify-between gap-3">
                <h3 className="text-sm font-semibold text-zinc-100">Ocorrências</h3>
                <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                  <input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} className="accent-[#005AE3]" />
                  Só as abertas
                </label>
              </div>
              {events.length === 0 ? (
                <p className="text-xs text-zinc-500 px-5 py-6">Nenhuma ocorrência.</p>
              ) : (
                <div className="divide-y divide-white/5">
                  {events.map((e) => {
                    const k = KIND[e.kind] ?? KIND.ad_limited;
                    return (
                      <div key={e.id} className="px-5 py-3.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`text-[10px] px-2 py-0.5 rounded-full border ${k.cls}`}>{k.label}</span>
                          <span className="text-sm font-medium text-zinc-100">{e.policy_label}</span>
                          <span className="text-xs text-zinc-500">· {e.account_label}</span>
                          <span className="ml-auto text-[11px] text-zinc-500">
                            {fmtDate(e.first_seen)}
                            {e.resolved_at ? ` → resolvido ${fmtDate(e.resolved_at)}` : ''}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-zinc-400 space-y-0.5">
                          {e.campaign_name && <p>Campanha: {e.campaign_name}{e.domain ? ` · ${e.domain}` : ''}{e.product_name ? ` · ${e.product_name}` : ''}</p>}
                          {e.evidence && <p className="text-zinc-300">Evidência: {e.evidence}</p>}
                          {e.changes_before?.length > 0 && <p>Alterações 48h antes: {e.changes_before.join('; ')}</p>}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
