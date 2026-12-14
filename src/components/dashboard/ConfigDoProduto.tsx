'use client';

import { useEffect, useState } from 'react';
import { Bell, Copy, MessageCircle, Webhook } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { card, inp, post } from '@/lib/ui';
import { REGRAS, type ConfigProduto } from '@/lib/produto-config';
import { ContasGoogleDoProduto } from './ContasGoogleDoProduto';
import { CartaoVenda, CartaoRelatorio } from './NotificacoesUtmify';

type Resp = {
  produto: string; config: ConfigProduto; salvo: boolean;
  urls: { plataforma: string; url: string; avisos30d: number; ultimo: string | null }[];
  identificadores: { id: number; token: string; type: string }[];
};
export type SecaoConfig = 'integracoes' | 'notificacoes' | 'taxas';

function Chave({ on, onChange, rotulo }: { on: boolean; onChange: (v: boolean) => void; rotulo: string }) {
  return (
    <button onClick={() => onChange(!on)} title={rotulo} aria-label={rotulo} aria-pressed={on}
      className={`w-9 h-5 rounded-full shrink-0 relative transition-colors cursor-pointer ${on ? 'bg-[#005AE3]' : 'bg-zinc-600'}`}>
      <span className="absolute top-0.5 w-4 h-4 rounded-full bg-white transition-all" style={{ left: on ? 18 : 2 }} />
    </button>
  );
}

function Linha({ titulo, ajuda, children }: { titulo: string; ajuda?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-3 py-2.5 border-t border-white/6 first:border-t-0">
      <div className="flex-1 min-w-[200px]">
        <p className="text-sm text-zinc-200">{titulo}</p>
        {ajuda && <p className="text-[11px] text-zinc-500">{ajuda}</p>}
      </div>
      {children}
    </div>
  );
}

