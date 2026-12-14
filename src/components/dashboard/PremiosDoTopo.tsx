'use client';

import { useEffect, useRef, useState } from 'react';
import { Trophy, Lock, Check, Download, Pencil, Plus, X, RotateCcw } from 'lucide-react';
import { Modal } from '@/components/ui/Modal';
import { Dica } from '@/components/dashboard/PecasUtmify';
import { fetchAuthJson } from '@/lib/auth';
import { formatCurrency } from '@/lib/utils';

// "Prêmios" do topo, igual à UTMify (troféu, ⓘ, "R$ 5,4M / R$ 10M" e barra do nível anterior ao
// próximo). A UTMify só deixa clicar a 100%; aqui o clique sempre abre o caminho das placas,
// com a placa TrueTrack de cada marca (baixa em PNG) e as metas personalizáveis.
export const METAS_PADRAO = [50_000, 100_000, 500_000, 1_000_000, 5_000_000, 10_000_000];
const CHAVE = 'tt-caminho-placas';

// Metal de cada degrau da trilha, na ordem (passou de 6 metas, repete a sequência).
const METAIS = [
  { nome: 'Bronze', claro: '#F0B27A', escuro: '#8C4A1C' },
  { nome: 'Prata', claro: '#F3F4F6', escuro: '#8B93A1' },
  { nome: 'Ouro', claro: '#FDE68A', escuro: '#C2770A' },
  { nome: 'Safira', claro: '#7DB4FF', escuro: '#005AE3' },
  { nome: 'Rubi', claro: '#FDA4AF', escuro: '#BE123C' },
  { nome: 'Diamante', claro: '#CFFAFE', escuro: '#0891B2' },
];

const num = (v: number) => {
  const t = v.toFixed(1);
  return (t.endsWith('.0') ? v.toFixed(0) : t).replace('.', ',');
};
export const curto = (v: number) =>
  v >= 1e6 ? `R$ ${num(v / 1e6)}M` : v >= 1e3 ? `R$ ${num(v / 1e3)}K` : formatCurrency(v);
const extenso = (v: number) =>
  v >= 1e6 ? `${num(v / 1e6)} ${v >= 2e6 ? 'MILHÕES' : 'MILHÃO'}` : v >= 1e3 ? `${num(v / 1e3)} MIL` : String(v);

