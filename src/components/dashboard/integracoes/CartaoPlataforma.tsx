'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, ChevronDown, Copy, ExternalLink, MoreVertical } from 'lucide-react';
import { getUser } from '@/lib/auth';
import { cn } from '@/lib/utils';

// Peças do cartão de plataforma (Integrações → Anúncios), no jeito da UTMify:
// cartão que abre e fecha, perfis conectados, botões de conectar, interruptor e blocos recolhidos.

export type AcaoMenu = { rotulo: string; onClick: () => void; perigo?: boolean };

export function CartaoPlataforma({ id, nome, logo, resumo, aberto, onAlternar, children }: {
  id: string; nome: string; logo: ReactNode; resumo?: string; aberto: boolean; onAlternar: () => void; children: ReactNode;
}) {
  const corpo = `plataforma-${id}`;
  return (
    <section className="bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] overflow-hidden">
      <h3>
        <button type="button" onClick={onAlternar} aria-expanded={aberto} aria-controls={corpo}
          className="w-full flex items-center gap-3 px-4 sm:px-5 py-5 text-left hover:bg-white/[0.02] cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#005AE3]/60">
          <span className="w-8 h-8 flex items-center justify-center shrink-0 [&>svg]:w-7 [&>svg]:h-7">{logo}</span>
          <span className="min-w-0 flex-1">
            <span className="block text-lg font-medium text-[#d0d2d6]">{nome}</span>
            {resumo && <span className="block text-xs text-[#676d7d] truncate">{resumo}</span>}
          </span>
          <span className="w-10 h-10 rounded-full bg-white/[0.06] flex items-center justify-center shrink-0">
            <ChevronDown className={cn('w-4 h-4 text-[#b4b7bd] transition-transform', aberto ? 'rotate-0' : '-rotate-90')} aria-hidden />
          </span>
        </button>
      </h3>
      {aberto && <div id={corpo} className="border-t border-[#3b4253] px-4 sm:px-5 py-5 space-y-6">{children}</div>}
    </section>
  );
}

export function Secao({ titulo, acoes, children }: { titulo: string; acoes?: ReactNode; children: ReactNode }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {/* UTMify: frase simples com dois-pontos ("Conecte seus perfis por aqui:"), 14px normal. */}
        <h4 className="text-[14px] font-normal text-[#d0d2d6] mr-auto">{titulo}{/[:?]$/.test(titulo) ? '' : ':'}</h4>
        {acoes}
      </div>
      {children}
    </div>
  );
}