export function ConfigDoProduto({ produto, rotulo, secao }: { produto: string; rotulo: string; secao: SecaoConfig }) {
  const [d, setD] = useState<Resp | null>(null);
  const [cfg, setCfg] = useState<ConfigProduto | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [copiado, setCopiado] = useState<string | null>(null);

  useEffect(() => {
    fetchAuthJson<Resp>(`/api/products/config?product_id=${encodeURIComponent(produto)}`)
      .then((r) => { setD(r); setCfg(r.config); })
      .catch((e) => setMsg({ ok: false, t: String(e?.message || e) }));
  }, [produto]);

  const salvar = async (novo: ConfigProduto) => {
    setCfg(novo); setSalvando(true); setMsg(null);
    const res = await post('/api/products/config', { product: produto, config: novo });
    setSalvando(false);
    setMsg(res.ok ? { ok: true, t: 'Salvo.' } : { ok: false, t: 'Não consegui salvar. Tente de novo.' });
  };

  if (!d || !cfg) return <div className={`${card} text-sm text-zinc-400`}>{msg ? msg.t : 'Carregando…'}</div>;
  const rodape = <p className="text-[11px] text-zinc-500 pt-2">{salvando ? 'Salvando…' : msg ? <span className={msg.ok ? 'text-[#28C76F]' : 'text-red-400'}>{msg.t}</span> : d.salvo ? 'Vale só para este produto.' : 'Ainda não salvo: são valores sugeridos. Mexer em qualquer campo salva.'}</p>;

  // ───────────────────────── INTEGRAÇÕES ─────────────────────────
  if (secao === 'integracoes') {
    const copiar = async (t: string) => { try { await navigator.clipboard.writeText(t); setCopiado(t); setTimeout(() => setCopiado(null), 1500); } catch { /* ignora */ } };
    const comAviso = d.urls.filter((u) => u.avisos30d > 0);
    const mostradas = comAviso.length ? comAviso : d.urls.slice(0, 3);
    const escondidas = d.urls.filter((u) => !mostradas.includes(u));
    return (
      <div className="space-y-4">
        <ContasGoogleDoProduto produto={produto} rotulo={rotulo} />
        <div className={`${card} space-y-3`}>
          <div className="flex items-start gap-3">
            <Webhook className="w-4 h-4 text-[#E4E6EB] mt-1 shrink-0" />
            <div className="flex-1">
              <h2 className="text-sm font-semibold text-zinc-100">Webhook de vendas de {rotulo}</h2>
              <p className="text-[11px] text-zinc-500">Ligado: os avisos de venda deste produto geram alertas só dele. Desligado: as vendas continuam gravadas, mas sem alerta.</p>
            </div>
            <Chave on={cfg.webhook} onChange={(v) => salvar({ ...cfg, webhook: v })} rotulo="Ativar webhook deste produto" />
          </div>
          <div className="rounded-lg bg-[#161D31] border border-white/8 p-3 space-y-2">
            <p className="text-xs text-zinc-300">Cole esta URL na plataforma de pagamento, escolha os produtos e marque <b>todos os eventos</b>. A URL é a mesma para todos os produtos da plataforma; o painel separa {rotulo} pelos identificadores abaixo.</p>
            {mostradas.map((u) => (
              <div key={u.plataforma} className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-400 w-20 capitalize shrink-0">{u.plataforma}</span>
                <code className="text-[11px] text-zinc-300 truncate flex-1">{u.url}</code>
                <span className="text-[10px] text-zinc-500 shrink-0">{u.avisos30d ? `${u.avisos30d} avisos/30d` : 'sem aviso'}</span>
                <button onClick={() => copiar(u.url)} className="text-zinc-400 hover:text-white cursor-pointer" title="Copiar"><Copy className="w-3.5 h-3.5" /></button>
                {copiado === u.url && <span className="text-[10px] text-[#28C76F]">copiado</span>}
              </div>
            ))}
            {escondidas.length > 0 && (
              <details>
                <summary className="text-[11px] text-zinc-400 hover:text-white cursor-pointer select-none">+ outra plataforma ({escondidas.length})</summary>
                <div className="mt-2 space-y-2">
                  {escondidas.map((u) => (
                    <div key={u.plataforma} className="flex items-center gap-2">
                      <span className="text-[11px] text-zinc-400 w-20 capitalize shrink-0">{u.plataforma}</span>
                      <code className="text-[11px] text-zinc-300 truncate flex-1">{u.url}</code>
                      <button onClick={() => copiar(u.url)} className="text-zinc-400 hover:text-white cursor-pointer" title="Copiar"><Copy className="w-3.5 h-3.5" /></button>
                      {copiado === u.url && <span className="text-[10px] text-[#28C76F]">copiado</span>}
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
          <div>
            <p className="text-[11px] text-zinc-500 mb-1">Identificadores ({d.identificadores.length}) — opcional: a URL de webhook do produto já faz a venda cair aqui.</p>
            <div className="flex flex-wrap gap-1.5">
              {d.identificadores.length === 0 && <span className="text-xs text-zinc-500">Nenhum (não precisa se você usa a URL de webhook do produto).</span>}
              {d.identificadores.map((t) => <code key={t.id} className="text-[10px] px-1.5 py-0.5 rounded bg-white/5 text-zinc-300 max-w-[260px] truncate">{t.token}</code>)}
            </div>
          </div>
          {rodape}
        </div>

      </div>
    );
  }

  // ───────────────────────── TAXAS ─────────────────────────
  if (secao === 'taxas') {
    const t = cfg.taxas;
    const campo = (k: keyof ConfigProduto['taxas'], titulo: string, ajuda: string, unidade: string, max: number) => (
      <Linha titulo={titulo} ajuda={ajuda}>
        <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
          <input type="number" min={0} max={max} step="0.01" value={t[k]} onChange={(e) => setCfg({ ...cfg, taxas: { ...t, [k]: Number(e.target.value) } })}
            onBlur={() => salvar(cfg)} className={`${inp} w-24 !py-1 text-right`} />
          {unidade}
        </label>
      </Linha>
    );
    return (
      <div className={`${card} space-y-1`}>
        <h2 className="text-sm font-semibold text-zinc-100">Imposto, taxas e custo de {rotulo}</h2>
        <p className="text-[11px] text-zinc-500 mb-2">Entram no lucro do painel deste produto (aba Resumo → “Para onde vai o dinheiro”). A taxa da plataforma de pagamento já é medida sozinha pelo webhook.</p>
        {campo('imposto_pct', 'Imposto', 'Percentual sobre o faturamento do produto.', '% do faturamento', 100)}
        {campo('taxa_extra_pct', 'Taxa extra', 'Coprodutor, afiliado ou outra comissão em % do faturamento.', '% do faturamento', 100)}
        {campo('custo_por_venda', 'Custo do produto', 'Quanto custa entregar cada venda (plataforma de curso, suporte, físico).', 'R$ por venda', 1_000_000)}
        {rodape}
      </div>
    );
  }

  // ───────────────────────── NOTIFICAÇÕES ─────────────────────────
  const n = cfg.notificacoes;
  const setN = (parte: Partial<ConfigProduto['notificacoes']>) => salvar({ ...cfg, notificacoes: { ...n, ...parte } });
  return (
    <div className="space-y-4">
      <div className={`${card} space-y-3`}>
        <h2 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><Bell className="w-4 h-4 text-[#E4E6EB]" /> Para onde vão os avisos de {rotulo}</h2>
        <div className="flex flex-wrap gap-4">
          <label className="flex items-center gap-2 text-xs text-zinc-300"><Chave on={cfg.painel} onChange={(v) => salvar({ ...cfg, painel: v })} rotulo="Avisar no painel" /> No painel (Notificações)</label>
          <label className="flex items-center gap-2 text-xs text-zinc-300"><Chave on={cfg.whatsapp} onChange={(v) => salvar({ ...cfg, whatsapp: v })} rotulo="Avisar no WhatsApp" /> <MessageCircle className="w-3.5 h-3.5" /> No WhatsApp do grupo (com o nome do produto no início)</label>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 items-start">
        <CartaoVenda n={n} rotulo={rotulo} nomeProduto={produto} painel={cfg.painel} onChange={setN} />
        <CartaoRelatorio />
      </div>

      <div className={`${card} space-y-1`}>
        <h2 className="text-sm font-semibold text-zinc-100 mb-1">Alertas de {rotulo}</h2>
        {REGRAS.map((r) => {
          const v = cfg.alertas[r.id];
          return (
            <Linha key={r.id} titulo={r.titulo} ajuda={r.ajuda}>
              {r.unidade && (
                <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                  <input type="number" min={0} value={v.valor} disabled={!v.on}
                    onChange={(e) => setCfg({ ...cfg, alertas: { ...cfg.alertas, [r.id]: { ...v, valor: Number(e.target.value) } } })}
                    onBlur={() => salvar(cfg)} className={`${inp} w-20 !py-1 text-right disabled:opacity-40`} />
                  {r.unidade}
                </label>
              )}
              <Chave on={v.on} onChange={(on) => salvar({ ...cfg, alertas: { ...cfg.alertas, [r.id]: { ...v, on } } })} rotulo={r.titulo} />
            </Linha>
          );
        })}
        {rodape}
        <p className="text-[11px] text-amber-300/90">O envio automático destes alertas no WhatsApp entra na próxima etapa (o monitor da VPS passa a ler estas escolhas). Hoje eles ficam guardados aqui.</p>
      </div>
    </div>
  );
}
