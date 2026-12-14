'use client';

import { useEffect, useMemo, useState } from 'react';
import { Tv, Copy, Check, ExternalLink, Ban, Save } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl } from '@/lib/ui';

type Channel = {
  placement: string; type: string; name: string; url: string | null; cost: number; clicks: number; impressions: number;
  conversions: number; cpa: number | null; conv_rate: number; campaigns: number; campaigns_conv: number; n_accounts: number;
  accounts: { customer_id: string; label: string }[]; class: 'vencedor' | 'observacao' | 'excluir'; why: string;
  strong: boolean; recurring_bad: boolean; excluded_everywhere: boolean; exclude_in: string[];
};
type Data = {
  rules: { min_spend: number; max_cpa: number }; months: number;
  produto: { name: string; contas: number } | null;
  accounts: { customer_id: string; label: string }[];
  channels: Channel[];
  others: { cost: number; conversions: number; share: number; truncated: boolean };
  entrega: { canais_cost: number; outros_cost: number; pct: number | null; meta_pct: number; ok: boolean | null };
  totals: { cost: number; conversions: number; channels_seen: number; first_month: string | null; winners: number; winners_cost: number; winners_conv: number; to_exclude: number; to_exclude_cost: number };
};

const num = (v: number) => Math.round(v || 0).toLocaleString('pt-BR');
const TYPE: Record<string, string> = { YOUTUBE_CHANNEL: 'YouTube', YOUTUBE_VIDEO: 'Vídeo', MOBILE_APPLICATION: 'App', WEBSITE: 'Site' };
const CLS: Record<string, { l: string; c: string }> = {
  vencedor: { l: 'Vencedor', c: 'bg-[#E4E6EB]/10 text-[#E4E6EB]' },
  observacao: { l: 'Observação', c: 'bg-[#343d55] text-[#b4b7bd]' },
  excluir: { l: 'Possível exclusão', c: 'bg-red-500/10 text-[#EA5455]' },
};
const chUrl = (c: Channel) => (c.type === 'YOUTUBE_CHANNEL' ? `https://www.youtube.com/channel/${c.placement}` : c.type === 'YOUTUBE_VIDEO' ? `https://youtu.be/${c.placement}` : c.url || c.placement);

