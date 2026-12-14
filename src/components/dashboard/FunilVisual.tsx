'use client';

// Funil em formato de "gota" (curva suave entre etapas, degradê roxo → rosa) —
// mesmo estilo visual da UTMify, com os dados reais que já calculamos (cliques,
// iniciações de checkout, vendas). Feito em SVG puro (sem lib de gráfico extra).
type Etapa = { label: string; value: number };

export function FunilVisual({ etapas }: { etapas: Etapa[] }) {
  const largura = 1000;
  const altura = 220;
  const max = Math.max(...etapas.map((e) => e.value), 1);
  const n = etapas.length;
  const passo = largura / n;

  // Meia-altura de cada etapa, proporcional ao valor (mínimo visível mesmo com 0).
  const meiaAltura = (v: number) => Math.max(6, (v / max) * (altura / 2 - 10));
  const xDoCentro = (i: number) => passo * i + passo / 2;

  const pontos = etapas.map((e, i) => ({ x: xDoCentro(i), h: meiaAltura(e.value) }));

  // Forma fechada: curva suave no topo, depois no fundo (beziers cúbicas ligando cada
  // etapa) — dá o efeito de "gota"/funil contínuo, igual ao visual de referência.
  const topo = pontos.map((p) => `${p.x},${altura / 2 - p.h}`);
  const base = pontos.map((p) => `${p.x},${altura / 2 + p.h}`);
  let dTopo = `M 0,${altura / 2 - pontos[0].h} L ${topo[0]}`;
  for (let i = 0; i < pontos.length - 1; i++) {
    const a = pontos[i], b = pontos[i + 1];
    const cx = (a.x + b.x) / 2;
    dTopo += ` C ${cx},${altura / 2 - a.h} ${cx},${altura / 2 - b.h} ${b.x},${altura / 2 - b.h}`;
  }
  dTopo += ` L ${largura},${altura / 2 - pontos[pontos.length - 1].h}`;

  let dBase = `L ${largura},${altura / 2 + pontos[pontos.length - 1].h}`;
  for (let i = pontos.length - 1; i > 0; i--) {
    const a = pontos[i], b = pontos[i - 1];
    const cx = (a.x + b.x) / 2;
    dBase += ` C ${cx},${altura / 2 + a.h} ${cx},${altura / 2 + b.h} ${b.x},${altura / 2 + b.h}`;
  }
  dBase += ` L 0,${altura / 2 + pontos[0].h} Z`;

  const forma = dTopo + ' ' + dBase;

  return (
    <div className="space-y-2">
      <svg viewBox={`0 0 ${largura} ${altura}`} className="w-full" style={{ height: 160 }} preserveAspectRatio="none">
        <defs>
          <linearGradient id="funilGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#8B5CF6" />
            <stop offset="100%" stopColor="#EC4899" />
          </linearGradient>
        </defs>
        <path d={forma} fill="url(#funilGrad)" opacity={0.9} />
        {/* Linhas verticais separando as etapas */}
        {pontos.slice(1).map((_, i) => (
          <line key={i} x1={passo * (i + 1)} y1={0} x2={passo * (i + 1)} y2={altura} stroke="rgba(255,255,255,0.08)" strokeWidth={1} />
        ))}
      </svg>
      <div className="grid" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
        {etapas.map((e, i) => (
          <div key={e.label} className="text-center px-1">
            <p className="text-[11px] text-zinc-400 truncate">{e.label}</p>
            <p className="text-sm font-semibold text-zinc-100 tabular-nums">
              {max > 0 ? `${((e.value / max) * 100).toFixed(0)}%` : '0%'}
            </p>
          </div>
        ))}
      </div>
    </div>
  );
}
