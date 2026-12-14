'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';

import { useCallback, useEffect, useState } from 'react';
import { CreditCard, AlertTriangle, Info, TrendingDown } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { useProduct } from '@/contexts/ProductContext';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl, brl as brlCent, card } from '@/lib/ui';

type Metricas = {
  vendas: number; recusado: number; tentativas: number; pixGerado: number; pixPago: number; abandono: number;
  reembolso: number; chargeback: number; cancelado: number; receita: number; cartao: number;
  aprovacao: number | null; pixPagoPct: number | null; abandonoPct: number | null; reembolsoPct: number | null; ticket: number;
};
type Plataforma = Metricas & { plataforma: string };
type Combinacao = Metricas & {
  plataforma: string; produto: string; cadastrado: boolean; cliqueComprar: number; cliqueAteVenda: number | null; cliqueIncompleto: boolean;
  perda: { vendas: number; valor: number } | null;
};
type Recorte = { plataforma: string; chave: string; vendas: number; recusado: number; tentativas: number; aprovacao: number | null; ticket: number };
type Dados = {
  periodo: { startDate: string; endDate: string; days: number };
  plataformas: Plataforma[];
  combinacoes: Combinacao[];
  comparaveis: { produto: string; plataformas: string[] }[];
  paises: Recorte[];
  formas: Recorte[];
  melhorAprovacao: number | null;
  oportunidades: { tipo: string; onde: string; texto: string; valor: number; teto?: number }[];
  justo: boolean;
};

const NOME: Record<string, string> = { kirvano: 'Kirvano', perfectpay: 'PerfectPay', kiwify: 'Kiwify', stripe: 'Stripe', whop: 'Whop', generic: 'Genérico (teste)' };
const pct = (v: number | null, casas = 1) => (v == null ? '—' : `${v.toFixed(casas).replace('.', ',')}%`);

const PAIS: Record<string, string> = {
  BR: 'Brasil', MX: 'México', CO: 'Colômbia', AR: 'Argentina', ES: 'Espanha', EC: 'Equador', CL: 'Chile',
  PY: 'Paraguai', PR: 'Porto Rico', PE: 'Peru', PA: 'Panamá', CR: 'Costa Rica', US: 'Estados Unidos',
  UY: 'Uruguai', SV: 'El Salvador', GT: 'Guatemala', DO: 'Rep. Dominicana', BO: 'Bolívia', VE: 'Venezuela',
  HN: 'Honduras', NI: 'Nicarágua', IT: 'Itália', PT: 'Portugal',
};
const FORMA: Record<string, string> = {
  visa: 'Visa crédito', master: 'Mastercard crédito', amex: 'Amex', elo: 'Elo', hipercard: 'Hipercard',
  visa_debit: 'Visa DÉBITO', master_debit: 'Mastercard DÉBITO', google_pay: 'Google Pay', apple_pay: 'Apple Pay',
  pix: 'Pix', credit_card: 'Cartão de crédito', boleto: 'Boleto', none: '(a plataforma não informou)', free: 'Gratuito',
};

