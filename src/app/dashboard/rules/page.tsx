'use client';

import { useState, useEffect, useRef } from 'react';
import { MoreVertical, Clock, Upload, Download, Trash2, MonitorPlay } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { Select } from '@/components/ui/Select';
import { fetchAuth } from '@/lib/auth';
import { btnAzul } from '@/components/dashboard/integracoes/Abas';
import { AbasTopo, btnContorno, btnPrincipal, cartao, CabecalhoCartao, td, th, ThOrdenavel, theadCls, useOrdem } from '@/components/dashboard/PecasUtmify';
import type { AutomationRule } from '@/types';

// "Regras" no desenho da UTMify (raio-X REA 09/11/2026): aba de plataforma em cima, cartão "Regras ⓘ" com Mais e Criar regra,
// tabela Status · Nome e Produto · Aplicada a · Ação e Condição · Frequência e Período · Mais.
// Só a aba Google: o motor de regras do TrueTrack (run_rules na VPS) mexe só no Google Ads. Sem aba Meta (não teria função).
// "Mais" guarda o que é só do TrueTrack: Modelos prontos e Histórico de execuções.

const metricOptions = [
  { value: 'gasto',   label: 'Gasto' },
  { value: 'cpa',     label: 'CPA (Custo por Aquisição)' },
  { value: 'roi',     label: 'ROI' },
  { value: 'roas',    label: 'ROAS' },
  { value: 'lucro',   label: 'Lucro' },
  { value: 'margem',  label: 'Margem de Lucro (%)' },
  { value: 'cpc',     label: 'CPC (Custo por Clique)' },
  { value: 'orcamento', label: 'Orçamento Diário' },
  { value: 'vendas',  label: 'Vendas reais (rastreamento)' },
  { value: 'ctr',     label: 'CTR (Taxa de Cliques %)' },
  { value: 'cpm',     label: 'CPM (Custo por Mil Imp.)' },
  { value: 'cliques', label: 'Cliques' },
];

const operatorOptions = [
  { value: '<', label: 'Menor que (<)' },
  { value: '>', label: 'Maior que (>)' },
  { value: '<=', label: 'Menor ou igual a (<=)' },
  { value: '>=', label: 'Maior ou igual a (>=)' },
];

const actionOptions = [
  { value: 'enable_campaign',  label: 'Ativar' },
  { value: 'pause_campaign',   label: 'Pausar' },
  { value: 'increase_budget',  label: 'Aumentar Orçamento em (%)' },
  { value: 'decrease_budget',  label: 'Diminuir Orçamento em (%)' },
  { value: 'set_budget',       label: 'Definir Orçamento (valor fixo)' },
  { value: 'send_notification', label: 'Enviar Notificação' },
];

const periodOptions = [
  { value: 'today',         label: 'Hoje' },
  { value: 'yesterday',     label: 'Ontem' },
  { value: 'last_24_hours', label: 'Últimas 24h' },
  { value: 'last_3_days',   label: 'Últimos 3 dias' },
  { value: 'last_7_days',   label: 'Últimos 7 dias' },
  { value: 'last_14_days',  label: 'Últimos 14 dias' },
  { value: 'last_30_days',  label: 'Últimos 30 dias' },
];

const frequencyOptions = [
  { value: '15min',  label: 'A cada 15 minutos' },
  { value: '30min',  label: 'A cada 30 minutos' },
  { value: '1h',     label: 'A cada 1 hora' },
  { value: '6h',     label: 'A cada 6 horas' },
  { value: '12h',    label: 'A cada 12 horas' },
  { value: 'daily',  label: 'Diária (1x por dia)' },
];

const scopeOptions = [
  { value: 'campaign',  label: 'Campanhas (todas as contas conectadas)' },
];

const modeOptions = [
  { value: 'simulacao', label: 'Simulação: só avisa o que faria' },
  { value: 'valendo',   label: 'Valendo: executa no Google Ads' },
];

type Execution = {
  id: number; rule_name: string; mode: string; account_label: string; campaign_name: string; action: string;
  metric_value: number; before_value: number | null; after_value: number | null; result: string; created_at: string;
};

const actionLabels: Record<string, string> = {
  pause_campaign: 'Pausar campanha',
  enable_campaign: 'Ativar campanha',
  increase_budget: 'Aumentar orçamento',
  decrease_budget: 'Reduzir orçamento',
  set_budget: 'Definir orçamento',
  send_notification: 'Enviar notificação',
};

