'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { useProduct } from '@/contexts/ProductContext';
import { Fingerprint, ChevronDown, ChevronRight, HelpCircle } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { fetchAuthJson } from '@/lib/auth';
import { moeda } from '@/lib/ui';
import { INTERVALOS, useAutoAtualizar } from '@/lib/useAutoAtualizar';
import { IdadeDoDado } from '@/components/dashboard/IdadeDoDado';

type Sale = {
  id: number; at: string; platform: string; product: string; step: string; value: number; payment: string; name: string; page: string | null;
  device: string | null; city: string; utm_source: string | null; utm_medium: string | null; utm_term: string | null; campaign_id: string | null;
  campaign: string | null; account: string | null; ad_id: string | null; gclid: string | null; gbraid: string | null; wbraid: string | null;
  fbclid: string | null; tsid: string | null; matched: boolean; source: string;
};
type Data = {
  days: number; currency?: string; coverage: Record<string, number>;
  byPlatform: { platform: string; total: number; tsid: number; any_click: number }[];
  conversions: { destination: string; status: string; n: number; detail: string | null }[];
  sales: Sale[];
};
type Ev = { at: string; where: string; name: string; detail: string; gclid: boolean };

const when = (utc: string) => new Date(utc.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const EV: Record<string, string> = {
  landing: 'Entrou na página', initiate_checkout: 'Clicou em comprar', cta_click: 'Clicou num botão da página (não é compra)', abandoned_checkout: 'Abandonou o checkout', pix_generated: 'Gerou Pix',
  payment_refused: 'Cartão recusado', purchase: 'Comprou', canceled: 'Cancelou', refund: 'Reembolso', generate_lead: 'Deixou o contato',
};

const GLOSSARY = [
  { t: 'gclid', d: 'O "RG do clique" do Google. Cada clique num anúncio ganha um. É com ele que dá para dizer ao Google: "esse clique virou venda".' },
  { t: 'gbraid / wbraid', d: 'Substitutos do gclid que o Google usa em iPhone (por causa da privacidade da Apple). Servem para a mesma coisa.' },
  { t: 'UTMs', d: 'Etiquetas no link do anúncio. No nosso padrão: utm_campaign = ID da campanha, utm_content = ID do anúncio (criativo), utm_medium = ID do grupo, utm_source = apelido da conta.' },
  { t: 'tsid', d: 'O "RG do visitante" criado pelo nosso rastreamento. Acompanha a pessoa da página até o checkout e volta no aviso de venda, ligando a venda à visita.' },
  { t: 'Conversão', d: 'É o aviso de venda que volta para o Google Ads, para o algoritmo aprender quem compra. Hoje esse aviso é feito pela UTMify/tag de cada conta. O painel funciona com ou sem ele.' },
];

function Journey({ id }: { id: number }) {
  const [ev, setEv] = useState<Ev[] | null>(null);
  useEffect(() => { fetchAuthJson<{ events: Ev[] }>(`/api/tracking/sales?journey=${id}`).then((r) => setEv(r.events)).catch(() => setEv([])); }, [id]);
  if (!ev) return <p className="text-xs text-zinc-500">Carregando a jornada…</p>;
  if (!ev.length) return <p className="text-xs text-zinc-500">Sem jornada registrada: a venda chegou sem o código do visitante (tsid), então não dá para ligar à visita.</p>;
  return (
    <ol className="relative border-l border-white/10 ml-2 space-y-2">
      {ev.map((e, i) => (
        <li key={i} className="ml-4 text-xs">
          <span className={`absolute -left-[5px] mt-1 w-2.5 h-2.5 rounded-full ${e.name === 'purchase' ? 'bg-[#28C76F]' : e.where === 'checkout' ? 'bg-amber-400' : 'bg-sky-400'}`} />
          <span className="text-zinc-500 mr-2">{when(e.at)}</span>
          <span className={e.name === 'purchase' ? 'text-[#E4E6EB] font-semibold' : 'text-zinc-200'}>{EV[e.name] || e.name}</span>
          {e.gclid && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300">clique do Google capturado</span>}
          <p className="text-zinc-500">{e.detail}</p>
        </li>
      ))}
    </ol>
  );
}

function Pill({ label, value }: { label: string; value: string | null }) {
  return (
    <span className={`text-[11px] px-2 py-0.5 rounded-md border ${value ? 'border-white/10 text-zinc-200' : 'border-white/5 text-zinc-600'}`}>
      <span className="text-zinc-500">{label}</span> {value ?? '—'}
    </span>
  );
}

export function VendasRastreadasConteudo() {
  const [d, setD] = useState<Data | null>(null);
  const { query } = usePeriodo(); // período global do painel
  // Periodo escolhido no calendario (vazio = usa os dias do botao).
  const [open, setOpen] = useState<number | null>(null);
  const [help, setHelp] = useState(false);
  // Na primeira visita abre explicando; depois lembra o que a pessoa escolheu.
  useEffect(() => {
    try { setHelp(localStorage.getItem('upfiy_ajuda_rastreio') !== 'fechada'); } catch { setHelp(true); }
  }, []);
  const alternarAjuda = () => setHelp((v) => {
    try { localStorage.setItem('upfiy_ajuda_rastreio', v ? 'fechada' : 'aberta'); } catch { /* ignora */ }
    return !v;
  });
  const { pq, activeProductId } = useProduct();
  // `silencioso` = atualização automática: troca a lista sem voltar ao "Carregando…". A rota só lê do banco (D1).
  const geracao = useRef(0); // só a carga completa avança; resposta de carga antiga é descartada
  const buscar = useCallback((silencioso: boolean) => {
    const minha = silencioso ? geracao.current : ++geracao.current;
    return fetchAuthJson<Data>(`/api/tracking/sales?${query}${pq}`).then((r) => { if (minha === geracao.current) setD(r); });
  }, [query, pq]);
  const recarregar = useCallback(() => buscar(true), [buscar]);
  // Com a jornada de uma venda aberta a lista não se mexe: a pessoa está lendo.
  const auto = useAutoAtualizar(recarregar, { intervalo: INTERVALOS.leve, pausado: open !== null });
  const { marcar } = auto;
  useEffect(() => { setD(null); buscar(false).then(marcar).catch(() => {}); }, [buscar, marcar]);

  const cur = d?.currency || 'BRL';
  const c = d?.coverage ?? {};
  const pc = (k: string) => (c.total ? Math.round((Number(c[k] || 0) / c.total) * 100) : 0);
  const bars = [
    { k: 'utm_campaign', l: 'Sabe a CAMPANHA' }, { k: 'utm_content', l: 'Sabe o ANÚNCIO (criativo)' }, { k: 'any_click', l: 'Tem o clique do Google (gclid/gbraid/wbraid)' },
    { k: 'tsid', l: 'Ligada à VISITA na página (tsid)' }, { k: 'hostname', l: 'Sabe a PÁGINA' }, { k: 'phone', l: 'Tem telefone do comprador' },
  ];
  const gads = (d?.conversions ?? []).filter((x) => x.destination === 'google_ads');

  return (
    <div className="flex flex-col min-h-full">
      <div className="flex-1 p-4 md:p-6 space-y-4">
        <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
          <button onClick={() => alternarAjuda()} className="w-full px-5 py-3 flex items-center gap-2 text-sm font-semibold text-zinc-100 cursor-pointer">
            <HelpCircle className="w-4 h-4 text-sky-400" /> Como o nosso rastreamento funciona (em 5 passos) {help ? <ChevronDown className="w-4 h-4 ml-auto" /> : <ChevronRight className="w-4 h-4 ml-auto" />}
          </button>
          {help && (
            <div className="px-5 pb-5 space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-5 gap-2 text-xs">
                {[
                  ['1. Anúncio', 'O link do anúncio leva as UTMs (campanha, anúncio) e o Google adiciona o gclid.'],
                  ['2. Página', 'Nosso script (via GTM) lê e guarda tudo isso, e cria o código do visitante (tsid).'],
                  ['3. Clique em comprar', 'O script "carimba" o link do checkout com tsid + UTMs + gclid.'],
                  ['4. Venda', 'A plataforma (Kirvano, PerfectPay…) avisa nosso servidor e devolve esses dados junto.'],
                  ['5. Resultado', 'A venda fica ligada à campanha, ao anúncio e à página. É daí que saem ROAS, CPA e o ranking de criativos.'],
                ].map(([t, x]) => (
                  <div key={t} className="rounded-lg border border-white/8 p-3"><p className="text-[#E4E6EB] font-semibold mb-1">{t}</p><p className="text-zinc-400">{x}</p></div>
                ))}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-1.5">
                {GLOSSARY.map((g) => <p key={g.t} className="text-xs text-zinc-400"><b className="text-zinc-200">{g.t}:</b> {g.d}</p>)}
              </div>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <SeletorPeriodo />
          <IdadeDoDado telaEm={auto.atualizadoEm} falhas={auto.falhas} emPausa={auto.emPausa} intervalo={INTERVALOS.leve} produto={activeProductId} />
        </div>
        {!d && <p className="text-sm text-zinc-500">Carregando…</p>}

        {d && (
          <>
            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-2.5">
                <h3 className="text-sm font-semibold text-zinc-100">Qualidade do rastreamento · {c.total || 0} vendas</h3>
                {bars.map((b) => (
                  <div key={b.k}>
                    <div className="flex justify-between text-xs mb-1"><span className="text-zinc-300">{b.l}</span><span className={pc(b.k) >= 85 ? 'text-[#28C76F]' : pc(b.k) >= 60 ? 'text-amber-300' : 'text-red-400'}>{pc(b.k)}% <span className="text-zinc-500">({c[b.k] || 0})</span></span></div>
                    <div className="h-1.5 rounded-full bg-white/5 overflow-hidden"><div className={`h-full ${pc(b.k) >= 85 ? 'bg-[#28C76F]/70' : pc(b.k) >= 60 ? 'bg-amber-400/70' : 'bg-red-400/70'}`} style={{ width: `${pc(b.k)}%` }} /></div>
                  </div>
                ))}
                <p className="text-[11px] text-zinc-500">gclid: {c.gclid || 0} · gbraid (iPhone): {c.gbraid || 0} · wbraid: {c.wbraid || 0} · fbclid (Meta): {c.fbclid || 0}</p>
              </div>
              <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-2">
                <h3 className="text-sm font-semibold text-zinc-100">Por plataforma de pagamento</h3>
                {d.byPlatform.map((p) => (
                  <p key={p.platform} className="text-xs text-zinc-300">
                    <b className="text-zinc-100">{p.platform}</b>: {p.total} vendas · ligadas à visita {Math.round((p.tsid / p.total) * 100)}% · com clique do Google {Math.round((p.any_click / p.total) * 100)}%
                    {p.tsid / p.total < 0.5 && <span className="text-amber-300"> essa plataforma não está devolvendo os dados do link</span>}
                  </p>
                ))}
                <h3 className="text-sm font-semibold text-zinc-100 pt-3">Aviso de venda para o Google Ads (conversão)</h3>
                <p className="text-xs text-zinc-400">Hoje quem avisa o Google das vendas é a <b className="text-zinc-200">UTMify / tag de cada conta</b>. O envio direto pelo nosso sistema: {gads.length === 0 ? 'nenhum no período.' : gads.map((g) => `${g.n} ${g.status === 'sent' ? 'enviado(s)' : g.status === 'error' ? 'com erro' : g.status}`).join(' · ')}</p>
                {gads.some((g) => g.status === 'error') && <p className="text-[11px] text-amber-300">Alguns envios deram erro (o motivo de cada um está em Conversões Offline). O envio já usa a Data Manager API do Google; os erros são de contas específicas. Isso NÃO afeta o painel nem a UTMify.</p>}
              </div>
            </div>

            <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-white/6 flex items-center gap-2"><Fingerprint className="w-4 h-4 text-violet-400" /><h3 className="text-sm font-semibold text-zinc-100">Vendas (clique para ver todos os parâmetros e a jornada)</h3></div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-zinc-500 border-b border-white/5">
                    <th className="text-left font-medium px-5 py-2">Quando</th><th className="text-left font-medium px-2 py-2">Produto</th><th className="text-right font-medium px-2 py-2">Valor</th>
                    <th className="text-left font-medium px-2 py-2">Campanha</th><th className="text-left font-medium px-2 py-2">Anúncio</th><th className="text-left font-medium px-2 py-2">Clique Google</th><th className="text-left font-medium px-5 py-2">Rastreio</th>
                  </tr></thead>
                  <tbody>
                    {d.sales.map((s) => (
                      <Fragment key={s.id}>
                        <tr onClick={() => setOpen(open === s.id ? null : s.id)} className="border-b border-white/[0.03] hover:bg-white/[0.02] cursor-pointer">
                          <td className="px-5 py-2 text-zinc-400 whitespace-nowrap"><span className="flex items-center gap-1">{open === s.id ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}{when(s.at)}</span></td>
                          <td className="px-2 py-2 text-zinc-200 max-w-[180px] truncate">{s.product}{s.step && s.step !== 'front' ? <span className="text-amber-300"> · {s.step}</span> : ''}</td>
                          <td className="text-right px-2 py-2 text-zinc-100">{moeda(s.value, cur)}</td>
                          <td className="px-2 py-2 text-zinc-300 max-w-[220px] truncate">{s.campaign ?? s.campaign_id ?? '—'}{s.account && <span className="text-zinc-500"> · {s.account}</span>}</td>
                          <td className="px-2 py-2 text-zinc-400">{s.ad_id ?? '—'}</td>
                          <td className="px-2 py-2">{s.gclid || s.gbraid || s.wbraid ? <span className="text-[#E4E6EB]">{s.gclid ? 'gclid' : s.gbraid ? 'gbraid' : 'wbraid'}</span> : <span className="text-zinc-600">—</span>}</td>
                          <td className="px-5 py-2">{s.tsid ? <span className="text-[#28C76F]">completo</span> : s.campaign_id ? <span className="text-amber-300">só UTMs</span> : <span className="text-red-400">sem origem</span>}</td>
                        </tr>
                        {open === s.id && (
                          <tr><td colSpan={7} className="px-5 py-4 bg-[#161D31]/40">
                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                              <div className="space-y-2">
                                <p className="text-[11px] uppercase tracking-wider text-zinc-500">Parâmetros capturados</p>
                                <div className="flex flex-wrap gap-1.5">
                                  <Pill label="utm_source" value={s.utm_source} /><Pill label="utm_campaign" value={s.campaign_id} /><Pill label="utm_medium (grupo)" value={s.utm_medium} />
                                  <Pill label="utm_content (anúncio)" value={s.ad_id} /><Pill label="utm_term (canal)" value={s.utm_term} />
                                  <Pill label="gclid" value={s.gclid} /><Pill label="gbraid" value={s.gbraid} /><Pill label="wbraid" value={s.wbraid} /><Pill label="fbclid" value={s.fbclid} />
                                  <Pill label="tsid" value={s.tsid} /><Pill label="página" value={s.page} /><Pill label="aparelho" value={s.device} /><Pill label="cidade" value={s.city || null} />
                                  <Pill label="plataforma" value={s.platform} /><Pill label="pagamento" value={s.payment} />
                                </div>
                              </div>
                              <div><p className="text-[11px] uppercase tracking-wider text-zinc-500 mb-2">Jornada da pessoa</p><Journey id={s.id} /></div>
                            </div>
                          </td></tr>
                        )}
                      </Fragment>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// O endereço antigo abre Pedidos do DASH GERAL (a aba "Rastreamento TrueTrack" de lá é esta mesma tela), em vez de uma cópia com outro topo.
// O conteúdo puro (VendasRastreadasConteudo) continua exportado: é o que entra em Pedidos.
export default function VendasRastreadasPage() {
  const router = useRouter();
  useEffect(() => { router.replace('/dashboard/geral/rastreadas'); }, [router]);
  return null;
}
