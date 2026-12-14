'use client';

import { Mail, MessageCircle, Plus, Zap, AlertTriangle } from 'lucide-react';
import type { Step } from './FunnelStepEditor';

/**
 * O funil desenhado como fluxo: gatilho -> passo -> passo -> ...
 *
 * A lista de editores mostra o conteúdo de cada mensagem, mas não deixa ver o
 * ritmo da conversa. Aqui em cima você bate o olho e entende a sequência:
 * o que dispara, quanto tempo depois cada mensagem sai, por qual canal, e
 * quais estão travadas. Clicar num passo leva até o editor dele. As linhas
 * entre os cartões usam SVG (não texto "→") pra parecer um fluxograma de
 * verdade, tipo n8n/Zapier — e ficam âmbar quando o próximo passo está
 * travado, pra já chamar atenção pro problema antes mesmo de clicar.
 */

type Props = {
  kindLabel: string;
  steps: Step[];
  waConnected: boolean;
  temRemetente: boolean;
  onSelect: (id: number) => void;
  onAdd: () => void;
};

const tempo = (m: number) =>
  m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} d`;

/** Por que este passo não sairia hoje. */
function travado(s: Step, waConnected: boolean, temRemetente: boolean): string | null {
  if (!s.enabled) return 'desligado';
  if (s.channel === 'whatsapp') {
    if (!waConnected) return 'WhatsApp oficial não conectado';
    const st = s.wa_status_pt || s.wa_status_es;
    if (st !== 'APPROVED') return 'modelo ainda não aprovado pela Meta';
  }
  if (s.channel === 'email' && !temRemetente) return 'sem remetente de e-mail';
  return null;
}

/** Linha de conexão entre dois cartões — pontinho + seta em SVG, cor conforme o estado do próximo passo. */
function Conector({ tom }: { tom: 'ok' | 'alerta' | 'apagado' }) {
  const cor = tom === 'alerta' ? '#f59e0b' : tom === 'apagado' ? '#475569' : '#E4E6EB';
  return (
    <svg width="36" height="24" viewBox="0 0 36 24" className="shrink-0" aria-hidden="true">
      <line x1="1" y1="12" x2="27" y2="12" stroke={cor} strokeWidth="1.5" strokeOpacity="0.5" />
      <circle cx="18" cy="12" r="2.5" fill={cor} fillOpacity="0.8" />
      <path d="M26 7 L32 12 L26 17" fill="none" stroke={cor} strokeOpacity="0.7" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function FunnelFlow({ kindLabel, steps, waConnected, temRemetente, onSelect, onAdd }: Props) {
  const ordenados = [...steps].sort((a, b) => a.delay_min - b.delay_min);

  return (
    <div className="bg-[#161D31]/60 border border-white/8 rounded-xl p-5 overflow-x-auto">
      <div className="flex items-center min-w-max">
        {/* gatilho */}
        <div className="flex items-center gap-2.5 rounded-2xl border border-[#E4E6EB]/30 bg-[#E4E6EB]/[0.06] px-4 py-3 min-w-[10rem]">
          <span className="w-7 h-7 rounded-full bg-[#E4E6EB]/15 flex items-center justify-center shrink-0">
            <Zap className="w-3.5 h-3.5 text-[#E4E6EB]" />
          </span>
          <div className="min-w-0">
            <p className="text-[10px] uppercase tracking-wide text-[#E4E6EB]/80">quando acontece</p>
            <p className="text-xs text-zinc-100 font-semibold truncate">{kindLabel}</p>
          </div>
        </div>

        {ordenados.map((s) => {
          const problema = travado(s, waConnected, temRemetente);
          const email = s.channel === 'email';
          const tom = problema ? 'alerta' : !s.enabled ? 'apagado' : 'ok';
          return (
            <div key={s.id} className="flex items-center">
              <Conector tom={tom} />
              <button
                onClick={() => s.id && onSelect(s.id)}
                title={problema ? `Não vai sair: ${problema}` : 'Abrir este passo'}
                className={`text-left rounded-2xl border px-4 py-3 min-w-[11rem] cursor-pointer transition-all hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/20 ${
                  problema
                    ? 'border-amber-500/30 bg-amber-500/[0.06] hover:border-amber-500/50'
                    : email
                      ? 'border-sky-500/30 bg-sky-500/[0.06] hover:border-sky-500/50'
                      : 'border-[#E4E6EB]/30 bg-[#E4E6EB]/[0.06] hover:border-[#E4E6EB]/50'
                } ${!s.enabled ? 'opacity-50' : ''}`}
              >
                <div className="flex items-center gap-2.5">
                  <span className={`w-7 h-7 rounded-full flex items-center justify-center shrink-0 ${email ? 'bg-sky-500/15' : 'bg-[#E4E6EB]/15'}`}>
                    {email ? <Mail className="w-3.5 h-3.5 text-sky-300" /> : <MessageCircle className="w-3.5 h-3.5 text-[#E4E6EB]" />}
                  </span>
                  <div className="min-w-0">
                    <p className="text-[10px] text-zinc-400">{tempo(s.delay_min)} depois</p>
                    <p className="text-xs text-zinc-100 font-semibold">{email ? 'E-mail' : 'WhatsApp'}</p>
                  </div>
                </div>
                {problema && (
                  <span className="flex items-center gap-1 text-[10px] text-amber-300 mt-2 pt-2 border-t border-amber-500/15">
                    <AlertTriangle className="w-3 h-3 shrink-0" /> {problema}
                  </span>
                )}
              </button>
            </div>
          );
        })}

        <div className="flex items-center">
          <Conector tom="apagado" />
          <button onClick={onAdd}
            className="rounded-2xl border border-dashed border-white/15 px-4 py-3 min-w-[8.5rem] h-[3.75rem] text-xs text-zinc-400 hover:text-white hover:border-white/30 cursor-pointer flex items-center justify-center gap-1.5 transition-colors">
            <Plus className="w-3.5 h-3.5" /> passo
          </button>
        </div>
      </div>
      {ordenados.length === 0 && (
        <p className="text-xs text-zinc-500 mt-2">Nenhum passo ainda — clique em &quot;passo&quot; para criar a primeira mensagem.</p>
      )}
    </div>
  );
}
