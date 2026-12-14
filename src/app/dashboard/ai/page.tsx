'use client';

import { useState, useEffect } from 'react';
import { Bot, Sparkles, CheckCircle, XCircle, Clock, TrendingUp, RefreshCw } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { fetchAuth } from '@/lib/auth';
import type { AIRecommendation } from '@/types';

const confidenceColor = (c: number) => c >= 0.85 ? 'text-[#28C76F]' : c >= 0.70 ? 'text-amber-400' : 'text-red-400';
const confidenceLabel = (c: number) => c >= 0.85 ? 'Alta confiança' : c >= 0.70 ? 'Média confiança' : 'Baixa confiança';

const statusConfig = {
  pending:  { label: 'Pendente', icon: <Clock className="w-3.5 h-3.5" />, className: 'badge-yellow' },
  accepted: { label: 'Aceita', icon: <CheckCircle className="w-3.5 h-3.5" />, className: 'badge-green' },
  rejected: { label: 'Rejeitada', icon: <XCircle className="w-3.5 h-3.5" />, className: 'badge-red' },
  applied:  { label: 'Aplicada', icon: <CheckCircle className="w-3.5 h-3.5" />, className: 'badge-blue' },
};

export default function AIPage() {
  const [recs, setRecs] = useState<(AIRecommendation & { campaign_name?: string; impact_display?: string })[]>([]);
  const [generating, setGenerating] = useState(false);

  const loadRecs = async (refresh = false) => {
    try {
      const url = refresh ? '/api/campaigns/recommendations?refresh=true' : '/api/campaigns/recommendations';
      const res = await fetchAuth(url);
      if (res.ok) {
        const d = await res.json();
        setRecs(d.recommendations ?? []);
      }
    } catch {
      // keep state
    }
  };

  useEffect(() => {
    void loadRecs();
  }, []);

  const updateStatus = async (id: string, status: AIRecommendation['status']) => {
    const rec = recs.find((r) => r.id === id);
    setRecs((r) => r.map((item) => item.id === id ? { ...item, status } : item));
    try {
      await fetchAuth('/api/campaigns/recommendations', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, status, campaign_id: rec?.campaign_id, type: rec?.type }),
      });
    } catch {
      // UI already updated
    }
  };

  const handleGenerate = async () => {
    setGenerating(true);
    try {
      await loadRecs(true);
    } finally {
      setGenerating(false);
    }
  };

  const pending = recs.filter((r) => r.status === 'pending');

  return (
    <div className="flex flex-col min-h-full">
      <TopBar
        title="IA & Recomendações"
        subtitle="Otimizações geradas por inteligência artificial"
        showDateFilter={false}
        actions={
          <Button
            onClick={() => void handleGenerate()}
            loading={generating}
            icon={<Sparkles className="w-4 h-4" />}
            size="sm"
          >
            Gerar novas
          </Button>
        }
      />

      <div className="flex-1 p-6 space-y-5">
        {/* Stats */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          {[
            { label: 'Total geradas', value: recs.length, color: 'text-zinc-200' },
            { label: 'Pendentes', value: recs.filter((r) => r.status === 'pending').length, color: 'text-amber-400' },
            { label: 'Aceitas', value: recs.filter((r) => r.status === 'accepted').length, color: 'text-[#E4E6EB]' },
            { label: 'Recusadas', value: recs.filter((r) => r.status === 'rejected').length, color: 'text-zinc-400' },
          ].map((s) => (
            <div key={s.label} className="bg-[#283046] border border-white/8 rounded-xl p-4">
              <p className="text-xs text-zinc-500 mb-1">{s.label}</p>
              <p className={`text-xl font-bold ${s.color}`}>{s.value}</p>
            </div>
          ))}
        </div>

        {/* Recommendations */}
        {recs.length === 0 ? (
          <EmptyState
            icon={<Bot className="w-7 h-7" />}
            title="Nenhuma recomendação ainda"
            description="Clique em 'Gerar novas' para que a IA analise suas campanhas e sugira otimizações."
            action={<Button onClick={() => void handleGenerate()} loading={generating} icon={<Sparkles className="w-4 h-4" />}>Gerar recomendações</Button>}
          />
        ) : (
          <div className="space-y-3">
            {recs.map((rec) => {
              const sc = statusConfig[rec.status];
              return (
                <div
                  key={rec.id}
                  className={`bg-[#283046] border rounded-xl p-5 transition-all ${
                    rec.status === 'pending' ? 'border-white/10' : 'border-white/6 opacity-70'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 mb-2">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium ${sc.className}`}>
                          {sc.icon}
                          {sc.label}
                        </span>
                        <span className={`text-xs font-medium ${confidenceColor(rec.confidence)}`}>
                          {(rec.confidence * 100).toFixed(0)}% — {confidenceLabel(rec.confidence)}
                        </span>
                        {rec.campaign_name && (
                          <span className="text-xs text-zinc-600 bg-white/5 px-2 py-0.5 rounded-full">
                            {rec.campaign_name}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-semibold text-zinc-100 mb-1.5">{rec.title}</h3>
                      <p className="text-xs text-zinc-400 leading-relaxed">{rec.description}</p>
                      {rec.impact_display && (
                        <div className="mt-2.5 inline-flex items-center gap-1.5 text-xs font-medium text-[#E4E6EB] bg-[#E4E6EB]/10 px-2.5 py-1 rounded-lg">
                          <TrendingUp className="w-3.5 h-3.5" />
                          {rec.impact_display}
                        </div>
                      )}
                    </div>

                    {/* Actions */}
                    {rec.status === 'pending' && (
                      <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                          onClick={() => void updateStatus(rec.id, 'rejected')}
                          className="flex items-center gap-1.5 px-3 h-8 rounded-lg border border-red-500/25 text-red-400 text-xs hover:bg-red-500/10 transition-all cursor-pointer"
                          aria-label="Rejeitar recomendação"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Rejeitar
                        </button>
                        <button
                          onClick={() => void updateStatus(rec.id, 'accepted')}
                          className="flex items-center gap-1.5 px-3 h-8 rounded-lg bg-[#005AE3] text-white text-xs font-medium hover:bg-[#004BC0] transition-all cursor-pointer"
                          aria-label="Aceitar recomendação"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          Aceitar
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
