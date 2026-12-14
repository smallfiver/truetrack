'use client';

import { useEffect, useState } from 'react';
import {
  BellRing, Boxes, Check, Filter, Gauge, LayoutDashboard, MailCheck, Megaphone, Network, Radar, Send, ShoppingCart, Sparkles, Users,
} from 'lucide-react';

// Partes interativas da página pública (src/app/page.tsx). Tudo aqui usa DADOS DE EXEMPLO, marcados como exemplo na tela.
// Nada vem do banco nem de conta real.

const brl = (n: number) => n.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

const GASTO = [120, 180, 240, 260, 300, 310, 330, 350, 340, 360, 380, 400];
const RECEITA = [90, 260, 410, 380, 520, 470, 610, 560, 690, 640, 760, 820];
const CONTAS = [
  { nome: 'PF100', sub: 'principal · 3 subcontas', cor: 'bg-emerald-400', estado: 'Ativa', gasto: 'R$ 2.460 hoje' },
  { nome: 'PF100 › C1-PF100', sub: 'subconta', cor: 'bg-emerald-400', estado: 'Ativa', gasto: 'R$ 620 hoje' },
  { nome: 'PF100 › C2-PF100', sub: 'subconta', cor: 'bg-amber-400', estado: 'Pagamento pendente', gasto: 'parada há 2h' },
  { nome: 'PF200', sub: 'principal', cor: 'bg-red-500', estado: 'Suspensa', gasto: 'caiu às 14:32' },
  { nome: 'PF300', sub: 'principal · 1 subconta', cor: 'bg-emerald-400', estado: 'Ativa', gasto: 'R$ 480 hoje' },
];
const CAMPANHAS = [
  { nome: 'PF100 | Oferta A | 08.10', estado: 'Ativa', gasto: 1840, vendas: 31, receita: 5270 },
  { nome: 'PF200 | Oferta B | 05.10', estado: 'Ativa', gasto: 2310, vendas: 22, receita: 3740 },
  { nome: 'C1-PF100 | Oferta A | teste', estado: 'Em análise', gasto: 620, vendas: 6, receita: 1020 },
  { nome: 'PF300 | Oferta C | 02.10', estado: 'Ativa', gasto: 480, vendas: 1, receita: 170 },
  { nome: 'PF100 | Oferta D | 01.10', estado: 'Ativa', gasto: 910, vendas: 12, receita: 2040 },
];

function pontos(vals: number[], w: number, h: number, teto: number) {
  return vals.map((v, i) => `${((i / (vals.length - 1)) * w).toFixed(1)},${(h - (v / teto) * h).toFixed(1)}`);
}

