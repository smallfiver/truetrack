'use client';

import { useState, type ReactNode } from 'react';
import { BookOpen, Code2, FileText, MoreVertical, Radio, Share2, Smartphone, X } from 'lucide-react';

// Abas e painel de Integrações no desenho da UTMify (medido na tela deles em 07/11/2026):
// abas com ícone espalhadas na largura toda, ativa em azul com traço de 2px; painel #283046 com
// título 18px, linha divisória e corpo; item da lista em caixa com borda.

const ICONE: Record<string, ReactNode> = {
  anuncios: <Share2 className="w-[18px] h-[18px]" />,
  webhooks: <Radio className="w-[18px] h-[18px]" />,
  utms: <FileText className="w-[18px] h-[18px]" />,
  pixel: <Code2 className="w-[18px] h-[18px]" />,
  whatsapp: <Smartphone className="w-[18px] h-[18px]" />,
  testes: <BookOpen className="w-[18px] h-[18px]" />,
};

export function AbasIntegracoes<T extends string>({ abas, ativa, onTrocar }: {
  abas: readonly { id: T; rotulo: string }[]; ativa: T; onTrocar: (id: T) => void;
}) {
  return (
    <div role="tablist" className="flex overflow-x-auto">
      {abas.map((a) => {
        const on = a.id === ativa;
        return (
          <button key={a.id} role="tab" aria-selected={on} onClick={() => onTrocar(a.id)}
            className={`flex-1 min-w-[120px] flex items-center justify-center gap-2 px-4 py-3.5 text-[15px] font-medium border-b-2 cursor-pointer transition-colors ${on ? 'border-[#005AE3] text-[#005AE3]' : 'border-transparent text-[#b4b7bd] hover:text-[#d0d2d6]'}`}>
            {ICONE[a.id]}{a.rotulo}
          </button>
        );
      })}
    </div>
  );
}

export function Painel({ titulo, icone, acoes, children, className = '' }: {
  titulo: ReactNode; icone?: ReactNode; acoes?: ReactNode; children: ReactNode; className?: string;
}) {
  return (
    <section className={`bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] ${className}`}>
      <div className="flex items-center gap-2 px-5 py-4 border-b border-[#3b4253]">
        <h2 className="text-lg font-medium text-[#d0d2d6] flex-1 flex items-center gap-2">{titulo}{icone && <span className="text-[#676d7d]">{icone}</span>}</h2>
        {acoes}
      </div>
      <div className="p-5 space-y-4">{children}</div>
    </section>
  );
}

/** Item da lista dentro do painel (webhook, credencial, pixel). */
export const itemLista = 'border border-[#676d7d]/60 rounded-[5px] px-4 py-3.5';
/** Botão principal azul da UTMify. */
export const btnAzul = 'inline-flex items-center justify-center gap-1.5 px-5 py-[11px] rounded-[5px] border border-[#005AE3] bg-[#005AE3] text-white text-sm font-medium leading-none cursor-pointer transition-shadow duration-150 hover:shadow-[0_8px_25px_-8px_#005AE3] disabled:opacity-65 disabled:cursor-not-allowed disabled:shadow-none';

/** Copia com reserva: navigator.clipboard falha em alguns perfis (Multilogin, permissão negada); cai no execCommand. */
export async function copiarTexto(t: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(t); return true; } catch { /* tenta o jeito antigo */ }
  try {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.position = 'fixed'; ta.style.opacity = '0';
    document.body.appendChild(ta); ta.select(); const ok = document.execCommand('copy'); document.body.removeChild(ta); return ok;
  } catch { return false; }
}

/** Gaveta à direita (offcanvas da UTMify: Adicionar Webhook, Criar Credencial, Adicionar Pixel). */
export function Gaveta({ titulo, onFechar, children }: { titulo: string; onFechar: () => void; children: ReactNode }) {
  return (
    <>
      <div className="fixed inset-0 bg-black/50 z-40" onClick={onFechar} />
      <aside role="dialog" aria-modal="true" aria-label={titulo} className="fixed right-0 top-0 h-full w-full max-w-[500px] z-50 bg-[#283046] shadow-2xl flex flex-col">
        <div className="flex items-center px-5 py-4">
          <h3 className="text-lg font-medium text-[#d0d2d6] flex-1">{titulo}</h3>
          <button onClick={onFechar} aria-label="Fechar" className="text-[#b4b7bd] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-4 text-sm text-[#b4b7bd]">{children}</div>
      </aside>
    </>
  );
}

/** Menu ⋮ do canto do cartão. Item com perigo = texto vermelho. */
export function MenuPontos({ itens }: { itens: { rotulo: string; onClick: () => void; perigo?: boolean }[] }) {
  const [aberto, setAberto] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setAberto(!aberto)} aria-label="Opções" aria-expanded={aberto} className="text-[#b4b7bd] hover:text-white cursor-pointer p-1"><MoreVertical className="w-[18px] h-[18px]" /></button>
      {aberto && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setAberto(false)} />
          <div className="absolute right-0 top-7 z-20 bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] border border-[#3b4253] text-sm min-w-[170px] py-1">
            {itens.map((i) => (
              <button key={i.rotulo} onClick={() => { setAberto(false); i.onClick(); }} className={`block w-full text-left px-4 py-2 hover:bg-white/5 cursor-pointer ${i.perigo ? 'text-[#EA5455]' : 'text-[#b4b7bd] hover:text-[#005AE3]'}`}>{i.rotulo}</button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Campo de texto no padrão da UTMify (rótulo 13px em cima). */
export const campoUtmify = 'w-full h-[38px] px-3 rounded-[5px] bg-[#283046] border border-[#404656] text-[#d0d2d6] text-sm placeholder:text-[#676d7d] outline-none focus:border-[#005AE3]';
