'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Info, Monitor, Pencil, RotateCcw, X } from 'lucide-react';
import { setModoResumo, useModoResumo } from './modoResumo';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, Tooltip, PieChart, Pie, Cell, CartesianGrid, LabelList, Legend, ComposedChart, Area, Line } from 'recharts';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { fetchAuthJson } from '@/lib/auth';
import { caixaUtmify, Dica, gradeUtmify, HeroCard, moedaU, pctU, posClasse, posEstilo, type Pos, type Span } from './HeroCard';

const MapaPaises = dynamic(() => import('./MapaPaises'), { ssr: false, loading: () => <div className="w-full h-full" /> });

// Blocos do Resumo que a UTMify tem (raio-X REA do PD15 e do DASH GERAL, 09/11/2026, referencia-utmify-layout.md §8), no desenho de
// lá: grade de 12 colunas, cartões #283046 com cantos 6px, títulos 18px/500, linhas "nome · valor · anel · %" com o % de ponto
// ("57.4%"), rosca de pagamento Pix #005ae3 / Cartão #42bced / Boleto #edc242 / Outros #ed4261, barras #005ae3, lucro por hora com
// prejuízo #e74c3c e o acumulado em linhas (Investimento laranja, Faturamento azul, Lucro verde).
// modo 'produto': posições exatas do PD15, com os cartões e o funil do painel do produto (injetados) nos lugares deles.
// modo 'geral': os blocos vêm depois dos cartões e do funil do DASH GERAL, sem posição fixa.
// Cada pessoa liga, desliga e reordena (fica no navegador); reordenou, a grade passa a fluir na ordem escolhida.
type Fatia = { chave: string; n: number; v: number };
type FatiaGeo = Fatia & { pais: string; estado?: string };
type Dados = {
  pagamento: Fatia[]; porProduto: Fatia[]; porFonte: Fatia[]; porPosicionamento: Fatia[]; porPais: Fatia[];
  porEstado?: FatiaGeo[]; porCidade?: FatiaGeo[];
  aprovacao: { metodo: string; aprovadas: number; tentativas: number; taxa: number | null }[];
  porHora: { hora: number; n: number; v: number; gasto: number }[]; porDiaSemana: { dia: number; n: number; v: number }[];
  lucroPorHora: { hora: number; faturamento: number; gasto: number; lucro: number }[];
  cartoes: { bruto: number; vendas: number; reembolsadas: number; chargeback: number; devolvidas: number; reembolsoPct: number; chargebackPct: number; arpu: number; imposto: number; taxas: number; despesas: number | null };
};
/** Onde o bloco fica: posição fixa (PD15) ou só o tamanho (grade fluindo). */
export type Lugar = { pos?: Pos; auto?: Span };
const METODO: Record<string, [string, string]> = { pix: ['Pix', '#005ae3'], cartao: ['Cartão', '#42bced'], boleto: ['Boleto', '#edc242'], outros: ['Outros', '#ed4261'] };
const SEMANA_UTMIFY = [1, 2, 3, 4, 5, 6, 0]; // lá a semana começa na segunda
const DIA = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sab'];
const SEM_DADO = 'O TrueTrack ainda não recebe esse dado.';
const VAZIO = 'Nenhuma venda por aqui';
const eixo = { fill: '#d0d2d6', fontSize: 12 };
const tip = { contentStyle: { background: '#283046', border: '1px solid #3b4253', borderRadius: 6, fontSize: 12 }, labelStyle: { color: '#d0d2d6' }, cursor: { fill: 'rgba(255,255,255,0.04)' } };
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
const nomesPais = (() => { try { return new Intl.DisplayNames(['pt-BR'], { type: 'region' }); } catch { return null; } })();
const nomePais = (iso: string) => { if (!/^[A-Z]{2}$/.test(iso)) return iso; try { return nomesPais?.of(iso) || iso; } catch { return iso; } };

