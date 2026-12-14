'use client';

import { useEffect, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, Columns2, Info, Menu, Settings, SlidersHorizontal, X } from 'lucide-react';
import { btnAzul } from '@/components/dashboard/integracoes/Abas';

// Peças de tabela/cartão no desenho da UTMify (raio-X REA 09/11/2026), usadas só pelas telas
// UTMs, Regras, Pedidos, Relatórios, Taxas, Despesas e Eventos. Peças globais (TopBar, ui.ts) ficam com outro ajudante.

/** Cartão de página: fundo #283046, canto 6px, sombra Vuexy. */
export const cartao = 'bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)]';
/** Grupo de botões-ícone (engrenagem, seta…): fundo um tom acima do cartão, colados. */
export const btnIcone = 'h-9 w-12 flex items-center justify-center bg-[#343d55] text-[#b4b7bd] hover:text-white cursor-pointer disabled:opacity-50';
/** Botão de contorno claro (Exportar, Mais, Adicionar…). */
export const btnContorno = 'h-[38px] min-w-[140px] px-5 rounded-[5px] border border-[#d0d2d6]/70 text-sm font-semibold text-[#d0d2d6] hover:bg-white/5 cursor-pointer disabled:opacity-50';
/** Botão azul principal da UTMify (Atualizar, Criar regra…): 140×38. */
export const btnPrincipal = `${btnAzul} h-[38px] min-w-[140px] !py-0`;
export const rotuloFiltro = 'block text-[12px] font-normal text-[#d0d2d6]';
export const th = 'py-3.5 px-7 text-[12px] uppercase font-semibold text-[#d0d2d6] whitespace-nowrap border-r border-[#3b4253] last:border-r-0';
export const td = 'py-3.5 px-7 whitespace-nowrap border-r border-[#3b4253] last:border-r-0';
export const theadCls = 'sticky top-0 z-10 bg-[#343d55]';
export const tfootCls = 'sticky bottom-0 bg-[#343d55] text-[12px] uppercase font-semibold text-[#d0d2d6]';

/** "ⓘ" com a explicação no passar do mouse, como nos cabeçalhos da UTMify. */
export function Dica({ texto }: { texto: string }) {
  return <span title={texto} aria-label={texto} className="inline-flex align-middle ml-1.5 cursor-help"><Info className="w-3.5 h-3.5" /></span>;
}

/** Cabeçalho do cartão: título + subtítulo de 1 linha à esquerda, ações à direita. */
export function CabecalhoCartao({ titulo, subtitulo, dica, children }: { titulo: string; subtitulo?: string; dica?: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-[14px] py-[18px] border-b border-[#3b4253]">
      <div className="min-w-0">
        <h2 className="text-[17px] font-medium text-[#d0d2d6]">{titulo}{dica && <Dica texto={dica} />}</h2>
        {subtitulo && <p className="text-[13px] text-[#b4b7bd] mt-1">{subtitulo}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-6">{children}</div>}
    </div>
  );
}

/** "Atualizado agora mesmo" / "Atualizado há 3 minutos", reescrito a cada 30 s. */
export function AtualizadoHa({ quando }: { quando: Date | null }) {
  const [agora, setAgora] = useState<number | null>(null);
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 30_000); return () => clearInterval(t); }, []);
  if (!quando) return null;
  // Até o primeiro tique (30 s) conta como "agora mesmo": a hora só é lida fora do render.
  const min = agora == null ? 0 : Math.max(0, Math.floor((agora - quando.getTime()) / 60_000));
  const txt = min < 1 ? 'agora mesmo' : min === 1 ? 'há 1 minuto' : min < 60 ? `há ${min} minutos` : `há ${Math.floor(min / 60)} h`;
  return <span className="text-[14px] text-[#b4b7bd]">Atualizado {txt}</span>;
}

/** Abas de cima (Meta | Google (Beta) nas Regras; Pedidos | Rastreamento): ativa em azul com sublinhado. */
export function AbasTopo<T extends string>({ abas, ativa, onTrocar }: { abas: readonly (readonly [T, string, React.ReactNode?])[]; ativa: T; onTrocar: (v: T) => void }) {
  return (
    <div className="flex gap-1 mb-[22px]">
      {abas.map(([v, r, icone]) => (
        <button key={v} onClick={() => onTrocar(v)}
          className={`flex items-center gap-2 min-w-[200px] justify-center px-4 py-3 text-[17px] font-medium border-b-2 cursor-pointer ${ativa === v ? 'border-[#005AE3] text-[#005AE3]' : 'border-transparent text-[#d0d2d6] hover:text-white'}`}>
          {icone}{r}
        </button>
      ))}
    </div>
  );
}

