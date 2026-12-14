'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchAuthJson } from '@/lib/auth';
import { formatCurrency } from '@/lib/utils';
import { cartao, CabecalhoCartao, AtualizadoHa, btnPrincipal, th, td, theadCls } from '@/components/dashboard/PecasUtmify';

// Venda real por cliente (padrão UTMify): front + bump + upsell do mesmo cliente contam como UMA venda.
// CPA real = gasto do Resumo (Google + TikTok, mesmo cálculo) ÷ clientes. Ao lado, o CPA "por item", que é o que a UTMify mostra.

type Item = { tipo: string; produto: string | null; valor: number };
type Dados = { clientes: number; itens: number; comExtra: number; receita: number; liquido: number; ultimas: { id: number; dia: string; produto: string | null; receita: number; sozinha: boolean; qtdItens: number; itens: Item[] }[]; error?: string };
const COR_TIPO: Record<string, string> = { front: 'bg-[#005AE3]/15 text-[#7DB4FF]', bump: 'bg-[#28C76F]/15 text-[#28C76F]', upsell: 'bg-[#FF9F43]/15 text-[#FF9F43]', downsell: 'bg-[#EA5455]/15 text-[#EA5455]' };

export function VendasPorCliente({ produto, dateRange }: { produto?: string | null; dateRange: string }) {
  const [d, setD] = useState<Dados | null>(null);
  const [gasto, setGasto] = useState<number | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [quando, setQuando] = useState<Date | null>(null);

  const carregar = useCallback(() => {
    setCarregando(true); setErro(null);
    const q = `range=${dateRange}${produto ? `&product_id=${encodeURIComponent(produto)}` : ''}`;
    Promise.all([
      fetchAuthJson<Dados>(`/api/dashboard/clientes?${q}`),
      fetchAuthJson<{ summary?: { spend?: number } }>(`/api/dashboard/metrics?${q}`).catch(() => null),
    ])
      .then(([v, m]) => { setD(v); setGasto(m?.summary?.spend ?? null); if (v.error) setErro(v.error); setQuando(new Date()); })
      .catch((e) => setErro(e instanceof Error ? e.message : 'Não foi possível ler as vendas.'))
      .finally(() => setCarregando(false));
  }, [dateRange, produto]);
  useEffect(() => { carregar(); }, [carregar]);

  const cpaReal = d && gasto != null && d.clientes ? gasto / d.clientes : null;
  const cpaItem = d && gasto != null && d.itens ? gasto / d.itens : null;
  const CARTOES: [string, string, string?][] = d ? [
    ['Clientes (vendas reais)', String(d.clientes)],
    ['Itens vendidos', String(d.itens), 'É o número que a UTMify chama de vendas.'],
    ['Itens por cliente', d.clientes ? (d.itens / d.clientes).toFixed(2).replace('.', ',') : '—'],
    ['Levaram bump/upsell', d.clientes ? `${Math.round((d.comExtra / d.clientes) * 100)}%` : '—'],
    ['Ticket médio por cliente', d.clientes ? formatCurrency(d.receita / d.clientes) : '—'],
    ['Gasto com anúncios', gasto != null ? formatCurrency(gasto) : '—'],
    ['CPA real (por cliente)', cpaReal != null ? formatCurrency(cpaReal) : '—', 'Gasto ÷ clientes. É quanto custa trazer um comprador.'],
    ['CPA por item (UTMify)', cpaItem != null ? formatCurrency(cpaItem) : '—', 'Gasto ÷ itens. Parece mais barato porque conta bump e upsell como venda.'],
  ] : [];

  return (
    <div className="space-y-4">
      <div className={cartao}>
        <CabecalhoCartao titulo="Vendas por Cliente" subtitulo="Use essa tela para ver quantos compradores de verdade você teve: front + bump + upsell do mesmo cliente contam como uma venda.">
          <div className="flex items-center gap-[24.5px]">
            {carregando ? <span className="text-[14px] text-[#b4b7bd]">Atualizando…</span> : <AtualizadoHa quando={quando} />}
            <button onClick={carregar} disabled={carregando} className={btnPrincipal}>Atualizar</button>
          </div>
        </CabecalhoCartao>
        {erro && <p className="px-[14px] py-3 text-[13px] text-[#EA5455]">{erro}</p>}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {CARTOES.map(([rotulo, valor, dica]) => (
          <div key={rotulo} className={`${cartao} px-5 py-4`} title={dica}>
            <span className={`block text-[14px] font-semibold ${rotulo.startsWith('CPA real') ? 'text-[#28C76F]' : 'text-[#d0d2d6]'}`}>{rotulo}</span>
            <span className={`block mt-1 text-[22px] font-semibold ${rotulo.startsWith('CPA real') ? 'text-[#28C76F]' : 'text-zinc-100'}`}>{valor}</span>
          </div>
        ))}
      </div>

      <div className={`${cartao} overflow-hidden`}>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px] text-[#d0d2d6]">
            <thead className={theadCls}><tr>{['Dia', 'Produto', 'O que o cliente levou', 'Valor da venda'].map((h) => <th key={h} className={`${th} text-left`}>{h}</th>)}</tr></thead>
            <tbody>
              {d && !d.ultimas.length && <tr><td colSpan={4} className="py-10 text-center text-[13px] text-[#b4b7bd]">Nenhuma venda no período.</td></tr>}
              {d?.ultimas.map((v) => (
                <tr key={v.id} className="border-t border-[#3b4253]">
                  <td className={td}>{v.dia.split('-').reverse().join('/')}</td>
                  <td className={`${td} max-w-[260px] truncate`} title={v.produto || ''}>{v.produto || '—'}</td>
                  <td className={td}>
                    <span className="flex flex-wrap gap-1.5">
                      {v.itens.map((i, k) => <span key={k} className={`px-2 py-0.5 rounded-full text-[12px] font-semibold ${COR_TIPO[i.tipo] || COR_TIPO.front}`} title={i.produto || ''}>{i.tipo} · {formatCurrency(i.valor)}</span>)}
                      {v.qtdItens > v.itens.length && <span className="px-2 py-0.5 rounded-full text-[12px] font-semibold bg-[#28C76F]/15 text-[#28C76F]" title="A plataforma mandou bump/upsell junto no mesmo pedido">+{v.qtdItens - v.itens.length} no mesmo pedido</span>}
                      {v.sozinha &&<span className="text-[12px] text-[#b4b7bd]" title="Extra sem o front: virou venda sozinha">(sem front)</span>}
                    </span>
                  </td>
                  <td className={`${td} font-semibold text-zinc-100`}>{formatCurrency(v.receita)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
