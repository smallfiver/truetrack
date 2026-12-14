'use client';

import { Copy, FlaskConical } from 'lucide-react';
import { Button } from '@/components/ui/Button';

export function TestesSection() {
  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold text-zinc-200">Teste a Integração</h2>
          <p className="text-xs text-zinc-500 mt-0.5">
            Use o link real da sua campanha. Siga o funil até o checkout e gere um pagamento de teste.
          </p>
        </div>
        <div className="space-y-3">
          <div>
            <label className="text-xs font-medium text-zinc-400 mb-1.5 block">Fonte de tráfego</label>
            <select className="w-full h-9 bg-[#161D31]/60 border border-white/10 rounded-xl text-sm text-zinc-300 px-3 focus:outline-none focus:ring-2 focus:ring-[#E4E6EB]/40">
              <option value="">Selecione uma opção</option>
              <option>Google Ads</option>
              <option>Meta Ads</option>
              <option>TikTok Ads</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-zinc-400 mb-1.5 block">Plataforma de venda</label>
            <select className="w-full h-9 bg-[#161D31]/60 border border-white/10 rounded-xl text-sm text-zinc-300 px-3 focus:outline-none focus:ring-2 focus:ring-[#E4E6EB]/40">
              <option value="">Selecione uma opção</option>
              <option>Hotmart</option>
              <option>Kiwify</option>
              <option>PerfectPay</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-medium text-zinc-400 mb-1.5 block">Link da campanha</label>
            <input
              type="url"
              placeholder="https://seu-dominio.com/produto?utm_source=..."
              className="w-full h-9 bg-[#161D31]/60 border border-white/10 rounded-xl text-sm text-zinc-300 px-3 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#E4E6EB]/40"
            />
          </div>
          <div className="flex items-center gap-3">
            <Button className="flex-1">Iniciar Teste</Button>
            <Button variant="secondary" icon={<Copy className="w-3.5 h-3.5" />}>Copiar link</Button>
          </div>
        </div>
      </div>

      <div className="bg-[#283046] border border-white/8 rounded-xl p-5">
        <h2 className="text-sm font-semibold text-zinc-200 mb-4 flex items-center gap-2">
          <FlaskConical className="w-4 h-4 text-[#E4E6EB]" /> Últimos Testes
        </h2>
        <div className="flex flex-col items-center justify-center h-32 text-center">
          <FlaskConical className="w-8 h-8 text-zinc-700 mb-2" />
          <p className="text-sm text-zinc-600">Nenhum teste realizado ainda</p>
          <p className="text-xs text-zinc-700 mt-1">Os resultados aparecerão aqui</p>
        </div>
      </div>
    </div>
  );
}
