'use client';

import { useEffect, useState } from 'react';
import { FlaskConical, Plus, Copy, Check } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl } from '@/lib/ui';

type Variant = { key: string; url: string; weight: number; label?: string; visitors: number; sales: number; revenue: number; rate: number; rpv: number };
type Test = {
  slug: string; name: string; kind: string; status: string; winner: string | null; created_at: string;
  variants: Variant[]; link: string; leader: string | null; confidence: number; enough: boolean;
};

const KIND = [
  { v: 'checkout', l: 'Oferta / preço / checkout (link do botão)' },
  { v: 'pagina', l: 'Página seguinte (pré-venda → VSL A ou B)' },
];

function CopyLink({ link }: { link: string }) {
  const [ok, setOk] = useState(false);
  return (
    <button onClick={() => { navigator.clipboard.writeText(link); setOk(true); setTimeout(() => setOk(false), 1500); }}
      className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-lg border border-white/10 text-zinc-300 hover:text-white cursor-pointer">
      {ok ? <Check className="w-3.5 h-3.5 text-[#28C76F]" /> : <Copy className="w-3.5 h-3.5" />} {link}
    </button>
  );
}

function NewTest({ onCreated }: { onCreated: () => void }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState('checkout');
  const [vs, setVs] = useState([{ url: '', label: '', weight: 50 }, { url: '', label: '', weight: 50 }]);
  const [err, setErr] = useState<string | null>(null);
  const create = async () => {
    setErr(null);
    const res = await fetchAuth('/api/ab', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, kind, variants: vs }) });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(b.error ?? 'Erro');
    setName('');
    setVs([{ url: '', label: '', weight: 50 }, { url: '', label: '', weight: 50 }]);
    onCreated();
  };
  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-3">
      <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><Plus className="w-4 h-4 text-[#E4E6EB]" /> Novo teste</h3>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nome (ex.: Jornada 97 vs 147)"
          className="bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
        <select value={kind} onChange={(e) => setKind(e.target.value)} className="bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100">
          {KIND.map((k) => <option key={k.v} value={k.v}>{k.l}</option>)}
        </select>
      </div>
      {vs.map((v, i) => (
        <div key={i} className="flex flex-col md:flex-row gap-2">
          <span className="text-xs font-bold text-zinc-400 w-6 pt-2">{'ABCD'[i]}</span>
          <input value={v.url} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))}
            placeholder="https://pay.kirvano.com/... (checkout desta versão)" className="flex-1 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
          <input value={v.label} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))}
            placeholder="Descrição (ex.: R$ 97)" className="md:w-44 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
          <input type="number" value={v.weight} onChange={(e) => setVs(vs.map((x, j) => (j === i ? { ...x, weight: Number(e.target.value) } : x)))}
            className="md:w-20 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" title="peso (%)" />
        </div>
      ))}
      <div className="flex items-center gap-3">
        {vs.length < 4 && <button onClick={() => setVs([...vs, { url: '', label: '', weight: 0 }])} className="text-xs text-zinc-400 hover:text-zinc-200 cursor-pointer">+ versão</button>}
        <button onClick={create} className="ml-auto px-4 py-2 rounded-lg bg-[#005AE3] text-white text-sm font-semibold cursor-pointer">Criar teste</button>
      </div>
      {err && <p className="text-xs text-red-400">{err}</p>}
      <p className="text-[11px] text-zinc-500">
        Depois de criar, coloque o link do teste no BOTÃO da página, no lugar do link do checkout. O rastreamento carimba o visitante no clique, o sorteio
        é fixo por pessoa, e a venda cai na versão certa. Para testar a página de entrada do anúncio, duplique a campanha, uma para cada página:
        redirecionar o anúncio para outro domínio viola a política do Google.
      </p>
    </div>
  );
}

