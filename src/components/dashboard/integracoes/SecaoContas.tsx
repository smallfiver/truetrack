'use client';

import { useState, type ReactNode } from 'react';
import { ChevronDown, RefreshCw, Search } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Interruptor } from './CartaoPlataforma';

// "Contas de anúncio" do cartão de plataforma: um grupo por perfil (login), cada grupo abre e fecha,
// com "Ativar/Desativar todas" e uma linha por conta com o interruptor.

export type ContaItem = {
  id: string;
  nome: ReactNode;
  /** Texto usado na busca (nome, número, e-mail). */
  busca: string;
  status: string;
  ruim?: boolean;
  ligada: boolean;
  /** Sem interruptor (ex.: conta suspensa fora do produto). */
  travada?: boolean;
};
export type GrupoContas = { chave: string; titulo: string; subtitulo?: string; contas: ContaItem[]; onAtualizar?: () => void; atualizando?: boolean; abertoInicial?: boolean };

type Props = {
  grupos: GrupoContas[];
  onAlternar: (conta: ContaItem, ligar: boolean) => void;
  onAlternarGrupo: (grupo: GrupoContas, ligar: boolean) => void;
  /** Rótulos do interruptor: "Ativar"/"Desativar" no geral; "Ligar"/"Desligar" no produto. */
  verbo?: { ligar: string; desligar: string };
  ocupado?: string | null;
  onAtualizarTudo?: () => void;
  atualizandoTudo?: boolean;
  acoesTopo?: ReactNode;
  vazio: ReactNode;
  rodape?: ReactNode;
  /** Ex.: "Contas de Anúncio (Google)". */
  titulo?: string;
};

const BUSCA_A_PARTIR_DE = 8;

