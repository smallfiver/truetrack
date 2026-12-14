'use client';

import { useState, useEffect } from 'react';
import { Plus, Upload, Download, CheckCircle2, Trash2, Search } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Input } from '@/components/ui/Input';
import { formatCurrency } from '@/lib/utils';

interface OfflineConversion {
  id: string;
  transaction_id: string;
  amount: number;
  utm_source: string;
  utm_campaign?: string;
  customer_name?: string;
  notes?: string;
  conversion_date: string;
}

const CSV_TEMPLATE = `data,valor,utm_source,utm_campanha,email_cliente,nome_cliente,notas
2026-03-26,497.00,whatsapp,vendas-diretas,joao@email.com,João Silva,Venda via WhatsApp
2026-03-25,997.00,email,follow-up-q1,maria@email.com,Maria Santos,Follow-up por email`;

export default function OfflineConversionsPage() {
  return <OfflineConteudo />;
}

// `produtoFixo`: embutido no dash do produto — só as conversões das vendas dele, sem TopBar.
export function OfflineConteudo({ produtoFixo }: { produtoFixo?: string }) {
  const [conversions, setConversions] = useState<OfflineConversion[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState('');
  const [saving, setSaving] = useState(false);
  const [csvDownloaded, setCsvDownloaded] = useState(false);

  // Form state
  const [form, setForm] = useState({
    amount: '',
    utm_source: 'whatsapp',
    utm_campaign: '',
    customer_name: '',
    customer_email: '',
    notes: '',
    conversion_date: new Date().toISOString().split('T')[0],
    gclid: '',
  });

  useEffect(() => {
    setLoading(true);
    fetch(`/api/offline-conversions${produtoFixo ? `?product_id=${encodeURIComponent(produtoFixo)}` : ''}`)
      .then((r) => r.json())
      .then((data) => setConversions(data.conversions ?? []))
      .finally(() => setLoading(false));
  }, [produtoFixo]);

  const filtered = conversions.filter((c) =>
    search === '' ||
    c.customer_name?.toLowerCase().includes(search.toLowerCase()) ||
    c.utm_source?.toLowerCase().includes(search.toLowerCase()) ||
    c.utm_campaign?.toLowerCase().includes(search.toLowerCase())
  );

  const totalAmount = filtered.reduce((s, c) => s + c.amount, 0);

  const handleSave = async () => {
    const amount = parseFloat(form.amount.replace(',', '.'));
    if (isNaN(amount) || amount <= 0) return;
    setSaving(true);
    try {
      const res = await fetch('/api/offline-conversions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount,
          utm_source: form.utm_source || 'offline',
          utm_campaign: form.utm_campaign || null,
          customer_name: form.customer_name || null,
          customer_email: form.customer_email || null,
          notes: form.notes || null,
          gclid: form.gclid || null,
          conversion_date: form.conversion_date,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setConversions((prev) => [
          {
            id: data.transaction_id,
            transaction_id: data.transaction_id,
            amount,
            utm_source: form.utm_source || 'offline',
            utm_campaign: form.utm_campaign || undefined,
            customer_name: form.customer_name || undefined,
            notes: form.notes || undefined,
            conversion_date: form.conversion_date,
          },
          ...prev,
        ]);
        setShowAdd(false);
        setForm({ amount: '', utm_source: 'whatsapp', utm_campaign: '', customer_name: '', customer_email: '', notes: '', conversion_date: new Date().toISOString().split('T')[0], gclid: '' });
      }
    } finally {
      setSaving(false);
    }
  };

  const downloadTemplate = () => {
    const blob = new Blob([CSV_TEMPLATE], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'upfiy_conversoes_offline_template.csv';
    a.click();
    setCsvDownloaded(true);
    setTimeout(() => setCsvDownloaded(false), 2000);
  };

  const SOURCE_OPTIONS = [
    { value: 'whatsapp', label: 'WhatsApp' },
    { value: 'telefone', label: 'Telefone' },
    { value: 'email', label: 'E-mail' },
    { value: 'presencial', label: 'Presencial' },
    { value: 'indicacao', label: 'Indicação' },
    { value: 'outro', label: 'Outro' },
  ];

  const acoes = (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={downloadTemplate}
              icon={csvDownloaded ? <CheckCircle2 className="w-4 h-4 text-green-400" /> : <Download className="w-4 h-4" />}
            >
              Template CSV
            </Button>
            <Button
              size="sm"
              onClick={() => setShowAdd(true)}
              icon={<Plus className="w-4 h-4" />}
            >
              Registrar Venda
            </Button>
          </div>
  );
  return (
    <div className="flex flex-col min-h-full">
      {!produtoFixo && <TopBar title="Conversões Offline" subtitle="Registre vendas fora do ambiente digital" showDateFilter={false} actions={acoes} />}
      {produtoFixo && <div className="flex justify-end">{acoes}</div>}

      <div className={`flex-1 space-y-5 ${produtoFixo ? '' : 'p-6'}`}>
        {/* Info banner */}
        <div className="p-4 bg-blue-500/8 border border-blue-500/20 rounded-xl">
          <p className="text-sm font-semibold text-blue-300 mb-1">Por que registrar conversões offline?</p>
          <p className="text-xs text-zinc-400 leading-relaxed">
            Vendas por WhatsApp, telefone ou email não são rastreadas automaticamente.
            Ao registrá-las aqui, o TrueTrack calcula o ROAS real das suas campanhas incluindo todas as conversões.
            Se você tiver o <span className="text-[#E4E6EB] font-medium">gclid</span> da sessão do cliente, a conversão é atribuída diretamente à campanha no Google Ads.
          </p>
        </div>

        {/* Summary */}
        <div className="grid grid-cols-3 gap-4">
          {[
            { label: 'Total registrado', value: formatCurrency(totalAmount), color: 'text-[#28C76F]' },
            { label: 'Conversões', value: String(filtered.length), color: 'text-zinc-200' },
            { label: 'Ticket médio', value: filtered.length > 0 ? formatCurrency(totalAmount / filtered.length) : '—', color: 'text-zinc-200' },
          ].map((s) => (
            <div key={s.label} className="bg-[#283046] border border-white/8 rounded-xl px-4 py-3">
              <p className="text-xs text-zinc-500 mb-1">{s.label}</p>
              <p className={`text-xl font-bold tabular-nums ${s.color}`}>{s.value}</p>
            </div>
          ))}
        </div>

        {/* Table */}
        <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/6 flex items-center gap-3">
            <div className="relative flex-1 max-w-xs">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
              <input
                type="search"
                placeholder="Buscar por cliente ou origem..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-9 pr-4 h-9 bg-[#161D31]/60 border border-white/10 rounded-xl text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#E4E6EB]/40"
              />
            </div>
            <label className="flex items-center gap-2 h-9 px-4 bg-[#161D31]/60 border border-white/10 rounded-xl text-sm text-zinc-400 hover:text-zinc-200 hover:border-white/20 transition-colors cursor-pointer">
              <Upload className="w-4 h-4" />
              Importar CSV
              <input type="file" accept=".csv" className="hidden" onChange={() => {}} />
            </label>
          </div>

          {loading ? (
            <div className="p-5 space-y-3">
              {Array.from({ length: 3 }).map((_, i) => (
                <div key={i} className="h-12 bg-white/5 rounded-lg animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm" aria-label="Conversões offline">
                <thead>
                  <tr className="border-b border-white/6">
                    {['Data', 'Cliente', 'Origem', 'Campanha', 'Notas', 'Valor', ''].map((h) => (
                      <th key={h} className={`py-3 px-4 text-xs font-medium text-zinc-500 ${h === 'Valor' ? 'text-right' : h === '' ? 'w-10 text-right pr-5' : 'text-left'}`}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="py-10 text-center text-sm text-zinc-500">
                        Nenhuma conversão offline registrada.
                      </td>
                    </tr>
                  ) : (
                    filtered.map((c) => (
                      <tr key={c.id} className="border-b border-white/4 hover:bg-white/3 transition-colors">
                        <td className="py-3 px-4 text-xs text-zinc-400 tabular-nums">
                          {new Date(c.conversion_date).toLocaleDateString('pt-BR')}
                        </td>
                        <td className="py-3 px-4 text-sm text-zinc-300">{c.customer_name ?? '—'}</td>
                        <td className="py-3 px-4">
                          <span className="text-xs bg-white/8 px-2 py-0.5 rounded-full text-zinc-400">{c.utm_source}</span>
                        </td>
                        <td className="py-3 px-4 text-xs text-zinc-500 truncate max-w-[140px]">{c.utm_campaign ?? '—'}</td>
                        <td className="py-3 px-4 text-xs text-zinc-500 truncate max-w-[180px]">{c.notes ?? '—'}</td>
                        <td className="py-3 px-4 text-right text-sm font-semibold text-[#28C76F] tabular-nums">{formatCurrency(c.amount)}</td>
                        <td className="py-3 pr-5 pl-2 text-right">
                          <button className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-600 hover:text-red-400 hover:bg-red-500/10 transition-all cursor-pointer ml-auto">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Add modal */}
      <Modal
        open={showAdd}
        onClose={() => setShowAdd(false)}
        title="Registrar Conversão Offline"
        description="Adicione uma venda realizada fora do ambiente digital."
        footer={
          <>
            <Button variant="ghost" onClick={() => setShowAdd(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={handleSave} loading={saving} disabled={!form.amount}>Registrar</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Input
            label="Valor da venda (R$)"
            type="number"
            value={form.amount}
            onChange={(e) => setForm((p) => ({ ...p, amount: e.target.value }))}
            placeholder="Ex: 497.00"
          />
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-zinc-400">Origem</label>
            <select
              value={form.utm_source}
              onChange={(e) => setForm((p) => ({ ...p, utm_source: e.target.value }))}
              className="w-full h-10 px-3 bg-[#161D31]/60 border border-white/10 rounded-xl text-sm text-zinc-300 focus:outline-none focus:ring-2 focus:ring-[#E4E6EB]/40 appearance-none cursor-pointer"
            >
              {SOURCE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value} className="bg-[#283046]">{o.label}</option>
              ))}
            </select>
          </div>
          <Input
            label="Campanha UTM (opcional)"
            value={form.utm_campaign}
            onChange={(e) => setForm((p) => ({ ...p, utm_campaign: e.target.value }))}
            placeholder="Ex: lancamento-q1"
          />
          <Input
            label="Nome do cliente (opcional)"
            value={form.customer_name}
            onChange={(e) => setForm((p) => ({ ...p, customer_name: e.target.value }))}
            placeholder="Ex: João Silva"
          />
          <Input
            label="Email do cliente (opcional)"
            type="email"
            value={form.customer_email}
            onChange={(e) => setForm((p) => ({ ...p, customer_email: e.target.value }))}
            placeholder="joao@email.com"
            helper="Usado para Enhanced Conversions no Google Ads"
          />
          <Input
            label="GCLID (opcional)"
            value={form.gclid}
            onChange={(e) => setForm((p) => ({ ...p, gclid: e.target.value }))}
            placeholder="AJLAbcXYZ..."
            helper="Se disponível, atribui a conversão diretamente ao clique no Google Ads"
          />
          <Input
            label="Data da venda"
            type="date"
            value={form.conversion_date}
            onChange={(e) => setForm((p) => ({ ...p, conversion_date: e.target.value }))}
          />
          <Input
            label="Observações (opcional)"
            value={form.notes}
            onChange={(e) => setForm((p) => ({ ...p, notes: e.target.value }))}
            placeholder="Ex: Cliente fechou após 3 follow-ups"
          />
        </div>
      </Modal>
    </div>
  );
}
