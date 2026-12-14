'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { cartao, CabecalhoCartao, AtualizadoHa, btnPrincipal, th, td, theadCls, rotuloFiltro } from '@/components/dashboard/PecasUtmify';

// Saúde das contas do Google no desenho da UTMify (cartão, 4 cartões de resumo, filtros em uma linha, tabela).
// Dados: /api/health (o que o monitor da VPS gravou; não gasta cota do Google). No produto: só as contas dele.

type Problema = { title: string; severity: 'info' | 'warning' | 'critical'; description: string; action: string };
type Campanha = { id: string; name: string; status: string; primary_status: string; reasons_label: string };
type Conta = {
  account_id: string; account_name: string; customer_id: string; status: 'healthy' | 'warning' | 'suspended';
  score: number; issues: Problema[]; monitor_checked_at: string | null; enabled: boolean; campaigns: Campanha[];
};
type Filtro = 'todas' | 'healthy' | 'warning' | 'suspended';

const STATUS: Record<Conta['status'], { rotulo: string; cor: string }> = {
  healthy: { rotulo: 'Saudável', cor: 'bg-[#28C76F]/15 text-[#28C76F]' },
  warning: { rotulo: 'Com alerta', cor: 'bg-[#FF9F43]/15 text-[#FF9F43]' },
  suspended: { rotulo: 'Suspensa', cor: 'bg-[#EA5455]/15 text-[#EA5455]' },
};
const COR_PROBLEMA = { critical: 'text-[#EA5455]', warning: 'text-[#FF9F43]', info: 'text-[#b4b7bd]' };
const ORDEM_GRAVIDADE = ['critical', 'warning', 'info'];

const quandoFoi = (iso: string | null) => {
  if (!iso) return 'Nunca';
  const min = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return min < 60 ? `há ${min} min` : min < 1440 ? `há ${Math.round(min / 60)} h` : `há ${Math.round(min / 1440)} d`;
};

// Leitura AO VIVO (rota do Controle de Contas: 8 consultas, guardadas 10 min). Só a pedido, uma conta por vez, por causa da cota.
type Bloco<T> = { ok: true; dados: T } | { ok: false; erro: string };
type DetalheGoogle = {
  lidoEm: string;
  conta: { situacao: string; moeda: string };
  orcamentoDaConta: Bloco<{ situacao: string; semLimite: boolean; limite: number | null; servido: number; ate: string | null }[]>;
  faturamento: Bloco<{ situacao: string; nomeDoPerfil: string | null }[]>;
  reprovados: Bloco<{ id: string; nome: string | null; aprovacao: string; campanha: string | null; motivos: string[] }[]>;
};
const APROVACAO: Record<string, string> = { DISAPPROVED: 'Reprovado', APPROVED_LIMITED: 'Aprovado com limite', AREA_OF_INTEREST_ONLY: 'Só área de interesse' };

