'use client';

import { Zap } from 'lucide-react';

// Conectar o Meta Ads colando um token (System User Token ou token de longa duração).
export function ModalTokenMeta({ aberto, onFechar, token, setToken, carregando, erro, onConectar }: {
  aberto: boolean; onFechar: () => void; token: string; setToken: (t: string) => void; carregando: boolean; erro: string | null; onConectar: () => Promise<void>;
}) {
  if (!aberto) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onFechar} role="dialog" aria-modal="true" aria-label="Conectar via Token">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="relative bg-[#283046] border border-white/12 rounded-2xl p-6 w-full max-w-lg shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-3 mb-4">
          <div className="w-9 h-9 rounded-xl bg-[#1877F2]/15 flex items-center justify-center">
            <Zap className="w-5 h-5 text-[#1877F2]" />
          </div>
          <div>
            <p className="text-sm font-semibold text-zinc-100">Conectar via Token</p>
            <p className="text-xs text-zinc-500">System User Token ou token de longa duração</p>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="ml-auto text-zinc-500 hover:text-zinc-300 cursor-pointer">✕</button>
        </div>

        <div className="bg-[#161D31]/40 border border-white/8 rounded-xl p-3 mb-4 text-xs text-zinc-400 space-y-1">
          <p className="font-medium text-zinc-300">Como gerar o token:</p>
          <p>1. Business Manager → Configurações → Usuários do Sistema</p>
          <p>2. Crie um usuário de sistema com acesso às contas de anúncio</p>
          <p>3. Gere o token com permissões <code className="text-[#1877F2]">ads_read</code> e <code className="text-[#1877F2]">ads_management</code></p>
        </div>

        <textarea
          aria-label="Token do Meta"
          className="w-full bg-[#161D31]/60 border border-white/10 rounded-xl p-3 font-mono text-xs text-zinc-300 resize-none h-24 focus:outline-none focus:border-[#1877F2]/50 placeholder:text-zinc-600"
          placeholder="Cole o token aqui..."
          value={token}
          onChange={(e) => setToken(e.target.value)}
          spellCheck={false}
        />

        {erro && <p className="text-xs text-red-400 mt-2">{erro}</p>}

        <div className="flex gap-2 mt-4">
          <button
            type="button"
            onClick={() => void onConectar()}
            disabled={carregando || !token.trim()}
            className="flex-1 flex items-center justify-center gap-2 h-9 rounded-xl bg-[#1877F2] text-white text-sm font-medium hover:bg-[#1877F2]/90 transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {carregando ? 'Conectando...' : 'Conectar'}
          </button>
          <button type="button" onClick={onFechar} className="px-4 h-9 rounded-xl border border-white/10 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Cancelar</button>
        </div>
      </div>
    </div>
  );
}
