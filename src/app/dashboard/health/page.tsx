'use client';

import { useState, useEffect, useCallback } from 'react';
import { Activity, CheckCircle, AlertTriangle, ShieldAlert, RefreshCw, ExternalLink, Shield, ChevronRight, Copy, Check, X, Loader2 } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { fetchAuth } from '@/lib/auth';

interface HealthItem {
  account_id:   string;
  account_name: string;
  customer_id:  string;
  platform?:    'meta' | 'google';
  status:       'healthy' | 'warning' | 'suspended';
  score:        number;
  issues:       { title: string; severity: 'info' | 'warning' | 'critical'; description: string; action: string }[];
  last_checked: string;
}

interface AppealResult {
  appeal_letter:   string;
  checklist:       string[];
  steps:           { step: number; title: string; description: string; url: string | null }[];
  tips:            string[];
  estimated_time:  string;
  appeal_form_url: string;
  platform:        string;
}

const statusConfig = {
  healthy:   { icon: <CheckCircle className="w-5 h-5" />, color: 'text-[#28C76F]', bg: 'bg-[#28C76F]/10', border: 'border-[#28C76F]/20', label: 'Saudável' },
  warning:   { icon: <AlertTriangle className="w-5 h-5" />, color: 'text-amber-400', bg: 'bg-amber-500/10', border: 'border-amber-500/20', label: 'Atenção' },
  suspended: { icon: <ShieldAlert className="w-5 h-5" />, color: 'text-red-400', bg: 'bg-red-500/10', border: 'border-red-500/20', label: 'Suspensa' },
};

const severityConfig = {
  info:     { color: 'text-blue-400', bg: 'bg-blue-500/10 border-blue-500/20', label: 'Info' },
  warning:  { color: 'text-amber-400', bg: 'bg-amber-500/10 border-amber-500/20', label: 'Aviso' },
  critical: { color: 'text-red-400', bg: 'bg-red-500/10 border-red-500/20', label: 'Crítico' },
};

function ScoreRing({ score }: { score: number }) {
  const color = score >= 80 ? '#E4E6EB' : score >= 50 ? '#F59E0B' : '#EF4444';
  const r = 28;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (score / 100) * circumference;
  return (
    <div className="relative w-16 h-16 flex items-center justify-center">
      <svg className="absolute -rotate-90" width="64" height="64" aria-hidden="true">
        <circle cx="32" cy="32" r={r} fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="4" />
        <circle cx="32" cy="32" r={r} fill="none" stroke={color} strokeWidth="4"
          strokeDasharray={circumference} strokeDashoffset={offset} strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset 0.5s ease' }} />
      </svg>
      <span className="text-sm font-bold tabular-nums" style={{ color }}>{score}</span>
    </div>
  );
}

