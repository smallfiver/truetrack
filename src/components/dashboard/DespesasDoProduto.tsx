'use client';

import { useCallback, useEffect, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { brl, card, inp, post } from '@/lib/ui';

type Despesa = { id: string; data: string; categoria: string; descricao: string; valor: number };
type Resp = { periodo: { startDate: string; endDate: string }; despesas: Despesa[]; total: number; categorias: string[] };

const hoje = () => new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10);
const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export function DespesasDoProduto({ produto, dateRange }: { produto: string; dateRange: string }) {
  const [d, setD] = useState<Resp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [data, setData] = useState(hoje());
  const [categoria, setCategoria] = useState('');
  const [descricao, setDescricao] = useState('');
  const [valor, setValor] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const load = useCallback(() => {
    fetchAuthJson<Resp>(`/api/products/despesas?range=${dateRange}&product_id=${encodeURIComponent(produto)}`)
      .then(setD).catch((e) => setErro(String(e?.message || e)));
  }, [produto, dateRange]);
  useEffect(() => { load(); }, [load]);

  const chamar = async (body: object) => {
    setOcupado(true); setErro(null);
    const res = await post('/api/products/despesas', { product: produto, ...body });
    const j = await res.json().catch(() => ({}));
    setOcupado(false);
    if (!res.ok) { setErro(j.error || 'Não consegui salvar.'); return false; }
    load();
    return true;
  };
  const adicionar = async () => {
    if (await chamar({ action: 'add', data, categoria, descricao, valor })) { setDescricao(''); setValor(''); }
  };
  const apagar = (x: Despesa) => { if (window.confirm(`Apagar "${x.descricao}" (${brl(x.valor)})?`)) void chamar({ action: 'del', id: x.id }); };

  return (
    <div className="space-y-4">
      <div className={`${card} space-y-3`}>
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">Adicionar despesa deste produto</h2>
          <p className="text-[11px] text-zinc-500">Freelancer, ferramenta, edição de vídeo… Entra no lucro do produto (aba Resumo). Anúncio e taxa de plataforma não precisam ser lançados aqui.</p>
        </div>
        <div className="grid gap-2 sm:grid-cols-[130px_1fr_1fr_130px_auto]">
          <input type="date" value={data} max={hoje()} onChange={(e) => setData(e.target.value)} className={inp} aria-label="Data" />
          <input list="cats-desp" value={categoria} onChange={(e) => setCategoria(e.target.value)} placeholder="Categoria (ex.: Vídeo)" className={inp} />
          <datalist id="cats-desp">{(d?.categorias || []).map((c) => <option key={c} value={c} />)}</datalist>
          <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Descrição" maxLength={120} className={inp} />
          <input value={valor} onChange={(e) => setValor(e.target.value)} placeholder="Valor R$" inputMode="decimal" className={`${inp} text-right`} />
          <button onClick={adicionar} disabled={ocupado || !descricao.trim() || !valor} className="px-4 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">Adicionar</button>
        </div>
        {erro && <p className="text-xs text-red-400">{erro}</p>}
      </div>

      <div className={`${card} space-y-2`}>
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-semibold text-zinc-100">Despesas no período</h2>
          {d && <span className="text-xs text-zinc-400">{d.periodo.startDate} a {d.periodo.endDate} · total <b className="text-zinc-100">{brl(d.total)}</b></span>}
        </div>
        {!d ? <p className="text-xs text-zinc-500">Carregando…</p> : d.despesas.length === 0 ? <p className="text-xs text-zinc-500">Nenhuma despesa neste período.</p> : (
          <table className="w-full text-xs">
            <thead><tr className="text-left text-zinc-500"><th className="py-1.5 font-normal">Data</th><th className="font-normal">Categoria</th><th className="font-normal">Descrição</th><th className="font-normal text-right">Valor</th><th /></tr></thead>
            <tbody>
              {d.despesas.map((x) => (
                <tr key={x.id} className="border-t border-white/6">
                  <td className="py-2 text-zinc-400 whitespace-nowrap">{br(x.data)}</td>
                  <td className="text-zinc-400">{x.categoria}</td>
                  <td className="text-zinc-200">{x.descricao}</td>
                  <td className="text-right tabular-nums text-zinc-200">{brl(x.valor)}</td>
                  <td className="text-right"><button onClick={() => apagar(x)} className="text-zinc-500 hover:text-red-400 cursor-pointer" title="Apagar"><Trash2 className="w-3.5 h-3.5" /></button></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
