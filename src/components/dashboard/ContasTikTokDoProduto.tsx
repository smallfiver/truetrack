'use client';

import { useState } from 'react';

/** Endereço de autorização do TikTok (com `produto`, a conta nova já entra ligada a ele). */
export async function pedirLinkTikTok(produto?: string): Promise<{ url?: string; error?: string }> {
  const r = await fetch(`/api/auth/tiktok?mode=link${produto ? `&produto=${encodeURIComponent(produto)}` : ''}`, { credentials: 'same-origin' });
  const d = await r.json().catch(() => ({}));
  return d.url ? { url: d.url } : { error: d.error || 'Não consegui gerar a conexão com o TikTok.' };
}

// Conectar conta TikTok já ligada ao produto. "link" copia o endereço para abrir no perfil do AdsPower.
export function BotoesConectarTikTok({ produto }: { produto?: string }) {
  const [msg, setMsg] = useState<string | null>(null);
  const abrir = async (modo: 'ir' | 'link') => {
    setMsg(null);
    const d = await pedirLinkTikTok(produto);
    if (!d.url) { setMsg(d.error!); return; }
    if (modo === 'ir') { window.location.href = d.url; return; }
    try { await navigator.clipboard.writeText(d.url); setMsg('Link copiado. Cole no navegador do perfil do AdsPower (vale 30 min).'); }
    catch { setMsg(d.url); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={() => void abrir('link')} className="px-2.5 py-1 rounded-md border border-white/15 text-[11px] text-zinc-300 hover:text-white cursor-pointer">Copiar link (AdsPower)</button>
      <button type="button" onClick={() => void abrir('ir')} className="px-2.5 py-1 rounded-md bg-[#E4E6EB] text-black text-[11px] font-semibold cursor-pointer">Conectar TikTok</button>
      {msg && <p className="w-full text-[11px] text-zinc-400 break-all">{msg}</p>}
    </div>
  );
}
