'use client';

import { useEffect, useState } from 'react';
import { CheckCircle, Code2, Copy, RefreshCw, Globe, AlertTriangle } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { adPlatformCards } from './types';

interface UtmsSectionProps {
  copied: string | null;
  handleCopy: (text: string, id: string) => Promise<void>;
  setUtmModal: (modal: any) => void;
}

export function UtmsSection({
  copied,
  handleCopy,
  setUtmModal,
}: UtmsSectionProps) {
  // O codigo certo e o padrao que esta salvo, nao um texto fixo aqui dentro.
  const [padrao, setPadrao] = useState<string | null>(null);
  useEffect(() => {
    fetchAuthJson<{ template?: string }>('/api/utm-padrao')
      .then((r) => setPadrao(r?.template || null))
      .catch(() => setPadrao(null));
  }, []);

  return (
    <div className="space-y-4">
      {padrao && (
        <div className="bg-[#283046] border border-[#E4E6EB]/20 rounded-xl p-5 space-y-2">
          <h2 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-[#28C76F]" /> O padrão que as suas campanhas usam
          </h2>
          <p className="text-xs text-zinc-400">
            Este é o código salvo em <b>Rastreamento → Padrão de UTM</b>. Use sempre ele.
            Os códigos genéricos abaixo servem só de referência para outras plataformas.
          </p>
          <div className="flex items-start gap-2 bg-[#161D31] border border-white/10 rounded-lg p-3">
            <code className="text-[11px] font-mono text-zinc-300 break-all flex-1">{padrao}</code>
            <button onClick={() => handleCopy(padrao, 'padrao-utm')}
              className="text-zinc-400 hover:text-white cursor-pointer shrink-0">
              {copied === 'padrao-utm' ? <CheckCircle className="w-4 h-4 text-[#28C76F]" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-[11px] text-amber-300/90 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            O código do Google logo abaixo usa <b>utm_source=google</b> fixo. As suas contas usam o
            <b> nome da campanha</b> — copiar o de baixo faz a campanha sumir do relatório por origem.
          </p>
        </div>
      )}
      {/* Códigos */}
      <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/6">
          <h2 className="text-sm font-semibold text-zinc-200">Códigos</h2>
        </div>
        <div className="divide-y divide-white/6">
          {adPlatformCards.map((card) => (
            <div key={card.id} className="px-5 py-4 flex items-center gap-4">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center text-sm font-bold flex-shrink-0"
                style={{ background: card.badgeColor + '22', color: card.badgeColor }}
              >
                {card.badgeLetter}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-zinc-200">{card.name}</p>
                <p className="text-xs text-zinc-500 mt-0.5">Copie o código para colocar nos anúncios</p>
              </div>
              <button
                onClick={() => setUtmModal(card)}
                className="flex items-center gap-1.5 px-4 h-8 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-all cursor-pointer flex-shrink-0"
              >
                <Code2 className="w-3.5 h-3.5" />
                Ver opções
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* Scripts */}
      <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-white/6">
          <h2 className="text-sm font-semibold text-zinc-200">Scripts</h2>
        </div>
        <div className="divide-y divide-white/6">
          {[
            {
              id: 'utm-script',
              icon: <Code2 className="w-4 h-4" />,
              title: 'Script de UTMs',
              desc: 'Use esse script nas suas PVs para capturar as UTMs',
              code: `<script src="https://cdn.seudominio.com/utms.js" data-key="YOUR_KEY" async></script>`,
            },
            {
              id: 'redirect-script',
              icon: <RefreshCw className="w-4 h-4" />,
              title: 'Script de Back Redirect',
              desc: 'Use esse script na sua PV para usar back redirect com UTMs',
              code: `<script src="https://cdn.seudominio.com/redirect.js" data-key="YOUR_KEY" async></script>`,
            },
          ].map((s) => (
            <div key={s.id} className="px-5 py-4 flex items-center gap-4">
              <div className="w-9 h-9 rounded-xl bg-white/5 flex items-center justify-center text-zinc-400 flex-shrink-0">
                {s.icon}
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-zinc-200">{s.title}</p>
                <p className="text-xs text-zinc-500 mt-0.5">{s.desc}</p>
              </div>
              <button
                onClick={() => handleCopy(s.code, s.id)}
                className="flex items-center gap-1.5 px-4 h-8 bg-blue-600 hover:bg-blue-500 text-white text-xs font-medium rounded-lg transition-all cursor-pointer flex-shrink-0"
              >
                {copied === s.id ? <><CheckCircle className="w-3.5 h-3.5" />Copiado!</> : <><Copy className="w-3.5 h-3.5" />Copiar</>}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
