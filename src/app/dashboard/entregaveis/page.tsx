'use client';

import { useCallback, useEffect, useState } from 'react';
import { PackageOpen, Plus, Trash2, Link2, FileDown, KeyRound, ExternalLink } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { post, card, inp } from '@/lib/ui';
import { WebhooksSaidaBox } from '@/components/dashboard/WebhooksSaidaBox';

type Item = { id: number; product: string; tipo: string; nome: string; url: string; instrucoes: string | null; ordem: number; enabled: boolean };
type Produto = { nome: string; vendas: number; liberados: number; abriram: number; encerrados: number };
type Dados = { base: string; itens: Item[]; produtos: Produto[] };

const TIPO: Record<string, { l: string; icone: React.ReactNode; dica: string }> = {
  link: { l: 'Link', icone: <Link2 className="w-3.5 h-3.5" />, dica: 'Área de membros, curso, aplicativo — qualquer endereço que o cliente abre.' },
  arquivo: { l: 'Arquivo', icone: <FileDown className="w-3.5 h-3.5" />, dica: 'Endereço do PDF/ebook. O cliente clica e baixa.' },
  chave: { l: 'Código', icone: <KeyRound className="w-3.5 h-3.5" />, dica: 'Licença ou código de desbloqueio. Aparece para copiar.' },
};

export default function EntregaveisPage() {
  return <EntregaveisConteudo />;
}