const TRAVAS = 'Travas: regra nova começa em Simulação (só avisa no WhatsApp). No modo Valendo: no máximo 20 ações por dia no total · '
  + 'orçamento sobe no máximo 30% por vez, e só entre 6h e 20h · teto de orçamento R$ 1.000/dia · a mesma regra só mexe na mesma campanha 1x a cada 24h · '
  + 'não pausa campanha que gastou menos de R$ 20 · "Ativar" só reativa campanha que uma regra pausou · roda a cada 15 min e avisa no grupo.';

// Modelos prontos: os casos que o gestor mais precisa, pra ligar com 1 clique. Nascem em SIMULAÇÃO
// (só avisam no WhatsApp o que fariam); mudar pra Valendo é em Editar. Cada um usa só o que
// o motor da VPS já calcula (run_rules em monitor.py).
const MODELOS: { nome: string; descricao: string; regra: Omit<typeof defaultNewRule, 'name'> }[] = [
  { nome: 'Pausar quem gasta sem vender', descricao: 'CPA acima de R$ 150 em 3 dias (sem venda, o CPA é o gasto inteiro) → pausa. 1x por dia, até 3 campanhas.',
    regra: { scope: 'campaign', metric: 'cpa', operator: '>', value: '150', period: 'last_3_days', action: 'pause_campaign', frequency: 'daily', maxExecutions: '3', filterName: '', mode: 'simulacao', actionValue: '20' } },
  { nome: 'Pausar quem vende mas perde', descricao: 'ROAS abaixo de 0,8 em 7 dias → pausa. A venda não paga o anúncio.',
    regra: { scope: 'campaign', metric: 'roas', operator: '<', value: '0.8', period: 'last_7_days', action: 'pause_campaign', frequency: 'daily', maxExecutions: '3', filterName: '', mode: 'simulacao', actionValue: '20' } },
  { nome: 'Escalar quem está indo bem', descricao: 'ROAS de 2,5x ou mais em 3 dias → orçamento +20% (só entre 6h e 20h, no máximo 3 por dia).',
    regra: { scope: 'campaign', metric: 'roas', operator: '>=', value: '2.5', period: 'last_3_days', action: 'increase_budget', frequency: 'daily', maxExecutions: '3', filterName: '', mode: 'simulacao', actionValue: '20' } },
  { nome: 'Segurar quem está no prejuízo', descricao: 'ROI negativo em 7 dias → orçamento −30%. Antes de pausar, dá uma chance com menos verba.',
    regra: { scope: 'campaign', metric: 'roi', operator: '<', value: '0', period: 'last_7_days', action: 'decrease_budget', frequency: 'daily', maxExecutions: '5', filterName: '', mode: 'simulacao', actionValue: '30' } },
  { nome: 'Avisar quando o CPM disparar', descricao: 'CPM acima de R$ 40 nas últimas 24h → só avisa no grupo, de 6 em 6 horas.',
    regra: { scope: 'campaign', metric: 'cpm', operator: '>', value: '40', period: 'last_24_hours', action: 'send_notification', frequency: '6h', maxExecutions: '4', filterName: '', mode: 'simulacao', actionValue: '20' } },
];

const defaultNewRule = {
  name: '', scope: 'campaign', metric: 'roas', operator: '<', value: '2',
  period: 'last_24_hours', action: 'pause_campaign', frequency: 'daily',
  maxExecutions: '3', filterName: '', mode: 'simulacao', actionValue: '20',
};

const rotuloDe = (opts: { value: string; label: string }[], v: string) => opts.find((o) => o.value === v)?.label ?? v;
const subTexto = 'block text-[11px] text-[#676d7d] mt-0.5';

function MenuRegra({ onEditar, onExcluir }: { onEditar: () => void; onExcluir: () => void }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="relative inline-block">
      <button onClick={() => setAberto(!aberto)} aria-label="Mais" className="text-[#b4b7bd] hover:text-white cursor-pointer"><MoreVertical className="w-4 h-4" /></button>
      {aberto && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setAberto(false)} />
          <div className="absolute right-0 top-6 z-30 min-w-28 bg-[#283046] border border-[#3b4253] rounded-md shadow-xl py-1">
            <button onClick={() => { setAberto(false); onEditar(); }} className="block w-full px-4 py-1.5 text-xs text-left text-[#d0d2d6] hover:bg-white/5 cursor-pointer">Editar</button>
            <button onClick={() => { setAberto(false); onExcluir(); }} className="block w-full px-4 py-1.5 text-xs text-left text-[#EA5455] hover:bg-white/5 cursor-pointer">Excluir</button>
          </div>
        </>
      )}
    </div>
  );
}

