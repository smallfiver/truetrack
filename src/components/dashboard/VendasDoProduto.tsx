'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, brl as brlCent, inp } from '@/lib/ui';
import { INTERVALOS, useAutoAtualizar } from '@/lib/useAutoAtualizar';
import { IdadeDoDado } from '@/components/dashboard/IdadeDoDado';
import { BotaoFiltros, btnPrincipal, cartao, CabecalhoCartao, Dica, rotuloFiltro, td, ThOrdenavel, theadCls, tfootCls, useOrdem } from '@/components/dashboard/PecasUtmify';

// Aba "Eventos" do dashboard do produto, no desenho da tela Eventos da UTMify (raio-X REA 09/11/2026):
// cartão com título + seta ↑ (esconde filtros) + Atualizar, filtros em linha, quadro "Funil do período ⓘ" e tabela com
// linha de TOTAL. Diferença de fonte: a UTMify mostra eventos do PIXEL; aqui são os avisos das plataformas de pagamento
// (webhook), que é o que o TrueTrack guarda por evento. O bloco "Webhook por plataforma" (só do TrueTrack) segue no quadro.

type Eventos = {
  contadores: { tipo: string; n: number; v: number }[];
  reembolso: { n: number; v: number };
  plataformas: { plataforma: string; eventos: number; ultimo: string | null; ultimaVenda: string | null; recebidos: string[]; naoVistos: string[] }[];
  feed: { id: number; quando: string; plataforma: string; evento: string; etapa: string; valorBrl: number; valor: number; moeda: string; forma: string | null; pais: string | null; nome: string | null; campanha: string | null }[];
  filtro: string | null;
};

const NOME: Record<string, string> = {
  purchase: 'Compra aprovada', pix_generated: 'Pix gerado', abandoned_checkout: 'Abandonou o checkout',
  payment_refused: 'Pagamento recusado', refund: 'Reembolso', chargeback: 'Chargeback', canceled: 'Cancelado',
};
// Cor só com significado (verde = bom, vermelho = ruim, laranja = pendente), como na UTMify.
const COR: Record<string, string> = {
  purchase: 'text-[#28C76F]', pix_generated: 'text-[#FF9F43]', abandoned_checkout: 'text-[#b4b7bd]',
  payment_refused: 'text-[#EA5455]', refund: 'text-[#EA5455]', chargeback: 'text-[#EA5455]', canceled: 'text-[#b4b7bd]',
};
const ETAPA: Record<string, string> = { order_bump: 'Order bump', upsell: 'Upsell', downsell: 'Downsell' };