// `produtoFixo`: embutido no dash do produto — só o que é dele, sem seletor e sem TopBar.
export function EntregaveisConteudo({ produtoFixo }: { produtoFixo?: string }) {
  const [d, setD] = useState<Dados | null>(null);
  const [produtoLivre, setProduto] = useState('');
  const produto = produtoFixo ?? produtoLivre;
  const [f, setF] = useState({ tipo: 'link', nome: '', url: '', instrucoes: '' });
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => { fetchAuthJson<Dados>('/api/entregaveis').then(setD).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);

  const salvar = async () => {
    const res = await post('/api/entregaveis', { product: produto, ...f });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Entregável salvo' : b.error);
    if (res.ok) { setF({ tipo: 'link', nome: '', url: '', instrucoes: '' }); load(); }
  };
  const apagar = async (i: Item) => {
    if (!window.confirm(`Remover "${i.nome}" de ${i.product}?`)) return;
    await fetchAuth(`/api/entregaveis?id=${i.id}`, { method: 'DELETE' });
    load();
  };

  const doProduto = (p: string) => (d?.itens || []).filter((i) => i.product === p);
  const produtos = (d?.produtos || []).filter((p) => !produtoFixo || p.nome === produtoFixo);
  const semEntregavel = produtos.filter((p) => p.vendas >= 5 && doProduto(p.nome).length === 0);

  return (
    <div className={produtoFixo ? '' : 'min-h-screen'}>
      {!produtoFixo && <TopBar title="Entregáveis" subtitle="O que cada produto libera assim que a venda é aprovada" showDateFilter={false} />}
      <div className={`space-y-4 ${produtoFixo ? '' : 'p-4 sm:p-6'}`}>
        <div className={`${card} space-y-2`}>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><PackageOpen className="w-4 h-4 text-[#E4E6EB]" /> Como funciona</h3>
          <p className="text-xs text-zinc-300 leading-relaxed">
            Quando a venda é aprovada, o sistema cria <b>um link só daquele cliente</b> e mostra ali tudo o que o produto entrega:
            área de membros, ebook, código do aplicativo — o que você cadastrar aqui. Esse link vai no e-mail e no WhatsApp
            do <b>funil de venda aprovada</b>, sem você fazer nada.
          </p>
          <p className="text-xs text-zinc-300 leading-relaxed">
            Três coisas vêm de brinde: o cliente não precisa criar senha (menos gente desistindo),
            cada abertura fica <b>registrada com data, IP e aparelho</b> (é a sua prova numa contestação),
            e <b>reembolso encerra o acesso sozinho</b>.
          </p>
        </div>

        {semEntregavel.length > 0 && (
          <div className={`${card} border-amber-500/20`}>
            <p className="text-xs text-zinc-300">
              <b className="text-amber-300">{semEntregavel.length} produto(s) vendendo sem entregável cadastrado:</b>{' '}
              {semEntregavel.slice(0, 6).map((p) => `${p.nome} (${p.vendas})`).join(' · ')}
              {semEntregavel.length > 6 ? ` e mais ${semEntregavel.length - 6}` : ''}.
              O cliente que comprar vê &quot;estamos preparando o seu acesso&quot; até você cadastrar.
            </p>
          </div>
        )}

        {/* cadastro */}
        <div className={`${card} space-y-3`}>
          <h3 className="text-sm font-semibold text-zinc-100">Adicionar entregável</h3>
          <div className="flex flex-wrap gap-2">
            {!produtoFixo && (
              <select value={produto} onChange={(e) => setProduto(e.target.value)} className={`${inp} min-w-56`}>
                <option value="">Escolha o produto…</option>
                {(d?.produtos || []).map((p) => (
                  <option key={p.nome} value={p.nome}>{p.nome} — {p.vendas} venda(s){doProduto(p.nome).length ? ` · ${doProduto(p.nome).length} entregável(is)` : ''}</option>
                ))}
              </select>
            )}
            <select value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value })} className={inp}>
              {Object.entries(TIPO).map(([v, t]) => <option key={v} value={v}>{t.l}</option>)}
            </select>
            <input value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })}
              placeholder="Nome que o cliente vê (ex: Área de membros)" className={`${inp} flex-1 min-w-52`} />
          </div>
          <input value={f.url} onChange={(e) => setF({ ...f, url: e.target.value })}
            placeholder={f.tipo === 'chave' ? 'Código / licença (ex: ABCD-1234)' : 'https://…'} className={`${inp} w-full`} />
          <input value={f.instrucoes} onChange={(e) => setF({ ...f, instrucoes: e.target.value })}
            placeholder="Instrução para o cliente (opcional)" className={`${inp} w-full`} />
          <div className="flex items-center gap-2">
            <button onClick={salvar} disabled={!produto || !f.nome || !f.url}
              className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1">
              <Plus className="w-3.5 h-3.5" /> Adicionar
            </button>
            <span className="text-[11px] text-zinc-500">{TIPO[f.tipo]?.dica}</span>
          </div>
          {msg && <p className="text-xs text-zinc-300">{msg}</p>}
        </div>

        {/* por produto */}
        {produtoFixo && d && doProduto(produtoFixo).length === 0 && <p className="text-xs text-zinc-500">Nenhum entregável cadastrado para {produtoFixo} ainda.</p>}
        {produtos.filter((p) => doProduto(p.nome).length > 0).map((p) => (
          <div key={p.nome} className={`${card} space-y-2`}>
            <h3 className="text-sm font-semibold text-zinc-100 flex flex-wrap items-center gap-2">
              {p.nome}
              <span className="text-[11px] text-zinc-400 font-normal">
                {p.liberados} acesso(s) liberado(s) · {p.abriram} abriram
                {p.liberados > 0 && <> ({Math.round((p.abriram / p.liberados) * 100)}%)</>}
                {p.encerrados > 0 && <> · {p.encerrados} encerrado(s)</>}
              </span>
            </h3>
            {doProduto(p.nome).map((i) => (
              <div key={i.id} className="flex flex-wrap items-center gap-2 text-xs border-t border-white/5 pt-2">
                <span className="flex items-center gap-1 text-zinc-400">{TIPO[i.tipo]?.icone} {TIPO[i.tipo]?.l}</span>
                <span className="text-zinc-100">{i.nome}</span>
                <span className="text-zinc-500 truncate max-w-[18rem] font-mono text-[11px]">{i.url}</span>
                {i.instrucoes && <span className="text-zinc-500 truncate max-w-[14rem]">{i.instrucoes}</span>}
                <button onClick={() => apagar(i)} className="ml-auto text-zinc-500 hover:text-red-400 cursor-pointer"><Trash2 className="w-3.5 h-3.5" /></button>
              </div>
            ))}
            {p.abriram === 0 && p.liberados > 2 && (
              <p className="text-[11px] text-amber-300">Ninguém abriu ainda — confira se o funil de venda aprovada está ligado e com remetente.</p>
            )}
          </div>
        ))}

        <WebhooksSaidaBox produtos={produtoFixo ? [produtoFixo] : (d?.produtos || []).map((p) => p.nome)} />

        {d && (
          <p className="text-[11px] text-zinc-500 flex items-center gap-1">
            <ExternalLink className="w-3 h-3" /> O link de cada cliente fica em <span className="font-mono">{d.base}/acesso/&lt;código&gt;</span> — único por compra, sem senha.
          </p>
        )}
      </div>
    </div>
  );
}