/** Menu ⋮ com as ações que já existem para um perfil (reconectar, desconectar…). */
export function MenuAcoes({ rotulo, acoes }: { rotulo: string; acoes: AcaoMenu[] }) {
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!aberto) return;
    const fora = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setAberto(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setAberto(false); };
    document.addEventListener('mousedown', fora);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', fora); document.removeEventListener('keydown', esc); };
  }, [aberto]);
  if (!acoes.length) return null;
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setAberto((v) => !v)} aria-haspopup="menu" aria-expanded={aberto} aria-label={rotulo}
        className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-white/8 cursor-pointer">
        <MoreVertical className="w-4 h-4" />
      </button>
      {aberto && (
        <div role="menu" className="absolute right-0 top-full mt-1 z-20 min-w-[180px] rounded-lg border border-white/10 bg-[#161D31] shadow-xl py-1">
          {acoes.map((a) => (
            <button key={a.rotulo} type="button" role="menuitem" onClick={() => { setAberto(false); a.onClick(); }}
              className={cn('w-full text-left px-3 py-2 text-xs cursor-pointer hover:bg-white/6', a.perigo ? 'text-red-300' : 'text-zinc-200')}>
              {a.rotulo}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Uma linha por login/perfil conectado. Borda vermelha e ⚠ quando o login está quebrado. */
export function LinhaPerfil({ titulo, detalhe, quebrado, motivo, acoes }: {
  titulo: string; detalhe?: string; quebrado?: boolean; motivo?: string; acoes: AcaoMenu[];
}) {
  return (
    // UTMify: caixa com borda cinza, 20px × 17.6px, nome em negrito e "⋮" no canto. Login quebrado: borda e ⚠ vermelhos.
    <li className={cn('flex items-center gap-3 rounded-[5px] border px-5 py-[17px]', quebrado ? 'border-[#EA5455]/70' : 'border-[#404656]')}>
      {quebrado && <AlertTriangle className="w-4 h-4 text-[#EA5455] shrink-0" aria-label="Login com problema" />}
      <div className="min-w-0 flex-1">
        <p className="text-[14px] font-semibold text-[#d0d2d6] truncate" title={titulo}>{titulo}</p>
        {(quebrado ? motivo : detalhe) && <p className={cn('text-[12px] truncate', quebrado ? 'text-[#EA5455]' : 'text-[#b4b7bd]')} title={quebrado ? motivo : detalhe}>{quebrado ? motivo : detalhe}</p>}
      </div>
      <MenuAcoes rotulo={`Ações de ${titulo}`} acoes={acoes} />
    </li>
  );
}

export function ListaPerfis({ vazio, children }: { vazio: string; children: ReactNode[] }) {
  return children.length
    ? <ul className="space-y-2">{children}</ul>
    : <p className="text-xs text-zinc-500 rounded-lg border border-dashed border-white/10 px-3 py-4 text-center">{vazio}</p>;
}

/** Link de permissão (Google/Meta) para abrir em outro navegador (Multilogin/AdsPower). Quem autoriza é a pessoa, na tela da plataforma. */
export async function linkOAuth(rota: 'google' | 'meta'): Promise<string | null> {
  const u = await getUser().catch(() => null);
  if (!u?.id) return null;
  const j = await fetch(`/api/auth/${rota}?mode=link&state=${u.id}`).then((r) => r.json()).catch(() => null);
  return j?.url || null;
}

type Passo = null | 'aviso' | 'conectar';

/** UTMify (REA 13/11/2026): só "Adicionar perfil". Google: aviso "Atenção" → "Conectar Google Ads" (2 opções). Meta/TikTok: direto em "Conectar …". */
export function BotoesPerfil({ onAdicionar, avisoGoogle, plataforma, gerarLink, validade, extra }: {
  onAdicionar: () => void; avisoGoogle?: boolean; plataforma?: string; gerarLink?: () => Promise<string | null>; validade?: string; extra?: ReactNode;
}) {
  const [passo, setPasso] = useState<Passo>(null);
  const depoisDoAviso = () => (gerarLink && plataforma ? setPasso('conectar') : (setPasso(null), onAdicionar()));
  return (
    <div className="flex flex-wrap items-center gap-3">
      {/* UTMify: botão azul "Adicionar perfil", sem ícone (btn-primary: 14px, 21px × 9.6px, canto 5px). */}
      <button type="button" onClick={() => (avisoGoogle ? setPasso('aviso') : depoisDoAviso())} className="text-[14px] font-medium px-[21px] py-[9.6px] rounded-[5px] bg-[#005AE3] text-white hover:bg-[#0049B8] cursor-pointer">
        Adicionar perfil
      </button>
      {extra}
      {passo === 'aviso' && (
        <CaixaUtmify rotulo="Atenção" onFechar={() => setPasso(null)}>
          <div className="px-[60px] pt-[64px] pb-[54px]">
            <h2 className="text-[18px] font-medium text-[#d0d2d6]">Atenção</h2>
            <p className="mt-[10px] text-[14px] leading-[21px] text-[#b4b7bd]">
              A utilização e a transferência de informações recebidas das APIs do Google para qualquer outra aplicação obedecerão à{' '}
              <a href="https://developers.google.com/terms/api-services-user-data-policy?hl=pt-br" target="_blank" rel="noopener noreferrer" className="text-[#005AE3] hover:underline">Política de dados do utilizador dos serviços de API do Google,</a>{' '}
              incluindo os requisitos de utilização limitada.
            </p>
            <button type="button" autoFocus onClick={depoisDoAviso} className="mt-[21px] w-full h-[38px] rounded-[5px] bg-[#005AE3] text-white text-[14px] font-medium hover:bg-[#0049B8] cursor-pointer">Continuar</button>
          </div>
        </CaixaUtmify>
      )}
      {passo === 'conectar' && gerarLink && plataforma && (
        <ModalConectar plataforma={plataforma} gerarLink={gerarLink} validade={validade}
          onContinuar={() => { setPasso(null); onAdicionar(); }} onFechar={() => setPasso(null)} />
      )}
    </div>
  );
}

/** Caixa de modal da UTMify: 500px, #283046, canto 5px, logo no topo à esquerda e ✕ de 32px saindo do canto. */
function CaixaUtmify({ rotulo, onFechar, children }: { rotulo: string; onFechar: () => void; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onFechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [onFechar]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onFechar} role="dialog" aria-modal="true" aria-label={rotulo}>
      <div className="absolute inset-0 bg-black/50" />
      <div className="relative w-full max-w-[500px] bg-[#283046] rounded-[5px] shadow-[0_5px_20px_0_rgba(34,41,47,0.1)]" onClick={(e) => e.stopPropagation()}>
        <button type="button" onClick={onFechar} aria-label="Fechar" className="absolute -top-3 -right-3 w-8 h-8 rounded-[5px] bg-[#283046] text-[#b4b7bd] hover:text-white shadow-[0_5px_20px_0_rgba(34,41,47,0.3)] flex items-center justify-center cursor-pointer">✕</button>
        <div className="px-[18px] pt-[12px]">
          {/* eslint-disable-next-line @next/next/no-img-element -- logo pequeno e fixo em /public */}
          <img src="/images/logo-full-dark.svg" alt="TrueTrack" className="h-[21px] w-auto" />
        </div>
        {children}
      </div>
    </div>
  );
}

/** "Conectar <plataforma>" da UTMify: botão branco "Continuar neste navegador" e preto "Copiar link para navegador multilogin".
 *  O link vai direto para a área de transferência; se o navegador bloquear, aparece "Copiar link manualmente". */
function ModalConectar({ plataforma, gerarLink, validade, onContinuar, onFechar }: {
  plataforma: string; gerarLink: () => Promise<string | null>; validade?: string; onContinuar: () => void; onFechar: () => void;
}) {
  const [gerando, setGerando] = useState(false);
  const [url, setUrl] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<boolean | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const copiar = async (u: string) => { try { await navigator.clipboard.writeText(u); setCopiado(true); } catch { setCopiado(false); } };
  const gerar = async () => {
    setGerando(true); setErro(null);
    const u = await gerarLink().catch(() => null);
    setGerando(false);
    if (!u) { setErro('Não foi possível gerar o link. Tente novamente.'); return; }
    setUrl(u);
    await copiar(u);
  };
  const desc = 'text-[13px] leading-[21px] text-[#b4b7bd] text-left pl-[3.5px] mt-[3.5px]';
  return (
    <CaixaUtmify rotulo={`Conectar ${plataforma}`} onFechar={onFechar}>
      <div className="px-[62px] pt-[21px] pb-[30px] text-center">
        <h2 className="text-[29.3px] leading-[35px] font-bold text-[#d0d2d6]">Conectar {plataforma}</h2>
        <p className="mt-[21px] text-[14px] leading-[21px] text-[#b4b7bd]">Escolha como deseja conectar sua conta {plataforma}</p>
        <button type="button" onClick={onContinuar} className="mt-[21px] w-full h-[48px] rounded-[8px] border border-[#dddddd] bg-white text-[#333333] text-[14px] font-medium flex items-center justify-start gap-3 px-[21px] hover:bg-zinc-100 cursor-pointer">
          <ExternalLink className="w-6 h-6" aria-hidden /> Continuar neste navegador
        </button>
        <p className={desc}>Conecte sua conta {plataforma} diretamente neste navegador</p>
        <button type="button" onClick={() => void gerar()} disabled={gerando} className="mt-[17.5px] w-full h-[46px] rounded-[8px] border border-[#4b4b4b] bg-black text-white text-[14px] font-medium flex items-center justify-start gap-3 px-[21px] hover:bg-zinc-900 cursor-pointer disabled:opacity-70">
          <Copy className="w-[22px] h-[22px]" aria-hidden /> {gerando ? 'Gerando link...' : 'Copiar link para navegador multilogin'}
        </button>
        <p className={desc}>Gere um link para conectar em outro navegador ou compartilhar com colaboradores</p>
        {erro && <p className="mt-3 text-[13px] text-[#EA5455]">{erro}</p>}
        {url && copiado && <p className="mt-3 text-[13px] text-[#28C76F]" role="status">Link copiado para a área de transferência!</p>}
        {url && copiado === false && (
          <div className="mt-3 space-y-2">
            <p className="text-[13px] text-[#EA5455]" role="status">Não foi possível copiar o link. Tente copiar manualmente.</p>
            <input readOnly value={url} aria-label="Link de conexão" onFocus={(e) => e.target.select()} className="w-full rounded-[5px] border border-[#404656] bg-[#161D31] px-3 py-2 font-mono text-[11px] text-[#b4b7bd]" />
            <button type="button" onClick={() => void copiar(url)} className="w-full h-[40px] rounded-[6px] bg-black text-white text-[14px] font-medium flex items-center justify-start gap-1 px-[21px] cursor-pointer">
              <Copy className="w-[22px] h-[22px]" aria-hidden /> Copiar link manualmente
            </button>
          </div>
        )}
        {url && validade && <p className="mt-2 text-[13px] text-[#b4b7bd]">Este link ficará disponível por {validade}</p>}
      </div>
    </CaixaUtmify>
  );
}

export function Interruptor({ ligado, onChange, rotulo, desabilitado }: { ligado: boolean; onChange: (v: boolean) => void; rotulo: string; desabilitado?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={ligado} aria-label={rotulo} disabled={desabilitado} onClick={() => onChange(!ligado)}
      className={cn('relative w-10 h-[22px] rounded-full transition-colors cursor-pointer shrink-0 disabled:opacity-40 disabled:cursor-not-allowed', ligado ? 'bg-[#005AE3]' : 'bg-zinc-600/70')}>
      <span className={cn('absolute top-[3px] left-[3px] w-4 h-4 rounded-full bg-white shadow transition-transform', ligado && 'translate-x-[18px]')} />
    </button>
  );
}

/** Extra da plataforma, recolhido no fim do cartão. O conteúdo só monta (e só busca dados) na primeira abertura. */
export function Recolhivel({ id, titulo, descricao, children }: { id?: string; titulo: string; descricao?: string; children: ReactNode }) {
  const [jaAbriu, setJaAbriu] = useState(false);
  return (
    <details id={id} onToggle={(e) => { if (e.currentTarget.open) setJaAbriu(true); }} className="group rounded-lg border border-white/8 bg-[#1E263B] scroll-mt-4">
      <summary className="flex items-center gap-2 px-3 py-2.5 cursor-pointer select-none list-none [&::-webkit-details-marker]:hidden">
        <ChevronDown className="w-4 h-4 text-zinc-500 -rotate-90 group-open:rotate-0 transition-transform shrink-0" aria-hidden />
        <span className="min-w-0">
          <span className="block text-[13px] font-medium text-zinc-200">{titulo}</span>
          {descricao && <span className="block text-[11px] text-zinc-500">{descricao}</span>}
        </span>
      </summary>
      <div className="px-2 sm:px-3 pb-3 pt-1 space-y-3 min-w-0">{jaAbriu && children}</div>
    </details>
  );
}

/** Link de conexão para colar no navegador do perfil do AdsPower/Multilogin. */
export function ModalLink({ titulo, url, onFechar, aviso }: { titulo: string; url: string; onFechar: () => void; aviso?: string }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = async () => { try { await navigator.clipboard.writeText(url); setCopiado(true); } catch { setCopiado(false); } };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={onFechar} role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="relative bg-[#283046] border border-white/12 rounded-2xl p-5 w-full max-w-lg shadow-2xl space-y-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-zinc-100">{titulo}</p>
            <p className="text-xs text-zinc-500">Cole este link no navegador do perfil do AdsPower (ou Multilogin) e autorize.</p>
          </div>
          <button type="button" onClick={onFechar} aria-label="Fechar" className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-200 hover:bg-white/8 cursor-pointer">✕</button>
        </div>
        <p className="bg-[#161D31]/80 border border-white/8 rounded-xl p-3 font-mono text-[11px] text-zinc-400 break-all select-all max-h-32 overflow-y-auto">{url}</p>
        <div className="flex gap-2">
          <button type="button" onClick={() => void copiar()} className="flex-1 inline-flex items-center justify-center gap-2 h-9 rounded-xl bg-[#005AE3] text-white text-sm font-medium hover:bg-[#FF2B2B] cursor-pointer">
            <Copy className="w-4 h-4" /> {copiado ? 'Link copiado' : 'Copiar link'}
          </button>
          <button type="button" onClick={onFechar} className="px-4 h-9 rounded-xl border border-white/10 text-sm text-zinc-400 hover:text-zinc-200 cursor-pointer">Fechar</button>
        </div>
        <ol className="text-xs text-amber-300/90 space-y-1 list-decimal list-inside bg-amber-500/8 border border-amber-500/20 rounded-xl p-3">
          <li>Abra o perfil do AdsPower com o login certo.</li>
          <li>Cole o link na barra de endereços e autorize.</li>
          <li>Volte aqui: o perfil e as contas aparecem nesta lista.</li>
        </ol>
        {aviso && <p className="text-[11px] text-zinc-400">{aviso}</p>}
      </div>
    </div>
  );
}