/** Tabela de um recorte (país ou forma de pagamento). */
function Recortes({ titulo, linhas, rotulos, referencia, nota }: { titulo: string; linhas: Recorte[]; rotulos: Record<string, string>; referencia: number | null; nota: string }) {
  if (!linhas.length) return null;
  return (
    <div className={`${card} space-y-3`}>
      <h3 className="text-sm font-semibold text-zinc-100">{titulo}</h3>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-left text-zinc-500 border-b border-white/8">
            <th className="py-2 pr-3 font-medium">&nbsp;</th>
            <th className="py-2 px-2 font-medium">Plataforma</th>
            <th className="py-2 px-2 font-medium text-right">Aprovação</th>
            <th className="py-2 px-2 font-medium text-right">Tentativas</th>
            <th className="py-2 px-2 font-medium text-right">Vendas</th>
            <th className="py-2 pl-2 font-medium text-right">Recusadas</th>
          </tr></thead>
          <tbody>
            {linhas.map((l) => (
              <tr key={`${l.plataforma}|${l.chave}`} className="border-b border-white/6">
                <td className="py-2 pr-3 text-zinc-200">{rotulos[l.chave] || l.chave}</td>
                <td className="py-2 px-2 text-zinc-400">{NOME[l.plataforma] || l.plataforma}</td>
                <td className={`py-2 px-2 text-right tabular-nums font-semibold ${l.recusado === 0 ? 'text-zinc-500' : corAprovacao(l.aprovacao, referencia)}`}
                  title={l.recusado === 0 ? 'Esta forma nunca é "recusada" — ela simplesmente não é paga. Os 100% não se comparam com cartão; o número real está em "Pix pago" na tabela por plataforma.' : undefined}>
                  {pct(l.aprovacao, 0)}{l.recusado === 0 && <span className="block text-[10px] font-normal text-amber-300">não comparável</span>}
                </td>
                <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{l.tentativas}</td>
                <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{l.vendas}</td>
                <td className="py-2 pl-2 text-right tabular-nums text-red-300">{l.recusado}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] text-zinc-500">{nota}</p>
    </div>
  );
}

/** Verde acima da referência, vermelho bem abaixo. */
function corAprovacao(v: number | null, ref: number | null) {
  if (v == null || ref == null) return 'text-zinc-200';
  if (v >= ref - 2) return 'text-[#E4E6EB]';
  if (v >= ref - 12) return 'text-amber-300';
  return 'text-red-400';
}

function Barra({ valor, max, cor }: { valor: number; max: number; cor: string }) {
  return (
    <div className="h-1.5 bg-white/5 rounded overflow-hidden mt-1">
      <div className={`h-full ${cor}`} style={{ width: `${max > 0 ? Math.min(100, (valor / max) * 100) : 0}%` }} />
    </div>
  );
}

/**
 * Conteúdo puro (sem TopBar): usado na página normal e embutido no dash de cada produto. Filtra pelo
 * produto ativo do contexto — o dash do produto já liga esse filtro ao entrar (setActiveProductId).
 */
export function ChecoutsConteudo() {
  const { pq, activeProduct } = useProduct();
  const { periodo: range } = usePeriodo(); // período global do painel
  const [d, setD] = useState<Dados | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    setErr(null); setD(null);
    fetchAuthJson<Dados>(`/api/checkouts?range=${range}${pq}`).then(setD).catch((e) => setErr(String(e?.message || e)));
  }, [range, pq]);
  useEffect(() => { load(); }, [load]);

  const ref = d?.melhorAprovacao ?? null;

  return (
      <div className="space-y-4">
        <div className={`${card} space-y-2`}>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><CreditCard className="w-4 h-4 text-[#E4E6EB]" /> O número que importa</h3>
          <p className="text-xs text-zinc-300 leading-relaxed">
            <b>Aprovação</b> é quantas, de cada 100 pessoas que tentaram pagar, conseguiram. É o número que mais varia entre plataformas e o que menos aparece
            em relatório — a plataforma mostra o que vendeu, não o que recusou. Dez pontos de aprovação a menos significam dez por cento do seu tráfego pago
            jogado fora, com o anúncio já pago.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SeletorPeriodo />
          {activeProduct && <span className="text-xs text-zinc-500">só {activeProduct.name}</span>}
        </div>

        {err && <p className="text-sm text-red-400">{err}</p>}
        {!d && !err && <p className="text-sm text-zinc-400">Somando as tentativas de pagamento…</p>}

        {d && (
          <>
            {d.oportunidades.length > 0 && (
              <div className={`${card} space-y-2`}>
                <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><TrendingDown className="w-4 h-4 text-amber-300" /> Dinheiro parado no checkout</h3>
                {d.oportunidades.map((o, i) => (
                  <div key={i} className="flex flex-wrap items-baseline gap-2 text-xs border-t border-white/6 pt-2 first:border-0 first:pt-0">
                    <span className="text-zinc-100 font-medium">{o.onde}</span>
                    <span className="text-amber-300 tabular-nums">~{brl(o.valor)}{o.teto ? <span className="text-zinc-500"> de até {brl(o.teto)}</span> : null}</span>
                    <p className="text-zinc-400 w-full">{o.texto}</p>
                  </div>
                ))}
                <p className="text-[11px] text-zinc-500">Estimativa para priorizar, não promessa: aplica a melhor aprovação medida às mesmas tentativas, pelo ticket atual. No pix, usa uma recuperação conservadora de 15%.</p>
              </div>
            )}

            <div className={`${card} space-y-3`}>
              <h3 className="text-sm font-semibold text-zinc-100">Por plataforma</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-zinc-500 border-b border-white/8">
                    <th className="py-2 pr-3 font-medium">Plataforma</th>
                    <th className="py-2 px-2 font-medium text-right">Aprovação</th>
                    <th className="py-2 px-2 font-medium text-right">Tentativas</th>
                    <th className="py-2 px-2 font-medium text-right">Recusadas</th>
                    <th className="py-2 px-2 font-medium text-right">Pix pago</th>
                    <th className="py-2 px-2 font-medium text-right">Abandono</th>
                    <th className="py-2 px-2 font-medium text-right">Reembolso</th>
                    <th className="py-2 px-2 font-medium text-right">Ticket</th>
                    <th className="py-2 pl-2 font-medium text-right">Receita</th>
                  </tr></thead>
                  <tbody>
                    {d.plataformas.map((p) => (
                      <tr key={p.plataforma} className="border-b border-white/6">
                        <td className="py-2 pr-3 text-zinc-200">{NOME[p.plataforma] || p.plataforma}</td>
                        <td className={`py-2 px-2 text-right tabular-nums font-semibold ${corAprovacao(p.aprovacao, ref)}`}>
                          {pct(p.aprovacao)}
                          <Barra valor={p.aprovacao || 0} max={100} cor={p.aprovacao != null && ref != null && p.aprovacao >= ref - 2 ? 'bg-[#28C76F]' : 'bg-amber-400'} />
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{p.tentativas.toLocaleString('pt-BR')}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-red-300">{p.recusado.toLocaleString('pt-BR')}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{p.pixGerado > 0 ? `${pct(p.pixPagoPct, 0)} de ${p.pixGerado}` : '—'}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{pct(p.abandonoPct, 0)}</td>
                        <td className={`py-2 px-2 text-right tabular-nums ${(p.reembolsoPct || 0) >= 8 ? 'text-red-400' : 'text-zinc-300'}`}>{pct(p.reembolsoPct, 1)}</td>
                        <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{brlCent(p.ticket)}</td>
                        <td className="py-2 pl-2 text-right tabular-nums text-zinc-100">{brl(p.receita)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="rounded-lg border border-sky-500/20 bg-sky-500/5 p-3">
                <p className="text-xs text-sky-200 flex items-start gap-1.5">
                  <Info className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                  {d.justo
                    ? <span>Há produto rodando em mais de uma plataforma no período — a comparação da tabela abaixo é justa para ele.</span>
                    : <span><b>Esta tabela compara públicos, não checkouts.</b> Cada plataforma aqui vende produtos diferentes, para países diferentes. Cartão recusado é muito mais comum no LATAM do que no Brasil, então parte da diferença é o público, não a plataforma. Para saber qual checkout é melhor, rode o <b>mesmo produto</b> nos dois por algumas semanas.</span>}
                </p>
              </div>
            </div>

            <div className={`${card} space-y-3`}>
              <h3 className="text-sm font-semibold text-zinc-100">Produto por produto <span className="text-zinc-500 font-normal">— onde a comparação é honesta</span></h3>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-left text-zinc-500 border-b border-white/8">
                    <th className="py-2 pr-3 font-medium">Produto</th>
                    <th className="py-2 px-2 font-medium">Plataforma</th>
                    <th className="py-2 px-2 font-medium text-right">Aprovação</th>
                    <th className="py-2 px-2 font-medium text-right">Tentativas</th>
                    <th className="py-2 px-2 font-medium text-right">Clicou comprar</th>
                    <th className="py-2 px-2 font-medium text-right">Clique → venda</th>
                    <th className="py-2 px-2 font-medium text-right">Reembolso</th>
                    <th className="py-2 pl-2 font-medium text-right">Ticket</th>
                  </tr></thead>
                  <tbody>
                    {d.combinacoes.map((c) => {
                      const duplo = d.comparaveis.some((x) => x.produto === c.produto);
                      return (
                        <tr key={`${c.plataforma}|${c.produto}`} className="border-b border-white/6">
                          <td className="py-2 pr-3 max-w-[260px]">
                            <span className="text-zinc-200 truncate block" title={c.produto}>{c.produto}</span>
                            {duplo && <span className="text-[10px] text-[#E4E6EB]">roda em mais de uma plataforma</span>}
                            {!c.cadastrado && <span className="text-[10px] text-amber-300">produto não cadastrado</span>}
                          </td>
                          <td className="py-2 px-2 text-zinc-400">{NOME[c.plataforma] || c.plataforma}</td>
                          <td className={`py-2 px-2 text-right tabular-nums font-semibold ${corAprovacao(c.aprovacao, ref)}`}>{pct(c.aprovacao, 0)}</td>
                          <td className="py-2 px-2 text-right tabular-nums text-zinc-300">{c.tentativas}</td>
                          <td className="py-2 px-2 text-right tabular-nums text-zinc-400">{c.cliqueComprar > 0 ? c.cliqueComprar.toLocaleString('pt-BR') : '—'}</td>
                          <td className="py-2 px-2 text-right tabular-nums text-zinc-400" title={c.cliqueIncompleto ? 'Medimos menos cliques do que tentativas de pagamento: falta o script em algum domínio deste produto.' : undefined}>
                            {c.cliqueAteVenda == null ? (c.cliqueIncompleto ? <span className="text-amber-300">falta dado</span> : '—') : pct(c.cliqueAteVenda, 1)}
                          </td>
                          <td className={`py-2 px-2 text-right tabular-nums ${(c.reembolsoPct || 0) >= 10 ? 'text-red-400' : 'text-zinc-400'}`}>{pct(c.reembolsoPct, 0)}</td>
                          <td className="py-2 pl-2 text-right tabular-nums text-zinc-300">{brlCent(c.ticket)}</td>
                        </tr>
                      );
                    })}
                    {d.combinacoes.length === 0 && <tr><td colSpan={8} className="py-8 text-center text-zinc-500">Nenhum produto com 10 tentativas de pagamento no período.</td></tr>}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] text-zinc-500 leading-relaxed">
                “Clicou comprar” vem do rastreamento da página; “tentativas” vêm da plataforma. A distância entre os dois é quanto se perde
                entre o botão e o pagamento — mas a mesma pessoa pode clicar várias vezes, então use como tendência, não como número exato.
                Produto com menos de 10 tentativas fica de fora: com pouco volume a aprovação oscila demais.
                Onde aparece <b className="text-amber-300">falta dado</b>, medimos menos cliques do que tentativas de pagamento — falta o script em algum domínio daquele produto.
              </p>
            </div>

            <Recortes titulo="Aprovação por país" linhas={d.paises} rotulos={PAIS} referencia={ref}
              nota="Cartão estrangeiro recusa mais, e o quanto varia por país. Um país com aprovação muito baixa e volume relevante é candidato a sair da segmentação — você paga o clique e o checkout devolve. País com menos de 10 tentativas fica de fora." />

            <Recortes titulo="Aprovação por forma de pagamento" linhas={d.formas} rotulos={FORMA} referencia={ref}
              nota="Débito e carteira digital costumam aprovar bem menos que crédito. Se uma forma quase nunca passa, vale desligar no checkout: a pessoa tenta outra em vez de desistir. Pix e boleto aparecem como &quot;não comparável&quot;: eles nunca são recusados, só deixam de ser pagos — o número deles é a coluna Pix pago, lá em cima. &quot;A plataforma não informou&quot; é falha de dado dela, não um meio de pagamento." />

            {!d.justo && (
              <div className={`${card} space-y-2`}>
                <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-amber-300" /> Como fazer um teste que vale</h3>
                <ol className="text-xs text-zinc-300 space-y-1 list-decimal list-inside leading-relaxed">
                  <li>Escolha <b>um</b> produto que já vende bem e tem volume.</li>
                  <li>Crie o mesmo produto na outra plataforma, com o mesmo preço e a mesma oferta.</li>
                  <li>Cadastre o novo código de checkout no mesmo produto do painel — as duas vias contam junto.</li>
                  <li>Mande metade do tráfego para cada um, pelo menos duas semanas ou 200 tentativas de pagamento.</li>
                  <li>Volte aqui: a linha do produto vai aparecer nas duas plataformas, lado a lado.</li>
                </ol>
                <p className="text-[11px] text-zinc-500">Sem isso, qualquer conclusão sobre “qual checkout é melhor” está comparando países e ofertas diferentes.</p>
              </div>
            )}
          </>
        )}
      </div>
  );
}

// Página de sempre: mesma tela, com TopBar e filtro do produto ativo do menu geral.
export default function CheckoutsPage() {
  return (
    <div className="min-h-screen">
      <TopBar filtraProduto title="Checkouts" subtitle="Qual plataforma de pagamento converte melhor — e quanto custa a que converte pior" />
      <div className="p-4 sm:p-6">
        <ChecoutsConteudo />
      </div>
    </div>
  );
}
