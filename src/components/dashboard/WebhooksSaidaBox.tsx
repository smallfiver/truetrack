'use client';

import { useCallback, useEffect, useState } from 'react';
import { Webhook, Plus, Trash2, Copy, Check, AlertTriangle } from 'lucide-react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { post, card, inp } from '@/lib/ui';

type Hook = {
  id: number; nome: string; url: string; product: string; eventos: string[]; enabled: boolean;
  secretPreview: string; ultimoStatus: string | null; ultimoEm: string | null; falhas: number;
  entregues7d: number; erros7d: number; ultimoErro: string | null;
};
type Dados = { eventos: string[]; hooks: Hook[] };

const ROTULO: Record<string, string> = {
  purchase: 'venda aprovada', refund: 'reembolso', chargeback: 'chargeback',
  pix_generated: 'Pix gerado', abandoned_checkout: 'checkout abandonado', payment_refused: 'cartão recusado',
};

export function WebhooksSaidaBox({ produtos }: { produtos: string[] }) {
  const [d, setD] = useState<Dados | null>(null);
  const [f, setF] = useState<{ nome: string; url: string; product: string; eventos: string[] }>({
    nome: '', url: '', product: '', eventos: ['purchase'],
  });
  const [segredo, setSegredo] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => { fetchAuthJson<Dados>('/api/webhooks-saida').then(setD).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);

  const criar = async () => {
    const res = await post('/api/webhooks-saida', f);
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg(b.error);
    setSegredo(b.secret); setMsg(null);
    setF({ nome: '', url: '', product: '', eventos: ['purchase'] });
    load();
  };
  const apagar = async (h: Hook) => {
    if (!window.confirm(`Remover o webhook "${h.nome}"? O seu sistema para de ser avisado.`)) return;
    await fetchAuth(`/api/webhooks-saida?id=${h.id}`, { method: 'DELETE' });
    load();
  };
  const alterna = (e: string) =>
    setF((x) => ({ ...x, eventos: x.eventos.includes(e) ? x.eventos.filter((v) => v !== e) : [...x.eventos, e] }));

  return (
    <div className={`${card} space-y-3`}>
      <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2">
        <Webhook className="w-4 h-4 text-sky-400" /> Avisar o meu sistema (webhook de saída)
      </h3>
      <p className="text-xs text-zinc-300 leading-relaxed">
        Se você tem (ou vai ter) um app ou área de membros próprios, cadastre o endereço deles aqui.
        Na hora que a venda for aprovada, o sistema faz um <b>POST</b> com os dados do cliente
        e <b>já com o link de acesso</b> — o seu app cria a conta sozinho, sem ninguém no meio.
      </p>
      <p className="text-[11px] text-zinc-500 leading-relaxed">
        A chamada vai <b>assinada</b> no cabeçalho <span className="font-mono">x-upfiy-signature</span> (<span className="font-mono">t=carimbo,v1=hash</span>):
        o seu sistema calcula HMAC-SHA256 de <span className="font-mono">&quot;carimbo.corpo&quot;</span> com o segredo e compara.
        Se não bater, é para recusar — é isso que impede alguém de inventar uma venda no seu app.
        Responda <b>200</b>; qualquer outra coisa entra na fila de reenvio.
      </p>

      {segredo && (
        <div className="rounded-lg border border-[#E4E6EB]/30 bg-[#E4E6EB]/5 p-3 space-y-1.5">
          <p className="text-xs text-[#E4E6EB] font-semibold">Guarde este segredo agora — ele não aparece de novo.</p>
          <div className="flex items-center gap-2">
            <code className="text-[11px] font-mono text-zinc-200 break-all flex-1">{segredo}</code>
            <button onClick={() => { navigator.clipboard?.writeText(segredo); setCopiado(true); setTimeout(() => setCopiado(false), 1500); }}
              className="text-zinc-400 hover:text-white cursor-pointer">
              {copiado ? <Check className="w-3.5 h-3.5 text-[#28C76F]" /> : <Copy className="w-3.5 h-3.5" />}
            </button>
          </div>
          <button onClick={() => setSegredo(null)} className="text-[11px] text-zinc-400 hover:text-white cursor-pointer">já guardei</button>
        </div>
      )}

      {(d?.hooks || []).map((h) => (
        <div key={h.id} className="border-t border-white/5 pt-2 space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="text-zinc-100">{h.nome}</span>
            <span className={`px-2 py-0.5 rounded-md ${h.ultimoStatus === 'entregue' ? 'bg-[#28C76F]/10 text-[#28C76F]' : h.ultimoStatus === 'erro' ? 'bg-red-500/10 text-red-400' : 'bg-white/5 text-zinc-400'}`}>
              {h.ultimoStatus === 'entregue' ? 'funcionando' : h.ultimoStatus === 'erro' ? 'falhando' : 'sem uso ainda'}
            </span>
            <span className="text-zinc-500">{h.eventos.map((e) => ROTULO[e] || e).join(' · ')}</span>
            {h.product && <span className="text-zinc-500">só {h.product}</span>}
            <button onClick={() => apagar(h)} className="ml-auto text-zinc-500 hover:text-red-400 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
          <p className="text-[11px] text-zinc-500 font-mono break-all">{h.url}</p>
          <p className="text-[11px] text-zinc-500">
            7 dias: {h.entregues7d} entregue(s){h.erros7d > 0 && <span className="text-red-400"> · {h.erros7d} falha(s)</span>}
            {h.ultimoEm && <> · último em {String(h.ultimoEm).slice(0, 16)}</>}
          </p>
          {h.ultimoErro && <p className="text-[11px] text-red-400 flex items-start gap-1"><AlertTriangle className="w-3 h-3 mt-0.5 shrink-0" /> {h.ultimoErro}</p>}
        </div>
      ))}

      <div className="border-t border-white/5 pt-3 space-y-2">
        <div className="flex flex-wrap gap-2">
          <input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })}
            placeholder="Nome (ex: Meu app de membros)" className={`${inp} flex-1 min-w-48`} />
          <select value={f.product} onChange={(e) => setF({ ...f, product: e.target.value })} className={inp}>
            <option value="">Todos os produtos</option>
            {produtos.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
        </div>
        <input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })}
          placeholder="https://meuapp.com/webhooks/upfiy" className={`${inp} w-full`} />
        <div className="flex flex-wrap gap-1.5">
          {(d?.eventos || []).map((e) => (
            <button key={e} onClick={() => alterna(e)}
              className={`px-2 py-1 rounded-md text-[11px] border cursor-pointer ${f.eventos.includes(e) ? 'border-[#E4E6EB]/40 bg-[#E4E6EB]/10 text-[#E4E6EB]' : 'border-white/10 text-zinc-400'}`}>
              {ROTULO[e] || e}
            </button>
          ))}
        </div>
        <button onClick={criar} disabled={!f.nome || !f.url}
          className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1">
          <Plus className="w-3.5 h-3.5" /> Criar webhook
        </button>
        {msg && <p className="text-xs text-amber-300">{msg}</p>}
      </div>
    </div>
  );
}
