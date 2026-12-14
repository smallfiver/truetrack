'use client';

import { useCallback, useEffect, useState } from 'react';
import { usePeriodo } from '@/contexts/PeriodoContext';
import { useProduct } from '@/contexts/ProductContext';
import { fetchAuthJson } from '@/lib/auth';
import { inp } from '@/lib/ui';
import { VendasRastreadasConteudo } from '@/app/dashboard/vendas-rastreadas/page';
import { AbasTopo, AtualizadoHa, btnPrincipal, cartao, CabecalhoCartao, rotuloFiltro, td, ThOrdenavel, theadCls, tfootCls, useOrdem } from '@/components/dashboard/PecasUtmify';

// Seção "Pedidos" com 2 abas (09/11/2026, pedido do dono: "igual UTMify, sem perder a tela que tenho na TrueTrack"):
//  - Pedidos: tabela no desenho da UTMify (Data, Status, Produto, Fat. Bruto, Fat. Líquido, Tipo, E-mail, UTMs), 100 por página.
//  - Rastreamento: a tela de antes (Vendas Rastreadas), sem mudança: cobertura de gclid/tsid, campanha, anúncio, jornada.
// Fora: colunas src e sck (o TrueTrack não guarda esses campos).
type Pedido = {
  id: number; created_at: string; event_name: string; product_name: string | null; purchase_type: string | null; customer_email: string | null;
  utm_source: string | null; utm_medium: string | null; utm_campaign: string | null; utm_content: string | null; utm_term: string | null; bruto: number; liquido: number;
};
type Resp = { pedidos: Pedido[]; total: number; bruto: number; liquido: number; porPagina: number; pagina: number };
const STATUS: Record<string, [string, string]> = {
  purchase: ['Aprovada', 'text-[#28C76F]'], pix_generated: ['Pendente', 'text-[#FF9F43]'], in_process: ['Pendente', 'text-[#FF9F43]'],
  payment_refused: ['Recusada', 'text-[#EA5455]'], canceled: ['Cancelada', 'text-[#b4b7bd]'], refund: ['Reembolsada', 'text-[#EA5455]'],
  chargeback: ['Chargeback', 'text-[#EA5455]'], chargedback: ['Chargeback', 'text-[#EA5455]'],
};
const FILTRO_STATUS: [string, string][] = [['', 'Qualquer'], ['aprovada', 'Aprovada'], ['pendente', 'Pendente'], ['recusada', 'Recusada'], ['cancelada', 'Cancelada'], ['reembolsada', 'Reembolsada'], ['chargeback', 'Chargeback']];
const TIPO: Record<string, string> = { front: 'Principal', order_bump: 'Order bump', upsell: 'Upsell', downsell: 'Downsell' };
const PERIODOS: [string, string][] = [['today', 'Hoje'], ['yesterday', 'Ontem'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias'], ['90d', 'Últimos 90 dias']];
const brl = (v: number) => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const quando = (utc: string) => new Date(utc.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }).replace(',', '');
const celula = td;
const DICA_UTM = (k: string) => `Valor exato do '${k}' recebido`;
const COLUNAS_UTM = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'] as const;

function TabelaPedidos() {
  const { pq, products } = useProduct();
  const { periodo, setPeriodo } = usePeriodo();
  const [status, setStatus] = useState('');
  const [produto, setProduto] = useState<string | null>(null); // null = o do dashboard aberto
  const [pagina, setPagina] = useState(1);
  const [d, setD] = useState<Resp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [quandoAtualizou, setQuandoAtualizou] = useState<Date | null>(null);

  const filtroProduto = produto === null ? pq : produto ? `&product_id=${encodeURIComponent(produto)}` : '';
  const load = useCallback(() => {
    setCarregando(true); setErro(null);
    fetchAuthJson<Resp>(`/api/pedidos?range=${periodo}&pagina=${pagina}${status ? `&status=${status}` : ''}${filtroProduto}`)
      .then((r) => { setD(r); setQuandoAtualizou(new Date()); }).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  }, [periodo, pagina, status, filtroProduto]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPagina(1); }, [periodo, status, filtroProduto]);

  // Ordena a página aberta (100 pedidos) pela coluna clicada, como na UTMify.
  const ordem = useOrdem<Pedido>((p, c) => (p as unknown as Record<string, string | number | null>)[c] ?? null);
  const paginas = d ? Math.max(1, Math.ceil(d.total / d.porPagina)) : 1;
  return (
    <div className={cartao}>
      <CabecalhoCartao titulo="Pedidos" subtitulo="Use essa tela para visualizar os últimos pedidos registrados na sua conta.">
        <AtualizadoHa quando={quandoAtualizou} />
        <button onClick={load} disabled={carregando} className={btnPrincipal}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
      </CabecalhoCartao>

      <div className="grid gap-x-7 gap-y-4 px-[18px] pt-[14px] pb-6 grid-cols-1 sm:grid-cols-[1fr_1.5fr_1.5fr] lg:grid-cols-[200px_313px_313px]">
        <label className="space-y-1.5"><span className={rotuloFiltro}>Status</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)} className={`${inp} w-full cursor-pointer`}>{FILTRO_STATUS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}</select>
        </label>
        <label className="space-y-1.5"><span className={rotuloFiltro}>Produto</span>
          <select value={produto ?? '__dash'} onChange={(e) => setProduto(e.target.value === '__dash' ? null : e.target.value)} className={`${inp} w-full cursor-pointer`}>
            <option value="__dash">Do dashboard</option>
            <option value="">Qualquer</option>
            {products.filter((p) => !p.short_label).map((p) => <option key={p.id} value={p.name}>{p.name}</option>)}
          </select>
        </label>
        <label className="space-y-1.5"><span className={rotuloFiltro}>Data de cadastro</span>
          <select value={periodo} onChange={(e) => setPeriodo(e.target.value)} className={`${inp} w-full cursor-pointer`}>
            {!PERIODOS.some(([v]) => v === periodo) && <option value={periodo}>Personalizado</option>}
            {PERIODOS.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
        </label>
      </div>

      {erro && <p className="px-[14px] pb-4 text-sm text-[#EA5455]">{erro}</p>}
      <div className="overflow-auto max-h-[75vh]">
        <table className="w-full text-[13px] text-[#b4b7bd]">
          <thead className={theadCls}>
            <tr>
              <ThOrdenavel rotulo="Data" {...ordem.props("created_at")} />
              <ThOrdenavel rotulo="Status" {...ordem.props("event_name")} />
              <ThOrdenavel rotulo="Produto" {...ordem.props("product_name")} />
              <ThOrdenavel rotulo="Fat. Bruto" dica="Faturamento bruto da venda (valor pago pelo comprador)." {...ordem.props("bruto")} />
              <ThOrdenavel rotulo="Fat. Líquido" dica="Fat. Líq. = Fat. Bruto - taxa da plataforma - imposto sobre a venda." {...ordem.props("liquido")} />
              <ThOrdenavel rotulo="Tipo" {...ordem.props("purchase_type")} />
              <ThOrdenavel rotulo="E-mail" dica="E-mail do comprador" {...ordem.props("customer_email")} />
              {COLUNAS_UTM.map((h) => <ThOrdenavel key={h} rotulo={h} dica={DICA_UTM(h)} {...ordem.props(h)} />)}
            </tr>
          </thead>
          <tbody>
            {!d && !erro && <tr><td colSpan={12} className="py-8 text-center text-[#676d7d]">Carregando…</td></tr>}
            {d && d.pedidos.length === 0 && <tr><td colSpan={12} className="py-8 text-center text-[#676d7d]">Nenhum pedido no período.</td></tr>}
            {ordem.ordenar(d?.pedidos || []).map((p) => {
              const [rot, cor] = STATUS[p.event_name] || [p.event_name, ''];
              return (
                <tr key={p.id} className="border-t border-[#3b4253] hover:bg-white/[0.02]">
                  <td className={`${celula} text-[#d0d2d6]`}>{quando(p.created_at)}</td>
                  <td className={`${celula} font-medium ${cor}`}>{rot}</td>
                  <td className={`${celula} !whitespace-normal min-w-[110px] max-w-[160px]`}>{p.product_name || '--'}</td>
                  <td className={`${celula} text-right tabular-nums`}>{brl(p.bruto)}</td>
                  <td className={`${celula} text-right tabular-nums`}>{brl(p.liquido)}</td>
                  <td className={celula}>{TIPO[p.purchase_type || ''] || 'Desconhecido'}</td>
                  <td className={celula}>{p.customer_email || '--'}</td>
                  {COLUNAS_UTM.map((k) => <td key={k} className={`${celula} max-w-[220px] truncate`} title={p[k] || ''}>{p[k] || '--'}</td>)}
                </tr>
              );
            })}
          </tbody>
          {d && d.total > 0 && (
            <tfoot className={tfootCls}>
              <tr>
                <td className={`${celula} py-3`}>{d.total} {d.total === 1 ? 'venda' : 'vendas'}</td>
                <td className={`${celula} py-3`}>N/A</td>
                <td className={`${celula} py-3`}>N/A</td>
                <td className={`${celula} py-3 text-right tabular-nums`} title="Só aprovadas">{brl(d.bruto)}</td>
                <td className={`${celula} py-3 text-right tabular-nums`} title="Só aprovadas">{brl(d.liquido)}</td>
                {Array.from({ length: 7 }, (_, i) => <td key={i} className={`${celula} py-3`}>N/A</td>)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {paginas > 1 && (
        <div className="flex items-center justify-end gap-3 px-5 py-3 text-xs text-[#b4b7bd]">
          <button disabled={pagina <= 1} onClick={() => setPagina(pagina - 1)} className="px-3 py-1.5 rounded border border-[#404656] disabled:opacity-40 cursor-pointer">Anterior</button>
          <span>Página {pagina} de {paginas}</span>
          <button disabled={pagina >= paginas} onClick={() => setPagina(pagina + 1)} className="px-3 py-1.5 rounded border border-[#404656] disabled:opacity-40 cursor-pointer">Próxima</button>
        </div>
      )}
    </div>
  );
}

const ABAS = [['pedidos', 'Pedidos'], ['rastreamento', 'Rastreamento TrueTrack']] as const;

export function PedidosConteudo() {
  const [aba, setAba] = useState<(typeof ABAS)[number][0]>('pedidos');
  return (
    <div className="flex flex-col min-h-full">
      <div className="px-4 sm:px-6 pt-4 -mb-6"><AbasTopo abas={ABAS} ativa={aba} onTrocar={setAba} /></div>
      {aba === 'pedidos' ? <div className="p-4 sm:p-6"><TabelaPedidos /></div> : <VendasRastreadasConteudo />}
    </div>
  );
}