function LeituraGoogle({ cid }: { cid: string }) {
  const [d, setD] = useState<DetalheGoogle | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [lendo, setLendo] = useState(false);
  const ler = () => {
    setLendo(true); setErro(null);
    fetchAuthJson<DetalheGoogle & { error?: string }>(`/api/geral/contas-controle/detalhe?conta=${cid.replace(/\D/g, '')}&fonte=google`)
      .then((r) => (r.error ? setErro(r.error) : setD(r)))
      .catch((e) => setErro(e instanceof Error ? e.message : 'Falha ao ler o Google.'))
      .finally(() => setLendo(false));
  };
  const din = (v: number) => `${d?.conta.moeda || ''} ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`.trim();
  const orc = d?.orcamentoDaConta.ok ? d.orcamentoDaConta.dados.find((o) => o.situacao === 'APPROVED') ?? d.orcamentoDaConta.dados[0] : null;

  return (
    <div className="pt-3 border-t border-[#3b4253] space-y-3" onClick={(e) => e.stopPropagation()}>
      <button type="button" onClick={ler} disabled={lendo} className="h-[34px] px-4 rounded-[5px] border border-[#005AE3] text-[#7DB4FF] text-[13px] font-semibold hover:bg-[#005AE3]/10 cursor-pointer disabled:opacity-50">
        {lendo ? 'Lendo do Google…' : d ? 'Ler de novo' : 'Ler do Google agora: saldo, limite e anúncios reprovados'}
      </button>
      <span className="ml-3 text-[12px] text-[#b4b7bd]">Gasta ~8 operações da cota diária.</span>
      {erro && <p className="text-[13px] text-[#EA5455]">{erro}</p>}
      {d && (
        <div className="grid gap-4 md:grid-cols-3 text-[13px]">
          <div>
            <p className="font-semibold text-zinc-100 mb-1">Saldo e limite</p>
            {!d.orcamentoDaConta.ok ? <p className="text-[#b4b7bd]">{d.orcamentoDaConta.erro}</p>
              : !orc ? <p className="text-[#b4b7bd]">Sem orçamento da conta (pagamento automático).</p>
              : <>
                  <p>Limite: <b>{orc.semLimite ? 'sem limite' : orc.limite != null ? din(orc.limite) : '—'}</b></p>
                  <p>Já gasto no orçamento: <b>{din(orc.servido)}</b></p>
                  {!orc.semLimite && orc.limite != null && <p>Saldo: <b className={orc.limite - orc.servido < orc.limite * 0.1 ? 'text-[#EA5455]' : 'text-[#28C76F]'}>{din(orc.limite - orc.servido)}</b></p>}
                </>}
          </div>
          <div>
            <p className="font-semibold text-zinc-100 mb-1">Pagamento</p>
            {d.faturamento.ok ? (d.faturamento.dados.length ? d.faturamento.dados.slice(0, 2).map((f, k) => <p key={k}>{f.nomeDoPerfil || 'Perfil'}: <b>{f.situacao}</b></p>) : <p className="text-[#b4b7bd]">Nenhum perfil de pagamento.</p>) : <p className="text-[#b4b7bd]">{d.faturamento.erro}</p>}
            <p className="mt-1">Conta no Google: <b>{d.conta.situacao}</b></p>
          </div>
          <div>
            <p className="font-semibold text-zinc-100 mb-1">Anúncios com problema de política</p>
            {!d.reprovados.ok ? <p className="text-[#b4b7bd]">{d.reprovados.erro}</p>
              : !d.reprovados.dados.length ? <p className="text-[#28C76F]">Nenhum anúncio reprovado ou limitado.</p>
              : d.reprovados.dados.slice(0, 8).map((a) => (
                  <p key={a.id} className="mb-1"><b className={a.aprovacao === 'DISAPPROVED' ? 'text-[#EA5455]' : 'text-[#FF9F43]'}>{APROVACAO[a.aprovacao] || a.aprovacao}</b>{' · '}{a.campanha || a.nome || a.id}{a.motivos.length ? ` — ${a.motivos.join(', ').toLowerCase().replace(/_/g, ' ')}` : ''}</p>
                ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function SaudeDasContas({ produto }: { produto?: string | null }) {
  const [contas, setContas] = useState<Conta[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [quando, setQuando] = useState<Date | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todas');
  const [busca, setBusca] = useState('');
  const [aberta, setAberta] = useState<string | null>(null);

  const carregar = useCallback(() => {
    setCarregando(true); setErro(null);
    const q = produto ? `?product_id=${encodeURIComponent(produto)}` : '';
    fetchAuthJson<{ health: Conta[]; error?: string }>(`/api/health${q}`)
      .then((d) => { setContas(d.health || []); if (d.error) setErro(d.error); setQuando(new Date()); })
      .catch((e) => setErro(e instanceof Error ? e.message : 'Não foi possível ler as contas.'))
      .finally(() => setCarregando(false));
  }, [produto]);
  useEffect(() => { carregar(); }, [carregar]);

  const lista = useMemo(() => contas ?? [], [contas]);
  const quantas = (s: Filtro) => (s === 'todas' ? lista.length : lista.filter((c) => c.status === s).length);
  const visiveis = useMemo(() => {
    const b = busca.trim().toLowerCase();
    return lista
      .filter((c) => filtro === 'todas' || c.status === filtro)
      .filter((c) => !b || c.account_name.toLowerCase().includes(b) || c.customer_id.includes(b))
      .sort((a, z) => a.score - z.score); // pior primeiro
  }, [lista, filtro, busca]);

  const CARTOES: [Filtro, string, string][] = [
    ['todas', 'Contas', 'text-[#d0d2d6]'],
    ['healthy', 'Saudáveis', 'text-[#28C76F]'],
    ['warning', 'Com alerta', 'text-[#FF9F43]'],
    ['suspended', 'Suspensas', 'text-[#EA5455]'],
  ];

  return (
    <div className="space-y-4">
      <div className={cartao}>
        <CabecalhoCartao titulo="Saúde das Contas" subtitulo={`Use essa tela para ver se as contas do Google ${produto ? 'deste produto ' : ''}estão rodando, com alerta ou suspensas.`}
          dica="Lido da última checagem do monitor (a cada 15 min). Não gasta cota do Google.">
          <div className="flex items-center gap-[24.5px]">
            {carregando ? <span className="text-[14px] text-[#b4b7bd]">Atualizando…</span> : <AtualizadoHa quando={quando} />}
            <button onClick={carregar} disabled={carregando} className={btnPrincipal}>Atualizar</button>
          </div>
        </CabecalhoCartao>
        <div className="px-[14px] py-[18px] grid gap-4 sm:grid-cols-[1fr_220px]">
          <label className="block">
            <span className={rotuloFiltro}>Conta</span>
            <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome ou ID da conta" className="mt-1.5 w-full h-[38px] px-3.5 text-sm bg-[#283046] border border-[#404656] rounded-[5px] text-[#d0d2d6] focus:outline-none focus:border-[#005AE3]" />
          </label>
          <label className="block">
            <span className={rotuloFiltro}>Status</span>
            <select value={filtro} onChange={(e) => setFiltro(e.target.value as Filtro)} className="mt-1.5 w-full h-[38px] px-3.5 text-sm bg-[#283046] border border-[#404656] rounded-[5px] text-[#d0d2d6] cursor-pointer focus:outline-none focus:border-[#005AE3]">
              <option value="todas">Qualquer</option><option value="healthy">Saudável</option><option value="warning">Com alerta</option><option value="suspended">Suspensa</option>
            </select>
          </label>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {CARTOES.map(([f, rotulo, cor]) => (
          <button key={f} type="button" onClick={() => setFiltro(f)} aria-pressed={filtro === f}
            className={`${cartao} text-left px-5 py-4 cursor-pointer border-2 transition-colors ${filtro === f ? 'border-[#005AE3]' : 'border-transparent hover:border-[#3b4253]'}`}>
            <span className={`block text-[14px] font-semibold ${cor}`}>{rotulo}</span>
            <span className={`block mt-1 text-[24px] font-semibold ${cor}`}>{contas ? quantas(f) : '—'}</span>
          </button>
        ))}
      </div>

      <div className={`${cartao} overflow-hidden`}>
        {erro && <p className="px-[14px] py-3 text-[13px] text-[#EA5455]">{erro}</p>}
        <div className="overflow-x-auto">
          <table className="w-full text-[14px] text-[#d0d2d6]">
            <thead className={theadCls}>
              <tr>{['', 'Conta', 'Status', 'Nota', 'Campanhas ativas', 'Principal problema', 'Última checagem'].map((h) => <th key={h} className={`${th} text-left`}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {contas && !visiveis.length && <tr><td colSpan={7} className="py-10 text-center text-[13px] text-[#b4b7bd]">{lista.length ? 'Nenhuma conta com esse filtro.' : 'Nenhuma conta do Google ligada aqui.'}</td></tr>}
              {visiveis.map((c) => {
                const abre = aberta === c.account_id;
                const ativas = c.campaigns.filter((x) => x.status === 'ENABLED').length;
                const pior = [...c.issues].sort((a, b) => ORDEM_GRAVIDADE.indexOf(a.severity) - ORDEM_GRAVIDADE.indexOf(b.severity))[0];
                return (
                  <Fragment key={c.account_id}>
                    <tr className="border-t border-[#3b4253] hover:bg-white/[0.02] cursor-pointer" onClick={() => setAberta(abre ? null : c.account_id)} aria-expanded={abre}>
                      <td className={`${td} !px-4 w-10`}>{abre ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</td>
                      <td className={td}><span className="block font-medium text-zinc-100">{c.account_name}</span><span className="block text-[12px] text-[#b4b7bd]">{c.customer_id}{!c.enabled && ' · desativada'}</span></td>
                      <td className={td}><span className={`px-2.5 py-1 rounded-full text-[12px] font-semibold ${STATUS[c.status].cor}`}>{STATUS[c.status].rotulo}</span></td>
                      <td className={td}>{c.score}</td>
                      <td className={td}>{ativas} / {c.campaigns.length}</td>
                      <td className={`${td} max-w-[320px] truncate ${pior ? COR_PROBLEMA[pior.severity] : 'text-[#28C76F]'}`} title={pior?.title}>{pior ? pior.title : 'Nenhum'}</td>
                      <td className={td}>{quandoFoi(c.monitor_checked_at)}</td>
                    </tr>
                    {abre && (
                      <tr className="bg-[#161D31]/60">
                        <td colSpan={7} className="px-7 py-4 space-y-3">
                          {c.issues.length ? c.issues.map((p, k) => (
                            <div key={k}>
                              <p className={`text-[13px] font-semibold ${COR_PROBLEMA[p.severity]}`}>{p.title}</p>
                              <p className="text-[13px] text-[#b4b7bd]">{p.description}</p>
                              <p className="text-[12px] text-[#d0d2d6]">O que fazer: {p.action}</p>
                            </div>
                          )) : <p className="text-[13px] text-[#28C76F]">Tudo certo nesta conta.</p>}
                          <LeituraGoogle cid={c.customer_id} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
