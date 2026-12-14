'use client';

import { useState } from 'react';
import { TopBar } from '@/components/dashboard/TopBar';
import { card } from '@/lib/ui';
import { fetchAuthJson } from '@/lib/auth';

// Conector do Claude: cada pessoa gera o PRÓPRIO endereço (painel.../api/mcp/<chave>) e cola no Claude dela.
// O Claude passa a usar o painel inteiro com o login de quem gerou (rota /api/subir/chave-mcp; chave só como hash no banco).
const PODE = [
  'Ver contas disponíveis, livres, suspensas e o que cada uma gastou e vendeu.',
  'Subir campanha nos modelos do time (cópia igual, 1-1-N, Megazord, teste, validação), com prévia antes de criar.',
  'Ver métricas: lucro, ROAS, criativos que estão vendendo, países e páginas que vendem.',
  'Ler qualquer tela do painel (GA4, Tag Manager, tags, UTMs, funis) e fazer qualquer ação dele.',
];

export default function ClaudePage() {
  const [url, setUrl] = useState('');
  const [estado, setEstado] = useState<'' | 'gerando' | 'erro' | 'copiado'>('');
  const gerar = async () => {
    setEstado('gerando');
    try {
      const r = await fetchAuthJson<{ url: string }>('/api/subir/chave-mcp', { method: 'POST' });
      setUrl(r.url); setEstado('');
    } catch { setEstado('erro'); }
  };
  return (
    <div className="flex flex-col min-h-full">
      <TopBar title="Conectar ao Claude" subtitle="Use o TrueTrack inteiro pelo seu Claude" showDateFilter={false} />
      <div className="flex-1 p-4 md:p-6 space-y-5 max-w-3xl">
        <div className={card}>
          <h3 className="text-sm font-semibold text-zinc-100 mb-3">1. Gere o seu endereço</h3>
          {url ? (
            <div className="space-y-2">
              <input readOnly value={url} aria-label="Endereço do conector" onFocus={(e) => e.target.select()}
                className="w-full rounded-md bg-black/30 px-3 py-2 text-xs text-zinc-200" />
              <button onClick={() => navigator.clipboard.writeText(url).then(() => setEstado('copiado'))}
                className="rounded-md bg-[#7367F0] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 cursor-pointer">
                {estado === 'copiado' ? 'Copiado' : 'Copiar endereço'}
              </button>
              <p className="text-xs text-amber-300/90">É pessoal, funciona como senha: não mande para ninguém. Gerar de novo desliga o anterior.</p>
            </div>
          ) : (
            <button onClick={gerar} disabled={estado === 'gerando'}
              className="rounded-md bg-[#7367F0] px-4 py-2 text-xs font-semibold text-white hover:opacity-90 cursor-pointer disabled:opacity-50">
              {estado === 'gerando' ? 'Gerando…' : 'Gerar meu endereço'}
            </button>
          )}
          {estado === 'erro' && <p className="mt-2 text-xs text-rose-400">Não deu para gerar. Tente de novo.</p>}
        </div>
        <div className={card}>
          <h3 className="text-sm font-semibold text-zinc-100 mb-2">2. Cole no Claude</h3>
          <p className="text-xs text-zinc-400">No claude.ai: Configurações → Conectores → Adicionar conector personalizado. Nome: TrueTrack. Cole o endereço e salve.</p>
        </div>
        <div className={card}>
          <h3 className="text-sm font-semibold text-zinc-100 mb-2">O que o seu Claude passa a fazer</h3>
          <ul className="space-y-1.5 text-xs text-zinc-300 list-disc pl-4">
            {PODE.map((p) => <li key={p}>{p}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}
