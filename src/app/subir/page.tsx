'use client';

import { useEffect, useMemo, useState } from 'react';
import { fetchAuthJson } from '@/lib/auth';
import type { ContaSubida, StatusSubida } from '@/lib/subidor/leitura';
import { NovaSubida, type Modelo } from './NovaSubida';

type Campanha = { campaignId: string; nome: string; status: string; lance: string; orcamento: number; gastoHoje: number; gasto7: number };
type Periodo = 'hoje' | 'd7' | 'd30';

const STATUS: Record<StatusSubida, { nome: string; cor: string }> = {
  rodando: { nome: 'Rodando', cor: 'bg-emerald-400' },
  livre: { nome: 'Livre', cor: 'bg-sky-400' },
  suspensa: { nome: 'Suspensa', cor: 'bg-rose-500' },
  sem_login: { nome: 'Sem login', cor: 'bg-zinc-500' },
};
const brl = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const PERIODOS: { id: Periodo; nome: string }[] = [{ id: 'hoje', nome: 'Hoje' }, { id: 'd7', nome: '7 dias' }, { id: 'd30', nome: '30 dias' }];

export default function SubirPage() {
  const [contas, setContas] = useState<ContaSubida[] | null>(null);
  const [erro, setErro] = useState('');
  const [filtro, setFiltro] = useState<StatusSubida | 'todas'>('rodando');
  const [busca, setBusca] = useState('');
  const [periodo, setPeriodo] = useState<Periodo>('d7');
  const [aberta, setAberta] = useState<ContaSubida | null>(null);
  const [modelo, setModelo] = useState<Modelo | null>(null);
  const [marcadas, setMarcadas] = useState<string[]>([]);
  const marcar = (nome: string) => setMarcadas((m) => (m.includes(nome) ? m.filter((x) => x !== nome) : [...m, nome]));

  useEffect(() => {
    fetchAuthJson<{ contas: ContaSubida[] }>('/api/subir/contas')
      .then((r) => setContas(r.contas))
      .catch((e) => setErro(e instanceof Error ? e.message : 'Não deu para ler as contas.'));
  }, []);

  const conta = useMemo(() => {
    const n = { rodando: 0, livre: 0, suspensa: 0, sem_login: 0 } as Record<StatusSubida, number>;
    for (const c of contas || []) n[c.status] += 1;
    return n;
  }, [contas]);

  const lista = useMemo(() => {
    const t = busca.trim().toLowerCase();
    return (contas || [])
      .filter((c) => filtro === 'todas' || c.status === filtro)
      .filter((c) => !t || c.nome.toLowerCase().includes(t) || c.ofertas.some((o) => o.toLowerCase().includes(t)) || c.dominios.some((d) => d.includes(t)))
      .sort((a, b) => b.resultado[periodo].gasto - a.resultado[periodo].gasto);
  }, [contas, filtro, busca, periodo]);

  const total = useMemo(() => lista.reduce((s, c) => {
    const p = c.resultado[periodo];
    return { gasto: s.gasto + p.gasto, vendas: s.vendas + p.vendas, fat: s.fat + p.faturamento };
  }, { gasto: 0, vendas: 0, fat: 0 }), [lista, periodo]);

  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-1 border-r border-white/5 bg-[#171717] p-3 md:flex">
        <p className="px-2 pb-3 pt-1 text-[15px] font-semibold">Subidor</p>
        {(['rodando', 'livre', 'suspensa', 'sem_login'] as StatusSubida[]).map((s) => (
          <button key={s} onClick={() => setFiltro(s)}
            className={`flex items-center gap-2 rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-400 ${filtro === s ? 'bg-white/10' : ''}`}>
            <span className={`h-2 w-2 rounded-full ${STATUS[s].cor}`} />
            <span className="flex-1">{STATUS[s].nome}</span>
            <span className="text-xs text-zinc-500">{contas ? conta[s] : '…'}</span>
          </button>
        ))}
        <button onClick={() => setFiltro('todas')}
          className={`rounded-lg px-2 py-2 text-left text-sm hover:bg-white/5 ${filtro === 'todas' ? 'bg-white/10' : ''}`}>Todas as contas</button>
      </aside>

      <main className="flex-1 px-6 py-6 lg:px-10">
        <div className="mb-5 flex flex-wrap items-center gap-3">
          <h1 className="mr-auto text-xl font-semibold">Contas: {filtro === 'todas' ? 'todas' : STATUS[filtro].nome.toLowerCase()}</h1>
          <input value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar conta, oferta ou domínio"
            aria-label="Buscar conta, oferta ou domínio"
            className="w-72 rounded-xl border border-white/10 bg-[#212121] px-3 py-2 text-sm outline-none focus:border-sky-400" />
          <div className="flex rounded-xl border border-white/10 bg-[#212121] p-0.5" role="group" aria-label="Período">
            {PERIODOS.map((p) => (
              <button key={p.id} onClick={() => setPeriodo(p.id)} aria-pressed={periodo === p.id}
                className={`rounded-lg px-3 py-1.5 text-sm ${periodo === p.id ? 'bg-white text-black' : 'text-zinc-400 hover:text-white'}`}>{p.nome}</button>
            ))}
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Numero rotulo="Gasto" valor={`R$ ${brl(total.gasto)}`} />
          <Numero rotulo="Vendas" valor={String(total.vendas)} />
          <Numero rotulo="Lucro" valor={`R$ ${brl(total.fat - total.gasto)}`} tom={total.fat - total.gasto >= 0 ? 'bom' : 'ruim'} />
          <Numero rotulo="ROI" valor={total.gasto > 0 ? (total.fat / total.gasto).toFixed(2) : '—'} />
        </div>

        {erro && <p className="rounded-xl bg-rose-500/10 p-4 text-sm text-rose-300">{erro}</p>}
        {!contas && !erro && <p className="text-sm text-zinc-500">Lendo as contas…</p>}
        {contas && (
          <div className="overflow-x-auto rounded-2xl border border-white/5">
            <table className="w-full text-sm">
              <thead className="bg-[#171717] text-left text-xs text-zinc-500">
                <tr><th className="w-8 px-3"><span className="sr-only">Subir nesta conta</span></th>{['Conta', 'Oferta', 'Domínio', 'Tag', 'Camp.', 'Gasto', 'Vendas', 'Lucro', 'ROI', ''].map((h) => <th key={h} className="px-3 py-2.5 font-medium">{h}</th>)}</tr>
              </thead>
              <tbody>
                {lista.map((c) => {
                  const p = c.resultado[periodo];
                  return (
                    <tr key={c.customerId} className="border-t border-white/5 hover:bg-white/[0.03]">
                      <td className="px-3"><input type="checkbox" aria-label={`Subir em ${c.nome}`} disabled={c.status === 'suspensa' || c.status === 'sem_login'}
                        checked={marcadas.includes(c.nome)} onChange={() => marcar(c.nome)} className="accent-sky-400" /></td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-2"><span className={`h-2 w-2 rounded-full ${STATUS[c.status].cor}`} title={STATUS[c.status].nome} />
                          <span className="font-medium">{c.nome}</span></div>
                        {c.problemas.length > 0 && <p className="mt-0.5 text-xs text-amber-400">{c.problemas.join(', ')}</p>}
                      </td>
                      <td className="px-3 py-2.5 text-zinc-300">{c.ofertas.join(', ') || <span className="text-zinc-600">—</span>}</td>
                      <td className="max-w-[220px] truncate px-3 py-2.5 text-zinc-400" title={c.dominios.join('\n')}>{c.dominios[0] || '—'}</td>
                      <td className="px-3 py-2.5">{c.temTagNativa ? <span className="text-emerald-400">nativa</span> : <span className="text-zinc-600">sem</span>}</td>
                      <td className="px-3 py-2.5 tabular-nums">{c.campAtivas}</td>
                      <td className="px-3 py-2.5 tabular-nums">{brl(p.gasto)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{p.vendas}</td>
                      <td className={`px-3 py-2.5 tabular-nums ${p.lucro >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>{brl(p.lucro)}</td>
                      <td className="px-3 py-2.5 tabular-nums">{p.roi == null ? '—' : p.roi.toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right"><button onClick={() => setAberta(c)} className="rounded-lg border border-white/10 px-2.5 py-1 text-xs hover:bg-white/10">Ver campanhas</button></td>
                    </tr>
                  );
                })}
                {lista.length === 0 && <tr><td colSpan={11} className="px-3 py-8 text-center text-zinc-500">Nenhuma conta nesse filtro.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-3 text-xs text-zinc-600">Gasto na moeda de cada conta. Lucro = faturamento líquido menos gasto. Para subir: abra as campanhas de uma conta, clique em &quot;Usar como modelo&quot; e marque as contas de destino.</p>
      </main>
      {aberta && <PainelCampanhas conta={aberta} fechar={() => setAberta(null)} usarModelo={(m) => { setModelo(m); setAberta(null); }} />}
      {modelo && <NovaSubida key={modelo.campanhaId} modelo={modelo} destinos={marcadas} limpar={() => setMarcadas([])} fechar={() => setModelo(null)} />}
    </div>
  );
}

function Numero({ rotulo, valor, tom }: { rotulo: string; valor: string; tom?: 'bom' | 'ruim' }) {
  return (
    <div className="rounded-2xl bg-[#171717] px-4 py-3">
      <p className="text-xs text-zinc-500">{rotulo}</p>
      <p className={`mt-1 text-2xl font-semibold tabular-nums ${tom === 'bom' ? 'text-emerald-400' : tom === 'ruim' ? 'text-rose-400' : ''}`}>{valor}</p>
    </div>
  );
}

function PainelCampanhas({ conta, fechar, usarModelo }: { conta: ContaSubida; fechar: () => void; usarModelo: (m: Modelo) => void }) {
  const [camps, setCamps] = useState<Campanha[] | null>(null);
  const [erro, setErro] = useState('');
  useEffect(() => {
    fetchAuthJson<{ campanhas: Campanha[] }>(`/api/subir/contas?conta=${conta.customerId}`)
      .then((r) => setCamps(r.campanhas)).catch((e) => setErro(e instanceof Error ? e.message : 'Erro ao ler campanhas.'));
  }, [conta.customerId]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') fechar(); };
    window.addEventListener('keydown', esc);
    return () => window.removeEventListener('keydown', esc);
  }, [fechar]);
  return (
    <div className="fixed inset-0 z-20 flex justify-end bg-black/50" onClick={fechar}>
      <section role="dialog" aria-label={`Campanhas de ${conta.nome}`} onClick={(e) => e.stopPropagation()}
        className="h-full w-full max-w-xl overflow-y-auto border-l border-white/10 bg-[#171717] p-6">
        <div className="mb-4 flex items-start gap-3">
          <div className="mr-auto">
            <h2 className="text-lg font-semibold">{conta.nome}</h2>
            <p className="text-xs text-zinc-500">{conta.customerId}, {conta.ofertas.join(', ') || 'sem oferta'}</p>
          </div>
          <button onClick={fechar} className="rounded-lg px-2 py-1 text-zinc-400 hover:bg-white/10" aria-label="Fechar">✕</button>
        </div>
        {conta.dominios.length > 0 && <p className="mb-4 text-sm text-zinc-400">Domínios: {conta.dominios.join(', ')}</p>}
        {erro && <p className="text-sm text-rose-300">{erro}</p>}
        {!camps && !erro && <p className="text-sm text-zinc-500">Lendo campanhas…</p>}
        <ul className="space-y-2">
          {camps?.map((c) => (
            <li key={c.campaignId} className="rounded-xl bg-[#212121] p-3">
              <div className="flex items-center gap-2">
                <span className={`h-2 w-2 rounded-full ${c.status === 'ENABLED' ? 'bg-emerald-400' : 'bg-zinc-600'}`} />
                <span className="flex-1 truncate text-sm font-medium" title={c.nome}>{c.nome}</span>
                <button onClick={() => usarModelo({ conta: conta.customerId, campanhaId: c.campaignId, nome: c.nome, orcamento: c.orcamento })}
                  className="shrink-0 rounded-lg border border-white/10 px-2 py-0.5 text-xs hover:bg-white/10">Usar como modelo</button>
              </div>
              <p className="mt-1 text-xs text-zinc-500">
                {c.lance || 'lance ?'}, orçamento {brl(c.orcamento)}, hoje {brl(c.gastoHoje)}, 7 dias {brl(c.gasto7)}, id {c.campaignId}
              </p>
            </li>
          ))}
          {camps?.length === 0 && <li className="text-sm text-zinc-500">Nenhuma campanha gravada nesta conta.</li>}
        </ul>
      </section>
    </div>
  );
}