/** Cabeçalho de coluna da UTMify: rótulo + ⓘ opcional + seta de ordenar (cinza; branca na coluna ativa). */
export function ThOrdenavel({ rotulo, dica, ativo, desc, onClick, alinhar = 'left', className = '' }: {
  rotulo: React.ReactNode; dica?: string; ativo?: boolean; desc?: boolean; onClick?: () => void; alinhar?: 'left' | 'right'; className?: string;
}) {
  const Seta = ativo && !desc ? ChevronDown : ChevronUp;
  return (
    <th onClick={onClick} className={`${th} ${alinhar === 'right' ? 'text-right' : 'text-left'} ${onClick ? 'cursor-pointer select-none' : ''} ${className}`}>
      <span className={`inline-flex items-center ${ativo ? 'text-white' : ''}`}>
        {rotulo}{dica && <Dica texto={dica} />}
        {onClick && <Seta className={`w-3.5 h-3.5 ml-1.5 ${ativo ? 'text-white' : 'text-gray-400 opacity-60'}`} />}
      </span>
    </th>
  );
}

/** Ordenação de tabela por coluna (clique alterna maior→menor / menor→maior). */
export function useOrdem<T>(valor: (linha: T, coluna: string) => number | string | null) {
  const [coluna, setColuna] = useState<string | null>(null);
  const [desc, setDesc] = useState(true);
  const clicar = (c: string) => { if (coluna === c) setDesc(!desc); else { setColuna(c); setDesc(true); } };
  const ordenar = (linhas: T[]) => {
    if (!coluna) return linhas;
    return [...linhas].sort((a, b) => {
      const va = valor(a, coluna), vb = valor(b, coluna);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      const r = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'pt-BR');
      return desc ? -r : r;
    });
  };
  return { coluna, desc, clicar, ordenar, props: (c: string) => ({ ativo: coluna === c, desc, onClick: () => clicar(c) }) };
}

/** Seta ↑/↓ da barra: esconde e mostra a linha de filtros (comportamento da UTMify, conferido em 09/11). */
export function BotaoFiltros({ abertos, onTrocar, sozinho }: { abertos: boolean; onTrocar: () => void; sozinho?: boolean }) {
  const rotulo = abertos ? 'Esconder filtros' : 'Mostrar filtros';
  return (
    <button onClick={onTrocar} title={rotulo} aria-label={rotulo} className={`${btnIcone} ${sozinho ? 'rounded-[5px]' : 'rounded-r-[5px]'}`}>
      {abertos ? <ArrowUp className="w-4 h-4" /> : <ArrowDown className="w-4 h-4" />}
    </button>
  );
}

/** Engrenagem da barra: menu com "Personalizar colunas" (abre a janela) e, quando houver, "Configurações avançadas". */
export function MenuEngrenagem({ onColunas, onAvancadas }: { onColunas: () => void; onAvancadas?: () => void }) {
  const [aberto, setAberto] = useState(false);
  const item = 'flex items-center gap-2 w-full px-4 py-2.5 text-left text-[14px] text-[#b4b7bd] hover:text-[#005AE3] hover:bg-[#005AE3]/10 cursor-pointer';
  return (
    <div className="relative">
      <button onClick={() => setAberto(!aberto)} title="Configurações da tabela" aria-label="Configurações da tabela" className={`${btnIcone} rounded-l-[5px]`}><Settings className="w-4 h-4" /></button>
      {aberto && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setAberto(false)} />
          <div className="absolute left-0 top-11 z-30 min-w-[230px] bg-[#283046] rounded-md shadow-[0_5px_25px_rgba(34,41,47,0.5)] py-2">
            <button onClick={() => { setAberto(false); onColunas(); }} className={item}><Columns2 className="w-4 h-4" /> Personalizar colunas</button>
            {onAvancadas && <button onClick={() => { setAberto(false); onAvancadas(); }} className={item}><SlidersHorizontal className="w-4 h-4" /> Configurações avançadas</button>}
          </div>
        </>
      )}
    </div>
  );
}

export type ColunaEscolhivel = { id: string; rotulo: string; nomeLongo?: string };

