'use client';

import { MAPA_ALTURA, MAPA_LARGURA, PAISES_MAPA } from '@/lib/mapa-mundo';

// Mapa do bloco "Vendas por País" no desenho da UTMify (REA 09/11/2026): países #475569 com borda #334155 e, em cada país com venda,
// um marcador azul-céu pulsando com o número de vendas em cima. Carregado só quando a pessoa abre a aba "Mapa" (o desenho pesa ~30 KB).
export default function MapaPaises({ vendas, selecionado, onSelecionar }: {
  vendas: Map<string, number>; selecionado: string | null; onSelecionar: (pais: string) => void;
}) {
  const marcadores = PAISES_MAPA.filter(([iso]) => (vendas.get(iso) ?? 0) > 0);
  return (
    <svg viewBox={`0 0 ${MAPA_LARGURA} ${MAPA_ALTURA}`} className="w-full h-full" role="img" aria-label="Mapa de vendas por país">
      <g>
        {PAISES_MAPA.map(([iso, nome, , , d]) => (
          <path key={iso} d={d} fill={iso === selecionado ? '#64748b' : '#475569'} stroke="#334155" strokeWidth={0.6}>
            <title>{nome}</title>
          </path>
        ))}
      </g>
      {marcadores.map(([iso, nome, x, y]) => (
        <g key={iso} transform={`translate(${x}, ${y})`} className="cursor-pointer" role="button" tabIndex={0} aria-label={`Ver detalhes de vendas em ${nome}`}
          onClick={() => onSelecionar(iso)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelecionar(iso); } }}>
          <circle r={20} fill="rgba(56,189,248,0.1)" stroke="rgba(56,189,248,0.3)">
            <animate attributeName="r" values="20;30;20" dur="2s" repeatCount="indefinite" />
            <animate attributeName="opacity" values="0.5;0.1;0.5" dur="2s" repeatCount="indefinite" />
          </circle>
          <circle r={12} fill="rgba(14,165,233,0.2)" stroke="rgba(56,189,248,0.5)">
            <animate attributeName="r" values="12;16;12" dur="2s" begin="0.3s" repeatCount="indefinite" />
          </circle>
          <circle r={6} fill="#38bdf8" stroke="#fff" strokeWidth={1.5} />
          <text y={-25} textAnchor="middle" fill="#fff" fontSize={16} fontWeight={700} className="pointer-events-none" style={{ textShadow: 'rgba(0,0,0,0.8) 0 2px 8px' }}>{vendas.get(iso)}</text>
        </g>
      ))}
    </svg>
  );
}
