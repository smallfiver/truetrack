'use client';

import { useCallback, useEffect, useState } from 'react';
import { ScrollText, Search, RefreshCw } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuthJson } from '@/lib/auth';
import { card, inp } from '@/lib/ui';

// Logs do rastreamento: uma lista só com o que saiu (conversão pro Google/GA4, webhook pra outros
// sistemas), o que o painel fez sozinho (regra, IA, verba) e os últimos eventos do site.
// Responde na hora "a venda X chegou no Google?" sem precisar abrir o banco.

type Tipo = 'todos' | 'conversao' | 'webhook_saida' | 'regra' | 'ia' | 'verba' | 'evento';
type Item = { id: string; at: string; tipo: Exclude<Tipo, 'todos'>; titulo: string; detalhe: string; ok: boolean | null };
const TIPOS: [Tipo, string][] = [['todos', 'Tudo'], ['conversao', 'Conversões (Google/GA4)'], ['webhook_saida', 'Webhooks de saída'], ['regra', 'Regras'], ['ia', 'IA'], ['verba', 'Verba'], ['evento', 'Eventos do site']];
const COR: Record<Item['tipo'], string> = { conversao: 'bg-sky-500/15 text-sky-300', webhook_saida: 'bg-violet-500/15 text-violet-300', regra: 'bg-amber-500/15 text-amber-300', ia: 'bg-[#28C76F]/15 text-[#28C76F]', verba: 'bg-fuchsia-500/15 text-fuchsia-300', evento: 'bg-white/8 text-zinc-400' };
const ROTULO: Record<Item['tipo'], string> = { conversao: 'conversão', webhook_saida: 'webhook', regra: 'regra', ia: 'IA', verba: 'verba', evento: 'evento' };
const quando = (utc: string) => new Date(utc.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function LogsPage() {
  const [tipo, setTipo] = useState<Tipo>('todos');
  const [q, setQ] = useState('');
  const [busca, setBusca] = useState('');
  const [itens, setItens] = useState<Item[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(false);

  const carregar = useCallback(() => {
    setCarregando(true); setErro(null);
    fetchAuthJson<{ itens: Item[] }>(`/api/logs?tipo=${tipo}${busca ? `&q=${encodeURIComponent(busca)}` : ''}`)
      .then((d) => setItens(d.itens)).catch((e) => setErro(String(e?.message || e))).finally(() => setCarregando(false));
  }, [tipo, busca]);
  useEffect(() => { carregar(); }, [carregar]);

  const falhas = (itens || []).filter((i) => i.ok === false).length;

  return (
    <div className="min-h-screen flex flex-col">
      <TopBar title="Logs do rastreamento" subtitle="O que saiu, o que o painel fez sozinho e o que chegou do site" showDateFilter={false} />
      <div className="flex-1 p-4 md:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          {TIPOS.map(([v, l]) => (
            <button key={v} onClick={() => setTipo(v)} className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${tipo === v ? 'bg-[#E4E6EB]/15 border-[#E4E6EB]/40 text-[#E4E6EB]' : 'border-white/10 text-zinc-400 hover:text-zinc-200'}`}>{l}</button>
          ))}
          <form onSubmit={(e) => { e.preventDefault(); setBusca(q.trim()); }} className="ml-auto flex items-center gap-1.5">
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="transação, campanha, produto, site…" className={`${inp} !py-1.5 w-56 text-xs`} />
            <button type="submit" className="p-2 rounded-lg border border-white/10 text-zinc-400 hover:text-white cursor-pointer" title="Buscar"><Search className="w-3.5 h-3.5" /></button>
            <button type="button" onClick={carregar} className="p-2 rounded-lg border border-white/10 text-zinc-400 hover:text-white cursor-pointer" title="Atualizar"><RefreshCw className={`w-3.5 h-3.5 ${carregando ? 'animate-spin' : ''}`} /></button>
          </form>
        </div>

        {erro && <p className="text-xs text-red-400">{erro}</p>}
        {!itens && !erro && <p className="text-xs text-zinc-500">Carregando…</p>}
        {itens && (
          <div className={`${card} !p-0 overflow-hidden`}>
            <div className="px-4 py-2.5 border-b border-white/6 flex items-center gap-2 text-xs text-zinc-400">
              <ScrollText className="w-3.5 h-3.5" /> {itens.length} registro(s){busca ? ` com "${busca}"` : ''}
              {falhas > 0 && <span className="ml-2 px-2 py-0.5 rounded-md bg-red-500/10 text-red-300">{falhas} com erro</span>}
            </div>
            {itens.length === 0 ? <p className="px-4 py-6 text-xs text-zinc-500">Nada encontrado.</p> : (
              <ul className="divide-y divide-white/[0.04]">
                {itens.map((i) => (
                  <li key={i.id} className="px-4 py-2 text-xs flex flex-wrap items-start gap-x-3 gap-y-0.5">
                    <span className="text-zinc-500 tabular-nums w-[118px] shrink-0">{quando(i.at)}</span>
                    <span className={`px-1.5 py-0.5 rounded text-[10px] shrink-0 ${COR[i.tipo]}`}>{ROTULO[i.tipo]}</span>
                    <span className={`w-1.5 h-1.5 rounded-full mt-1.5 shrink-0 ${i.ok === true ? 'bg-[#28C76F]' : i.ok === false ? 'bg-red-500' : 'bg-zinc-600'}`} />
                    <span className="flex-1 min-w-[240px]">
                      <span className="text-zinc-200">{i.titulo}</span>
                      {i.detalhe && <span className={`block text-[11px] ${i.ok === false ? 'text-red-300' : 'text-zinc-500'}`}>{i.detalhe}</span>}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <p className="text-[10px] text-zinc-500">Conversões = o que o rastreamento enviou ao Google Ads e ao GA4 (status e motivo do erro). Eventos do site = últimas visitas e cliques em comprar, com marcação de robô.</p>
      </div>
    </div>
  );
}
