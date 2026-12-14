'use client';

import { useState, useEffect } from 'react';
import { Cookie, X, ChevronDown, ChevronUp } from 'lucide-react';

const CONSENT_KEY = 'upfiy_cookie_consent';

type ConsentLevel = 'all' | 'essential' | null;

export function CookieConsent() {
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const saved = localStorage.getItem(CONSENT_KEY);
    if (!saved) {
      setTimeout(() => setVisible(true), 1500);
    } else {
      applyConsent(saved as ConsentLevel);
    }
  }, []);

  function applyConsent(level: ConsentLevel) {
    if (typeof window === 'undefined' || !window.gtag) return;
    if (level === 'all') {
      window.gtag?.('consent', 'update', {
        ad_storage: 'granted',
        ad_user_data: 'granted',
        ad_personalization: 'granted',
        analytics_storage: 'granted',
      });
    }
  }

  const accept = (level: ConsentLevel) => {
    localStorage.setItem(CONSENT_KEY, level as string);
    applyConsent(level);
    setVisible(false);
  };

  if (!visible) return null;

  return (
    <div
      className="fixed bottom-4 left-1/2 -translate-x-1/2 w-full max-w-xl z-50 px-4"
      role="dialog"
      aria-label="Preferências de cookies"
      aria-live="polite"
    >
      <div className="bg-[#283046] border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-start gap-3 p-4 pb-0">
          <div className="w-9 h-9 rounded-xl bg-[#E4E6EB]/15 flex items-center justify-center flex-shrink-0">
            <Cookie className="w-4.5 h-4.5 text-[#E4E6EB]" />
          </div>
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold text-zinc-200">Este site usa cookies</p>
            <p className="text-xs text-zinc-400 mt-0.5 leading-relaxed">
              Usamos cookies para rastrear conversões e melhorar a performance das suas campanhas Google Ads.
              O Consent Mode v2 garante que você esteja em conformidade com LGPD e GDPR.
            </p>
          </div>
          <button
            onClick={() => setVisible(false)}
            className="text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer flex-shrink-0"
            aria-label="Fechar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Details toggle */}
        <button
          onClick={() => setExpanded((v) => !v)}
          className="flex items-center gap-1.5 px-4 py-2 text-xs text-zinc-500 hover:text-zinc-300 transition-colors cursor-pointer"
        >
          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {expanded ? 'Ocultar detalhes' : 'Ver detalhes'}
        </button>

        {expanded && (
          <div className="px-4 pb-3 space-y-2">
            {[
              { label: 'Essenciais', desc: 'Autenticação, segurança e funcionamento básico. Sempre ativos.', always: true },
              { label: 'Analytics (GA4)', desc: 'Medir visualizações de página e comportamento de usuário.', always: false },
              { label: 'Publicidade (Google Ads)', desc: 'Rastrear conversões e otimizar campanhas de anúncios.', always: false },
            ].map((cat) => (
              <div key={cat.label} className="flex items-start justify-between gap-3 py-2 border-t border-white/6">
                <div>
                  <p className="text-xs font-medium text-zinc-300">{cat.label}</p>
                  <p className="text-[10px] text-zinc-500">{cat.desc}</p>
                </div>
                {cat.always ? (
                  <span className="text-[10px] text-zinc-500 bg-white/5 px-2 py-0.5 rounded-full mt-0.5 flex-shrink-0">Sempre ativo</span>
                ) : (
                  <span className="text-[10px] text-[#E4E6EB] bg-[#E4E6EB]/10 px-2 py-0.5 rounded-full mt-0.5 flex-shrink-0">Opcional</span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Actions */}
        <div className="flex items-center gap-2 p-4 pt-2">
          <button
            onClick={() => accept('essential')}
            className="flex-1 h-9 px-4 rounded-xl border border-white/10 bg-white/5 text-xs font-medium text-zinc-300 hover:bg-white/8 hover:text-zinc-200 transition-all cursor-pointer"
          >
            Somente essenciais
          </button>
          <button
            onClick={() => accept('all')}
            className="flex-1 h-9 px-4 rounded-xl bg-[#005AE3] text-white text-xs font-bold hover:bg-[#004BC0] transition-all cursor-pointer"
          >
            Aceitar todos
          </button>
        </div>
      </div>
    </div>
  );
}

// Augment window type for gtag
declare global {
  interface Window {
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
  }
}