// ─── Modal de Contestação de Conta ───────────────────────────────────────────
function AppealModal({ account, onClose }: { account: HealthItem; onClose: () => void }) {
  const [step, setStep] = useState<'form' | 'result'>('form');
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [result, setResult] = useState<AppealResult | null>(null);
  const [form, setForm] = useState({
    business_type: '',
    products_desc: '',
    payment_ok:    true,
    evidence:      '',
  });

  const issueTitle = account.issues.find(i => i.severity === 'critical')?.title ?? 'Conta suspensa';
  const issueDesc  = account.issues.map(i => i.description).join('. ');

  const handleSubmit = async () => {
    setLoading(true);
    try {
      const res = await fetchAuth('/api/health/appeal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform:      account.platform ?? (account.customer_id.includes('act_') ? 'meta' : 'google'),
          account_name:  account.account_name,
          account_id:    account.account_id,
          issue_title:   issueTitle,
          issue_desc:    issueDesc,
          ...form,
        }),
      });
      if (res.ok) {
        const data = await res.json();
        setResult(data);
        setStep('result');
      }
    } finally {
      setLoading(false);
    }
  };

  const copyLetter = () => {
    if (result?.appeal_letter) {
      navigator.clipboard.writeText(result.appeal_letter);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <Modal open={true} onClose={onClose} title="Contestar Conta Suspensa" size="lg">
      {step === 'form' ? (
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/20">
            <p className="text-xs text-red-400 font-semibold">{account.account_name}</p>
            <p className="text-xs text-zinc-400 mt-0.5">{issueTitle}</p>
          </div>

          <div>
            <label className="text-xs text-zinc-400 mb-1.5 block">Tipo de negócio *</label>
            <input
              className="w-full bg-[#161D31] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-[#E4E6EB]/50"
              placeholder="Ex: Infoprodutos, e-commerce, serviços digitais..."
              value={form.business_type}
              onChange={e => setForm(f => ({ ...f, business_type: e.target.value }))}
            />
          </div>

          <div>
            <label className="text-xs text-zinc-400 mb-1.5 block">Produtos/Serviços anunciados *</label>
            <textarea
              className="w-full bg-[#161D31] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-[#E4E6EB]/50 resize-none"
              placeholder="Descreva o que você anuncia, para quem e como é o processo de venda..."
              rows={3}
              value={form.products_desc}
              onChange={e => setForm(f => ({ ...f, products_desc: e.target.value }))}
            />
          </div>

          <div className="flex items-center gap-3">
            <button
              onClick={() => setForm(f => ({ ...f, payment_ok: !f.payment_ok }))}
              className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-all ${form.payment_ok ? 'bg-[#005AE3] border-[#E4E6EB]' : 'border-white/20'}`}
            >
              {form.payment_ok && <Check className="w-3 h-3 text-[#161D31]" />}
            </button>
            <label className="text-xs text-zinc-400 cursor-pointer" onClick={() => setForm(f => ({ ...f, payment_ok: !f.payment_ok }))}>
              Histórico de pagamentos em dia (sem dívidas ou cobranças revertidas)
            </label>
          </div>

          <div>
            <label className="text-xs text-zinc-400 mb-1.5 block">Evidências disponíveis (opcional)</label>
            <textarea
              className="w-full bg-[#161D31] border border-white/10 rounded-xl px-3 py-2.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-[#E4E6EB]/50 resize-none"
              placeholder="CNPJ, registros legais do produto, capturas de tela de conformidade, etc..."
              rows={2}
              value={form.evidence}
              onChange={e => setForm(f => ({ ...f, evidence: e.target.value }))}
            />
          </div>

          <div className="flex gap-3 pt-2">
            <Button variant="ghost" size="sm" onClick={onClose} className="flex-1">Cancelar</Button>
            <Button
              variant="primary" size="sm"
              onClick={handleSubmit}
              loading={loading}
              disabled={!form.business_type || !form.products_desc}
              className="flex-1"
            >
              {loading ? 'Gerando recurso...' : 'Gerar Recurso com IA'}
            </Button>
          </div>
        </div>
      ) : result ? (
        <div className="space-y-5 max-h-[60vh] overflow-y-auto pr-1">
          {/* Tempo estimado */}
          <div className="p-3 rounded-xl bg-[#E4E6EB]/10 border border-[#E4E6EB]/20 flex items-center gap-2">
            <Activity className="w-4 h-4 text-[#E4E6EB]" />
            <span className="text-xs text-[#E4E6EB] font-medium">Tempo estimado de resposta: {result.estimated_time}</span>
          </div>

          {/* Carta de recurso */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-sm font-semibold text-zinc-200">Carta de Recurso</h3>
              <button onClick={copyLetter} className="flex items-center gap-1.5 text-xs text-zinc-400 hover:text-[#E4E6EB] transition-colors">
                {copied ? <><Check className="w-3.5 h-3.5 text-[#28C76F]" />Copiado!</> : <><Copy className="w-3.5 h-3.5" />Copiar</>}
              </button>
            </div>
            <div className="bg-[#161D31] border border-white/8 rounded-xl p-4 text-xs text-zinc-300 leading-relaxed whitespace-pre-wrap font-mono max-h-48 overflow-y-auto">
              {result.appeal_letter}
            </div>
          </div>

          {/* Checklist */}
          <div>
            <h3 className="text-sm font-semibold text-zinc-200 mb-2">Documentos Necessários</h3>
            <div className="space-y-1.5">
              {result.checklist.map((item, i) => (
                <div key={i} className="flex items-start gap-2 text-xs text-zinc-400">
                  <ChevronRight className="w-3.5 h-3.5 text-[#E4E6EB] mt-0.5 flex-shrink-0" />
                  {item}
                </div>
              ))}
            </div>
          </div>

          {/* Passo a passo */}
          <div>
            <h3 className="text-sm font-semibold text-zinc-200 mb-2">Passo a Passo</h3>
            <div className="space-y-2">
              {result.steps.map((s) => (
                <div key={s.step} className="flex gap-3">
                  <div className="w-5 h-5 rounded-full bg-[#E4E6EB]/20 text-[#E4E6EB] text-[10px] font-bold flex items-center justify-center flex-shrink-0 mt-0.5">{s.step}</div>
                  <div>
                    <p className="text-xs font-semibold text-zinc-200">{s.title}</p>
                    <p className="text-xs text-zinc-500">{s.description}</p>
                    {s.url && (
                      <a href={s.url} target="_blank" rel="noopener noreferrer" className="text-[11px] text-[#E4E6EB] hover:underline flex items-center gap-1 mt-0.5">
                        Abrir formulário <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Dicas */}
          {result.tips?.length > 0 && (
            <div>
              <h3 className="text-sm font-semibold text-zinc-200 mb-2">Dicas para Aprovação Rápida</h3>
              <div className="space-y-1.5">
                {result.tips.map((tip, i) => (
                  <div key={i} className="flex items-start gap-2 text-xs text-zinc-400">
                    <span className="text-amber-400 mt-0.5 flex-shrink-0">•</span>
                    {tip}
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="flex gap-3 pt-2 border-t border-white/8">
            <Button variant="ghost" size="sm" onClick={() => setStep('form')} className="flex-1">← Editar</Button>
            <a href={result.appeal_form_url} target="_blank" rel="noopener noreferrer" className="flex-1">
              <Button variant="primary" size="sm" icon={<ExternalLink className="w-3.5 h-3.5" />} className="w-full">
                Abrir Formulário Oficial
              </Button>
            </a>
          </div>
        </div>
      ) : null}
    </Modal>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────
export default function HealthPage() {
  const [health, setHealth]         = useState<HealthItem[]>([]);
  const [checking, setChecking]     = useState(false);
  const [loading, setLoading]       = useState(true);
  const [appealAccount, setAppeal]  = useState<HealthItem | null>(null);

  const loadHealth = useCallback(() => {
    setChecking(true);
    fetchAuth('/api/health')
      .then(r => r.ok ? r.json() : { health: [] })
      .then(d => { setHealth(d.health ?? []); })
      .catch(() => {})
      .finally(() => { setChecking(false); setLoading(false); });
  }, []);

  useEffect(() => { loadHealth(); }, [loadHealth]);

  return (
    <div className="flex flex-col min-h-full">
      <TopBar
        title="Saúde de Contas"
        subtitle="Monitoramento de conformidade e problemas"
        showDateFilter={false}
        actions={
          <Button
            variant="secondary" size="sm"
            icon={<RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />}
            onClick={loadHealth}
            loading={checking}
          >
            Verificar agora
          </Button>
        }
      />

      <div className="flex-1 p-4 md:p-6 space-y-5">
        {loading && (
          <div className="flex items-center justify-center py-16 text-zinc-500 text-sm">Verificando contas...</div>
        )}
        {!loading && health.length === 0 && (
          <div className="flex items-center justify-center py-16 text-zinc-500 text-sm">Nenhuma conta conectada. Conecte suas contas na página de Integrações.</div>
        )}
        {!loading && health.length > 0 && (
          <>
            {/* Overview */}
            <div className="grid grid-cols-3 gap-4">
              {[
                { label: 'Saudáveis',   count: health.filter(h => h.status === 'healthy').length,   icon: <CheckCircle className="w-4 h-4" />,   color: 'text-[#28C76F]', bg: 'bg-[#28C76F]/10' },
                { label: 'Com alertas', count: health.filter(h => h.status === 'warning').length,   icon: <AlertTriangle className="w-4 h-4" />, color: 'text-amber-400', bg: 'bg-amber-500/10' },
                { label: 'Suspensas',   count: health.filter(h => h.status === 'suspended').length, icon: <ShieldAlert className="w-4 h-4" />,   color: 'text-red-400',   bg: 'bg-red-500/10' },
              ].map((s) => (
                <div key={s.label} className="bg-[#283046] border border-white/8 rounded-xl p-4 flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${s.bg} ${s.color}`}>{s.icon}</div>
                  <div>
                    <p className="text-xs text-zinc-500">{s.label}</p>
                    <p className={`text-2xl font-bold ${s.color}`}>{s.count}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Account cards */}
            <div className="space-y-4">
              {health.map((account) => {
                const sc = statusConfig[account.status];
                return (
                  <div key={account.account_id} className={`bg-[#283046] border rounded-xl p-5 ${sc.border}`}>
                    {/* Header */}
                    <div className="flex items-center gap-4 mb-4">
                      <ScoreRing score={account.score} />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                          <span className={sc.color}>{sc.icon}</span>
                          <h3 className="text-sm font-semibold text-zinc-200">{account.account_name}</h3>
                          <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${sc.bg} ${sc.color}`}>{sc.label}</span>
                        </div>
                        <p className="text-xs text-zinc-500 font-mono">{account.customer_id}</p>
                      </div>
                      <div className="flex items-center gap-3 flex-shrink-0">
                        {account.status === 'suspended' && (
                          <button
                            onClick={() => setAppeal(account)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/20 text-xs font-semibold text-red-400 hover:bg-red-500/20 transition-colors"
                          >
                            <Shield className="w-3.5 h-3.5" />
                            Contestar Conta
                          </button>
                        )}
                        <div className="text-right">
                          <p className="text-xs text-zinc-600">Última verificação</p>
                          <p className="text-xs text-zinc-500">
                            {new Date(account.last_checked).toLocaleString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
                          </p>
                        </div>
                      </div>
                    </div>

                    {/* Issues */}
                    {account.issues.length > 0 ? (
                      <div className="space-y-2">
                        {account.issues.map((issue, i) => {
                          const ic = severityConfig[issue.severity];
                          return (
                            <div key={i} className={`p-3.5 rounded-xl border ${ic.bg}`}>
                              <div className="flex items-start justify-between gap-2 mb-1.5">
                                <h4 className={`text-xs font-semibold ${ic.color}`}>{issue.title}</h4>
                                <span className={`text-[10px] px-2 py-0.5 rounded-full border ${ic.bg} ${ic.color}`}>{ic.label}</span>
                              </div>
                              <p className="text-xs text-zinc-400 mb-2">{issue.description}</p>
                              <div className="flex items-start gap-1.5">
                                <span className="text-xs text-zinc-500">Ação:</span>
                                <span className="text-xs text-zinc-300">{issue.action}</span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="flex items-center gap-2 text-xs text-zinc-500">
                        <CheckCircle className="w-3.5 h-3.5 text-[#28C76F]" />
                        Nenhum problema encontrado — conta em conformidade
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>

      {/* Modal de contestação */}
      {appealAccount && <AppealModal account={appealAccount} onClose={() => setAppeal(null)} />}
    </div>
  );
}
