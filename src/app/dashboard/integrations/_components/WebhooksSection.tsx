'use client';

import { CheckCircle, Copy, ExternalLink, Trash2, Webhook } from 'lucide-react';
import { WebhookItem, platformInfo, platformGuide } from './types';

interface WebhooksSectionProps {
  webhooks: WebhookItem[];
  copied: string | null;
  handleCopy: (text: string, id: string) => Promise<void>;
  handleDeleteWebhook: (id: string) => Promise<void>;
  setShowAdd: (show: boolean) => void;
}

export function WebhooksSection({
  webhooks,
  copied,
  handleCopy,
  handleDeleteWebhook,
  setShowAdd,
}: WebhooksSectionProps) {
  return (
    <div className="space-y-4">
      {/* Platform grid */}
      <div className="bg-[#283046] border border-white/8 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-zinc-200 mb-4">Plataformas de Venda</h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7 gap-3">
          {Object.entries(platformInfo).map(([key, info]) => {
            const connected = webhooks.some((w) => w.platform === key && w.status === 'active');
            return (
              <div
                key={key}
                onClick={() => !connected && setShowAdd(true)}
                className={`relative flex flex-col items-center gap-2 p-3 rounded-xl border transition-all cursor-pointer ${
                  connected ? 'border-[#E4E6EB]/30 bg-[#E4E6EB]/5' : 'border-white/8 hover:border-white/20 hover:bg-white/3'
                }`}
                role="button"
              >
                {connected && <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-[#005AE3] rounded-full" />}
                <div className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold text-white" style={{ background: info.color + '30', color: info.color }}>
                  {info.initials}
                </div>
                <span className="text-xs font-medium text-zinc-400 text-center">{info.name}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Configured webhooks */}
      <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/6 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-zinc-200">Webhooks Configurados</h2>
          <span className="text-xs text-zinc-500">{webhooks.length} integração{webhooks.length !== 1 ? 'ões' : ''}</span>
        </div>
        <div className="divide-y divide-white/6">
          {webhooks.map((wh) => {
            const info = platformInfo[wh.platform];
            return (
              <div key={wh.id} className="px-5 py-4 flex items-center gap-4">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold flex-shrink-0"
                  style={{ background: info.color + '20', color: info.color }}>
                  {info.initials}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-0.5">
                    <span className="text-sm font-semibold text-zinc-200">{info.name}</span>
                    <span className={`px-2 py-0.5 text-[10px] rounded-full font-medium ${wh.status === 'active' ? 'bg-[#E4E6EB]/15 text-[#E4E6EB]' : 'bg-white/8 text-zinc-500'}`}>
                      {wh.status === 'active' ? 'Ativo' : 'Inativo'}
                    </span>
                  </div>
                  <p className="text-xs text-zinc-500 font-mono break-all">{wh.webhook_url}</p>
                </div>
                <div className="hidden md:flex items-center gap-6 flex-shrink-0 text-center">
                  <div>
                    <p className="text-xs text-zinc-500">Vendas</p>
                    <p className="text-sm font-semibold text-zinc-200">{wh.sales_count}</p>
                  </div>
                  <div>
                    <p className="text-xs text-zinc-500">Último evento</p>
                    <p className="text-xs text-zinc-400">
                      {wh.last_received_at
                        ? new Date(wh.last_received_at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
                        : 'Nunca'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  <button
                    onClick={() => handleCopy(wh.webhook_url, wh.id)}
                    className="flex items-center gap-1.5 px-3 h-8 rounded-lg bg-white/5 border border-white/10 text-xs text-zinc-400 hover:text-zinc-200 hover:bg-white/8 transition-all cursor-pointer"
                  >
                    {copied === wh.id ? <><CheckCircle className="w-3.5 h-3.5 text-[#28C76F]" />Copiado</> : <><Copy className="w-3.5 h-3.5" />Copiar URL</>}
                  </button>
                  <button
                    onClick={() => void handleDeleteWebhook(wh.id)}
                    className="w-8 h-8 flex items-center justify-center rounded-lg text-zinc-600 hover:text-red-400 hover:bg-red-500/10 transition-all cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Guide */}
      <div className="bg-blue-500/8 border border-blue-500/20 rounded-xl p-5">
        <h3 className="text-sm font-semibold text-blue-300 mb-2 flex items-center gap-2">
          <Webhook className="w-4 h-4" /> Como configurar webhooks
        </h3>
        <ol className="space-y-1.5 text-xs text-zinc-400 list-decimal list-inside">
          <li>Clique em "Nova Integração" e selecione sua plataforma de venda.</li>
          <li>Copie a URL do webhook gerada pelo TrueTrack.</li>
          <li>Cole essa URL no painel da sua plataforma (ex: Hotmart → Configurações → Webhooks).</li>
          <li>Faça uma venda de teste e verifique se aparece aqui.</li>
        </ol>
        <a href="#" className="inline-flex items-center gap-1.5 mt-3 text-xs text-blue-400 hover:text-blue-300 transition-colors">
          Ver documentação completa <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
