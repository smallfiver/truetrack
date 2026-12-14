'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Sidebar } from '@/components/dashboard/Sidebar';
import { ProductProvider } from '@/contexts/ProductContext';
import { PeriodoProvider } from '@/contexts/PeriodoContext';
import { NotificationBell } from '@/components/dashboard/NotificationBell';
import { AvisoDeVenda } from '@/components/dashboard/AvisoDeVenda';
import { MobileNav } from '@/components/dashboard/MobileNav';
import { LogoFull } from '@/components/ui/Logo';
import { getUser } from '@/lib/auth';

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [checking, setChecking] = useState(true);

  useEffect(() => {
    let active = true;
    getUser().then((user) => {
      if (!active) return;
      if (user) setChecking(false);
      else router.replace('/auth/login');
    });
    return () => {
      active = false;
    };
  }, [router]);

  if (checking) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#161D31]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-[#E4E6EB]/30 border-t-[#E4E6EB] rounded-full animate-spin" />
          <p className="text-xs text-zinc-500">Verificando sessão…</p>
        </div>
      </div>
    );
  }

  return (
    <ProductProvider>
    <PeriodoProvider>
      <div className="flex min-h-screen md:h-screen bg-[#161D31]">
        {/* Sidebar: oculta em mobile (hidden md:flex via própria classe) */}
        <Sidebar />

        <main className="flex-1 min-h-screen md:overflow-y-auto min-w-0 flex flex-col pb-16 md:pb-0">
          {/* Header: logo TrueTrack no mobile (esquerda) + sino (direita) */}
          {/* Uma barra só no topo (padrão UTMify): no computador o sino já está na TopBar de cada tela; esta faixa fica só no celular. */}
          <AvisoDeVenda />
          <header className="md:hidden sticky top-0 z-30 flex items-center justify-between px-4 py-2.5 bg-[#161D31]/90 backdrop-blur-sm border-b border-zinc-800/50 flex-shrink-0">
            <LogoFull />
            <NotificationBell />
          </header>

          <div className="flex-1">
            {children}
          </div>
        </main>

        {/* Bottom nav: visível apenas em mobile (md:hidden via própria classe) */}
        <MobileNav />

      </div>
    </PeriodoProvider>
    </ProductProvider>
  );
}