export function Grafico({ altura = 150, id = 'tt-verde' }: { altura?: number; id?: string }) {
  const w = 600, teto = Math.max(...RECEITA) * 1.1;
  const r = pontos(RECEITA, w, altura, teto), g = pontos(GASTO, w, altura, teto);
  return (
    <svg viewBox={`0 0 ${w} ${altura}`} preserveAspectRatio="none" className="w-full" style={{ height: altura }} role="img" aria-label="Gráfico de exemplo: faturamento e gasto por hora">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#28C76F" stopOpacity=".38" /><stop offset="1" stopColor="#28C76F" stopOpacity="0" /></linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map((y) => <line key={y} x1="0" x2={w} y1={altura * y} y2={altura * y} stroke="rgba(255,255,255,.06)" strokeWidth="1" />)}
      <polygon points={`0,${altura} ${r.join(' ')} ${w},${altura}`} fill={`url(#${id})`} />
      <polyline points={r.join(' ')} fill="none" stroke="#28C76F" strokeWidth="2.5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
      <polyline points={g.join(' ')} fill="none" stroke="#71717A" strokeWidth="2" strokeDasharray="5 5" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function Fio({ vals, cor }: { vals: number[]; cor: string }) {
  return (
    <svg viewBox="0 0 100 28" preserveAspectRatio="none" className="w-full h-7 mt-2" aria-hidden>
      <polyline points={pontos(vals, 100, 26, Math.max(...vals) * 1.05).join(' ')} fill="none" stroke={cor} strokeWidth="2" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

const caixa = 'rounded-xl border border-white/5 bg-[#10162A]';

function VistaResumo() {
  const gasto = CAMPANHAS.reduce((s, c) => s + c.gasto, 0), receita = CAMPANHAS.reduce((s, c) => s + c.receita, 0);
  const kpis = [
    { t: 'Gasto', v: brl(gasto), cor: 'text-white', fio: '#A1A1AA', vals: GASTO },
    { t: 'Faturamento', v: brl(receita), cor: 'text-white', fio: '#28C76F', vals: RECEITA },
    { t: 'Lucro', v: brl(receita - gasto), cor: 'text-emerald-400', fio: '#28C76F', vals: RECEITA.map((x, i) => Math.max(1, x - GASTO[i])) },
    { t: 'Retorno', v: `${(receita / gasto).toFixed(2).replace('.', ',')}x`, cor: 'text-white', fio: '#FF6A4D', vals: RECEITA.map((x, i) => x / GASTO[i]) },
  ];
  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {kpis.map((k) => (
          <div key={k.t} className={`${caixa} p-3`}>
            <p className="text-[11px] text-zinc-500">{k.t}</p>
            <p className={`text-lg sm:text-xl font-extrabold tabular-nums ${k.cor}`}>{k.v}</p>
            <Fio vals={k.vals} cor={k.fio} />
          </div>
        ))}
      </div>
      <div className="mt-3 grid gap-3 lg:grid-cols-[1.6fr_1fr]">
        <div className={`${caixa} p-4 min-w-0`}>
          <div className="flex items-center justify-between mb-3 text-[11px] text-zinc-500">
            <span className="font-semibold text-zinc-300">Faturamento x gasto por hora</span>
            <span className="flex gap-3"><span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-full bg-emerald-400" /> faturamento</span><span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-full bg-zinc-500" /> gasto</span></span>
          </div>
          <Grafico altura={190} id="tt-verde-painel" />
        </div>
        <div className={`${caixa} p-4`}>
          <p className="text-[11px] font-semibold text-zinc-300 mb-3">Lucro por produto</p>
          <ul className="space-y-3">
            {[['Oferta A', 3830, 100], ['Oferta B', 1430, 37], ['Oferta D', 1130, 30], ['Oferta C', -310, 8]].map(([n, v, p]) => (
              <li key={String(n)} className="text-xs">
                <span className="flex justify-between"><span className="text-zinc-200">{n}</span><span className={`font-bold tabular-nums ${Number(v) >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>{brl(Number(v))}</span></span>
                <span className="mt-1.5 block h-1.5 rounded-full bg-white/5"><span className={`block h-full rounded-full ${Number(v) >= 0 ? 'bg-emerald-400' : 'bg-red-400'}`} style={{ width: `${p}%` }} /></span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}

function VistaCampanhas() {
  return (
    <div className={`${caixa} p-4 overflow-x-auto`}>
      <table className="w-full text-xs tabular-nums">
        <thead><tr className="text-left text-[11px] text-zinc-500">
          <th className="font-medium pb-2">Campanha</th><th className="font-medium pb-2">Situação</th><th className="font-medium pb-2 text-right">Gasto</th>
          <th className="font-medium pb-2 text-right">Vendas</th><th className="font-medium pb-2 text-right">Retorno</th><th className="font-medium pb-2 text-right">Lucro</th>
        </tr></thead>
        <tbody>
          {CAMPANHAS.map((c) => (
            <tr key={c.nome} className="border-t border-white/5">
              <td className="py-3.5 pr-4 text-zinc-200 whitespace-nowrap">{c.nome}</td>
              <td className="py-3.5 pr-4 whitespace-nowrap"><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${c.estado === 'Ativa' ? 'bg-emerald-400/10 text-emerald-300' : 'bg-amber-400/10 text-amber-300'}`}>{c.estado}</span></td>
              <td className="py-3.5 text-right">{brl(c.gasto)}</td><td className="py-3.5 text-right">{c.vendas}</td>
              <td className="py-3.5 text-right">{(c.receita / c.gasto).toFixed(2).replace('.', ',')}x</td>
              <td className={`py-3.5 text-right font-bold ${c.receita >= c.gasto ? 'text-emerald-400' : 'text-red-400'}`}>{brl(c.receita - c.gasto)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function VistaContas() {
  return (
    <ul className="space-y-2.5">
      {CONTAS.map((c) => (
        <li key={c.nome} className={`${caixa} flex items-center gap-3 px-4 py-3.5`}>
          <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${c.cor}`} />
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white truncate">{c.nome}</span><span className="block text-[11px] text-zinc-500">{c.sub}</span></span>
          <span className="text-right"><span className="block text-xs text-zinc-200">{c.estado}</span><span className="block text-[11px] text-zinc-500">{c.gasto}</span></span>
        </li>
      ))}
    </ul>
  );
}

function VistaConversoes() {
  const linhas = [['PF100', 31, 31], ['PF200', 22, 21], ['PF300', 1, 1], ['C1-PF100', 6, 6]];
  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className={`${caixa} p-4`}>
        <p className="text-[11px] font-semibold text-zinc-300 mb-3">Enviadas x registradas pelo Google · hoje</p>
        <ul className="space-y-3.5">
          {linhas.map(([n, e, r]) => (
            <li key={String(n)} className="text-xs">
              <span className="flex justify-between"><span className="text-zinc-200">{n}</span><span className="tabular-nums text-zinc-400">{r} de {e}</span></span>
              <span className="mt-1.5 block h-1.5 rounded-full bg-white/5"><span className="block h-full rounded-full bg-gradient-to-r from-[#FF4433] to-[#FF9A5C]" style={{ width: `${(Number(r) / Number(e)) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
      </div>
      <ol className="space-y-2.5">
        {[['Venda aprovada', 'plataforma de pagamento'], ['Clique identificado', 'gclid · gbraid · wbraid'], ['Conversão no Google Ads', 'com o valor da venda'], ['Reembolso', 'enviado como ajuste']].map(([t, d], i) => (
          <li key={t} className={`${caixa} flex items-center gap-3 px-4 py-3`}>
            <span className="w-7 h-7 shrink-0 rounded-lg bg-[#FF4433]/15 text-[#FF8A6B] flex items-center justify-center text-xs font-bold">{i + 1}</span>
            <span><span className="block text-sm font-semibold text-white">{t}</span><span className="block text-[11px] text-zinc-500">{d}</span></span>
            <Check className="ml-auto w-4 h-4 text-emerald-400" />
          </li>
        ))}
      </ol>
    </div>
  );
}

function VistaAvisos() {
  const avisos = [
    ['border-emerald-400/20 bg-[#10201A]', '✅ Campanha aprovada · PF100', '10 de 10 anúncios aprovados. Já está entregando.', '14:02'],
    ['border-red-500/20 bg-[#2A1414]', '🔴 Conta suspensa · PF200', 'Estava gastando R$ 96/h. 3 campanhas pararam.', '14:32'],
    ['border-amber-400/20 bg-[#2A2210]', '🟠 Orçamento acabando · PF100 › C1-PF100', '92% usado às 14h. No ritmo atual acaba às 15h10.', '14:40'],
    ['border-white/10 bg-[#1A2136]', '🆕 Campanha nova · PF300', '✅ Página abre · ✅ GTM · ✅ UTMs · ❌ conversão principal', '14:51'],
  ];
  return (
    <ul className="space-y-2.5">
      {avisos.map(([cor, t, d, h]) => (
        <li key={t} className={`rounded-2xl rounded-tl-md border px-4 py-3 ${cor}`}>
          <span className="flex justify-between gap-3"><span className="text-[13px] font-semibold text-white">{t}</span><span className="text-[11px] text-zinc-500 tabular-nums">{h}</span></span>
          <span className="block text-[12.5px] text-zinc-300">{d}</span>
        </li>
      ))}
    </ul>
  );
}

const ABAS = [
  { icone: LayoutDashboard, nome: 'Resumo', titulo: 'Resumo · hoje', vista: VistaResumo },
  { icone: Megaphone, nome: 'Campanhas', titulo: 'Campanhas · hoje', vista: VistaCampanhas },
  { icone: Network, nome: 'Contas', titulo: 'Controle de contas', vista: VistaContas },
  { icone: Send, nome: 'Conversões', titulo: 'Conversões no Google', vista: VistaConversoes },
  { icone: BellRing, nome: 'Avisos', titulo: 'Avisos no grupo da equipe', vista: VistaAvisos },
];

/** A tela grande do topo: troca de aba sozinha a cada poucos segundos até a pessoa clicar em uma. */
export function PainelDemo() {
  const [aba, setAba] = useState(0);
  const [sozinho, setSozinho] = useState(true);
  useEffect(() => {
    if (!sozinho || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const t = setInterval(() => setAba((a) => (a + 1) % ABAS.length), 4200);
    return () => clearInterval(t);
  }, [sozinho]);
  const Vista = ABAS[aba].vista;
  const escolher = (i: number) => { setAba(i); setSozinho(false); };

  return (
    <div className="tt-tela">
      <div className="tt-borda rounded-2xl overflow-hidden shadow-[0_50px_140px_-30px_rgba(255,60,40,.5)]">
        <div className="flex items-center gap-2 px-4 h-10 bg-[#10162A] border-b border-white/5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#FF5F57]" /><span className="w-2.5 h-2.5 rounded-full bg-[#FEBC2E]" /><span className="w-2.5 h-2.5 rounded-full bg-[#28C840]" />
          <span className="ml-3 flex-1 max-w-xs rounded-md bg-white/5 px-3 py-1 text-[11px] text-zinc-500 truncate">painel.truetrack · {ABAS[aba].nome.toLowerCase()}</span>
          <span className="text-[10px] uppercase tracking-wider text-zinc-600">dados de exemplo</span>
        </div>
        <div className="flex bg-[#141A2C] text-left">
          <aside className="hidden md:flex w-44 shrink-0 flex-col gap-1 border-r border-white/5 p-3" role="tablist" aria-label="Telas do painel">
            {ABAS.map(({ icone: Icone, nome }, i) => (
              <button key={nome} type="button" role="tab" aria-selected={i === aba} onClick={() => escolher(i)}
                className={`relative flex items-center gap-2.5 overflow-hidden rounded-lg px-3 py-2 text-xs font-medium text-left transition-colors ${i === aba ? 'bg-white/10 text-white' : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/5'}`}>
                <Icone className="w-3.5 h-3.5" /> {nome}
                {i === aba && sozinho && <span key={aba} className="tt-progresso absolute bottom-0 left-0 h-0.5 bg-[#FF4433]" />}
              </button>
            ))}
          </aside>
          <div className="min-w-0 flex-1 p-4 sm:p-5">
            <div className="md:hidden -mx-1 mb-4 flex gap-2 overflow-x-auto pb-1">
              {ABAS.map(({ nome }, i) => (
                <button key={nome} type="button" onClick={() => escolher(i)} className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-semibold ${i === aba ? 'bg-white text-black' : 'bg-white/5 text-zinc-400'}`}>{nome}</button>
              ))}
            </div>
            <div className="flex items-center justify-between mb-4">
              <span className="text-sm font-bold text-white">{ABAS[aba].titulo}</span>
              <span className="flex items-center gap-2 rounded-full bg-emerald-400/10 px-3 py-1 text-[11px] font-semibold text-emerald-300"><span className="tt-pulso w-1.5 h-1.5 rounded-full bg-emerald-400" /> ao vivo</span>
            </div>
            <div key={aba} className="tt-troca md:min-h-[400px]"><Vista /></div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ───────────────────────────── Fluxos, passo a passo ─────────────────────────────
function TelaVenda() {
  const eventos = [
    ['Compra aprovada', 'R$ 170,00 · Oferta A', 'enviada ao Google', 'text-emerald-300 bg-emerald-400/10'],
    ['Compra aprovada', 'R$ 297,00 · Oferta B', 'enviada ao Google', 'text-emerald-300 bg-emerald-400/10'],
    ['Reembolso', 'R$ 170,00 · Oferta A', 'ajuste enviado', 'text-amber-300 bg-amber-400/10'],
    ['Chargeback', 'R$ 297,00 · Oferta B', 'ajuste enviado', 'text-red-300 bg-red-400/10'],
  ];
  return (
    <ul className="space-y-2.5">
      {eventos.map(([t, d, e, cor], i) => (
        <li key={i} className={`${caixa} flex items-center gap-3 px-4 py-3.5`}>
          <ShoppingCart className="w-4 h-4 shrink-0 text-zinc-500" />
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white">{t}</span><span className="block text-[11px] text-zinc-500">{d}</span></span>
          <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold whitespace-nowrap ${cor}`}>{e}</span>
        </li>
      ))}
    </ul>
  );
}

function TelaRecuperacao() {
  const etapas = [['WhatsApp', '5 min depois', 'Oi! Vi que você não concluiu a compra. Posso ajudar?'], ['E-mail', '1 hora depois', 'Seu pedido ainda está reservado.'], ['WhatsApp', '24 horas depois', 'Último aviso: a condição vale até hoje.']];
  return (
    <div>
      <p className="text-[11px] text-zinc-500 mb-3">Gatilho: <span className="font-semibold text-zinc-200">checkout abandonado</span> · Pix ou boleto não pago</p>
      <ol className="space-y-2.5">
        {etapas.map(([canal, quando, msg], i) => (
          <li key={i} className={`${caixa} px-4 py-3`}>
            <span className="flex items-center gap-2 text-xs"><span className={`rounded-full px-2 py-0.5 font-bold ${canal === 'E-mail' ? 'bg-sky-400/10 text-sky-300' : 'bg-emerald-400/10 text-emerald-300'}`}>{canal}</span><span className="text-zinc-500">{quando}</span></span>
            <span className="mt-1.5 block text-[13px] text-zinc-200">{msg}</span>
          </li>
        ))}
      </ol>
      <p className="mt-3 flex items-center justify-between rounded-xl bg-emerald-400/10 px-4 py-3 text-sm"><span className="font-semibold text-emerald-300">Vendas recuperadas hoje</span><span className="font-extrabold text-white tabular-nums">7 · R$ 1.390</span></p>
    </div>
  );
}

function TelaVelocidade() {
  const paginas = [['oferta-a.com/vsl', 92, '1,4 s'], ['oferta-b.com/pagina', 71, '2,9 s'], ['oferta-c.com/quiz', 38, '6,2 s']] as const;
  const cor = (n: number) => (n >= 90 ? '#28C76F' : n >= 50 ? '#FBBF24' : '#F87171');
  return (
    <ul className="space-y-2.5">
      {paginas.map(([url, nota, tempo]) => (
        <li key={url} className={`${caixa} flex items-center gap-4 px-4 py-3.5`}>
          <span className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full text-sm font-extrabold text-white tabular-nums"
            style={{ background: `conic-gradient(${cor(nota)} ${nota * 3.6}deg, rgba(255,255,255,.08) 0)` }}>
            <span className="absolute inset-1 rounded-full bg-[#10162A]" /><span className="relative">{nota}</span>
          </span>
          <span className="min-w-0 flex-1"><span className="block text-sm font-semibold text-white truncate">{url}</span><span className="block text-[11px] text-zinc-500">nota do Google no celular</span></span>
          <span className="text-right"><span className="block text-sm font-bold text-white tabular-nums">{tempo}</span><span className="block text-[11px] text-zinc-500">até aparecer</span></span>
        </li>
      ))}
    </ul>
  );
}

const FLUXOS = [
  { icone: ShoppingCart, nome: 'Compra, reembolso e chargeback', titulo: 'Cada evento de venda tratado do jeito certo.', tela: TelaVenda, passos: [
    ['A plataforma de pagamento avisa', 'Compra aprovada, reembolso ou chargeback chegam na hora.'], ['A venda é ligada ao clique', 'Campanha, anúncio e identificador do clique que trouxeram o comprador.'],
    ['Compra aprovada vira conversão', 'Enviada ao Google Ads com o valor real.'], ['Reembolso e chargeback viram ajuste', 'Saem do lucro e são retirados no Google.'],
  ] },
  { icone: MailCheck, nome: 'Recuperação por e-mail e WhatsApp', titulo: 'Quem quase comprou recebe a mensagem certa, na hora certa.', tela: TelaRecuperacao, passos: [
    ['Escolha o gatilho', 'Checkout abandonado, Pix ou boleto não pago.'], ['Monte as etapas', 'Mensagem, intervalo e canal de cada uma: e-mail ou WhatsApp.'],
    ['O funil roda sozinho', 'Para na hora em que a pessoa paga.'], ['Veja o que voltou', 'Vendas recuperadas e valor, por funil e por etapa.'],
  ] },
  { icone: Gauge, nome: 'Velocidade das páginas', titulo: 'Página lenta perde venda. Aqui você vê qual.', tela: TelaVelocidade, passos: [
    ['Cada página é medida', 'Nota do Google no celular, de 0 a 100, e tempo até aparecer.'], ['Ao lado do funil', 'Visita, clique no botão, checkout e compra da mesma página.'],
    ['O gargalo aparece', 'Se o problema é a oferta, o botão ou a velocidade.'],
  ] },
  { icone: Network, nome: 'Controle de contas', titulo: 'Todas as contas, com a situação de cada uma.', tela: VistaContas, passos: [
    ['Conecte pelo login do Google', 'O dono da conta autoriza na tela do próprio Google.'], ['Principal e subcontas', 'Organizadas sozinhas, no painel e nos avisos.'],
    ['Situação em tempo real', 'Ativa, parada, pagamento pendente ou suspensa, e quanto gastou.'], ['Relatório todo dia', 'Contas ativas e contas caídas, no grupo da equipe.'],
  ] },
  { icone: Megaphone, nome: 'Campanha nova', titulo: 'Conferida antes de gastar, acompanhada depois.', tela: VistaAvisos, passos: [
    ['A campanha sobe', 'O vigia percebe em poucos minutos.'], ['Conferência automática', 'Página abre, GTM, UTMs, gclid e conversão de compra.'],
    ['Aprovação dos anúncios', 'Quais passaram e quais foram reprovados, com o motivo em português.'], ['Balanço em 3h e 24h', 'Gasto, vendas e lucro da campanha nova.'],
  ] },
];

/** Um fluxo por vez: à esquerda os passos, à direita a tela daquele fluxo. */
export function Fluxos() {
  const [f, setF] = useState(0);
  const fluxo = FLUXOS[f];
  const Tela = fluxo.tela;
  return (
    <div>
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Fluxos">
        {FLUXOS.map(({ icone: Icone, nome }, i) => (
          <button key={nome} type="button" role="tab" aria-selected={i === f} onClick={() => setF(i)}
            className={`shrink-0 flex items-center gap-2.5 rounded-full border px-5 py-3 text-sm font-semibold transition-all ${i === f ? 'border-transparent bg-white text-black' : 'border-white/10 bg-white/[.02] text-zinc-400 hover:text-white hover:border-white/25'}`}>
            <Icone className="w-4 h-4" /> {nome}
          </button>
        ))}
      </div>
      <div key={f} className="tt-troca tt-borda mt-5 grid gap-8 rounded-3xl p-6 sm:p-10 lg:grid-cols-2 lg:items-center">
        <div>
          <h3 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white text-balance">{fluxo.titulo}</h3>
          <ol className="mt-7 space-y-5">
            {fluxo.passos.map(([t, d], i) => (
              <li key={t} className="relative flex gap-4">
                {i < fluxo.passos.length - 1 && <span aria-hidden className="absolute left-[15px] top-9 bottom-[-18px] w-px bg-gradient-to-b from-[#FF4433]/60 to-transparent" />}
                <span className="relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#FF4433] to-[#004BC0] text-xs font-extrabold text-white">{i + 1}</span>
                <span><span className="block text-base font-bold text-white">{t}</span><span className="mt-0.5 block text-[14.5px] leading-relaxed text-zinc-400">{d}</span></span>
              </li>
            ))}
          </ol>
        </div>
        <div className="min-w-0 rounded-2xl border border-white/10 bg-[#141A2C] p-4 sm:p-5 shadow-[0_30px_90px_-30px_rgba(255,60,40,.5)]">
          <p className="mb-3 flex items-center justify-between text-[11px] text-zinc-500"><span className="font-semibold text-zinc-300">{fluxo.nome}</span><span className="uppercase tracking-wider">dados de exemplo</span></p>
          <Tela />
        </div>
      </div>
    </div>
  );
}

// ───────────────────────────── Tudo o que o painel faz ─────────────────────────────
const GRUPOS = [
  { icone: Boxes, nome: 'Produto e dinheiro', frase: 'O resultado de cada produto, do faturamento ao lucro que sobra.', itens: [
    ['Lucro real', 'Faturamento menos gasto, reembolso, taxas e impostos.'], ['Lucro por produto', 'Quanto cada produto deixou, somando todas as contas.'],
    ['Painel de cada produto', 'Contas, campanhas, páginas e vendas daquele produto em um lugar.'], ['Dinheiro', 'Entradas, saídas e o que ainda vai cair.'],
    ['Taxas e impostos', 'Custo da plataforma de pagamento e imposto já descontados.'], ['Projeção do dia', 'Onde o dia fecha se o ritmo continuar.'],
  ] },
  { icone: Filter, nome: 'Funis', frase: 'Onde o visitante desiste, da página até a compra.', itens: [
    ['Funil por página', 'Visita, clique no botão, checkout e compra, etapa por etapa.'], ['Funil da VSL', 'Até que ponto do vídeo as pessoas assistem e onde saem.'],
    ['Checkouts', 'Checkouts abertos, abandonados e pagos.'], ['Funil de e-mail', 'Envio, abertura, clique e venda.'],
    ['Funil de WhatsApp', 'Conversa iniciada, respondida e convertida.'], ['Recuperação', 'Vendas recuperadas de carrinho e boleto ou Pix não pagos.'],
    ['Velocidade das páginas', 'Nota do Google no celular (0 a 100) e tempo até a página aparecer.'], ['Configuração dos funis', 'Mensagens, intervalos e canal (e-mail ou WhatsApp) de cada etapa.'],
  ] },
  { icone: Radar, nome: 'Rastreamento', frase: 'Cada venda ligada ao clique que a trouxe.', itens: [
    ['Padrão de UTM', 'Um modelo único de UTM para todas as campanhas.'], ['Tags TrueTrack', 'A ação de conversão de cada conta e se está no padrão.'],
    ['Vendas rastreadas', 'Cada venda com a campanha, o anúncio e o clique de origem.'], ['Origens que vendem', 'De onde vieram os compradores, e não só os cliques.'],
    ['Conversões no Google', 'O que foi enviado e o que o Google registrou.'], ['Tráfego de robô', 'Visitas que não são de gente, separadas das reais.'],
    ['Google Analytics 4', 'Os números do GA4 ao lado dos do painel.'], ['Google Tag Manager', 'Conferência da instalação em cada página.'],
    ['Eventos de venda', 'Compra aprovada, reembolso e chargeback, cada um tratado do jeito certo.'], ['Checkout abandonado', 'Quem chegou ao pagamento e não concluiu.'],
  ] },
  { icone: Sparkles, nome: 'Inteligência', frase: 'O que olhar primeiro e o que fazer em seguida.', itens: [
    ['IA e recomendações', 'Leitura das campanhas com sugestões do que ajustar.'], ['Criativos', 'Desempenho por anúncio: qual vende e qual só gasta.'],
    ['Testes A/B', 'Comparação entre versões, com o vencedor pelo lucro.'], ['Regras', 'Condições que a equipe define para agir ou avisar sozinho.'],
    ['Inteligência de canais', 'Google, Meta e outros canais na mesma régua.'], ['Relatórios', 'Fechamento por período, produto, conta ou gestor.'],
  ] },
  { icone: Users, nome: 'Operação', frase: 'A rotina da equipe, com cada um vendo o que é seu.', itens: [
    ['Ao vivo', 'Vendas e gasto chegando em tempo real.'], ['Controle de contas', 'Principal e subcontas, com situação e gasto.'],
    ['Saúde de contas', 'Pagamento, orçamento, política e aprovação de anúncios.'], ['Contas e permissões', 'Quem vê e quem mexe em cada conta.'],
    ['Gestores', 'Resultado por gestor e fila do dia.'], ['Notificações', 'Avisos no painel e no grupo da equipe, em português.'],
    ['Meta Ads', 'Contas do Meta ao lado das do Google.'], ['Integrações', 'Plataformas de pagamento, GTM, GA4 e WhatsApp.'],
  ] },
];

/** Todas as áreas do painel, por grupo. A lista de grupos é o seletor; o grupo aberto mostra as telas dele. */
export function TudoQueFaz() {
  const [g, setG] = useState(0);
  const grupo = GRUPOS[g];
  return (
    <div className="grid gap-5 lg:grid-cols-[280px_1fr]">
      <div className="flex lg:flex-col gap-2 overflow-x-auto pb-1 lg:pb-0" role="tablist" aria-label="Áreas do painel">
        {GRUPOS.map(({ icone: Icone, nome, itens }, i) => (
          <button key={nome} type="button" role="tab" aria-selected={i === g} onClick={() => setG(i)}
            className={`shrink-0 flex items-center gap-3 rounded-2xl border px-4 py-3.5 text-left text-sm font-semibold transition-all ${i === g ? 'border-[#FF4433]/50 bg-[#FF4433]/10 text-white shadow-[0_0_40px_-12px_rgba(255,60,40,.7)]' : 'border-white/10 bg-white/[.02] text-zinc-400 hover:text-white hover:border-white/20'}`}>
            <Icone className={`w-5 h-5 shrink-0 ${i === g ? 'text-[#FF6A4D]' : ''}`} />
            <span className="flex-1 whitespace-nowrap">{nome}</span>
            <span className="hidden lg:block text-[11px] font-medium tabular-nums text-zinc-500">{itens.length}</span>
          </button>
        ))}
      </div>
      <div key={g} className="tt-troca tt-borda rounded-3xl p-6 sm:p-8">
        <p className="text-xl sm:text-2xl font-bold text-white text-balance">{grupo.frase}</p>
        <ul className="mt-6 grid gap-3 sm:grid-cols-2">
          {grupo.itens.map(([t, d]) => (
            <li key={t} className="group rounded-2xl border border-white/5 bg-[#10162A] p-4 transition-colors hover:border-[#FF4433]/40">
              <span className="flex items-center gap-2 text-sm font-bold text-white"><span className="w-1.5 h-1.5 rounded-full bg-[#FF4433]" /> {t}</span>
              <span className="mt-1.5 block text-[13.5px] leading-relaxed text-zinc-400">{d}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
