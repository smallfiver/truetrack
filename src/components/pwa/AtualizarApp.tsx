'use client';

import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';

// Aviso de nova versão do app. O service worker (sw.js) já assume o controle sozinho
// em segundo plano assim que um deploy novo publica (skipWaiting automático) — só a
// aba já aberta continua rodando o JS antigo em memória até recarregar. Este banner
// avisa e deixa a pessoa escolher a hora, em vez de forçar reload no meio do uso.
export function AtualizarApp() {
  const [disponivel, setDisponivel] = useState(false);

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;

    const avisar = () => setDisponivel(true);
    // Primeira visita: o SW novo assume (clients.claim) e dispara controllerchange sem
    // haver versão anterior nesta aba. Só avisa se a aba já era controlada por um SW antigo.
    let tinhaControlador = !!navigator.serviceWorker.controller;
    const aoTrocarControlador = () => {
      if (tinhaControlador) avisar();
      tinhaControlador = true;
    };
    navigator.serviceWorker.addEventListener('controllerchange', aoTrocarControlador);

    let intervalo: ReturnType<typeof setInterval> | undefined;
    navigator.serviceWorker.getRegistration().then((reg) => {
      if (!reg) return;
      if (reg.waiting && navigator.serviceWorker.controller) avisar();
      reg.addEventListener('updatefound', () => {
        reg.installing?.addEventListener('statechange', function () {
          if (this.state === 'installed' && navigator.serviceWorker.controller) avisar();
        });
      });
      const checar = () => reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) checar(); });
      intervalo = setInterval(checar, 15 * 60 * 1000); // checagem de fundo a cada 15 min
    });

    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', aoTrocarControlador);
      if (intervalo) clearInterval(intervalo);
    };
  }, []);

  if (!disponivel) return null;

  return (
    <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[999] flex items-center gap-3 rounded-xl border border-[#E4E6EB]/30 bg-[#161D31] px-4 py-3 shadow-lg">
      <span className="text-xs text-zinc-200">Nova versão do TrueTrack disponível</span>
      <button
        onClick={() => window.location.reload()}
        className="flex items-center gap-1.5 rounded-lg bg-[#005AE3] px-3 py-1.5 text-xs font-semibold text-white cursor-pointer"
      >
        <RefreshCw className="w-3.5 h-3.5" /> Atualizar
      </button>
    </div>
  );
}