/** "2026-09-21 14:03:11" (UTC) → "21/09/2026 11:03" (Brasília) */
function hora(s: string) {
  const d = new Date(s.replace(' ', 'T') + 'Z');
  if (isNaN(d.getTime())) return s;
  const b = new Date(d.getTime() - 3 * 3600_000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(b.getUTCDate())}/${p(b.getUTCMonth() + 1)}/${b.getUTCFullYear()} ${p(b.getUTCHours())}:${p(b.getUTCMinutes())}`;
}
function ha(s: string | null) {
  if (!s) return 'nunca';
  const min = Math.max(0, Math.round((Date.now() - new Date(s.replace(' ', 'T') + 'Z').getTime()) / 60000));
  if (min < 60) return `há ${min} min`;
  if (min < 1440) return `há ${Math.round(min / 60)} h`;
  return `há ${Math.round(min / 1440)} d`;
}

export function VendasDoProduto({ produto, dateRange }: { produto: string; dateRange: string }) {
  const [d, setD] = useState<Eventos | null>(null);
  const [tipo, setTipo] = useState('');
  const [plataforma, setPlataforma] = useState('');
  const [filtrosAbertos, setFiltrosAbertos] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  type Linha = Eventos['feed'][number];
  const ordem = useOrdem<Linha>((f, c) => (c === 'quando' ? f.quando : c === 'evento' ? f.evento : c === 'plataforma' ? f.plataforma : c === 'etapa' ? f.etapa
    : c === 'valor' ? f.valorBrl : c === 'forma' ? f.forma : c === 'pais' ? f.pais : c === 'comprador' ? [f.nome, f.campanha].filter(Boolean).join(' · ') : null));

  // `silencioso` = atualização automática: troca a lista sem apagar a tela. A rota só lê do banco (D1).
  const geracao = useRef(0); // só a carga completa avança; resposta de carga antiga é descartada
  const buscar = useCallback((silencioso: boolean) => {
    const minha = silencioso ? geracao.current : ++geracao.current;
    return fetchAuthJson<Eventos>(`/api/products/eventos?range=${dateRange}&product_id=${encodeURIComponent(produto)}${tipo ? `&tipo=${tipo}` : ''}`)
      .then((r) => { if (minha === geracao.current) setD(r); });
  }, [produto, dateRange, tipo]);
  const recarregar = useCallback(() => buscar(true), [buscar]);
  const auto = useAutoAtualizar(recarregar, { intervalo: INTERVALOS.leve });
  const { marcar } = auto;
  useEffect(() => {
    setErr(null);
    buscar(false).then(marcar).catch((e) => setErr(String(e?.message || e)));
  }, [buscar, marcar]);
  const atualizar = () => { setCarregando(true); setErr(null); buscar(false).then(marcar).catch((e) => setErr(String(e?.message || e))).finally(() => setCarregando(false)); };

  const total = d ? d.contadores.reduce((s, c) => s + c.n, 0) : 0;
  const feed = ordem.ordenar((d?.feed || []).filter((f) => !plataforma || f.plataforma === plataforma));
  const aprovadas = feed.filter((f) => f.evento === 'purchase').length;

  return (
    <div className={cartao}>
      <CabecalhoCartao titulo="Eventos" subtitulo="Use essa tela para visualizar os eventos enviados pelas plataformas de pagamento." />

      <div className="flex flex-wrap items-center gap-3 px-[14px] py-[21px] border-b border-[#3b4253]">
        <BotaoFiltros sozinho abertos={filtrosAbertos} onTrocar={() => setFiltrosAbertos(!filtrosAbertos)} />
        <IdadeDoDado className="ml-2" telaEm={auto.atualizadoEm} falhas={auto.falhas} emPausa={auto.emPausa} intervalo={INTERVALOS.leve} produto={produto} />
        <button onClick={atualizar} disabled={carregando} className={`${btnPrincipal} ml-auto`}>{carregando ? 'Atualizando…' : 'Atualizar'}</button>
      </div>

      {filtrosAbertos && (
        <div className="grid gap-x-7 gap-y-4 px-[18px] pt-[14px] pb-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1.5"><span className={rotuloFiltro}>Eventos</span>
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={`${inp} w-full cursor-pointer`}>
              <option value="">Qualquer</option>
              {Object.entries(NOME).map(([v, r]) => <option key={v} value={v}>{r}</option>)}
            </select>
          </label>
          <label className="space-y-1.5"><span className={rotuloFiltro}>Plataforma</span>
            <select value={plataforma} onChange={(e) => setPlataforma(e.target.value)} className={`${inp} w-full cursor-pointer capitalize`}>
              <option value="">Todas</option>
              {(d?.plataformas || []).map((p) => <option key={p.plataforma} value={p.plataforma}>{p.plataforma}</option>)}
            </select>
          </label>
        </div>
      )}

      {err && <p className="px-[14px] pb-4 text-sm text-[#EA5455]">{err}</p>}

      {/* Quadro "Funil do período": a contagem de cada tipo de aviso; clique filtra a tabela. */}
      <div className="mx-[14px] mb-12 rounded-md border border-[#404656] px-[18px] py-5">
        <h3 className="text-[19px] font-medium text-[#d0d2d6] flex items-center">Funil do período<Dica texto="Quantos avisos de cada tipo as plataformas de pagamento mandaram sobre este produto no período. Clique para filtrar a tabela." /></h3>
        {!d && !err && <p className="text-[13px] text-[#b4b7bd] mt-6">Carregando…</p>}
        {d && total === 0 && (
          <p className="text-[13px] text-[#b4b7bd] mt-6 flex items-start gap-1.5"><AlertTriangle className="w-3.5 h-3.5 mt-0.5 text-[#FF9F43] shrink-0" />
            Nenhum evento recebido deste produto no período. Ou não houve tentativa de compra, ou o webhook ainda não foi configurado na plataforma de pagamento (marque todos os eventos).</p>
        )}
        {d && total > 0 && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 mt-4">
              {d.contadores.map((c) => (
                <button key={c.tipo} onClick={() => setTipo(tipo === c.tipo ? '' : c.tipo)}
                  className={`text-left rounded-md border p-2.5 cursor-pointer ${tipo === c.tipo ? 'border-[#005AE3] bg-[#005AE3]/10' : 'border-[#404656] hover:border-[#676d7d]'}`}>
                  <p className="text-[11px] text-[#b4b7bd] leading-tight">{NOME[c.tipo]}</p>
                  <p className={`text-lg font-semibold tabular-nums ${COR[c.tipo] || 'text-[#d0d2d6]'}`}>{c.n}</p>
                  {['purchase', 'refund', 'chargeback'].includes(c.tipo) && c.n > 0 && <p className="text-[11px] text-[#b4b7bd]">{brl(c.v)}</p>}
                </button>
              ))}
            </div>
            <div className="mt-4 space-y-1.5">
              {d.plataformas.map((p) => (
                <div key={p.plataforma} className="text-[12px] text-[#b4b7bd]">
                  <span className="inline-flex items-center gap-1.5 text-[#d0d2d6] capitalize mr-3"><CheckCircle2 className="w-3.5 h-3.5 text-[#28C76F]" /> {p.plataforma}</span>
                  {p.eventos} aviso(s) · último aviso {ha(p.ultimo)} · última venda {ha(p.ultimaVenda)}
                  {p.naoVistos.length > 0 && <span className="block text-[#676d7d] mt-0.5">Ainda não chegou: {p.naoVistos.map((t) => NOME[t].toLowerCase()).join(', ')}. Se o evento não está marcado no webhook, marque todos os eventos na plataforma.</span>}
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      <div className="overflow-auto max-h-[70vh]">
        <table className="w-full text-[13px] text-[#b4b7bd]">
          <thead className={theadCls}>
            <tr>
              <ThOrdenavel rotulo="Data/Hora" {...ordem.props('quando')} />
              <ThOrdenavel rotulo="Status" {...ordem.props('evento')} />
              <ThOrdenavel rotulo="Plataforma" {...ordem.props('plataforma')} />
              <ThOrdenavel rotulo="Evento" dica="Etapa da compra: principal, order bump, upsell ou downsell." {...ordem.props('etapa')} />
              <ThOrdenavel rotulo="Valor" alinhar="right" {...ordem.props('valor')} />
              <ThOrdenavel rotulo="Pagamento" {...ordem.props('forma')} />
              <ThOrdenavel rotulo="País" {...ordem.props('pais')} />
              <ThOrdenavel rotulo="Comprador · Campanha" {...ordem.props('comprador')} />
            </tr>
          </thead>
          <tbody>
            {d && feed.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-[#676d7d]">Nada deste tipo no período.</td></tr>}
            {feed.map((f) => (
              <tr key={f.id} className="border-t border-[#3b4253] hover:bg-white/[0.02]">
                <td className={`${td} text-[#d0d2d6] tabular-nums`}>{hora(f.quando)}</td>
                <td className={`${td} font-medium ${COR[f.evento] || ''}`}>{NOME[f.evento] || f.evento}</td>
                <td className={`${td} capitalize`}>{f.plataforma}</td>
                <td className={td}>{ETAPA[f.etapa] || 'Principal'}</td>
                <td className={`${td} text-right tabular-nums`}>
                  {f.valorBrl ? brlCent(f.valorBrl) : 'N/A'}
                  {f.moeda !== 'BRL' && f.valor ? <span className="block text-[11px] text-[#676d7d]">{f.valor} {f.moeda}</span> : null}
                </td>
                <td className={`${td} uppercase`}>{f.forma || 'N/A'}</td>
                <td className={td}>{f.pais || 'N/A'}</td>
                <td className={`${td} max-w-[280px] truncate`} title={[f.nome, f.campanha].filter(Boolean).join(' · ')}>{[f.nome, f.campanha].filter(Boolean).join(' · ') || 'N/A'}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className={tfootCls}>
            <tr>
              <td className={`${td} py-3`}>Total: {feed.length}</td>
              <td className={`${td} py-3`}>Aprovadas: {aprovadas}</td>
              {Array.from({ length: 6 }, (_, i) => <td key={i} className={`${td} py-3`}>N/A</td>)}
            </tr>
          </tfoot>
        </table>
      </div>
    </div>
  );
}