/** Colunas ligadas e na ordem escolhida, guardadas no navegador (por tela). */
export function useColunas(chave: string, todas: ColunaEscolhivel[], padraoDesligadas: string[] = []) {
  const [ligadas, setLigadas] = useState<string[]>(() => todas.map((c) => c.id).filter((id) => !padraoDesligadas.includes(id)));
  useEffect(() => {
    try {
      const v = localStorage.getItem(`colunas:${chave}`);
      if (v) setLigadas((JSON.parse(v) as string[]).filter((id) => todas.some((c) => c.id === id)));
    } catch { /* sem armazenamento: fica o padrão */ }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chave]);
  const salvar = (ids: string[]) => { setLigadas(ids); try { localStorage.setItem(`colunas:${chave}`, JSON.stringify(ids)); } catch { /* só nesta visita */ } };
  return { ligadas, salvar };
}

/** Janela "Personalize as colunas" (igual à UTMify): marcar à esquerda, ordem à direita com ≡ para arrastar e × para tirar. */
type PropsJanelaColunas = { aberta: boolean; onFechar: () => void; titulo: string; todas: ColunaEscolhivel[]; ligadas: string[]; onSalvar: (ids: string[]) => void };
export function JanelaColunas(props: PropsJanelaColunas) {
  // Monta só quando abre: a escolha começa sempre do que está salvo e "Cancelar" descarta.
  return props.aberta ? <JanelaColunasAberta {...props} /> : null;
}
function JanelaColunasAberta({ onFechar, titulo, todas, ligadas, onSalvar }: PropsJanelaColunas) {
  const [sel, setSel] = useState<string[]>(ligadas);
  const [arrastando, setArrastando] = useState<string | null>(null);
  const nome = (id: string) => todas.find((c) => c.id === id)?.rotulo ?? id;
  const trocar = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const soltarEm = (alvo: string) => {
    if (!arrastando || arrastando === alvo) return;
    setSel((s) => { const sem = s.filter((x) => x !== arrastando); const i = sem.indexOf(alvo); return [...sem.slice(0, i), arrastando, ...sem.slice(i)]; });
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onFechar}>
      <div className="w-full max-w-[845px] max-h-[90vh] flex flex-col bg-[#283046] rounded-md shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between px-[14px] py-[18px] border-b border-[#3b4253]">
          <div>
            <h3 className="text-[17px] font-semibold text-[#d0d2d6]">Personalize as colunas</h3>
            <p className="text-[13px] text-[#d0d2d6] mt-1">Escolha como você quer visualizar as colunas na tabela.</p>
          </div>
          <button onClick={onFechar} aria-label="Fechar" className="text-[#d0d2d6] hover:text-white cursor-pointer"><X className="w-5 h-5" /></button>
        </div>
        <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-[1fr_360px] overflow-hidden">
          <div className="overflow-auto px-[14px] py-4 space-y-3 sm:border-r border-[#3b4253]">
            {todas.map((c) => (
              <label key={c.id} className="flex items-center gap-3 text-[14px] text-[#d0d2d6] cursor-pointer">
                <input type="checkbox" checked={sel.includes(c.id)} onChange={() => trocar(c.id)} className="w-[18px] h-[18px] accent-[#005AE3] cursor-pointer" />
                {c.nomeLongo ?? c.rotulo}
              </label>
            ))}
          </div>
          <div className="overflow-auto px-[14px] py-4 space-y-3">
            <div className="h-9 flex items-center px-7 rounded-[4px] bg-[#343d55] text-[14px] text-[#d0d2d6]">{titulo}</div>
            {sel.map((id) => (
              <div key={id} draggable onDragStart={() => setArrastando(id)} onDragOver={(e) => e.preventDefault()} onDrop={() => soltarEm(id)} onDragEnd={() => setArrastando(null)}
                className={`h-9 flex items-center gap-2 px-2 rounded-[4px] bg-[#343d55] text-[14px] text-[#d0d2d6] cursor-grab ${arrastando === id ? 'opacity-50' : ''}`}>
                <Menu className="w-4 h-4 text-[#b4b7bd]" />
                <span className="flex-1 truncate">{nome(id)}</span>
                <button onClick={() => trocar(id)} aria-label={`Tirar ${nome(id)}`} className="text-[#d0d2d6] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-3 px-[14px] py-4 border-t border-[#3b4253]">
          <button onClick={onFechar} className="h-[38px] px-5 rounded-[5px] border border-[#d0d2d6]/70 text-sm font-semibold text-[#d0d2d6] hover:bg-white/5 cursor-pointer">Cancelar</button>
          <button onClick={() => { onSalvar(sel); onFechar(); }} className={`${btnAzul} h-[38px] px-6 !py-0`}>Salvar</button>
        </div>
      </div>
    </div>
  );
}

/** Gaveta da direita (432 px) da UTMify: título, ×, campos e um botão azul de largura cheia no fim. */
export function Gaveta({ aberta, onFechar, titulo, children, botao, onBotao, ocupado }: {
  aberta: boolean; onFechar: () => void; titulo: string; children: React.ReactNode; botao: string; onBotao: () => void; ocupado?: boolean;
}) {
  if (!aberta) return null;
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="absolute inset-0 bg-black/50" onClick={onFechar} />
      <aside className="absolute right-0 top-0 h-full w-full max-w-[432px] bg-[#283046] shadow-2xl flex flex-col">
        <div className="flex items-start justify-between px-5 pt-4 pb-6">
          <h3 className="text-[21px] font-medium text-[#d0d2d6]">{titulo}</h3>
          <button onClick={onFechar} aria-label="Fechar" className="text-[#676d7d] hover:text-white cursor-pointer mt-1.5"><X className="w-4 h-4" /></button>
        </div>
        <div className="flex-1 overflow-auto px-5 pb-6 space-y-4">
          {children}
          <button onClick={onBotao} disabled={ocupado} className={`${btnAzul} w-full h-[38px] !py-0`}>{ocupado ? 'Salvando…' : botao}</button>
        </div>
      </aside>
    </div>
  );
}
/** Rótulo de campo dentro de gaveta/janela. */
export const rotuloCampo = 'block text-[12px] font-medium text-[#d0d2d6] mb-1.5';

// ─── Telas de campanhas (Google, TikTok, Meta) ──────────────────────────────────────────────
// Medidas tiradas da UTMify por CDP em 09/11/2026 (Google e TikTok, nível campanha; Meta usa a mesma tabela).
// Fonte: a UTMify usa UberMove (paga); aqui fica a Figtree do app.

/** Cores de número da UTMify (text-successful / text-error). */
export const corPositivo = 'text-[#2C9231]';
export const corNegativo = 'text-[#EE4542]';

/** Tabela: 14px, entrelinha 20.3px, cor #d0d2d6. "separate" para as colunas presas (sticky) manterem a borda. */
export const tabelaCamp = 'w-full border-separate border-spacing-0 text-[14px] leading-[20.3px] text-[#d0d2d6]';
/** Cabeçalho de coluna: 12px negrito maiúsculo, espaçamento .5px, 10px × 28px, alinhado à esquerda (também nas colunas de número). */
export const thCamp = 'py-[10px] px-7 text-[12px] leading-[17.4px] font-bold uppercase tracking-[0.5px] text-[#d0d2d6] bg-[#343d55] text-left align-top whitespace-nowrap border-r border-b border-[#3b4253]';
/** Célula: 14px normal, 10px × 28px, bordas direita e de baixo #3b4253; a linha toda escurece (#2d3447) no passar do mouse. */
export const tdCamp = 'py-[10px] px-7 align-middle border-r border-b border-[#3b4253] group-hover/linha:bg-[#2d3447]';
/** Célula de número: à direita, numa linha só. */
export const tdNum = `${tdCamp} text-right whitespace-nowrap`;
/** Linha de TOTAIS (presa embaixo): 12px negrito maiúsculo, fundo do cabeçalho, números à direita. */
export const totCamp = 'py-[10px] px-7 text-[12px] leading-[17.4px] font-bold uppercase tracking-[0.5px] text-[#d0d2d6] bg-[#343d55] whitespace-nowrap border-r border-t border-[#3b4253]';
/** Linha da tabela: grupo para o escurecer no passar do mouse. */
export const trCamp = 'group/linha';
/** Colunas presas à esquerda: caixa de seleção (80px), status (127px) e nome logo depois. */
export const fixaSel = 'sticky left-0 w-[80px] min-w-[80px] bg-[#283046]';
export const fixaStatus = 'sticky left-[80px] w-[127px] min-w-[127px] bg-[#283046]';
export const fixaNome = (comStatus = true) => `sticky ${comStatus ? 'left-[207px]' : 'left-[80px]'} bg-[#283046] shadow-[4px_0_6px_-4px_rgba(0,0,0,0.45)]`;
/** Caixa de seleção 18×18 da UTMify. */
export const caixaCamp = 'w-[18px] h-[18px] align-middle accent-[#005AE3] cursor-pointer';
/** Nome da campanha: 14px normal #d0d2d6, quebra em várias linhas. */
export const nomeCamp = 'text-left text-[14px] leading-[20.3px] font-normal text-[#d0d2d6] break-words';
/** Linha embaixo do valor (Diário, conta, produto): 80% do tamanho (11.2px), 70% de opacidade. */
export const subCamp = 'block text-[11.2px] leading-[16.24px] font-normal text-[#d0d2d6] opacity-70';

/** Cabeçalho do cartão da tabela: 21px × 14px, linha embaixo. */
export const barraCamp = 'flex flex-wrap items-center gap-x-[35px] gap-y-3 px-[14px] py-[21px] border-b border-[#3b4253]';
/** Botão-ícone da barra (engrenagem, seta, ações): 47×36, fundo #343d55, ícone 19px; grupo com 2px entre eles. */
export const btnBarra = 'relative h-9 w-[47px] flex items-center justify-center bg-[#343d55] text-[#b4b7bd] hover:text-white cursor-pointer disabled:opacity-50 disabled:cursor-default';
export const grupoBarra = 'flex gap-[2px]';
export const icBarra = 'w-[19px] h-[19px]';
/** Linha de filtros: rótulo 12px normal com 4px até o campo; campo 38px; 28px entre colunas. */
export const filtrosCamp = 'grid gap-x-7 gap-y-3 px-[18px] pt-[14px] pb-[21px]';
export const rotuloFiltroCamp = 'block text-[12px] leading-[17.4px] font-normal text-[#d0d2d6] mb-1';
export const campoCamp = '!h-[38px] !py-[8px] !px-[14px] !text-[14px] !text-[#d0d2d6]';

/** Abas de nível GRUDADAS no cartão de baixo (cartaoCamp): ativa 53px com sublinhado azul, as outras 47px. */
export function AbasNivel<T extends string>({ abas, ativa, onTrocar }: { abas: readonly (readonly [T, string, React.ComponentType<{ className?: string }>])[]; ativa: T; onTrocar: (v: T) => void }) {
  return (
    <div className="flex items-end gap-[21px]" role="tablist" aria-label="Nível">
      {abas.map(([k, r, Ic]) => (
        <button key={k} role="tab" aria-selected={ativa === k} onClick={() => onTrocar(k)}
          className={`flex-1 min-w-0 flex items-center px-[21px] rounded-t-lg bg-[#283046] text-[16.8px] leading-[24.36px] font-medium cursor-pointer ${ativa === k ? 'py-[13px] border-b-2 border-[#005AE3] text-[#005AE3]' : 'py-[11px] text-[#b4b7bd] hover:text-[#d0d2d6]'}`}>
          <Ic className="w-[22px] h-[22px] mr-[7px] mb-[3px] shrink-0" /><span className="hidden md:inline truncate">{r}</span>
        </button>
      ))}
    </div>
  );
}

/** Cartão logo abaixo das abas de nível (sem canto em cima). */
export const cartaoCamp = 'bg-[#283046] rounded-b-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)]';

/** Cabeçalho de coluna ordenável: rótulo à esquerda e seta cinza à direita (aparece no passar do mouse; fica na coluna ativa). */
export function ThCamp({ rotulo, ativo, desc, onClick, className = '', title }: { rotulo: React.ReactNode; ativo?: boolean; desc?: boolean; onClick?: () => void; className?: string; title?: string }) {
  const Seta = ativo && desc ? ChevronDown : ChevronUp;
  return (
    <th onClick={onClick} title={title} aria-sort={ativo ? (desc ? 'descending' : 'ascending') : undefined} className={`${thCamp} group/th ${onClick ? 'cursor-pointer select-none' : ''} ${className}`}>
      <div className="flex items-center w-full">
        <span className={`truncate ${ativo ? 'text-white' : ''}`}>{rotulo}</span>
        {onClick && <span className={`ml-auto pl-[7px] transition-opacity ${ativo ? 'opacity-100' : 'opacity-0 group-hover/th:opacity-100'}`}><Seta className="w-4 h-4 text-gray-400" /></span>}
      </div>
    </th>
  );
}

/** Interruptor de status 42×24 (ligado #005AE3, desligado #545a6a), bolinha branca 18px. soLeitura: só mostra (70% de opacidade). */
export function Interruptor({ ligado, onClick, disabled, title, soLeitura }: { ligado: boolean; onClick?: () => void; disabled?: boolean; title?: string; soLeitura?: boolean }) {
  const cls = `relative inline-block align-middle w-[42px] h-6 rounded-full shrink-0 transition-colors ${ligado ? 'bg-[#005AE3]' : 'bg-[#545a6a]'}`;
  const bola = <span className={`absolute top-[3px] w-[18px] h-[18px] rounded-full bg-white shadow-[0_1px_2px_rgba(0,0,0,0.25)] transition-all ${ligado ? 'left-[21px]' : 'left-[3px]'}`} />;
  if (soLeitura) return <span role="switch" aria-checked={ligado} aria-readonly title={title} className={`${cls} opacity-70`}>{bola}</span>;
  return (
    <button type="button" role="switch" aria-checked={ligado} onClick={onClick} disabled={disabled} title={title} aria-label={title}
      className={`${cls} cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed`}>{bola}</button>
  );
}

/** Selo de vendas da barra (pílula 20px, 11.9px semibold): laranja com as não trackeadas, verde quando todas foram. */
export function SeloVendas({ naoTrackeadas, carregando }: { naoTrackeadas: number | null; carregando?: boolean }) {
  const base = 'inline-flex items-center px-[7px] py-[4.2px] rounded-full text-white text-[11.9px] leading-[11.9px] font-semibold whitespace-nowrap';
  if (naoTrackeadas == null) return carregando ? <span className={`${base} bg-[#82868b]`}>Identificando vendas…</span> : null;
  if (naoTrackeadas > 0) return (
    <span className={`${base} bg-[#e38e37] cursor-help`} title="Vendas do período que não chegaram com o número de uma campanha conhecida (conta não conectada ou link sem UTM).">
      <AlertTriangle className="w-[11px] h-3 mr-[3.5px]" /> {naoTrackeadas} {naoTrackeadas === 1 ? 'venda não trackeada' : 'vendas não trackeadas'}
    </span>
  );
  return <span className={`${base} bg-[#2C9231]`}><CheckCircle2 className="w-[11px] h-3 mr-[3.5px]" /> Todas as vendas trackeadas</span>;
}

/** Paginação da barra: "1-100 de 756" (14px) e as setas 35×35 com 2px entre elas. */
export function PaginacaoCamp({ pagina, porPagina, total, onIr }: { pagina: number; porPagina: number; total: number; onIr: (p: number) => void }) {
  const paginas = Math.max(1, Math.ceil(total / porPagina));
  const seta = 'h-[35px] w-[35px] flex items-center justify-center bg-[#343d55] text-[#b4b7bd] hover:text-white disabled:opacity-40 disabled:cursor-default cursor-pointer';
  return (
    <div className="flex items-center gap-[10.5px]">
      <span className="whitespace-nowrap text-[14px] text-[#b4b7bd]">{total ? `${pagina * porPagina + 1}-${Math.min((pagina + 1) * porPagina, total)} de ${total}` : '0 de 0'}</span>
      <div className={grupoBarra}>
        <button onClick={() => onIr(Math.max(0, pagina - 1))} disabled={pagina === 0} aria-label="Página anterior" className={`${seta} rounded-l-[5px]`}><ChevronLeft className="w-[18px] h-[18px]" /></button>
        <button onClick={() => onIr(Math.min(paginas - 1, pagina + 1))} disabled={pagina >= paginas - 1} aria-label="Próxima página" className={`${seta} rounded-r-[5px]`}><ChevronRight className="w-[18px] h-[18px]" /></button>
      </div>
    </div>
  );
}

/** Lado direito da barra: paginação, "Atualizado há…" (14px) e o botão azul Atualizar 140×38. */
export function DireitaBarra({ pagina, porPagina, total, onIr, quando, carregando, onAtualizar }: {
  pagina: number; porPagina: number; total: number; onIr: (p: number) => void; quando: Date | null; carregando?: boolean; onAtualizar: () => void;
}) {
  return (
    <div className="ml-auto flex flex-wrap items-center gap-x-[35px] gap-y-3">
      <PaginacaoCamp pagina={pagina} porPagina={porPagina} total={total} onIr={onIr} />
      <div className="flex items-center gap-[24.5px]">
        {carregando ? <span className="text-[14px] text-[#b4b7bd]">Atualizando…</span> : <AtualizadoHa quando={quando} />}
        <button onClick={onAtualizar} disabled={carregando} className={btnPrincipal}>Atualizar</button>
      </div>
    </div>
  );
}