function SegmentedBox({ accounts, winners }: { accounts: { customer_id: string; label: string }[]; winners: Channel[] }) {
  const [cid, setCid] = useState('');
  const [camps, setCamps] = useState<{ campaign_id: string; name: string; status: string }[]>([]);
  const [camp, setCamp] = useState('');
  const [onlyStrong, setOnlyStrong] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    setCamps([]);
    setCamp('');
    if (cid) fetchAuthJson<{ campaigns: any[] }>(`/api/channels/adgroup?customer_id=${cid}`).then((r) => setCamps(r.campaigns)).catch(() => {});
  }, [cid]);
  const ids = winners.filter((c) => c.type === 'YOUTUBE_CHANNEL' && (!onlyStrong || c.strong)).map((c) => c.placement);
  const create = async () => {
    const campName = camps.find((c) => c.campaign_id === camp)?.name;
    if (!window.confirm(`Criar um grupo de anúncios PAUSADO em "${campName}" segmentado em ${ids.length} canal(is) vencedor(es)?\nEle nasce sem anúncios: copie os anúncios no Google Ads, revise e ative.`)) return;
    setBusy(true);
    setMsg(null);
    const res = await fetchAuth('/api/channels/adgroup', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ customer_id: cid, campaign_id: camp, channel_ids: ids }) });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    setMsg(res.ok ? `Criado (pausado): "${b.name}". Abra a campanha no Google Ads, copie os anúncios para esse grupo e ative.` : `Erro: ${b.error}`);
  };
  return (
    <div className="bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] p-5 space-y-3">
      <h3 className="text-lg font-medium text-[#d0d2d6]">Campanha segmentada só nos canais vencedores</h3>
      <p className="text-xs text-[#b4b7bd]">
        Cria um grupo de anúncios <b>pausado</b> dentro de uma campanha sua, segmentado apenas nos canais que já venderam. Nada começa a gastar sozinho:
        você copia os anúncios para o grupo no Google Ads, revisa e ativa.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <select value={cid} onChange={(e) => setCid(e.target.value)} className="h-[38px] bg-[#283046] border border-[#404656] rounded-[5px] px-3 text-sm text-[#d0d2d6] outline-none focus:border-[#005AE3]">
          <option value="">Conta…</option>
          {accounts.map((a) => <option key={a.customer_id} value={a.customer_id}>{a.label}</option>)}
        </select>
        <select value={camp} onChange={(e) => setCamp(e.target.value)} disabled={!cid} className="h-[38px] bg-[#283046] border border-[#404656] rounded-[5px] px-3 text-sm text-[#d0d2d6] outline-none focus:border-[#005AE3] max-w-full sm:max-w-[320px]">
          <option value="">{cid ? (camps.length ? 'Campanha…' : 'Sem campanha de vídeo nessa conta') : 'Escolha a conta primeiro'}</option>
          {camps.map((c) => <option key={c.campaign_id} value={c.campaign_id}>{c.status === 'PAUSED' ? '⏸ ' : ''}{c.name}</option>)}
        </select>
        <label className="text-xs text-[#b4b7bd] flex items-center gap-1.5 cursor-pointer">
          <input type="checkbox" checked={onlyStrong} onChange={(e) => setOnlyStrong(e.target.checked)} /> só os fortes
        </label>
        <button onClick={create} disabled={busy || !camp || ids.length === 0}
          className="h-[38px] px-5 rounded-[5px] bg-[#005AE3] text-white text-sm font-medium hover:shadow-[0_8px_25px_-8px_#005AE3] disabled:opacity-40 cursor-pointer">
          {busy ? 'Criando…' : `Criar grupo pausado (${ids.length} canais)`}
        </button>
      </div>
      {msg && <p className="text-xs text-[#d0d2d6]">{msg}</p>}
    </div>
  );
}

export default function CanaisPage() {
  return <CanaisConteudo />;
}

