'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getUser } from '@/lib/auth';

/** Subidor: tela cheia, sem o menu do painel. Mesmo login do TrueTrack. */
export default function SubirLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let ativo = true;
    getUser().then((u) => { if (!ativo) return; if (u) setOk(true); else router.replace('/auth/login'); });
    return () => { ativo = false; };
  }, [router]);
  if (!ok) return <div className="flex h-screen items-center justify-center bg-[#0d0d0d] text-sm text-zinc-500">Verificando sessão…</div>;
  return <div className="min-h-screen bg-[#0d0d0d] text-zinc-100">{children}</div>;
}