/** Metas válidas: números positivos, sem repetir, em ordem. Lixo no navegador volta ao padrão. */
export function limparMetas(bruto: unknown): number[] {
  if (!Array.isArray(bruto)) return METAS_PADRAO;
  const ok = [...new Set(bruto.map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => a - b);
  return ok.length ? ok : METAS_PADRAO;
}

/** Degrau atual: de qual meta para qual, e quanto do caminho entre as duas já foi feito. */
export function progressoMeta(receita: number, metas: number[]) {
  const proxima = metas.find((m) => m > receita) ?? metas[metas.length - 1];
  const anterior = [...metas].reverse().find((m) => m < proxima && m <= receita) ?? 0;
  const pct = receita >= metas[metas.length - 1] ? 100 : ((receita - anterior) / (proxima - anterior)) * 100;
  return { proxima, anterior, pct: Math.max(0, Math.min(100, pct)) };
}

// shortcut: metas ficam só neste navegador (localStorage); se precisar valer em todo aparelho, salvar no kv_config.
function lerMetas(): number[] {
  try { return limparMetas(JSON.parse(localStorage.getItem(CHAVE) || 'null')); } catch { return METAS_PADRAO; }
}
function gravarMetas(m: number[]) {
  try { localStorage.setItem(CHAVE, JSON.stringify(m)); } catch { /* sem armazenamento: vale só nesta visita */ }
}

let cacheReceita: { valor: number; at: number } | null = null;

/** Placa TrueTrack em SVG (fonte Arial para sair igual no PNG baixado). */
function Placa({ valor, indice, svgRef }: { valor: number; indice: number; svgRef?: React.Ref<SVGSVGElement> }) {
  const m = METAIS[indice % METAIS.length];
  const g = `g${indice}`;
  return (
    <svg ref={svgRef} viewBox="0 0 300 380" className="w-full h-auto" role="img" aria-label={`Placa TrueTrack ${curto(valor)}`} xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={`${g}m`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor={m.claro} /><stop offset="1" stopColor={m.escuro} /></linearGradient>
        <linearGradient id={`${g}f`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#1F2740" /><stop offset="1" stopColor="#0E1324" /></linearGradient>
      </defs>
      <rect x="4" y="4" width="292" height="372" rx="22" fill={`url(#${g}f)`} stroke={`url(#${g}m)`} strokeWidth="6" />
      <rect x="18" y="18" width="264" height="344" rx="14" fill="none" stroke={m.claro} strokeOpacity=".25" />
      <circle cx="150" cy="104" r="50" fill={`url(#${g}m)`} />
      <g transform="translate(118 72) scale(.125)">
        <path d="M194 95 H320 V199 H232 L176 250 V379 L80 301 V199 Z" fill="#0E1324" />
        <path d="M318 417 H192 V313 H280 L336 262 V133 L432 211 V313 Z" fill="#0E1324" />
      </g>
      <text x="150" y="190" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="12" fontWeight="700" letterSpacing="4" fill={m.claro}>PLACA {m.nome.toUpperCase()}</text>
      <text x="150" y="238" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="40" fontWeight="800" fill="#F4F4F5">{curto(valor)}</text>
      <text x="150" y="264" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="12" fill="#A1A1AA">R$ {extenso(valor)} FATURADOS</text>
      <line x1="70" y1="294" x2="230" y2="294" stroke={m.claro} strokeOpacity=".4" />
      <text x="150" y="326" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="16" fontWeight="800" fill="#F4F4F5">TrueTrack</text>
      <text x="150" y="344" textAnchor="middle" fontFamily="Arial, sans-serif" fontSize="9" letterSpacing="2" fill="#71717A">VENDAS RASTREADAS</text>
    </svg>
  );
}

function baixarPng(svg: SVGSVGElement | null, nome: string) {
  if (!svg) return;
  const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml' }));
  const img = new Image();
  img.onload = () => {
    const c = document.createElement('canvas');
    c.width = 900; c.height = 1140; // 3x da placa: nítida para postar
    c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    c.toBlob((b) => {
      if (!b) return;
      const a = document.createElement('a');
      a.href = URL.createObjectURL(b); a.download = nome; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    }, 'image/png');
  };
  img.src = url;
}

function EditorDeMetas({ metas, onSalvar }: { metas: number[]; onSalvar: (m: number[]) => void }) {
  const [nova, setNova] = useState('');
  const adicionar = () => {
    const v = Number(nova.replace(/\./g, '').replace(',', '.'));
    if (!Number.isFinite(v) || v <= 0) return;
    onSalvar(limparMetas([...metas, v])); setNova('');
  };
  return (
    <div className="rounded-md border border-[#3B4253] p-3 space-y-3">
      <div className="flex flex-wrap gap-2">
        {metas.map((m) => (
          <span key={m} className="flex items-center gap-1.5 h-7 pl-2.5 pr-1.5 rounded-full bg-[#161D31] text-xs text-zinc-200">
            {curto(m)}
            <button type="button" onClick={() => metas.length > 1 && onSalvar(metas.filter((x) => x !== m))} disabled={metas.length <= 1} className="text-zinc-500 hover:text-red-400 disabled:opacity-30 cursor-pointer" aria-label={`Tirar ${curto(m)}`}><X className="w-3.5 h-3.5" /></button>
          </span>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <input value={nova} onChange={(e) => setNova(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && adicionar()} inputMode="numeric" placeholder="Nova meta, ex.: 250000" aria-label="Nova meta em reais" className="h-[34px] flex-1 min-w-[160px] px-3 text-sm bg-[#161D31] border border-[#404656] rounded-[5px] text-zinc-200 focus:outline-none focus:border-[#005AE3]" />
        <button type="button" onClick={adicionar} className="h-[34px] px-3 flex items-center gap-1.5 rounded-[5px] bg-[#005AE3] text-white text-sm cursor-pointer"><Plus className="w-4 h-4" /> Adicionar</button>
        <button type="button" onClick={() => onSalvar(METAS_PADRAO)} className="h-[34px] px-3 flex items-center gap-1.5 rounded-[5px] border border-[#404656] text-zinc-300 text-sm cursor-pointer"><RotateCcw className="w-4 h-4" /> Padrão</button>
      </div>
    </div>
  );
}

function CaminhoDasPlacas({ receita, metas, onMetas }: { receita: number; metas: number[]; onMetas: (m: number[]) => void }) {
  const { proxima, pct } = progressoMeta(receita, metas);
  const [escolhida, setEscolhida] = useState(() => Math.max(0, metas.findIndex((m) => m === proxima)));
  const [editando, setEditando] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const i = Math.min(escolhida, metas.length - 1);
  const conquistada = receita >= metas[i];

  return (
    <div className="space-y-4">
      <div>
        <div className="flex flex-wrap items-baseline justify-between gap-2 text-sm">
          <span className="text-zinc-300">Faturado de todos os tempos: <b className="text-zinc-100">{formatCurrency(receita)}</b></span>
          <span className="text-zinc-400">{receita >= metas[metas.length - 1] ? 'Todas as placas conquistadas' : `Faltam ${formatCurrency(proxima - receita)} para ${curto(proxima)}`}</span>
        </div>
        <div className="mt-2 h-2 rounded-full bg-[#161D31] overflow-hidden"><div className="h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400" style={{ width: `${pct}%` }} /></div>
      </div>

      {/* A trilha: cada degrau é uma placa; conquistada acende, a próxima mostra o %, as outras ficam trancadas. */}
      <ol className="flex gap-3 overflow-x-auto pb-2" aria-label="Caminho das placas">
        {metas.map((m, k) => {
          const feita = receita >= m;
          const atual = m === proxima && !feita;
          return (
            <li key={m} className="shrink-0">
              <button type="button" onClick={() => setEscolhida(k)} aria-pressed={k === i}
                className={`w-[104px] p-1.5 rounded-lg border-2 cursor-pointer transition-colors ${k === i ? 'border-[#005AE3]' : 'border-transparent hover:border-[#3B4253]'}`}>
                <span className={`block ${feita ? '' : 'grayscale opacity-40'}`}><Placa valor={m} indice={k} /></span>
                <span className="mt-1.5 flex items-center justify-center gap-1 text-[11px] font-semibold">
                  {feita ? <><Check className="w-3.5 h-3.5 text-emerald-400" /><span className="text-emerald-400">{curto(m)}</span></>
                    : atual ? <span className="text-sky-400">{curto(m)} · {Math.floor(pct)}%</span>
                    : <><Lock className="w-3 h-3 text-zinc-500" /><span className="text-zinc-500">{curto(m)}</span></>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      <div className="grid sm:grid-cols-[220px_1fr] gap-4 items-center">
        <div className={conquistada ? '' : 'grayscale opacity-50'}><Placa valor={metas[i]} indice={i} svgRef={svgRef} /></div>
        <div className="space-y-2 text-sm">
          <p className="text-zinc-100 font-medium">Placa {METAIS[i % METAIS.length].nome} · {curto(metas[i])}</p>
          <p className="text-zinc-400">{conquistada ? 'Conquistada! Baixe a placa para postar ou imprimir.' : `Trancada: falta ${formatCurrency(metas[i] - receita)}.`}</p>
          <button type="button" disabled={!conquistada} onClick={() => baixarPng(svgRef.current, `placa-truetrack-${metas[i]}.png`)}
            className="h-[36px] px-4 flex items-center gap-2 rounded-[5px] bg-[#005AE3] text-white disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"><Download className="w-4 h-4" /> Baixar placa (PNG)</button>
        </div>
      </div>

      <button type="button" onClick={() => setEditando((v) => !v)} className="flex items-center gap-1.5 text-sm text-[#005AE3] cursor-pointer"><Pencil className="w-4 h-4" /> {editando ? 'Fechar edição' : 'Personalizar caminho'}</button>
      {editando && <EditorDeMetas metas={metas} onSalvar={(m) => { onMetas(m); setEscolhida(0); }} />}
    </div>
  );
}

export function PremiosDoTopo() {
  const [receita, setReceita] = useState<number | null>(cacheReceita?.valor ?? null);
  const [metas, setMetas] = useState<number[]>(METAS_PADRAO);
  const [aberto, setAberto] = useState(false);

  useEffect(() => { setMetas(lerMetas()); }, []);
  useEffect(() => {
    if (cacheReceita && Date.now() - cacheReceita.at < 5 * 60_000) return;
    fetchAuthJson<{ receitaTotal: number }>('/api/dashboard/milestone')
      .then((d) => { cacheReceita = { valor: d.receitaTotal, at: Date.now() }; setReceita(d.receitaTotal); })
      .catch(() => { /* sem o número a barra não aparece; o resto do topo segue */ });
  }, []);

  if (receita == null) return null;
  const { proxima, pct } = progressoMeta(receita, metas);
  const trocarMetas = (m: number[]) => { setMetas(m); gravarMetas(m); };

  return (
    <>
      <button type="button" onClick={() => setAberto(true)} aria-label="Prêmios: ver o caminho das placas" className="shrink-0 cursor-pointer hover:opacity-90 transition-opacity">
        <span className="hidden lg:flex flex-col w-[300px] text-left">
          <span className="flex items-center text-sm">
            <Trophy className="w-5 h-5 mr-1 text-sky-500" />
            <span className="font-semibold text-sky-500">Prêmios</span>
            <span className="text-zinc-400 mr-6"><Dica texto="Progresso para a próxima placa, pelo faturamento de todos os tempos rastreado pela TrueTrack. Clique para ver o caminho." /></span>
            <span className="font-bold text-zinc-200">{curto(receita)} / {curto(proxima)}</span>
          </span>
          <span className={`mt-2 h-[7px] rounded-full bg-[#161D31] overflow-hidden ${pct === 100 ? 'animate-pulse' : ''}`}>
            <span className="block h-full rounded-full bg-gradient-to-r from-blue-600 to-sky-400" style={{ width: `${Math.max(pct, 2)}%` }} />
          </span>
        </span>
        <span className="lg:hidden w-9 h-9 flex items-center justify-center rounded-full text-sky-500"><Trophy className="w-5 h-5" /></span>
      </button>
      <Modal open={aberto} onClose={() => setAberto(false)} title="Caminho das placas" description="Cada marca de faturamento libera uma placa TrueTrack." size="xl">
        <CaminhoDasPlacas receita={receita} metas={metas} onMetas={trocarMetas} />
      </Modal>
    </>
  );
}