export default function RulesPage() {
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [showCreate, setShowCreate] = useState(false);
  const [editingRule, setEditingRule] = useState<AutomationRule | null>(null);
  const [newRule, setNewRule] = useState(defaultNewRule);
  const [executions, setExecutions] = useState<Execution[]>([]);
  const [menuMais, setMenuMais] = useState(false);
  const [painel, setPainel] = useState<null | 'modelos' | 'historico'>(null);
  const [selecionadas, setSelecionadas] = useState<string[]>([]);
  const arquivoRef = useRef<HTMLInputElement>(null);

  // Load rules on mount
  useEffect(() => {
    fetchAuth('/api/rules')
      .then((r) => r.ok ? r.json() : { rules: [] })
      .then((d) => setRules(d.rules ?? []))
      .catch(() => {});
    fetchAuth('/api/rules/executions')
      .then((r) => r.ok ? r.json() : { executions: [] })
      .then((d) => setExecutions(d.executions ?? []))
      .catch(() => {});
  }, []);
  const needsValue = ['increase_budget', 'decrease_budget', 'set_budget'].includes(newRule.action);

  const openCreate = () => {
    setEditingRule(null);
    setNewRule(defaultNewRule);
    setShowCreate(true);
  };

  const openEdit = (rule: AutomationRule) => {
    setEditingRule(rule);
    setNewRule({
      name: rule.name,
      scope: rule.scope ?? 'campaign',
      metric: (rule.condition as any)?.metric ?? 'roas',
      operator: (rule.condition as any)?.operator ?? '<',
      value: String((rule.condition as any)?.value ?? '2'),
      period: (rule.condition as any)?.period ?? 'last_24_hours',
      action: (rule.action as any)?.type ?? 'pause_campaign',
      frequency: rule.frequency ?? 'daily',
      maxExecutions: String(rule.max_executions_per_day ?? 3),
      filterName: rule.filter_name_contains ?? '',
      mode: (rule as any).mode ?? 'simulacao',
      actionValue: String((rule.action as any)?.params?.value ?? '20'),
    });
    setShowCreate(true);
  };

  const toggleRule = async (id: string) => {
    const rule = rules.find((r) => r.id === id);
    if (!rule) return;
    const newActive = !rule.is_active;
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, is_active: newActive } : r)));
    try {
      await fetchAuth('/api/rules', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, is_active: newActive }),
      });
    } catch {
      setRules((prev) => prev.map((r) => (r.id === id ? { ...r, is_active: !newActive } : r)));
    }
  };

  const deleteRule = async (rule: AutomationRule) => {
    if (!window.confirm(`Excluir a regra "${rule.name}"?`)) return;
    setRules((prev) => prev.filter((r) => r.id !== rule.id));
    try {
      await fetchAuth(`/api/rules?id=${rule.id}`, { method: 'DELETE' });
    } catch {
      // already removed from UI
    }
  };

  const submitRule = async () => {
    const payload = {
      name: newRule.name,
      scope: newRule.scope,
      filter_name_contains: newRule.filterName || null,
      condition: { metric: newRule.metric, operator: newRule.operator, value: Number(newRule.value), period: newRule.period },
      action: { type: newRule.action, params: needsValue ? { value: Number(newRule.actionValue) } : {} },
      frequency: newRule.frequency,
      mode: newRule.mode,
      max_executions_per_day: Number(newRule.maxExecutions) || 1,
    };

    if (editingRule) {
      try {
        const res = await fetchAuth('/api/rules', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: editingRule.id, ...payload }),
        });
        if (res.ok) {
          setRules((prev) => prev.map((r) => r.id === editingRule.id ? { ...r, ...payload } as AutomationRule : r));
        }
      } catch {
        // keep state
      }
    } else {
      try {
        const res = await fetchAuth('/api/rules', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          const d = await res.json();
          if (d.rule) setRules((prev) => [d.rule as AutomationRule, ...prev]);
        }
      } catch {
        // keep state
      }
    }
    setShowCreate(false);
    setEditingRule(null);
    setNewRule(defaultNewRule);
  };

  const criarModelo = async (m: (typeof MODELOS)[number]) => {
    const r = m.regra;
    const needs = ['increase_budget', 'decrease_budget', 'set_budget'].includes(r.action);
    const res = await fetchAuth('/api/rules', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: m.nome, description: m.descricao, scope: r.scope, filter_name_contains: null,
        condition: { metric: r.metric, operator: r.operator, value: Number(r.value), period: r.period },
        action: { type: r.action, params: needs ? { value: Number(r.actionValue) } : {} },
        frequency: r.frequency, mode: 'simulacao', max_executions_per_day: Number(r.maxExecutions) || 1,
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok && d.rule) setRules((prev) => [d.rule as AutomationRule, ...prev]);
  };
  const existentes = new Set(rules.map((r) => r.name));
  const modelosFaltando = MODELOS.filter((m) => !existentes.has(m.nome));
  const abrirPainel = (p: 'modelos' | 'historico') => { setMenuMais(false); setPainel(painel === p ? null : p); };

  // "Mais" da UTMify: Importar / Exportar / Excluir selecionadas. Exporta as regras em JSON; importar recria cada uma
  // pela mesma rota de criar (sempre em Simulação, por segurança); excluir usa a rota de apagar, uma por uma.
  const exportarRegras = () => {
    const dados = rules.map((r) => ({ name: r.name, description: r.description ?? null, scope: r.scope, filter_name_contains: r.filter_name_contains ?? null,
      condition: r.condition, action: r.action, frequency: r.frequency, max_executions_per_day: r.max_executions_per_day }));
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(dados, null, 2)], { type: 'application/json' }));
    a.download = `regras-google-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); URL.revokeObjectURL(a.href);
  };
  const importarRegras = async (arquivo: File) => {
    let lista: unknown;
    try { lista = JSON.parse(await arquivo.text()); } catch { window.alert('Arquivo inválido: precisa ser o JSON exportado aqui.'); return; }
    if (!Array.isArray(lista)) { window.alert('Arquivo inválido: precisa ser o JSON exportado aqui.'); return; }
    let criadas = 0;
    for (const item of lista as Record<string, unknown>[]) {
      if (!item || typeof item.name !== 'string' || !item.condition || !item.action) continue;
      const res = await fetchAuth('/api/rules', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...item, mode: 'simulacao' }) });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.rule) { criadas++; setRules((prev) => [d.rule as AutomationRule, ...prev]); }
    }
    window.alert(`${criadas} regra(s) importada(s), todas em Simulação.`);
  };
  const excluirSelecionadas = async () => {
    if (!selecionadas.length || !window.confirm(`Excluir ${selecionadas.length} regra(s)?`)) return;
    for (const id of selecionadas) {
      const res = await fetchAuth(`/api/rules?id=${id}`, { method: 'DELETE' }).catch(() => null);
      if (res?.ok) setRules((prev) => prev.filter((r) => r.id !== id));
    }
    setSelecionadas([]);
  };
  const ordem = useOrdem<AutomationRule>((r, c) => (c === 'status' ? (r.is_active ? 1 : 0) : c === 'nome' ? r.name : c === 'aplicada' ? (r.filter_name_contains ?? '')
    : c === 'acao' ? r.action.type : c === 'frequencia' ? r.frequency : null));
  const todasMarcadas = rules.length > 0 && selecionadas.length === rules.length;

  return (
    <div className="flex flex-col min-h-full">
      {/* Topo com o nome do dashboard (padrão UTMify); "Regras" fica só no cartão — antes aparecia duas vezes. */}
      <TopBar title="Dashboard - DASH GERAL" subtitle="Regras — use essa tela para automatizar ações nas suas campanhas." showDateFilter={false} />

      <div className="flex-1 p-4 sm:p-6 space-y-6">
        <AbasTopo abas={[['google', 'Google', <MonitorPlay key="i" className="w-5 h-5" />]] as const} ativa="google" onTrocar={() => {}} />

        <div className={cartao}>
          <CabecalhoCartao titulo="Regras" dica={TRAVAS}>
            <div className="relative">
              <button onClick={() => setMenuMais(!menuMais)} className={btnContorno}>Mais</button>
              {menuMais && (
                <>
                  <div className="fixed inset-0 z-20" onClick={() => setMenuMais(false)} />
                  <div className="absolute right-0 top-11 z-30 w-56 bg-[#283046] border border-[#3b4253] rounded-md shadow-xl py-1">
                    <button onClick={() => { setMenuMais(false); arquivoRef.current?.click(); }} className="flex items-center gap-2 w-full px-4 py-2 text-left text-xs text-[#d0d2d6] hover:bg-white/5 cursor-pointer"><Upload className="w-3.5 h-3.5" /> Importar</button>
                    <button onClick={() => { setMenuMais(false); exportarRegras(); }} className="flex items-center gap-2 w-full px-4 py-2 text-left text-xs text-[#d0d2d6] hover:bg-white/5 cursor-pointer"><Download className="w-3.5 h-3.5" /> Exportar Google</button>
                    <button onClick={() => { setMenuMais(false); void excluirSelecionadas(); }} disabled={!selecionadas.length} className="flex items-center gap-2 w-full px-4 py-2 text-left text-xs text-[#EA5455] hover:bg-white/5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"><Trash2 className="w-3.5 h-3.5" /> Excluir selecionadas{selecionadas.length ? ` (${selecionadas.length})` : ''}</button>
                    <div className="my-1 border-t border-[#3b4253]" />
                    <button onClick={() => abrirPainel('modelos')} className="block w-full px-4 py-2 text-left text-xs text-[#d0d2d6] hover:bg-white/5 cursor-pointer">Modelos prontos{modelosFaltando.length ? ` (${modelosFaltando.length})` : ''}</button>
                    <button onClick={() => abrirPainel('historico')} className="block w-full px-4 py-2 text-left text-xs text-[#d0d2d6] hover:bg-white/5 cursor-pointer">Histórico de execuções</button>
                  </div>
                </>
              )}
            </div>
            <button onClick={openCreate} className={btnPrincipal}>Criar regra</button>
          </CabecalhoCartao>
          <input ref={arquivoRef} type="file" accept="application/json,.json" className="hidden"
            onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ''; if (a) void importarRegras(a); }} />

          <div className="overflow-auto">
            <table className="w-full text-[13px] text-[#b4b7bd]">
              <thead className={theadCls}>
                <tr>
                  <th className={`${th} w-[92px]`}>
                    <input type="checkbox" aria-label="Selecionar todas" checked={todasMarcadas} onChange={() => setSelecionadas(todasMarcadas ? [] : rules.map((r) => r.id))} className="w-[18px] h-[18px] accent-[#005AE3] cursor-pointer align-middle" />
                  </th>
                  {([['status', 'Status'], ['nome', 'Nome e Produto'], ['aplicada', 'Aplicada a'], ['acao', 'Ação e Condição'], ['frequencia', 'Frequência e Período'], ['mais', 'Mais']] as const)
                    .map(([k, h]) => <ThOrdenavel key={k} rotulo={h} {...(k === 'mais' ? {} : ordem.props(k))} />)}
                </tr>
              </thead>
              <tbody>
                {rules.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-[#676d7d]">Nenhuma regra criada. Clique em &quot;Criar regra&quot; ou use um modelo pronto em &quot;Mais&quot;.</td></tr>}
                {ordem.ordenar(rules).map((rule) => {
                  const valendo = (rule as any).mode === 'valendo';
                  return (
                    <tr key={rule.id} className={`border-t border-[#3b4253] hover:bg-white/[0.02] ${rule.is_active ? '' : 'opacity-60'}`}>
                      <td className={td}>
                        <input type="checkbox" aria-label={`Selecionar ${rule.name}`} checked={selecionadas.includes(rule.id)}
                          onChange={() => setSelecionadas((s) => (s.includes(rule.id) ? s.filter((x) => x !== rule.id) : [...s, rule.id]))} className="w-[18px] h-[18px] accent-[#005AE3] cursor-pointer align-middle" />
                      </td>
                      <td className={td}>
                        <button
                          onClick={() => void toggleRule(rule.id)}
                          className={`relative w-10 h-5 rounded-full transition-all cursor-pointer ${rule.is_active ? 'bg-[#005AE3]' : 'bg-white/15'}`}
                          role="switch"
                          aria-checked={rule.is_active}
                          aria-label={`${rule.is_active ? 'Desativar' : 'Ativar'} regra ${rule.name}`}
                        >
                          <span className={`absolute top-0.5 w-4 h-4 bg-white rounded-full shadow transition-transform ${rule.is_active ? 'translate-x-5' : 'translate-x-0.5'}`} />
                        </button>
                      </td>
                      <td className={`${td} !whitespace-normal min-w-[200px]`}>
                        <span className="text-[#d0d2d6]">{rule.name}</span>
                        <span className={`${subTexto} ${valendo ? '!text-[#EA5455]' : '!text-[#FF9F43]'}`}>{valendo ? 'Valendo' : 'Simulação'} · Todos os produtos</span>
                      </td>
                      <td className={td}>
                        Campanhas
                        <span className={subTexto}>{rule.filter_name_contains ? `Nome contém "${rule.filter_name_contains}"` : 'Todas as contas conectadas'}</span>
                      </td>
                      <td className={td}>
                        {actionLabels[rule.action.type] ?? rule.action.type}{rule.action.params?.value != null && rule.action.type !== 'pause_campaign' && rule.action.type !== 'enable_campaign' && rule.action.type !== 'send_notification' ? ` (${rule.action.params.value}${rule.action.type === 'set_budget' ? '' : '%'})` : ''}
                        <span className={subTexto}>Se {rotuloDe(metricOptions, rule.condition.metric)} {rule.condition.operator} {rule.condition.value}</span>
                      </td>
                      <td className={td}>
                        {rotuloDe(frequencyOptions, rule.frequency)}
                        <span className={subTexto}>
                          {rotuloDe(periodOptions, (rule.condition as any).period ?? '')} · até {rule.max_executions_per_day ?? 1}x/dia
                          {rule.last_executed_at && <span className="inline-flex items-center gap-1 ml-2"><Clock className="w-3 h-3" />{new Date(rule.last_executed_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>}
                        </span>
                      </td>
                      <td className={td}><MenuRegra onEditar={() => openEdit(rule)} onExcluir={() => void deleteRule(rule)} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {painel === 'modelos' && (
          <div className={cartao}>
            <CabecalhoCartao titulo="Modelos prontos" subtitulo="Um clique cria a regra em Simulação (só avisa o que faria). Quando confiar, edite e mude para Valendo." />
            <div className="grid gap-3 p-[14px] md:grid-cols-2 xl:grid-cols-3">
              {modelosFaltando.length === 0 && <p className="text-[13px] text-[#676d7d]">Todos os modelos já viraram regra.</p>}
              {modelosFaltando.map((m) => (
                <div key={m.nome} className="rounded-md border border-[#404656] p-4 flex flex-col gap-2">
                  <p className="text-[13px] font-semibold text-[#d0d2d6]">{m.nome}</p>
                  <p className="text-[12px] text-[#b4b7bd] flex-1">{m.descricao}</p>
                  <button onClick={() => void criarModelo(m)} className="self-start h-8 px-4 rounded-[5px] border border-[#d0d2d6]/70 text-xs font-semibold text-[#d0d2d6] hover:bg-white/5 cursor-pointer">Ligar em simulação</button>
                </div>
              ))}
            </div>
          </div>
        )}

        {painel === 'historico' && (
          <div className={cartao}>
            <CabecalhoCartao titulo="Histórico de execuções" subtitulo="As 50 últimas ações das regras (simulação e valendo)." />
            <div className="overflow-auto">
              <table className="w-full text-[13px] text-[#b4b7bd]">
                <thead className={theadCls}>
                  <tr>{['Data', 'Modo', 'Regra', 'Ação', 'Campanha', 'Antes → Depois', 'Resultado'].map((h) => <th key={h} className={`${th} text-left`}>{h}</th>)}</tr>
                </thead>
                <tbody>
                  {executions.length === 0 && <tr><td colSpan={7} className="py-8 text-center text-[#676d7d]">Nenhuma execução ainda.</td></tr>}
                  {executions.slice(0, 50).map((e) => (
                    <tr key={e.id} className="border-t border-[#3b4253]">
                      <td className={td}>{new Date(e.created_at.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</td>
                      <td className={`${td} ${e.mode === 'valendo' ? 'text-[#EA5455]' : 'text-[#FF9F43]'}`}>{e.mode === 'valendo' ? 'Valendo' : 'Simulação'}</td>
                      <td className={`${td} text-[#d0d2d6]`}>{e.rule_name}</td>
                      <td className={td}>{actionLabels[e.action] ?? e.action}</td>
                      <td className={`${td} !whitespace-normal`}>{e.campaign_name} <span className={subTexto}>{e.account_label}</span></td>
                      <td className={`${td} tabular-nums`}>{e.before_value != null && e.after_value != null ? `R$ ${e.before_value} → R$ ${e.after_value}` : 'N/A'}</td>
                      <td className={`${td} ${e.result === 'ok' || e.result === 'simulação' ? '' : 'text-[#EA5455]'}`}>{e.result}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Janela única de criar/editar, na ordem da UTMify: nome → aplicar a → ação → condição → período → frequência → limite */}
      <Modal
        open={showCreate}
        onClose={() => { setShowCreate(false); setEditingRule(null); }}
        title={editingRule ? 'Editar regra personalizada' : 'Criar regra personalizada'}
        description="Atualize campanhas por meio de regras automatizadas."
        size="lg"
        footer={
          <>
            <button onClick={() => { setShowCreate(false); setEditingRule(null); }} className="h-10 px-6 rounded-[5px] border border-[#d0d2d6]/70 text-sm font-semibold text-[#d0d2d6] hover:bg-white/5 cursor-pointer">Cancelar</button>
            <button onClick={() => void submitRule()} className={`${btnAzul} h-10 px-6`}>Salvar</button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Nome da regra"
            placeholder="Ex: Pausar campanhas com ROAS baixo"
            value={newRule.name}
            onChange={(e) => setNewRule((r) => ({ ...r, name: e.target.value }))}
            required
          />

          <div className="grid grid-cols-2 gap-4">
            <Select
              label="Aplicar a"
              value={newRule.scope}
              onChange={(e) => setNewRule((r) => ({ ...r, scope: e.target.value }))}
              options={scopeOptions}
            />
            <Input
              label="Filtrar por nome (opcional)"
              placeholder="Ex: Black Friday"
              value={newRule.filterName}
              onChange={(e) => setNewRule((r) => ({ ...r, filterName: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Select
              label="Ação"
              value={newRule.action}
              onChange={(e) => setNewRule((r) => ({ ...r, action: e.target.value }))}
              options={actionOptions}
            />
            {needsValue && (
              <Input
                label={newRule.action === 'set_budget' ? 'Novo orçamento (R$)' : 'Quanto (%)'}
                type="number"
                value={newRule.actionValue}
                onChange={(e) => setNewRule((r) => ({ ...r, actionValue: e.target.value }))}
              />
            )}
          </div>

          <p className="text-[12px] font-medium text-[#d0d2d6] pt-1">Condições</p>
          <div className="grid grid-cols-3 gap-4">
            <Select
              label="Métrica"
              value={newRule.metric}
              onChange={(e) => setNewRule((r) => ({ ...r, metric: e.target.value }))}
              options={metricOptions}
            />
            <Select
              label="Operador"
              value={newRule.operator}
              onChange={(e) => setNewRule((r) => ({ ...r, operator: e.target.value }))}
              options={operatorOptions}
            />
            <Input
              label="Valor"
              type="number"
              placeholder="Ex: 2"
              value={newRule.value}
              onChange={(e) => setNewRule((r) => ({ ...r, value: e.target.value }))}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Select
              label="Período de Cálculo"
              value={newRule.period}
              onChange={(e) => setNewRule((r) => ({ ...r, period: e.target.value }))}
              options={periodOptions}
            />
            <Select
              label="Frequência"
              value={newRule.frequency}
              onChange={(e) => setNewRule((r) => ({ ...r, frequency: e.target.value }))}
              options={frequencyOptions}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <Input
              label="Limite de Execuções por dia"
              type="number"
              placeholder="Ex: 3"
              value={newRule.maxExecutions}
              onChange={(e) => setNewRule((r) => ({ ...r, maxExecutions: e.target.value }))}
            />
            <Select
              label="Modo"
              value={newRule.mode}
              onChange={(e) => setNewRule((r) => ({ ...r, mode: e.target.value }))}
              options={modeOptions}
            />
          </div>

          <div className="p-3 bg-[#161D31]/60 border border-[#404656] rounded-md text-xs text-[#b4b7bd]">
            <span className="font-medium text-[#d0d2d6]">Prévia: </span>
            SE {rotuloDe(metricOptions, newRule.metric)} {newRule.operator} {newRule.value} (nos {rotuloDe(periodOptions, newRule.period).toLowerCase()}) → {actionLabels[newRule.action] ?? newRule.action}
          </div>
        </div>
      </Modal>
    </div>
  );
}
