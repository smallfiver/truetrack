'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronDown, Eye, EyeOff, Info, Pencil, RefreshCw } from 'lucide-react';
import { setModoResumo, useModoResumo } from './modoResumo';
import { OPCOES_PERIODO, lerCustom, rotuloPeriodo, usePeriodo } from '@/contexts/PeriodoContext';
import { useProduct } from '@/contexts/ProductContext';
import { fetchAuthJson } from '@/lib/auth';
import { caixaUtmify } from './HeroCard';

// Cartão "Resumo" do topo, igual ao da UTMify (REA 09/11/2026): título 18px/500, "Atualizado há X" 14px #b4b7bd, botão azul
// Atualizar 140×38 (medido no DOM de lá), linha de filtros (Período 3 col · Conta 2 · Fonte 2 · Plataforma 2 · Produto 3) com
// rótulo 12px em cima e caixas de 38px, borda #3b4253, cantos 5px; "Mais filtros" revela "Tipo de venda".
// Os filtros valem para o Resumo inteiro (cartões, funil e blocos): a tela junta `qs` do useFiltrosResumo() nas rotas.
// Ficam guardados nesta aba do navegador (sessionStorage): fechou a aba, voltam para "Qualquer".

type FiltrosUI = { conta: string; fonte: string; plataforma: string; tipo: string };
const VAZIO: FiltrosUI = { conta: '', fonte: '', plataforma: '', tipo: '' };
const CHAVE = 'truetrack_filtros_resumo';
let estado: FiltrosUI = VAZIO;
let lido = false;
const ouvintes = new Set<() => void>();
function ler(): FiltrosUI {
  if (!lido && typeof window !== 'undefined') {
    lido = true;
    try { estado = { ...VAZIO, ...JSON.parse(sessionStorage.getItem(CHAVE) || '{}') }; } catch { estado = VAZIO; }
  }
  return estado;
}
function gravar(novo: FiltrosUI) {
  estado = novo;
  try { sessionStorage.setItem(CHAVE, JSON.stringify(novo)); } catch { /* vale só nesta visita */ }
  ouvintes.forEach((f) => f());
}
const assinar = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

/** Filtros do cartão Resumo e o pedaço de query string que as rotas entendem (vazio sem filtro). */
export function useFiltrosResumo() {
  const filtros = useSyncExternalStore(assinar, ler, () => VAZIO);
  const qs = [
    filtros.conta && `&conta=${encodeURIComponent(filtros.conta)}`,
    filtros.fonte && `&fonte=${encodeURIComponent(filtros.fonte)}`,
    filtros.plataforma && `&plataforma_venda=${encodeURIComponent(filtros.plataforma)}`,
    filtros.tipo && `&tipo=${encodeURIComponent(filtros.tipo)}`,
  ].filter(Boolean).join('');
  return { filtros, qs, set: (k: keyof FiltrosUI, v: string) => gravar({ ...ler(), [k]: v }) };
}

type Opcoes = { contas: { id: string; nome: string; fonte: 'google' | 'tiktok' }[]; plataformas: string[] };
let opcoesCache: Promise<Opcoes> | null = null;
const FONTES: [string, string][] = [['google', 'Google Ads'], ['tiktok', 'TikTok Ads'], ['meta', 'Meta Ads'], ['sem', 'Sem campanha']];
const TIPOS: [string, string][] = [['front', 'Principal'], ['bump', 'Order bump'], ['upsell', 'Upsell'], ['downsell', 'Downsell']];
const nomePlataforma = (p: string) => ({ kirvano: 'Kirvano', perfectpay: 'PerfectPay', hotmart: 'Hotmart', kiwify: 'Kiwify', eduzz: 'Eduzz', monetizze: 'Monetizze', braip: 'Braip', ticto: 'Ticto', cartpanda: 'Cartpanda', yampi: 'Yampi', hubla: 'Hubla', stripe: 'Stripe' } as Record<string, string>)[p] || p.charAt(0).toUpperCase() + p.slice(1);

function haQuanto(ts: number, agora: number) {
  const m = Math.floor(Math.max(0, agora - ts) / 60_000);
  if (m < 1) return 'agora mesmo';
  if (m < 60) return `há ${m} ${m === 1 ? 'minuto' : 'minutos'}`;
  const h = Math.floor(m / 60);
  return `há ${h} ${h === 1 ? 'hora' : 'horas'}`;
}

const caixaSel = 'w-full h-[38px] pl-[14px] pr-9 rounded-[5px] bg-[#283046] border border-[#3b4253] text-[14px] text-[#d0d2d6] appearance-none cursor-pointer truncate focus:outline-none focus:border-[#005AE3] disabled:cursor-not-allowed';
const opt = 'bg-[#283046]';