export function SecaoContas({ grupos, onAlternar, onAlternarGrupo, verbo = { ligar: 'Ativar', desligar: 'Desativar' }, ocupado, onAtualizarTudo, atualizandoTudo, acoesTopo, vazio, rodape, titulo = 'Contas de Anúncio' }: Props) {
  const [abertos, setAbertos] = useState<Record<string, boolean>>({});
  const [busca, setBusca] = useState('');
  const total = grupos.reduce((n, g) => n + g.contas.length, 0);
  const q = busca.trim().toLowerCase();
  const visiveis = grupos
    .map((g) => ({ ...g, contas: q ? g.contas.filter((c) => c.busca.toLowerCase().includes(q) || g.titulo.toLowerCase().includes(q)) : g.contas }))
    .filter((g) => g.contas.length > 0);
  // Grupo único (ou marcado abertoInicial) já vem aberto; com busca, abre tudo o que achou.
  const estaAberto = (g: GrupoContas) => !!q || (abertos[g.chave] ?? (g.abertoInicial || grupos.length === 1));
  const todosAbertos = visiveis.length > 0 && visiveis.every(estaAberto);
  const expandirTudo = () => setAbertos(Object.fromEntries(grupos.map((g) => [g.chave, !todosAbertos])));

  // Desenho da UTMify (REA 11/11): bloco próprio "Contas de Anúncio (Google)" com ↻ ao lado do título,
  // "Expandir tudo" + seta redonda de 32px à direita e a frase "Escolha suas contas de anúncio:".
  const seta = (aberta: boolean) => (
    <span className="w-8 h-8 rounded-full bg-white/[0.06] flex items-center justify-center shrink-0">
      <ChevronDown className={cn('w-4 h-4 text-[#b4b7bd] transition-transform', aberta ? 'rotate-180' : '')} aria-hidden />
    </span>
  );

  return (
    <div className="rounded-[5px] border border-[#3b4253] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-[#3b4253]">
        <div className="flex items-center gap-4">
          <h4 className="text-[17px] font-medium text-[#d0d2d6]">{titulo}</h4>
          {onAtualizarTudo && (
            <button type="button" onClick={onAtualizarTudo} disabled={atualizandoTudo} aria-label="Atualizar contas" title="Atualizar contas"
              className="text-[#b4b7bd] hover:text-white cursor-pointer disabled:opacity-40">
              <RefreshCw className={cn('w-4 h-4', atualizandoTudo && 'animate-spin')} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-4">
          {acoesTopo}
          {visiveis.length > 1 && (
            <button type="button" onClick={expandirTudo} className="flex items-center gap-1 text-[14px] text-[#d0d2d6] hover:opacity-70 cursor-pointer">
              <span>{todosAbertos ? 'Recolher tudo' : 'Expandir tudo'}</span>{seta(todosAbertos)}
            </button>
          )}
        </div>
      </div>
      <div className="px-5 pt-3 pb-5 space-y-4">
      <p className="text-[14px] text-[#d0d2d6]">Escolha suas contas de anúncio:</p>
      {total >= BUSCA_A_PARTIR_DE && (
        <label className="relative block">
          <span className="sr-only">Buscar conta</span>
          <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2" aria-hidden />
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="buscar por nome, número ou e-mail"
            className="w-full bg-[#161D31] border border-white/10 rounded-lg pl-8 pr-3 py-2 text-xs text-zinc-200 placeholder:text-zinc-600 outline-none focus:border-white/25" />
        </label>
      )}
      {total === 0 && <div className="text-xs text-zinc-500 rounded-lg border border-dashed border-white/10 px-3 py-4 text-center">{vazio}</div>}
      {total > 0 && visiveis.length === 0 && <p className="text-xs text-zinc-500">Nenhuma conta com essa busca.</p>}
      <div className="space-y-3">
        {visiveis.map((g) => {
          const aberto = estaAberto(g);
          const corpo = `grupo-${g.chave.replace(/\W/g, '_')}`;
          const alternaveis = g.contas.filter((c) => !c.travada);
          const ligadas = alternaveis.filter((c) => c.ligada).length;
          const todasLigadas = alternaveis.length > 0 && ligadas === alternaveis.length;
          return (
            <div key={g.chave} className="rounded-md border border-[#3b4253] overflow-hidden">
              <div className="flex items-center gap-2 pr-3 hover:bg-white/[0.03] transition-colors">
                <button type="button" onClick={() => setAbertos((a) => ({ ...a, [g.chave]: !aberto }))} aria-expanded={aberto} aria-controls={corpo}
                  className="flex-1 min-w-0 flex items-center justify-between gap-2 pl-3 py-2 text-left cursor-pointer">
                  <span className="min-w-0">
                    <span className="block text-[14px] font-semibold text-[#d0d2d6] truncate">{g.titulo} <span className="text-[14px] font-normal text-[#b4b7bd]">({g.contas.length})</span></span>
                    {g.subtitulo && <span className="block text-[12px] text-[#b4b7bd] truncate">{g.subtitulo}</span>}
                  </span>
                  {seta(aberto)}
                </button>
                {g.onAtualizar && (
                  <button type="button" onClick={g.onAtualizar} disabled={g.atualizando} aria-label={`Atualizar contas de ${g.titulo}`} title="Buscar contas novas deste login"
                    className="p-1.5 rounded-md text-[#b4b7bd] hover:text-white cursor-pointer disabled:opacity-40 shrink-0">
                    <RefreshCw className={cn('w-3.5 h-3.5', g.atualizando && 'animate-spin')} />
                  </button>
                )}
              </div>
              {aberto && (
                <div id={corpo} className="border-t border-[#3b4253] px-4 pt-2 pb-3 space-y-3">
                  {alternaveis.length > 1 && (
                    <div className="flex items-center justify-end gap-2 text-[14px] text-[#d0d2d6]">
                      <span>{todasLigadas ? `${verbo.desligar} todas` : `${verbo.ligar} todas`}:</span>
                      <Interruptor ligado={todasLigadas} desabilitado={ocupado === 'varias'} onChange={(v) => onAlternarGrupo(g, v)} rotulo={`${todasLigadas ? verbo.desligar : verbo.ligar} todas de ${g.titulo}`} />
                    </div>
                  )}
                  <ul className="space-y-3">
                    {g.contas.map((c) => (
                      <li key={c.id} className="flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <p className="text-[14px] font-semibold text-[#d0d2d6] truncate">{c.nome}</p>
                          <p className={cn('text-[13px] truncate', c.ruim ? 'text-[#EA5455]' : 'text-[#b4b7bd]')} title={c.status}>status: {c.status}</p>
                        </div>
                        {!c.travada && (
                          <Interruptor ligado={c.ligada} desabilitado={ocupado === c.id} onChange={(v) => onAlternar(c, v)}
                            rotulo={`${c.ligada ? verbo.desligar : verbo.ligar} ${c.busca.split(' · ')[0]}`} />
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {rodape}
      </div>
    </div>
  );
}