export default function TestesAbPage() {
  const [tests, setTests] = useState<Test[] | null>(null);
  const load = () => fetchAuthJson<{ tests: Test[] }>('/api/ab').then((d) => setTests(d.tests)).catch(() => setTests([]));
  useEffect(() => { load(); }, []);
  const patch = async (slug: string, body: Record<string, any>) => {
    await fetchAuth('/api/ab', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ slug, ...body }) });
    load();
  };

  return (
    <div className="flex flex-col min-h-full">
      <TopBar title="Testes A/B" subtitle="Oferta, preço e checkout divididos pelo rastreamento, com vendas reais por versão" showDateFilter={false} />
      <div className="flex-1 p-4 md:p-6 space-y-5">
        <NewTest onCreated={load} />
        {tests?.map((t) => (
          <div key={t.slug} className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/6 flex flex-wrap items-center gap-2">
              <FlaskConical className="w-4 h-4 text-violet-400" />
              <h3 className="text-sm font-semibold text-zinc-100">{t.name}</h3>
              <span className={`text-[11px] px-2 py-0.5 rounded-md ${t.status === 'ativo' ? 'bg-[#E4E6EB]/10 text-[#E4E6EB]' : 'bg-white/5 text-zinc-400'}`}>{t.status}</span>
              <div className="ml-auto flex items-center gap-2"><CopyLink link={t.link} /></div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-zinc-500 border-b border-white/5">
                    <th className="text-left font-medium px-5 py-2">Versão</th>
                    <th className="text-right font-medium px-3 py-2">Visitantes</th>
                    <th className="text-right font-medium px-3 py-2">Vendas</th>
                    <th className="text-right font-medium px-3 py-2">Conversão</th>
                    <th className="text-right font-medium px-3 py-2">Faturamento</th>
                    <th className="text-right font-medium px-5 py-2">R$ por visitante</th>
                  </tr>
                </thead>
                <tbody>
                  {t.variants.map((v) => (
                    <tr key={v.key} className="border-b border-white/[0.03]">
                      <td className="px-5 py-2 text-zinc-200">
                        <b>{v.key}</b> {v.label && <span className="text-zinc-400">· {v.label}</span>}
                        <p className="text-[10px] text-zinc-500 truncate max-w-[320px]">{v.url}</p>
                      </td>
                      <td className="text-right px-3 py-2 text-zinc-300">{v.visitors}</td>
                      <td className="text-right px-3 py-2 text-zinc-100 font-semibold">{v.sales}</td>
                      <td className="text-right px-3 py-2 text-zinc-300">{v.rate.toFixed(2)}%</td>
                      <td className="text-right px-3 py-2 text-zinc-300">{brl(v.revenue)}</td>
                      <td className="text-right px-5 py-2 text-[#28C76F]">{brl(v.rpv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="px-5 py-3 flex flex-wrap items-center gap-3 text-xs">
              <span className={t.enough && t.confidence >= 90 ? 'text-[#E4E6EB]' : 'text-zinc-400'}>
                {!t.enough
                  ? 'Ainda sem dados suficientes (mín. 100 visitantes por versão e 10 vendas no total).'
                  : `Chance da versão ${t.leader} ser realmente melhor: ${t.confidence}%${t.confidence >= 90 ? ' → pode declarar vencedora' : ''}`}
              </span>
              <div className="ml-auto flex gap-2">
                {t.status === 'ativo' && <button onClick={() => patch(t.slug, { status: 'pausado' })} className="px-2.5 py-1 rounded-lg border border-white/10 text-zinc-300 cursor-pointer">Pausar</button>}
                {t.status === 'pausado' && <button onClick={() => patch(t.slug, { status: 'ativo' })} className="px-2.5 py-1 rounded-lg border border-white/10 text-zinc-300 cursor-pointer">Retomar</button>}
                {t.status !== 'encerrado' && t.leader && (
                  <button onClick={() => patch(t.slug, { status: 'encerrado', winner: t.leader })} className="px-2.5 py-1 rounded-lg bg-[#005AE3] text-white font-semibold cursor-pointer">
                    Encerrar: todos para {t.leader}
                  </button>
                )}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
