'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

// O Dashboard E o geral: Central da Operacao + todos os produtos + conexoes, com o menu do geral.
export default function DashboardPage() {
  const router = useRouter();
  useEffect(() => { router.replace('/dashboard/geral'); }, [router]);
  return null;
}
