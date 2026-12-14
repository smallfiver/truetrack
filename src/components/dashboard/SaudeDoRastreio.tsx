'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchAuthJson } from '@/lib/auth';
import { cartao, CabecalhoCartao, AtualizadoHa, btnPrincipal, th, td, theadCls, AbasTopo } from '@/components/dashboard/PecasUtmify';

// Saúde do rastreio (padrão UTMify): das vendas aprovadas do período, quantas chegaram sem clique, sem UTM ou sem o
// script TrueTrack (tsid). Por produto e por página: a página com muita venda "sem UTM" é a que está com o rastreio quebrado.

type Linha = { nome: string; total: number; semClique: number; semUtm: number; semTsid: number };
type Dados = { total: number; semClique: number; semUtm: number; semTsid: number; semProduto: number; produtos: Linha[]; paginas: Linha[]; error?: string };

const pct = (n: number, t: number) => (t ? Math.round((n / t) * 100) : 0);
// Até 10% sem rastreio é normal (orgânico, link direto); acima de 30% tem algo quebrado.
const cor = (p: number) => (p <= 10 ? 'text-[#28C76F]' : p <= 30 ? 'text-[#FF9F43]' : 'text-[#EA5455]');

export function SaudeDoRastreio({ produto, dateRange }: { produto?: string | null; dateRange: string }) {
  const [d, setD] = useState<Dados | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [quando, setQuando] = useState<Date | null>(null);
  const [aba, setAba] = useState<'paginas' | 'produtos'>(produto ? 'paginas' : 'produtos');

  const carregar = useCallback(() => {
    setCarregando(true); setErro(null);
    fetchAuthJson<Dados>(`/api/dashboard/rastreio?range=${dateRange}${produto ? `&product_id=${encodeURIComponent(produto)}` : ''}`)
      .then((v) => { setD(v); if (v.error) setErro(v.error); setQuando(new Date()); })
      .catch((e) => setErro(e instanceof Error ? e.message : 'Não foi possível ler as vendas.'))
      .finally(() => setCarregando(false));
  }, [dateRange, produto]);
  useEffect(() => { carregar(); }, [carregar]);

  const CARTOES: [string, number, string][] = d ? [
    ['Vendas no período', d.total, 'Vendas aprovadas (cada item conta).'],
    ['Sem clique do anúncio', d.semClique, 'Chegou sem gclid/gbraid/wbraid/fbclid/ttclid: não dá para ligar à campanha pelo clique.'],
    ['Sem UTM', d.semUtm, 'Chegou sem utm_source e sem utm_campaign: o link do anúncio ou da página perdeu as UTMs.'],
    ['Sem script TrueTrack', d.semTsid, 'Chegou sem tsid: a página não tem o script/TAG TrueTrack ou o checkout não repassou.'],
  ] : [];
  const linhas = d ? (aba === 'paginas' ? d.paginas : d.produtos) : [];

  return (
    <div className="space-y-4">
      <div className={cartao}>
        <CabecalhoCartao titulo="Saúde do Rastreio" subtitulo={`Use essa tela para achar ${produto ? 'as páginas deste produto' : 'os produtos e páginas'} que estão perdendo o rastreio das vendas.`}
          dica="Verde até 10% (orgânico e link direto são normais). Laranja até 30%. Vermelho acima: rastreio quebrado.">
          <div className="flex items-center gap-[24.5px]">
            {carregando ? <span className="text-[14px] text-[#b4b7bd]">Atualizando…</span> : <AtualizadoHa quando={quando} />}
            <button onClick={carregar} disabled={carregando} className={btnPrincipal}>Atualizar</button>
          </div>
        </CabecalhoCartao>
        {erro && <p className="px-[14px] py-3 text-[13px] text-[#EA5455]">{erro}</p>}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {CARTOES.map(([rotulo, n, dica], k) => {
          const p = pct(n, d?.total || 0);
          return (
            <div key={rotulo} className={`${cartao} px-5 py-4`} title={dica}>
              <span className="block text-[14px] font-semibold text-[#d0d2d6]">{rotulo}</span>
              <span className={`block mt-1 text-[22px] font-semibold ${k === 0 ? 'text-zinc-100' : cor(p)}`}>{n}{k > 0 && <span className="text-[14px] ml-1.5">({p}%)</span>}</span>
            </div>
          );
        })}
      </div>

      <div className={`${cartao} overflow-hidden`}>
        <div className="px-[14px] pt-3">
          <AbasTopo abas={[['paginas', 'Por página'], ['produtos', 'Por produto']] as const} ativa={aba} onTrocar={setAba} />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[14px] text-[#d0d2d6]">
            <thead className={theadCls}><tr>{[aba === 'paginas' ? 'Página' : 'Produto', 'Vendas', 'Sem clique', 'Sem UTM', 'Sem script TrueTrack'].map((h) => <th key={h} className={`${th} text-left`}>{h}</th>)}</tr></thead>
            <tbody>
              {d && !linhas.length && <tr><td colSpan={5} className="py-10 text-center text-[13px] text-[#b4b7bd]">Nenhuma venda no período.</td></tr>}
              {linhas.map((l) => (
                <tr key={l.nome} className="border-t border-[#3b4253]">
                  <td className={`${td} max-w-[320px] truncate font-medium text-zinc-100`} title={l.nome}>{l.nome}</td>
                  <td className={td}>{l.total}</td>
                  {[l.semClique, l.semUtm, l.semTsid].map((n, k) => <td key={k} className={`${td} ${cor(pct(n, l.total))}`}>{n} ({pct(n, l.total)}%)</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