function Caixa({ pos, auto, className = '', children }: Lugar & { className?: string; children: React.ReactNode }) {
  return <div className={`${caixaUtmify} ${posClasse} relative flex flex-col min-w-0 ${className}`} style={posEstilo(pos, auto)}>{children}</div>;
}
function Titulo({ texto, dica, children }: { texto: string; dica?: string; children?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 px-[21px] pt-[21px]">
      <h4 className="text-[18px] font-medium leading-[21.6px] text-[#d0d2d6]">{texto}</h4>
      <div className="flex items-center gap-[14px] shrink-0">{children}<Dica texto={dica} /></div>
    </div>
  );
}
/** Anel pequeno das listas (radialBar de 30px da UTMify): trilho escuro e arco azul na fração. */
function Anel({ p }: { p: number | null }) {
  const r = 10.5, c = 2 * Math.PI * r, f = p == null ? 0 : Math.max(0, Math.min(100, p)) / 100;
  return (
    <svg width="30" height="33" viewBox="0 0 30 33" className="shrink-0" aria-hidden="true">
      <circle cx="15" cy="16.5" r={r} fill="none" stroke="rgba(242,242,242,0.1)" strokeWidth="3.5" />
      {f > 0 && <circle cx="15" cy="16.5" r={r} fill="none" stroke="rgba(0,90,227,0.85)" strokeWidth="3.5" strokeDasharray={`${c * f} ${c}`} transform="rotate(-90 15 16.5)" strokeLinecap="round" />}
    </svg>
  );
}
function Linha({ nome, valor, p, onClick, aberto, sub }: { nome: string; valor?: string; p: number | null; onClick?: () => void; aberto?: boolean; sub?: boolean }) {
  return (
    <div className={`flex items-center justify-between gap-2 ${onClick ? 'cursor-pointer hover:bg-white/[0.03] -mx-1.5 px-1.5 rounded' : ''} ${sub ? 'pl-4' : ''}`} onClick={onClick}>
      <h6 className={`font-normal leading-[16.8px] min-w-0 break-words flex items-center gap-1 ${sub ? 'text-[13px] text-[#b4b7bd]' : 'text-[14px] text-[#d0d2d6]'}`} title={nome}>
        {onClick && (aberto ? <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#b4b7bd]" /> : <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#b4b7bd]" />)}
        <span className="min-w-0">{nome}</span>
      </h6>
      <div className="flex items-center shrink-0">
        {valor != null && <span className="min-w-[42px] mr-3 text-right text-[14px] font-medium text-[#d0d2d6] tabular-nums whitespace-nowrap">{valor}</span>}
        <Anel p={p} />
        <span className="w-[42px] ml-[11px] text-[14px] font-medium text-[#d0d2d6] tabular-nums whitespace-nowrap">{p == null ? 'N/A' : pctU(p)}</span>
      </div>
    </div>
  );
}
function Lista({ titulo, fatias, valor, dica, pos, auto }: Lugar & { titulo: string; fatias: Fatia[]; valor: boolean; dica?: string }) {
  const total = fatias.reduce((a, f) => a + (valor ? f.v : f.n), 0);
  return (
    <Caixa pos={pos} auto={auto} className="pb-[10px]">
      <Titulo texto={titulo} dica={dica} />
      <div className="px-[21px] pt-[4px] mt-[17.5px] space-y-3 overflow-auto flex-1">
        {fatias.length === 0 && <p className="text-[14px] text-[#b4b7bd]">{VAZIO}</p>}
        {fatias.map((f) => <Linha key={f.chave} nome={f.chave} valor={valor ? moedaU(f.v) : String(f.n)} p={total > 0 ? ((valor ? f.v : f.n) / total) * 100 : 0} />)}
      </div>
    </Caixa>
  );
}

// Vendas por País: abas Ranking | Mapa como na UTMify. A mais (o dono pediu): clicar num país abre os estados e as cidades com venda.
function BlocoPais({ d, pos, auto }: Lugar & { d: Dados }) {
  const [aba, setAba] = useState<'ranking' | 'mapa'>('mapa');
  const [sel, setSel] = useState<string | null>(null);
  const total = d.porPais.reduce((a, f) => a + f.n, 0);
  const semPais = d.porPais.find((f) => f.chave === '(sem informação)')?.n ?? 0;
  const paises = useMemo(() => d.porPais.filter((f) => f.chave !== '(sem informação)').sort((a, b) => b.n - a.n || b.v - a.v), [d.porPais]);
  const vendas = useMemo(() => new Map(paises.map((f) => [f.chave, f.n])), [paises]);
  const pp = (n: number) => (total > 0 ? (n / total) * 100 : 0);
  const estados = (iso: string) => (d.porEstado ?? []).filter((f) => f.pais === iso);
  const cidades = (iso: string) => (d.porCidade ?? []).filter((f) => f.pais === iso);
  const detalhe = sel ? paises.find((f) => f.chave === sel) : null;
  const vidro = 'absolute rounded-[12px] px-[12px] py-[14px] border backdrop-blur-[6px] shadow-[0_10px_30px_rgba(0,0,0,0.25)] bg-slate-900/90 border-slate-700 text-slate-200';
  const botaoAba = (k: 'ranking' | 'mapa', l: string) => (
    <button type="button" onClick={() => setAba(k)} aria-pressed={aba === k} className={`pb-[2px] border-b-2 text-[14px] font-bold cursor-pointer ${aba === k ? 'border-[#005AE3] text-[#d0d2d6]' : 'border-transparent text-[#b4b7bd] hover:text-white'}`}>{l}</button>
  );
  const subLista = (iso: string) => {
    const es = estados(iso), cs = cidades(iso), n = vendas.get(iso) ?? 0;
    return (
      <div className="space-y-2 pt-2">
        {es.length > 0 && <p className="text-[11px] uppercase tracking-wide text-[#676d7d] pl-4">Estados / regiões</p>}
        {es.slice(0, 10).map((f) => <Linha key={`e${f.chave}`} sub nome={f.chave} valor={String(f.n)} p={n ? (f.n / n) * 100 : 0} />)}
        {cs.length > 0 && <p className="text-[11px] uppercase tracking-wide text-[#676d7d] pl-4 pt-1">Cidades</p>}
        {cs.slice(0, 10).map((f) => <Linha key={`c${f.estado}|${f.chave}`} sub nome={f.estado && f.chave !== '(sem cidade)' ? `${f.chave} · ${f.estado}` : f.chave} valor={String(f.n)} p={n ? (f.n / n) * 100 : 0} />)}
      </div>
    );
  };
  return (
    <Caixa pos={pos} auto={auto} className="pb-[10px] overflow-hidden">
      <Titulo texto="Vendas por País" dica={aba === 'ranking' ? 'País da visita (ou do comprador, quando a visita não tem). Clique num país para ver estados e cidades.' : undefined}>
        {botaoAba('ranking', 'Ranking')}{botaoAba('mapa', 'Mapa')}
      </Titulo>
      {aba === 'ranking' ? (
        <div className="px-[21px] pt-[4px] mt-[17.5px] space-y-3 overflow-auto flex-1">
          {paises.length === 0 && <p className="text-[14px] text-[#b4b7bd]">{VAZIO}</p>}
          {paises.map((f) => (
            <div key={f.chave}>
              <Linha nome={nomePais(f.chave)} valor={String(f.n)} p={pp(f.n)} onClick={() => setSel(sel === f.chave ? null : f.chave)} aberto={sel === f.chave} />
              {sel === f.chave && subLista(f.chave)}
            </div>
          ))}
          {semPais > 0 && <Linha nome="Sem país" valor={String(semPais)} p={pp(semPais)} />}
        </div>
      ) : (
        <div className="relative flex-1 min-h-[320px]">
          <div className="mx-[14px] mt-[17.5px] overflow-hidden"><div className="relative w-full aspect-[1000/394]">
            <MapaPaises vendas={vendas} selecionado={sel} onSelecionar={setSel} />
          </div></div>
          {detalhe && (
            <div className={`${vidro} z-20 top-3 left-3 max-w-[min(260px,calc(100%-24px))] max-h-[calc(100%-24px)] overflow-auto`} role="dialog" aria-label={`Detalhes de vendas em ${nomePais(detalhe.chave)}`}>
              <div className="flex items-start justify-between mb-3 gap-3">
                <h3 className="text-base sm:text-lg font-bold truncate">{nomePais(detalhe.chave)}</h3>
                <button type="button" onClick={() => setSel(null)} aria-label="Fechar" className="shrink-0 text-slate-400 hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
              </div>
              <div className="space-y-2 text-[11px] sm:text-xs">
                <div className="flex items-center justify-between gap-2"><span className="text-[12px] opacity-80">Total de vendas</span><span className="font-extrabold text-sky-400 text-base sm:text-lg">{detalhe.n}</span></div>
                <div className="flex items-center justify-between gap-2"><span className="text-[12px] opacity-80">Participação</span><span className="font-extrabold text-emerald-500 text-base sm:text-lg">{pctU(pp(detalhe.n))}</span></div>
                <div className="flex items-center justify-between gap-2"><span className="text-[12px] opacity-80">Faturamento</span><span className="font-bold">{moedaU(detalhe.v)}</span></div>
                {estados(detalhe.chave).filter((f) => f.chave !== '(sem estado)').length > 0 && <p className="text-[10px] uppercase tracking-wide opacity-60 pt-2 border-t border-slate-700">Estados</p>}
                {estados(detalhe.chave).filter((f) => f.chave !== '(sem estado)').slice(0, 6).map((f) => (
                  <div key={f.chave} className="flex items-center justify-between gap-2"><span className="opacity-80 truncate">{f.chave}</span><span className="font-bold">{f.n}</span></div>
                ))}
                {cidades(detalhe.chave).filter((f) => f.chave !== '(sem cidade)').length > 0 && <p className="text-[10px] uppercase tracking-wide opacity-60 pt-2 border-t border-slate-700">Cidades</p>}
                {cidades(detalhe.chave).filter((f) => f.chave !== '(sem cidade)').slice(0, 6).map((f) => (
                  <div key={`${f.estado}|${f.chave}`} className="flex items-center justify-between gap-2"><span className="opacity-80 truncate">{f.chave}</span><span className="font-bold">{f.n}</span></div>
                ))}
              </div>
            </div>
          )}
          <div className={`${vidro} left-3 bottom-3 max-w-[55%]`}>
            <div className="flex items-center gap-1 text-[10.5px]"><span className="text-sky-500 shrink-0"><Info className="w-5 h-5" /></span><span>Clique nos marcadores para ver as métricas</span></div>
          </div>
          <div className={`${vidro} right-3 bottom-3 text-right`}>
            <div className="text-[12px] opacity-75 mb-1">Vendas sem país</div>
            <div className="flex items-baseline gap-2"><span className="text-xl sm:text-2xl font-bold">N/A = {semPais}</span><span className="text-sky-400 text-[14px]">{pctU(pp(semPais))}</span></div>
          </div>
        </div>
      )}
    </Caixa>
  );
}

/** Rótulo em cima da barra numa linha só (o padrão do gráfico quebra "R$ -70,00" em duas). */
function RotuloSemQuebra(p: { x?: unknown; y?: unknown; width?: unknown; height?: unknown; value?: unknown }) {
  if (!p.value) return null;
  const x = Number(p.x) + Number(p.width) / 2, y = Number(p.y), h = Number(p.height);
  return <text x={x} y={h < 0 ? y - h + 14 : y - 6} textAnchor="middle" fill="#b4b7bd" fontSize={12}>{String(p.value)}</text>;
}

type Bloco = { id: string; titulo: string; w: number; h: number; pd15?: Pos; padrao: boolean; slot?: boolean; render: (d: Dados, l: Lugar) => React.ReactNode };
const cartao = (titulo: string, valor: (d: Dados) => string, dica?: string): Bloco['render'] => function render(d, l) { return <HeroCard {...l} title={titulo} value={valor(d)} dica={dica} />; };
const nd = (t: string, pd15: Pos): Bloco => ({ id: `nd:${t}`, titulo: t, w: pd15[2], h: pd15[3], pd15, padrao: false, render: (_d, l) => <HeroCard {...l} title={t} value="N/A" dica={SEM_DADO} /> });
const slot = (id: string, titulo: string, pd15: Pos): Bloco => ({ id, titulo, w: pd15[2], h: pd15[3], pd15, padrao: true, slot: true, render: () => null });
const bloco = (id: string, titulo: string, pd15: Pos, render: Bloco['render']): Bloco => ({ id, titulo, w: pd15[2], h: pd15[3], pd15, padrao: true, render });

// Ordem e posições do PD15 (gridstack: coluna, linha, largura, altura). "slot" = cartão/funil que vem do painel do produto.
const BLOCOS: Bloco[] = [
  slot('liquido', 'Faturamento Líquido', [0, 0, 4, 1]), slot('gasto', 'Gastos com anúncios', [4, 0, 3, 1]), slot('roas', 'ROAS', [7, 0, 2, 1]), slot('lucro', 'Lucro', [9, 0, 3, 1]),
  slot('bruto', 'Faturamento Bruto', [0, 1, 4, 1]), slot('pendentes', 'Vendas Pendentes', [4, 1, 3, 1]), slot('roi', 'ROI', [7, 1, 2, 1]), nd('Taxa de Churn', [9, 1, 3, 1]),
  bloco('porProduto', 'Vendas por Produto (quantidade)', [0, 2, 4, 3], (d, l) => <Lista {...l} titulo="Vendas por Produto" fatias={[...d.porProduto].sort((a, b) => b.n - a.n)} valor={false} dica="Quantidade de vendas aprovadas de cada produto (bump e upsell contam como item)." />),
  bloco('reembolsadas', 'Vendas Reembolsadas', [4, 2, 3, 1], cartao('Vendas Reembolsadas', (d) => moedaU(d.cartoes.reembolsadas))),
  slot('margem', 'Margem', [7, 2, 2, 1]),
  bloco('custos', 'Custos de Produto', [9, 2, 3, 1], cartao('Custos de Produto', () => moedaU(0), 'Custo de produto ainda não é cadastrado no TrueTrack.')),
  bloco('imposto', 'Imposto sobre vendas', [4, 3, 3, 1], cartao('Imposto sobre vendas', (d) => moedaU(d.cartoes.imposto), 'Imposto cadastrado na aba Taxas sobre o faturamento.')),
  bloco('reembolsoPct', 'Reembolso (%)', [7, 3, 2, 1], cartao('Reembolso', (d) => pctU(d.cartoes.reembolsoPct), 'Reembolsos ÷ vendas aprovadas.')),
  bloco('arpu', 'ARPU', [9, 3, 3, 1], cartao('ARPU', (d) => moedaU(d.cartoes.arpu), 'Faturamento bruto ÷ clientes únicos.')),
  bloco('devolvidas', 'Vendas devolvidas', [4, 4, 3, 1], cartao('Vendas devolvidas', (d) => moedaU(d.cartoes.devolvidas), 'Pedidos cancelados no período.')),
  bloco('chargebackPct', 'Chargeback (%)', [7, 4, 2, 1], cartao('Chargeback', (d) => pctU(d.cartoes.chargebackPct), 'Chargebacks ÷ vendas aprovadas.')),
  slot('taxas', 'Taxas', [9, 4, 3, 1]),
  bloco('pagamento', 'Vendas por Pagamento', [0, 5, 4, 3], (d, l) => {
    const total = d.pagamento.reduce((a, f) => a + f.n, 0);
    const comVenda = d.pagamento.filter((f) => f.n > 0);
    const fatias = comVenda.length ? comVenda : [{ chave: 'vazio', n: 1, v: 0 }];
    return (
      <Caixa {...l}>
        <Titulo texto="Vendas por Pagamento" dica="Vendas aprovadas por forma de pagamento." />
        <div className="flex-1 flex flex-col justify-center px-[21px] pb-[21px] pt-[10.5px]">
          <div className="relative h-[190px]">
            <ResponsiveContainer><PieChart><Pie data={fatias} dataKey="n" nameKey="chave" innerRadius="68%" outerRadius="100%" startAngle={90} endAngle={-270} stroke="#fff" strokeWidth={comVenda.length > 1 ? 1 : 0} isAnimationActive={false} labelLine={false}
              label={comVenda.length ? (p: { cx?: number; cy?: number; midAngle?: number; innerRadius?: number; outerRadius?: number; percent?: number }) => {
                const r = ((p.innerRadius ?? 0) + (p.outerRadius ?? 0)) / 2, a = (-(p.midAngle ?? 0) * Math.PI) / 180;
                return <text x={(p.cx ?? 0) + r * Math.cos(a)} y={(p.cy ?? 0) + r * Math.sin(a)} fill="#fff" fontSize={12} textAnchor="middle" dominantBaseline="central">{`${Math.round((p.percent ?? 0) * 100)}%`}</text>;
              } : false}>
              {fatias.map((f) => <Cell key={f.chave} fill={METODO[f.chave]?.[1] || '#3b4253'} />)}
            </Pie></PieChart></ResponsiveContainer>
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none"><span className="text-[21px] text-[#b4b7bd] leading-[30px]">Total</span><span className="text-[21px] text-white leading-[30px] tabular-nums">{total}</span></div>
          </div>
          <div className="flex flex-wrap justify-center gap-x-[30px] gap-y-2 mt-4 text-[14px] text-[#b4b7bd]">
            {d.pagamento.map((f) => <span key={f.chave} className="flex items-center gap-[5px]" title={`${f.n} venda(s) · ${total ? pctU((f.n / total) * 100) : '0.0%'}`}><span className="w-3 h-3 rounded-full" style={{ background: METODO[f.chave]?.[1] }} />{METODO[f.chave]?.[0]}</span>)}
          </div>
        </div>
      </Caixa>
    );
  }),
  bloco('porFonte', 'Vendas por Fonte', [4, 5, 5, 2], (d, l) => <Lista {...l} titulo="Vendas por Fonte" fatias={[...d.porFonte].sort((a, b) => b.n - a.n)} valor={false} dica="utm_source (no padrão do TrueTrack, o apelido da conta)." />),
  bloco('chargebackV', 'Vendas chargeback', [9, 5, 3, 1], cartao('Vendas chargeback', (d) => moedaU(d.cartoes.chargeback))),
  bloco('aprovacao', 'Taxa de Aprovação', [9, 6, 3, 2], (d, l) => (
    <Caixa {...l} className="pb-[21px]">
      <Titulo texto="Taxa de Aprovação" dica="Cartão e boleto: aprovadas ÷ (aprovadas + recusadas). Pix: pagos ÷ Pix gerados." />
      <div className="px-[21px] pt-[4px] mt-[14px] space-y-3 overflow-auto flex-1">
        {(['cartao', 'pix', 'boleto'] as const).map((m) => <Linha key={m} nome={METODO[m][0]} p={d.aprovacao.find((x) => x.metodo === m)?.taxa ?? null} />)}
      </div>
    </Caixa>
  )),
  nd('Vendas por Src', [4, 7, 5, 2]),
  bloco('porProdutoValor', 'Vendas por Produto (valor)', [0, 8, 4, 2], (d, l) => <Lista {...l} titulo="Vendas por Produto" fatias={d.porProduto} valor dica="Faturamento de cada produto no período." />),
  bloco('despesas', 'Despesas adicionais', [9, 8, 3, 1], cartao('Despesas adicionais', (d) => (d.cartoes.despesas == null ? 'N/A' : moedaU(d.cartoes.despesas)), 'Despesas da aba Despesas no período (a despesa geral da empresa não é dividida por produto).')),
  bloco('porPais', 'Vendas por País', [4, 9, 5, 4], (d, l) => <BlocoPais d={d} {...l} />),
  slot('cpa', 'CPA', [9, 9, 3, 1]),
  bloco('porPosicionamento', 'Vendas por Posicionamento', [0, 10, 4, 2], (d, l) => <Lista {...l} titulo="Vendas por Posicionamento" fatias={[...d.porPosicionamento].sort((a, b) => b.n - a.n)} valor={false} dica="Onde o anúncio apareceu (ex.: youtube.com), tirado do utm_term." />),
  nd('Conversas', [9, 10, 2, 1]), nd('Custo por Conversa', [9, 11, 3, 1]), nd('MRR', [0, 12, 3, 1]), nd('Leads', [9, 12, 3, 1]),
  bloco('porHora', 'Vendas por Horário', [0, 13, 12, 3], (d, l) => {
    const total = d.porHora.reduce((a, h) => a + h.n, 0), max = Math.max(...d.porHora.map((h) => h.n));
    return (
      <Caixa {...l}>
        <Titulo texto="Vendas por Horário" dica="Vendas aprovadas em cada hora do dia (horário de Brasília). Em cima da barra maior, a fatia dela no total." />
        <div className="flex-1 min-h-[239px] px-[21px] pb-[21px] pt-[10.5px]"><ResponsiveContainer><BarChart data={d.porHora.map((h) => ({ ...h, rot: hh(h.hora), lab: h.n === max && max > 0 ? pctU((h.n / total) * 100) : '' }))} margin={{ top: 22, right: 0, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#3b4253" vertical={false} /><XAxis dataKey="rot" tick={eixo} interval={0} tickLine={false} axisLine={{ stroke: '#3b4253' }} /><YAxis hide allowDecimals={false} />
          <Tooltip {...tip} formatter={(v) => [v as number, 'Vendas']} /><Bar dataKey="n" fill="rgba(0,90,227,0.85)" maxBarSize={20}><LabelList dataKey="lab" position="top" fill="#b4b7bd" fontSize={12} /></Bar>
        </BarChart></ResponsiveContainer></div>
      </Caixa>
    );
  }),
  bloco('porDiaSemana', 'Vendas por Dia da Semana', [0, 16, 4, 3], (d, l) => {
    const total = d.porDiaSemana.reduce((a, h) => a + h.n, 0), max = Math.max(...d.porDiaSemana.map((h) => h.n));
    const dados = SEMANA_UTMIFY.map((i) => d.porDiaSemana.find((x) => x.dia === i) ?? { dia: i, n: 0, v: 0 }).map((x) => ({ ...x, rot: DIA[x.dia], lab: x.n === max && max > 0 ? pctU((x.n / total) * 100) : '' }));
    return (
      <Caixa {...l}>
        <Titulo texto="Vendas por Dia da Semana" dica="Vendas aprovadas por dia da semana (horário de Brasília)." />
        <div className="flex-1 min-h-[239px] px-[21px] pb-[21px] pt-[10.5px]"><ResponsiveContainer><BarChart data={dados} margin={{ top: 22, right: 0, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#3b4253" vertical={false} /><XAxis dataKey="rot" tick={eixo} tickLine={false} axisLine={{ stroke: '#3b4253' }} /><YAxis hide allowDecimals={false} />
          <Tooltip {...tip} formatter={(v) => [v as number, 'Vendas']} /><Bar dataKey="n" fill="rgba(0,90,227,0.85)" maxBarSize={20}><LabelList dataKey="lab" position="top" fill="#6e6b7b" fontSize={12} /></Bar>
        </BarChart></ResponsiveContainer></div>
      </Caixa>
    );
  }),
  bloco('impostoTotal', 'Imposto total', [4, 16, 3, 1], cartao('Imposto total', (d) => moedaU(d.cartoes.imposto))),
  nd('Custo por Lead', [9, 16, 3, 1]), nd('ARPU (Recorrência)', [6, 17, 3, 1]), nd('Imposto Meta Ads', [9, 17, 3, 1]),
  slot('funil', 'Funil de Conversão', [0, 19, 7, 4]),
  bloco('lucroPorHora', 'Lucro por Horário', [0, 23, 12, 3], (d, l) => {
    const dados = d.porHora.map((h) => { const x = h.v - h.gasto; return { rot: hh(h.hora), lucro: x > 0 ? x : 0, prejuizo: x < 0 ? x : 0, labMais: x > 0 ? moedaU(x) : '', labMenos: x < 0 ? moedaU(x) : '' }; });
    return (
      <Caixa {...l}>
        <Titulo texto="Lucro por Horário" dica="Faturamento − gasto com anúncios em cada hora (horário de Brasília)." />
        <div className="flex-1 min-h-[233px] px-[21px] pb-[21px] pt-[10.5px]"><ResponsiveContainer><BarChart data={dados} stackOffset="sign" margin={{ top: 18, right: 0, left: 0, bottom: 0 }}>
          <CartesianGrid stroke="#3b4253" vertical={false} /><XAxis dataKey="rot" tick={eixo} interval={0} tickLine={false} axisLine={{ stroke: '#3b4253' }} /><YAxis hide />
          <Legend itemSorter={null} verticalAlign="top" align="center" iconType="circle" iconSize={12} wrapperStyle={{ fontSize: 14, top: -6 }} formatter={(v) => <span className="text-[#b4b7bd]">{v}</span>} />
          <Tooltip {...tip} formatter={(v, n) => [moedaU(Number(v)), n]} />
          <Bar dataKey="lucro" name="Lucro +" stackId="l" fill="#005ae3" maxBarSize={20}><LabelList dataKey="labMais" content={RotuloSemQuebra} /></Bar>
          <Bar dataKey="prejuizo" name="Prejuízo −" stackId="l" fill="#e74c3c" maxBarSize={20}><LabelList dataKey="labMenos" content={RotuloSemQuebra} /></Bar>
        </BarChart></ResponsiveContainer></div>
      </Caixa>
    );
  }),
  bloco('acumulado', 'Faturamento x Investimento x Lucro por Hora (acumulado)', [0, 26, 12, 4], (d, l) => (
    <Caixa {...l}>
      <Titulo texto="Faturamento x Investimento x Lucro por Hora (acumulado)." dica="Soma do começo do dia até cada hora: faturamento bruto, gasto com anúncios e a diferença." />
      <div className="flex-1 min-h-[350px] px-[21px] pb-[21px] pt-[10.5px]"><ResponsiveContainer><ComposedChart data={d.lucroPorHora.map((h) => ({ ...h, rot: hh(h.hora) }))} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
        <CartesianGrid stroke="#3b4253" vertical={false} /><XAxis dataKey="rot" tick={{ ...eixo, fontSize: 11 }} interval={0} tickLine={false} axisLine={{ stroke: '#3b4253' }} />
        <YAxis tick={{ fill: '#b4b7bd', fontSize: 12 }} width={84} tickFormatter={(v: number) => moedaU(v)} axisLine={false} tickLine={false} />
        <Legend itemSorter={null} verticalAlign="top" align="center" iconType="square" iconSize={14} wrapperStyle={{ fontSize: 12, paddingBottom: 12 }} formatter={(v) => <span className="text-[#d0d2d6] font-medium">{v}</span>} />
        <Tooltip {...tip} formatter={(v, n) => [moedaU(Number(v)), n]} />
        <Area dataKey="gasto" name="Investimento" stroke="#f59e0b" fill="#f59e0b" fillOpacity={0.12} strokeWidth={2} dot={{ r: 2.5, fill: '#f59e0b' }} />
        <Area dataKey="faturamento" name="Faturamento" stroke="#3b82f6" fill="#3b82f6" fillOpacity={0.12} strokeWidth={2} dot={{ r: 2.5, fill: '#3b82f6' }} />
        <Line dataKey="lucro" name="Lucro" stroke="#10b981" strokeWidth={2} dot={{ r: 2.5, fill: '#10b981' }} />
      </ComposedChart></ResponsiveContainer></div>
    </Caixa>
  )),
  nd('Take Rate de Plano', [0, 30, 3, 1]), nd('ARR', [3, 30, 3, 1]), nd('Assinantes Ativos', [3, 31, 3, 1]),
];
type Pref = { ordem: string[]; ligados: Record<string, boolean> };
// Grupos da gaveta "Métricas Disponíveis" da UTMify.
const GRUPOS = [['geral', 'Geral'], ['graficos', 'Gráficos Avançados'], ['impostos', 'Impostos'], ['whatsapp', 'WhatsApp'], ['recorrencia', 'Métricas de recorrência']] as const;
function grupoDe(b: Bloco): (typeof GRUPOS)[number][0] {
  if (/imposto/i.test(b.id + b.titulo)) return 'impostos';
  if (/Conversa|Lead/.test(b.titulo)) return 'whatsapp';
  if (/MRR|ARR|Recorrência|Churn|Take Rate|Assinantes/.test(b.titulo)) return 'recorrencia';
  return b.h > 1 || b.w > 4 ? 'graficos' : 'geral';
}

export function ResumoUtmifyBlocos({ filtro, modo = 'geral', injetados }: {
  filtro: string; modo?: 'geral' | 'produto';
  /** Cartões e funil do painel do produto que entram na grade nos lugares do PD15 (só no modo 'produto'). */
  injetados?: Record<string, ((l: Lugar) => React.ReactNode) | null>;
}) {
  const chave = modo === 'produto' ? 'resumo-utmify-blocos:produto' : 'resumo-utmify-blocos';
  const temSlot = (id: string) => !!injetados?.[id];
  const blocos = BLOCOS.filter((b) => (b.slot ? modo === 'produto' && temSlot(b.id) : true));
  // No produto, como no PD15, tudo aparece (até os N/A); no geral, só o que o TrueTrack tem.
  const padraoLigado = (b: Bloco) => modo === 'produto' || b.padrao;
  const { query } = usePeriodo();
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [pref, setPref] = useState<Pref | null>(null);
  useEffect(() => { try { const s = JSON.parse(localStorage.getItem(chave) || 'null'); if (s?.ordem) setPref(s); } catch { /* sem preferência salva */ } }, [chave]);
  useEffect(() => {
    setErro(null);
    fetchAuthJson<Dados>(`/api/dashboard/resumo-extra?${query}${filtro}`).then(setD).catch((e) => setErro(String(e?.message || e)));
  }, [query, filtro]);
  const ids = blocos.map((b) => b.id);
  // Lápis do topo (modo de edição da UTMify): mexe num rascunho; Salvar grava, Cancelar descarta, Redefinir volta ao de fábrica.
  const { editando } = useModoResumo();
  const [rascunho, setRascunho] = useState<Pref | null>(null);
  const [gruposAbertos, setGruposAbertos] = useState<Record<string, boolean>>({});
  const atual = editando ? rascunho : pref;
  const ordem = atual ? [...atual.ordem.filter((id) => ids.includes(id)), ...ids.filter((id) => !atual.ordem.includes(id))] : ids;
  const ligado = (b: Bloco) => atual?.ligados[b.id] ?? padraoLigado(b);
  const mover = (id: string, dir: -1 | 1) => { const o = [...ordem]; const i = o.indexOf(id); const j = i + dir; if (j < 0 || j >= o.length) return; [o[i], o[j]] = [o[j], o[i]]; setRascunho({ ordem: o, ligados: atual?.ligados ?? {} }); };
  const alternar = (b: Bloco) => setRascunho({ ordem, ligados: { ...(atual?.ligados ?? {}), [b.id]: !ligado(b) } });
  const sair = () => { setRascunho(null); setModoResumo({ editando: false }); };
  const salvar = () => {
    setPref(rascunho);
    try { if (rascunho) localStorage.setItem(chave, JSON.stringify(rascunho)); else localStorage.removeItem(chave); } catch { /* vale só nesta visita */ }
    sair();
  };
  useEffect(() => { if (editando) setRascunho(pref); }, [editando]); // eslint-disable-line react-hooks/exhaustive-deps
  const visiveis = ordem.map((id) => blocos.find((b) => b.id === id)!).filter(ligado);
  // Posição exata do PD15 só enquanto a ordem é a de fábrica; reordenou, a grade flui (sem buracos) na ordem da pessoa.
  const fixo = modo === 'produto' && ordem.join() === ids.join();
  const lugar = (b: Bloco): Lugar => (fixo ? { pos: b.pd15 } : { auto: { w: b.w, h: b.h } });

  return (
    <section className="space-y-4">
      {editando && (
        <>
          {/* Faixa de edição da UTMify: "Você está editando esse dashboard" + Redefinir · Cancelar · Salvar. */}
          <div className="sticky top-2 z-40 flex flex-wrap items-center justify-between gap-3 px-[21px] py-[14px] rounded-[6px] bg-[#45558a] shadow-[0_4px_24px_0_rgba(34,41,47,0.24)]">
            <span className="flex items-center gap-2 text-[14px] font-medium text-white"><Pencil className="w-4 h-4" /> Você está editando esse dashboard para: <Monitor className="w-4 h-4 ml-1" /> Desktop</span>
            <div className="flex items-center gap-4">
              <button type="button" onClick={() => setRascunho(null)} className="flex items-center gap-1.5 text-[14px] font-medium text-white hover:underline cursor-pointer"><RotateCcw className="w-4 h-4" /> Redefinir configurações</button>
              <button type="button" onClick={sair} className="h-[38px] px-[21px] rounded-[5px] border border-white text-white text-[14px] font-medium hover:bg-white/10 cursor-pointer">Cancelar</button>
              <button type="button" onClick={salvar} className="h-[38px] px-[21px] rounded-[5px] bg-white text-[#283046] text-[14px] font-medium hover:bg-white/90 cursor-pointer">Salvar</button>
            </div>
          </div>
          {/* Gaveta "Métricas Disponíveis" (por cima do menu, como lá): grupos que abrem e fecham; ligar/desligar e mudar a ordem. */}
          <aside className="fixed left-0 top-0 bottom-0 z-50 w-[260px] bg-[#283046] shadow-2xl overflow-y-auto" aria-label="Métricas Disponíveis">
            <div className="flex items-center justify-between px-[17px] h-[52px] border-b border-[#3b4253]">
              <h3 className="text-[20px] font-medium text-[#d0d2d6]">Métricas Disponíveis</h3>
              <button type="button" onClick={sair} aria-label="Fechar sem salvar" className="text-[#b4b7bd] hover:text-white cursor-pointer"><X className="w-5 h-5" /></button>
            </div>
            <div className="px-[17px] pb-6">
              {GRUPOS.map(([g, nome]) => {
                const itens = ordem.map((id) => blocos.find((b) => b.id === id)!).filter((b) => grupoDe(b) === g);
                if (!itens.length) return null;
                const aberto = gruposAbertos[g] ?? false;
                return (
                  <div key={g} className="border-b border-[#3b4253]">
                    <button type="button" onClick={() => setGruposAbertos({ ...gruposAbertos, [g]: !aberto })} className="w-full flex items-center gap-2 py-[13px] text-left text-[17px] font-medium text-[#d0d2d6] cursor-pointer">
                      <ChevronDown className={`w-4 h-4 text-[#b4b7bd] transition-transform ${aberto ? '' : '-rotate-90'}`} />{nome}
                      <span className="ml-auto text-[12px] text-[#676d7d]">{itens.filter(ligado).length}/{itens.length}</span>
                    </button>
                    {aberto && (
                      <div className="pb-3 space-y-0.5">
                        {itens.map((b) => { const i = ordem.indexOf(b.id); return (
                          <div key={b.id} className="flex items-center gap-2 py-1">
                            <div className="flex flex-col"><button type="button" onClick={() => mover(b.id, -1)} disabled={i === 0} className="text-[#676d7d] hover:text-white disabled:opacity-20 cursor-pointer" aria-label="Subir"><ArrowUp className="w-3 h-3" /></button><button type="button" onClick={() => mover(b.id, 1)} disabled={i === ordem.length - 1} className="text-[#676d7d] hover:text-white disabled:opacity-20 cursor-pointer" aria-label="Descer"><ArrowDown className="w-3 h-3" /></button></div>
                            <label className="flex items-center gap-2 text-[13px] text-[#d0d2d6] cursor-pointer flex-1 min-w-0"><input type="checkbox" checked={ligado(b)} onChange={() => alternar(b)} className="accent-[#005AE3] shrink-0" /><span className="truncate">{b.titulo}</span>{b.id.startsWith('nd:') && <span className="text-[10px] text-[#676d7d] shrink-0">(sem dado)</span>}</label>
                          </div>
                        ); })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </aside>
        </>
      )}
      {erro && <p className="text-sm text-[#EA5455]">{erro}</p>}
      {!d && !erro && <p className="text-xs text-[#676d7d]">Carregando…</p>}
      {/* Os cartões do produto (slots) já têm o dado deles: aparecem sem esperar os blocos extras chegarem. */}
      {(d || modo === 'produto') && (
        <div className={`${gradeUtmify} ${fixo ? '' : 'lg:grid-flow-row-dense'} ${editando ? '[&>*]:outline [&>*]:outline-1 [&>*]:outline-white/70' : ''}`}>
          {visiveis.map((b) => <Fragment key={b.id}>{b.slot ? injetados?.[b.id]?.(lugar(b)) : d ? b.render(d, lugar(b)) : null}</Fragment>)}
        </div>
      )}
    </section>
  );
}