// `produtoFixo`: embutido no dash do produto — só as contas ligadas a ele, sem TopBar.
export function CanaisConteudo({ produtoFixo }: { produtoFixo?: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [months, setMonths] = useState(3);
  const [account, setAccount] = useState('');
  const [tab, setTab] = useState<'vencedor' | 'excluir' | 'observacao' | 'todos'>('vencedor');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [rules, setRules] = useState({ min_spend: 15, max_cpa: 80 });
  const [msg, setMsg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = () =>
    fetchAuthJson<Data>(`/api/channels?months=${months}${account ? `&account=${account}` : ''}${produtoFixo ? `&product_id=${encodeURIComponent(produtoFixo)}` : ''}`)
      .then((x) => { setD(x); setRules(x.rules); })
      .catch((e) => setMsg(e.message));
  useEffect(() => { setD(null); setSel(new Set()); load(); }, [months, account, produtoFixo]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setAccount(''); }, [produtoFixo]);

  const list = useMemo(() => {
    const all = d?.channels ?? [];
    const f = tab === 'todos' ? all : all.filter((c) => c.class === tab);
    return tab === 'excluir' ? [...f].sort((a, b) => b.cost - a.cost) : f;
  }, [d, tab]);
  const winners = (d?.channels ?? []).filter((c) => c.class === 'vencedor');

  const saveRules = async () => {
    await fetchAuth('/api/channels', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rules) });
    load();
  };
  // Meta de entrega (regra 60/40) fica na config do produto — só editável dentro do dash dele.
  const [metaEdit, setMetaEdit] = useState<string | null>(null);
  const saveMeta = async () => {
    if (!produtoFixo || metaEdit == null) return;
    const v = Math.min(100, Math.max(0, Number(metaEdit)));
    const atual = await fetchAuthJson<{ config: any }>(`/api/products/config?product_id=${encodeURIComponent(produtoFixo)}`).catch(() => null);
    if (!atual) { setMsg('Não consegui ler a config do produto.'); return; }
    const res = await fetchAuth('/api/products/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product: produtoFixo, config: { ...atual.config, canais: { meta_pct: v } } }) });
    setMetaEdit(null);
    setMsg(res.ok ? `Meta de entrega salva: ${v}% em canais.` : 'Não consegui salvar a meta.');
    load();
  };
  const copyWinners = (onlyStrong: boolean) => {
    const urls = winners.filter((c) => (!onlyStrong || c.strong) && c.type === 'YOUTUBE_CHANNEL').map(chUrl);
    navigator.clipboard.writeText(urls.join('\n'));
    setCopied(true);
    setMsg(`${urls.length} canal(is) copiado(s). No Google Ads: grupo de anúncios → Conteúdo → Canais → "Inserir vários" e cole.`);
    setTimeout(() => setCopied(false), 2000);
  };
  const exclude = async (items: Channel[]) => {
    const pairs = items.flatMap((c) => c.exclude_in.map((cid) => ({ customer_id: cid, placement: c.placement, type: c.type, name: c.name, reason: `canais: ${c.why}` })));
    if (!pairs.length) return;
    const total = items.reduce((a, c) => a + c.cost, 0);
    if (!window.confirm(`Excluir ${items.length} canal(is) nas contas onde rodaram (${pairs.length} exclusões)?\nGastaram ${brl(total)} no período.`)) return;
    setBusy(true);
    let ok = 0, fail = 0;
    for (let i = 0; i < pairs.length; i += 30) {
      const res = await fetchAuth('/api/traffic/exclude', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items: pairs.slice(i, i + 30) }) });
      const b = await res.json().catch(() => ({}));
      ok += (b.results || []).filter((r: any) => r.ok).length;
      fail += (b.results || []).filter((r: any) => !r.ok).length;
    }
    setBusy(false);
    setMsg(`${ok} exclusão(ões) feita(s)${fail ? `, ${fail} com erro` : ''}. Para desfazer: Tráfego de Robô → Exclusão automática.`);
    setSel(new Set());
    load();
  };

  const t = d?.totals;
  const selectable = list.filter((c) => c.class === 'excluir' && !c.excluded_everywhere && c.exclude_in.length > 0);

  return (
    <div className="flex flex-col min-h-full">
      {!produtoFixo && <TopBar title="Inteligência de Canais" subtitle="Quais canais do YouTube vendem, quais só gastam, e o que o Google não mostra" showDateFilter={false} />}
      <div className={`flex-1 space-y-4 ${produtoFixo ? '' : 'p-4 md:p-6'}`}>
        {produtoFixo && d && d.produto && d.produto.contas === 0 && (
          <div className="text-sm text-[#FF9F43] bg-[#FF9F43]/10 border border-[#FF9F43]/20 rounded-[5px] px-3 py-2">
            Nenhuma conta do Google Ads ligada a este produto. Ligue uma conta na aba <b>Google</b> (etiqueta) ou ligue campanhas ao produto para ver os canais aqui.
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {[1, 3, 6].map((n) => (
            <button key={n} onClick={() => setMonths(n)}
              className={`px-3 py-1.5 rounded-[5px] text-sm border cursor-pointer ${months === n ? 'bg-[#005AE3] border-[#005AE3] text-white' : 'border-[#3b4253] text-[#b4b7bd]'}`}>
              {n === 1 ? 'Este mês' : `${n} meses`}
            </button>
          ))}
          <select value={account} onChange={(e) => setAccount(e.target.value)} className="h-[38px] bg-[#283046] border border-[#404656] rounded-[5px] px-3 text-sm text-[#d0d2d6] outline-none focus:border-[#005AE3]">
            <option value="">{produtoFixo ? `Todas as contas do produto (${d?.accounts.length ?? '…'})` : 'Todas as contas'}</option>
            {(d?.accounts ?? []).map((a) => <option key={a.customer_id} value={a.customer_id}>{a.label}</option>)}
          </select>
          <span className="sm:ml-auto flex flex-wrap items-center gap-2 text-xs text-[#b4b7bd]">
            Excluir se gastar R$ <input type="number" value={rules.min_spend} onChange={(e) => setRules({ ...rules, min_spend: Number(e.target.value) })} className="w-16 bg-[#283046] border border-[#404656] rounded-[5px] px-1.5 py-1 text-[#d0d2d6] outline-none focus:border-[#005AE3]" /> sem vender ·
            CPA máx. R$ <input type="number" value={rules.max_cpa} onChange={(e) => setRules({ ...rules, max_cpa: Number(e.target.value) })} className="w-16 bg-[#283046] border border-[#404656] rounded-[5px] px-1.5 py-1 text-[#d0d2d6] outline-none focus:border-[#005AE3]" />
            <button onClick={saveRules} className="p-1.5 rounded-[5px] bg-[#005AE3] text-white cursor-pointer" title="Salvar limites"><Save className="w-3.5 h-3.5" /></button>
          </span>
        </div>
        {msg && <div className="text-sm text-[#d0d2d6] bg-[#343d55] rounded-[5px] px-3 py-2">{msg}</div>}
        {!d && <p className="text-sm text-[#676d7d]">Carregando…</p>}

        {d && t && (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="rounded-md p-4 border bg-[#005AE3]/10 border-[#005AE3]/30">
                <p className="text-[11px] text-[#b4b7bd]">Canais vencedores</p>
                <p className="text-2xl font-bold text-[#E4E6EB] mt-1">{t.winners}</p>
                <p className="text-xs text-[#676d7d]">{num(t.winners_conv)} vendas · gasto {brl(t.winners_cost)} · CPA {t.winners_conv ? brl(t.winners_cost / t.winners_conv) : '—'}</p>
              </div>
              <div className="rounded-md p-4 border bg-[#EA5455]/5 border-[#EA5455]/30">
                <p className="text-[11px] text-[#b4b7bd]">Para excluir</p>
                <p className="text-2xl font-bold text-[#EA5455] mt-1">{t.to_exclude}</p>
                <p className="text-xs text-[#676d7d]">queimaram {brl(t.to_exclude_cost)} sem retorno</p>
              </div>
              <div className={`rounded-md p-4 border ${d.entrega.ok == null ? 'bg-[#283046] border-[#3b4253]' : d.entrega.ok ? 'bg-[#28C76F]/5 border-[#28C76F]/20' : 'bg-[#EA5455]/5 border-[#EA5455]/30'}`}>
                <p className="text-[11px] text-[#b4b7bd] flex items-center gap-1">
                  Entrega em canais · meta {produtoFixo ? (
                    metaEdit == null
                      ? <button onClick={() => setMetaEdit(String(d.entrega.meta_pct))} className="underline decoration-dotted cursor-pointer hover:text-[#d0d2d6]" title="Editar meta do produto">{d.entrega.meta_pct}%</button>
                      : <span className="inline-flex items-center gap-1"><input autoFocus type="number" min={0} max={100} value={metaEdit} onChange={(e) => setMetaEdit(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void saveMeta(); if (e.key === 'Escape') setMetaEdit(null); }} className="w-12 bg-[#283046] border border-[#404656] rounded-[5px] px-1 py-0.5 text-[#d0d2d6] outline-none focus:border-[#005AE3]" />%<button onClick={saveMeta} className="text-[#005AE3] hover:underline cursor-pointer">salvar</button></span>
                  ) : `${d.entrega.meta_pct}%`}
                </p>
                <p className={`text-2xl font-bold mt-1 ${d.entrega.ok == null ? 'text-[#b4b7bd]' : d.entrega.ok ? 'text-[#28C76F]' : 'text-[#EA5455]'}`}>{d.entrega.pct == null ? '—' : `${d.entrega.pct.toFixed(0)}%`}</p>
                <p className="text-xs text-[#676d7d]">{brl(d.entrega.canais_cost)} em canais · {brl(d.entrega.outros_cost)} em &quot;outros&quot; ({d.others.share.toFixed(0)}%)</p>
              </div>
              <div className="rounded-md p-4 border bg-[#283046] border-[#3b4253]">
                <p className="text-[11px] text-[#b4b7bd]">Total analisado</p>
                <p className="text-2xl font-bold text-[#d0d2d6] mt-1">{brl(t.cost)}</p>
                <p className="text-xs text-[#676d7d]">{num(t.conversions)} vendas · {num(t.channels_seen)} canais · desde {t.first_month ?? '—'}</p>
              </div>
            </div>
            <p className="text-[11px] text-[#676d7d] -mt-1">
              Vendas = conversões que a própria conta do Google Ads registra (UTMify/tag). &quot;Outros&quot; = inventário que o Google não detalha por canal (Discover, Gmail, Shorts e canais de volume muito baixo):
              a API só entrega o valor somado. Regra 60/40: campanha saudável gasta pelo menos {d.entrega.meta_pct}% em canais; acima de {100 - d.entrega.meta_pct}% em &quot;outros&quot; a entrega do dia sofre.{d.others.truncated ? ' Atenção: alguma conta passou do limite de linhas, então parte do "outros" pode ser canal não listado.' : ''}
            </p>

            <SegmentedBox accounts={d.accounts} winners={winners} />

            <div className="bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)] overflow-hidden">
              <div className="px-5 py-4 border-b border-[#3b4253] flex flex-wrap items-center gap-2">
                <Tv className="w-4 h-4 text-[#00CFE8]" />
                {(['vencedor', 'excluir', 'observacao', 'todos'] as const).map((k) => (
                  <button key={k} onClick={() => { setTab(k); setSel(new Set()); }}
                    className={`px-3 py-1.5 rounded-[5px] text-sm cursor-pointer ${tab === k ? 'bg-[#005AE3] text-white' : 'text-[#b4b7bd] hover:text-[#d0d2d6]'}`}>
                    {k === 'todos' ? 'Todos' : CLS[k].l} ({k === 'todos' ? d.channels.length : d.channels.filter((c) => c.class === k).length})
                  </button>
                ))}
                <div className="sm:ml-auto flex flex-wrap gap-2">
                  {tab === 'vencedor' && (
                    <>
                      <button onClick={() => copyWinners(true)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-[5px] border border-[#d0d2d6]/70 text-sm text-[#d0d2d6] hover:bg-white/5 cursor-pointer">
                        {copied ? <Check className="w-3.5 h-3.5 text-[#28C76F]" /> : <Copy className="w-3.5 h-3.5" />} Copiar só os fortes
                      </button>
                      <button onClick={() => copyWinners(false)} className="flex items-center gap-1 px-2.5 py-1.5 rounded-[5px] bg-[#005AE3] text-white text-sm font-medium cursor-pointer">
                        <Copy className="w-3.5 h-3.5" /> Copiar lista p/ campanha segmentada
                      </button>
                    </>
                  )}
                  {tab === 'excluir' && (
                    <button disabled={busy || sel.size === 0} onClick={() => exclude(selectable.filter((c) => sel.has(c.placement)))}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-[5px] bg-[#EA5455] text-white text-sm font-medium disabled:opacity-40 cursor-pointer">
                      <Ban className="w-3.5 h-3.5" /> {busy ? 'Excluindo…' : `Excluir selecionados (${sel.size})`}
                    </button>
                  )}
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-[#676d7d] border-b border-[#3b4253]">
                      {tab === 'excluir' && (
                        <th className="px-3 py-2 w-8"><input type="checkbox" checked={selectable.length > 0 && selectable.every((c) => sel.has(c.placement))}
                          onChange={(e) => setSel(e.target.checked ? new Set(selectable.map((c) => c.placement)) : new Set())} /></th>
                      )}
                      <th className="text-left font-semibold px-4 py-2">Canal ou posicionamento</th>
                      <th className="text-left font-semibold px-2 py-2">Tipo</th>
                      <th className="text-right font-semibold px-2 py-2">Impr.</th>
                      <th className="text-right font-semibold px-2 py-2">Cliques</th>
                      <th className="text-right font-semibold px-2 py-2">Gasto</th>
                      <th className="text-right font-semibold px-2 py-2">Vendas</th>
                      <th className="text-right font-semibold px-2 py-2">CPA</th>
                      <th className="text-right font-semibold px-2 py-2">Conv.</th>
                      <th className="text-left font-semibold px-2 py-2">Campanhas / contas</th>
                      <th className="text-left font-semibold px-4 py-2">Classificação</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.slice(0, 300).map((c) => (
                      <tr key={c.placement} className={`border-b border-[#3b4253] ${c.excluded_everywhere ? 'opacity-50' : ''}`}>
                        {tab === 'excluir' && (
                          <td className="px-3 py-2 text-center">
                            {!c.excluded_everywhere && c.exclude_in.length > 0 && (
                              <input type="checkbox" checked={sel.has(c.placement)} onChange={(e) => { const s = new Set(sel); if (e.target.checked) s.add(c.placement); else s.delete(c.placement); setSel(s); }} />
                            )}
                          </td>
                        )}
                        <td className="px-4 py-2 text-[#d0d2d6] max-w-[240px]">
                          <span className="flex items-center gap-1"><span className="truncate">{c.name}</span>
                            <a href={chUrl(c)} target="_blank" rel="noreferrer" className="text-[#676d7d] hover:text-[#E4E6EB]"><ExternalLink className="w-3 h-3" /></a></span>
                        </td>
                        <td className="px-2 py-2 text-[#b4b7bd]">{TYPE[c.type] || c.type}</td>
                        <td className="text-right px-2 py-2 text-[#b4b7bd]">{num(c.impressions)}</td>
                        <td className="text-right px-2 py-2 text-[#b4b7bd]">{num(c.clicks)}</td>
                        <td className="text-right px-2 py-2 text-[#d0d2d6]">{brl(c.cost)}</td>
                        <td className="text-right px-2 py-2 text-[#d0d2d6] font-semibold">{c.conversions.toFixed(0)}</td>
                        <td className={`text-right px-2 py-2 ${c.cpa == null ? 'text-[#676d7d]' : c.cpa <= d.rules.max_cpa ? 'text-[#28C76F]' : 'text-[#EA5455]'}`}>{c.cpa == null ? '—' : brl(c.cpa)}</td>
                        <td className="text-right px-2 py-2 text-[#b4b7bd]">{c.conv_rate.toFixed(1)}%</td>
                        <td className="px-2 py-2 text-[#b4b7bd]" title={c.accounts.map((a) => a.label).join(', ')}>
                          {c.campaigns} camp. · {c.n_accounts} conta(s){c.campaigns_conv >= 2 && <span className="text-[#28C76F]"> · vendeu em {c.campaigns_conv}</span>}{c.recurring_bad && <span className="text-[#EA5455]"> · ruim em várias</span>}
                        </td>
                        <td className="px-4 py-2">
                          <span className={`px-2 py-0.5 rounded-md ${CLS[c.class].c}`}>{c.excluded_everywhere ? 'Excluído' : CLS[c.class].l}</span>
                          <p className="text-[10px] text-[#676d7d] mt-0.5">{c.why}</p>
                        </td>
                      </tr>
                    ))}
                    {(tab === 'todos' || tab === 'observacao') && (
                      <tr className="bg-amber-400/[0.04]">
                        <td className="px-4 py-2 text-[#FF9F43]" colSpan={4}>Total: outros <span className="text-[#676d7d]">(não identificado pelo Google)</span></td>
                        <td className="text-right px-2 py-2 text-[#FF9F43]">{brl(d.others.cost)}</td>
                        <td className="text-right px-2 py-2 text-[#FF9F43]">{num(d.others.conversions)}</td>
                        <td colSpan={3} />
                        <td className="px-4 py-2"><span className="px-2 py-0.5 rounded-md bg-amber-400/10 text-[#FF9F43]">Investigar</span></td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
              {list.length === 0 && <p className="text-xs text-[#676d7d] px-5 py-4">Nada nesta lista ainda. O histórico está sendo puxado do Google em segundo plano.</p>}
            </div>
            <p className="text-[11px] text-[#676d7d]">
              Vencedor forte = 2+ vendas ou vendeu em mais de uma campanha. Só entram aqui canais com R$ 1+ de gasto no mês ou com venda. Um canal com 1 venda e gasto de centavos pode ser sorte:
              prefira &quot;Copiar só os fortes&quot; para campanha segmentada. Excluir vale para a conta inteira e pode ser desfeito em Tráfego de Robô.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