function Filtro({ rotulo, dica, children, className }: { rotulo: string; dica?: string; children: React.ReactNode; className: string }) {
  return (
    <div className={`px-[14px] pt-3 lg:pt-0 ${className}`}>
      <label className="flex items-center gap-1 text-[12px] leading-[17.4px] text-[#d0d2d6] mb-1 whitespace-nowrap overflow-hidden text-ellipsis">
        {rotulo}{dica && <span title={dica} className="text-[#b4b7bd] cursor-help"><Info className="w-[15px] h-[15px]" /></span>}
      </label>
      <div className="relative">
        {children}
        <ChevronDown className="pointer-events-none absolute right-[14px] top-1/2 -translate-y-1/2 w-4 h-4 text-[#b4b7bd]" />
      </div>
    </div>
  );
}

export function CabecalhoResumo({ atualizadoEm, carregando, onAtualizar, produtoFixo, rodape }: {
  atualizadoEm: number | null; carregando?: boolean; onAtualizar: () => void;
  /** Dashboard de um produto: o filtro Produto mostra ele, travado. Sem isto, o filtro troca o produto do Resumo geral. */
  produtoFixo?: string;
  rodape?: React.ReactNode;
}) {
  const { periodo, setPeriodo } = usePeriodo();
  const { products, activeProductId, setActiveProductId } = useProduct();
  const { filtros, set } = useFiltrosResumo();
  const modo = useModoResumo();
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setAgora(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const [maisFiltros, setMaisFiltros] = useState(() => !!ler().tipo);
  const [opcoes, setOpcoes] = useState<Opcoes>({ contas: [], plataformas: [] });
  useEffect(() => {
    opcoesCache ??= fetchAuthJson<Opcoes>('/api/dashboard/resumo-extra?opcoes=1').catch(() => { opcoesCache = null; return { contas: [], plataformas: [] }; });
    let vivo = true;
    opcoesCache.then((o) => { if (vivo) setOpcoes({ contas: Array.isArray(o?.contas) ? o.contas : [], plataformas: Array.isArray(o?.plataformas) ? o.plataformas : [] }); });
    return () => { vivo = false; };
  }, []);
  const custom = !!lerCustom(periodo);
  // Conta escolhida que não está mais na lista (apagada) continua aparecendo, para dar para tirar o filtro.
  const contas = filtros.conta && !opcoes.contas.some((c) => c.id === filtros.conta) ? [...opcoes.contas, { id: filtros.conta, nome: filtros.conta, fonte: 'google' as const }] : opcoes.contas;
  const plataformas = filtros.plataforma && !opcoes.plataformas.includes(filtros.plataforma) ? [...opcoes.plataformas, filtros.plataforma] : opcoes.plataformas;

  return (
    <div className={caixaUtmify}>
      <div className="flex flex-col lg:flex-row lg:items-center justify-between items-start px-[14px] border-b border-[#3b4253]">
        <div className="flex items-center gap-[14px] mt-2 lg:my-[21px]">
          <h4 className="text-[18px] font-semibold lg:font-medium leading-[21.6px] text-[#d0d2d6]">Resumo</h4>
          {/* Olho e lápis do topo da UTMify: esconder os valores e editar as métricas (gaveta "Métricas Disponíveis"). */}
          <button type="button" onClick={() => setModoResumo({ ocultar: !modo.ocultar })} title={modo.ocultar ? 'Mostrar os valores' : 'Esconder os valores'} aria-pressed={modo.ocultar}
            className="w-[34px] h-[34px] flex items-center justify-center rounded-[5px] text-[#d0d2d6] hover:bg-white/5 cursor-pointer">
            {modo.ocultar ? <EyeOff className="w-[21px] h-[21px]" strokeWidth={1.75} /> : <Eye className="w-[21px] h-[21px]" strokeWidth={1.75} />}
          </button>
          <button type="button" onClick={() => setModoResumo({ editando: !modo.editando })} title="Editar as métricas deste dashboard" aria-pressed={modo.editando}
            className={`w-[34px] h-[34px] flex items-center justify-center rounded-[5px] cursor-pointer ${modo.editando ? 'bg-[#005AE3]/20 text-white' : 'text-[#d0d2d6] hover:bg-white/5'}`}>
            <Pencil className="w-[19px] h-[19px]" strokeWidth={1.75} />
          </button>
        </div>
        <div className="flex w-full lg:w-auto items-center justify-between lg:gap-[24.5px] my-3 lg:my-0">
          <span className="whitespace-nowrap text-[12px] md:text-[14px] text-[#b4b7bd]">{carregando ? 'Atualizando…' : atualizadoEm ? `Atualizado ${haQuanto(atualizadoEm, agora)}` : ''}</span>
          <button onClick={onAtualizar} disabled={carregando}
            className="w-[140px] h-[38px] flex items-center justify-center gap-2 px-[21px] rounded-[5px] bg-[#005AE3] border border-[#005AE3] text-white text-[14px] font-medium leading-[14px] cursor-pointer disabled:opacity-70 hover:shadow-[0_8px_25px_-8px_#005AE3]">
            {carregando && <RefreshCw className="w-[14px] h-[14px] animate-spin" />} Atualizar
          </button>
        </div>
      </div>
      <div className="flex flex-wrap mx-[3.2px] mt-0 lg:mt-[14px] mb-[21px]">
        <Filtro rotulo="Período de Visualização" dica="Período das vendas e do gasto mostrados no Resumo (horário de Brasília)." className="basis-1/2 md:basis-3/12">
          <select value={custom ? 'custom' : periodo} onChange={(e) => e.target.value !== 'custom' && setPeriodo(e.target.value)} aria-label="Período" className={caixaSel}>
            {OPCOES_PERIODO.map((o) => <option key={o.value} value={o.value} className={opt}>{o.label}</option>)}
            {custom && <option value="custom" className={opt}>{rotuloPeriodo(periodo)}</option>}
          </select>
        </Filtro>
        <Filtro rotulo="Conta de Anúncio" className="basis-1/2 md:basis-2/12">
          <select value={filtros.conta} onChange={(e) => set('conta', e.target.value)} aria-label="Conta de Anúncio" title="Gasto e vendas só das campanhas desta conta" className={caixaSel}>
            <option value="" className={opt}>Qualquer</option>
            {contas.map((c) => <option key={c.id} value={c.id} className={opt}>{c.nome}{c.fonte === 'tiktok' ? ' (TikTok)' : ''}</option>)}
          </select>
        </Filtro>
        <Filtro rotulo="Fonte de Tráfego" className="basis-1/2 md:basis-2/12">
          <select value={filtros.fonte} onChange={(e) => set('fonte', e.target.value)} aria-label="Fonte de Tráfego" title="Vendas e gasto de uma fonte só (o gasto da Meta não é lido pelo TrueTrack)" className={caixaSel}>
            <option value="" className={opt}>Qualquer</option>
            {FONTES.map(([v, l]) => <option key={v} value={v} className={opt}>{l}</option>)}
          </select>
        </Filtro>
        <Filtro rotulo="Plataforma" className="basis-1/2 md:basis-2/12">
          <select value={filtros.plataforma} onChange={(e) => set('plataforma', e.target.value)} aria-label="Plataforma" title="Plataforma de pagamento da venda (o gasto não muda: o anúncio não sabe a plataforma)" className={caixaSel}>
            <option value="" className={opt}>Qualquer</option>
            {plataformas.map((p) => <option key={p} value={p} className={opt}>{nomePlataforma(p)}</option>)}
          </select>
        </Filtro>
        <Filtro rotulo="Produto" className="basis-full md:basis-3/12">
          {produtoFixo ? (
            <select disabled title="Este dashboard é só deste produto" aria-label="Produto" className={caixaSel}><option>{produtoFixo}</option></select>
          ) : (
            <select value={activeProductId ?? ''} onChange={(e) => setActiveProductId(e.target.value || null)} aria-label="Produto" className={caixaSel}>
              <option value="" className={opt}>Qualquer</option>
              {products.map((p) => <option key={p.id} value={p.id} className={opt}>{p.short_label || p.name}</option>)}
            </select>
          )}
        </Filtro>
      </div>
      {maisFiltros && (
        <div className="flex flex-wrap mx-[3.2px] -mt-[7px] mb-[21px]">
          <Filtro rotulo="Tipo de venda" className="basis-1/2 md:basis-3/12">
            <select value={filtros.tipo} onChange={(e) => set('tipo', e.target.value)} aria-label="Tipo de venda" className={caixaSel}>
              <option value="" className={opt}>Qualquer</option>
              {TIPOS.map(([v, l]) => <option key={v} value={v} className={opt}>{l}</option>)}
            </select>
          </Filtro>
        </div>
      )}
      <div className="flex items-start justify-between gap-3 px-[17px] pb-[14px] -mt-[7px]">
        <div className="min-w-0 flex-1">{rodape}</div>
        <button type="button" onClick={() => setMaisFiltros((v) => !v)} className="shrink-0 flex items-center gap-1 text-[14px] text-[#b4b7bd] hover:text-white cursor-pointer">
          Mais filtros <ChevronDown className={`w-4 h-4 transition-transform ${maisFiltros ? 'rotate-180' : ''}`} />
        </button>
      </div>
    </div>
  );
}
