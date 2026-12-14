'use client';

import { useEffect, useState } from 'react';
import { Bot, Ban, ExternalLink } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl } from '@/lib/ui';

type Placement = {
  customer_id: string; account: string; placement: string; type: string; name: string; url: string | null;
  cost: number; clicks: number; impressions: number; conversions: number; ctr: number;
  suspect: boolean; reasons: string[]; excluded: boolean; excludable: boolean;
};
type Data = {
  days: number;
  totals: { visits: number; bots: number; bot_rate: number };
  campaigns: { hostname: string; campaign: string; visits: number; bots: number; bot_rate: number }[];
  orgs: { org: string; visits: number }[];
  placements: Placement[];
  suspects_cost: number;
  updated_at: string | null;
  auto_enabled: boolean;
  exclusions: { id: number; account: string; name: string; type: string; reason: string; created_at: string; can_undo: boolean }[];
};

const TYPE: Record<string, string> = { YOUTUBE_CHANNEL: 'Canal YouTube', YOUTUBE_VIDEO: 'Vídeo YouTube', MOBILE_APPLICATION: 'App', WEBSITE: 'Site' };
const key = (p: Placement) => `${p.customer_id}|${p.placement}`;

function link(p: Placement) {
  if (p.type === 'YOUTUBE_CHANNEL') return `https://www.youtube.com/channel/${p.placement}`;
  if (p.type === 'YOUTUBE_VIDEO') return `https://youtu.be/${p.placement}`;
  return p.url || null;
}

export default function RobosPage() {
  return <RobosConteudo />;
}

// `produtoFixo`: embutido no dash do produto — robôs dos domínios dele e canais das contas dele, sem TopBar.
export function RobosConteudo({ produtoFixo }: { produtoFixo?: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [days, setDays] = useState(3);
  const [onlySuspect, setOnlySuspect] = useState(true);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => fetchAuthJson<Data>(`/api/traffic?days=${days}${produtoFixo ? `&product_id=${encodeURIComponent(produtoFixo)}` : ''}`).then(setD).catch((e) => setMsg(e.message));
  useEffect(() => { setD(null); load(); }, [days, produtoFixo]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = (d?.placements ?? []).filter((p) => !onlySuspect || p.suspect || p.excluded);
  const selectable = list.filter((p) => p.suspect && !p.excluded);

  const exclude = async (items: Placement[]) => {
    if (!items.length) return;
    const total = items.reduce((a, p) => a + p.cost, 0);
    if (!window.confirm(`Excluir ${items.length} canal(is)/app(s) no Google Ads (nível de conta)?\nGastaram ${brl(total)} em ${d?.days ?? 7} dias sem converter.`)) return;
    setBusy(true);
    setMsg(null);
    const res = await fetchAuth('/api/traffic/exclude', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: items.map((p) => ({ customer_id: p.customer_id, placement: p.placement, type: p.type, name: p.name, reason: p.reasons.join('; ') })) }),
    });
    const b = await res.json().catch(() => ({}));
    setBusy(false);
    const ok = (b.results || []).filter((r: any) => r.ok).length;
    const fail = (b.results || []).filter((r: any) => !r.ok);
    setMsg(`${ok} excluído(s).${fail.length ? ` ${fail.length} com erro: ${fail[0].error}` : ''}`);
    setSel(new Set());
    load();
  };

  const toggleAuto = async (on: boolean) => {
    await fetchAuth('/api/traffic', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ auto: on }) });
    load();
  };
  const undo = async (id: number, name: string) => {
    if (!window.confirm(`Desfazer a exclusão de "${name}"? O canal volta a poder receber anúncios.`)) return;
    const res = await fetchAuth(`/api/traffic/exclude?id=${id}`, { method: 'DELETE' });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Exclusão desfeita.' : b.error ?? 'Erro');
    load();
  };

  return (
    <div className="flex flex-col min-h-full">
      {!produtoFixo && <TopBar title="Tráfego de Robô" subtitle="Visitas de robô e canais/apps que gastam sem converter, com exclusão em 1 clique" showDateFilter={false} />}
      <div className={`flex-1 space-y-4 ${produtoFixo ? '' : 'p-4 md:p-6'}`}>
        <div className="flex flex-wrap gap-2">
          {[1, 3, 7].map((n) => (
            <button key={n} onClick={() => setDays(n)}
              className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${days === n ? 'bg-[#E4E6EB]/15 border-[#E4E6EB]/40 text-[#E4E6EB]' : 'border-white/10 text-zinc-400'}`}>
              {n === 1 ? 'Último dia' : `${n} dias`}
            </button>
          ))}
        </div>
        {msg && <div className="text-sm text-zinc-200 bg-white/5 rounded-lg px-3 py-2">{msg}</div>}
        {!d && <p className="text-sm text-zinc-500">Carregando…</p>}

        {d && (
          <>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <div className="rounded-xl p-4 border bg-[#283046] border-white/8">
                <p className="text-[11px] text-zinc-400">Visitas de robô (nas páginas)</p>
                <p className={`text-2xl font-bold mt-1 ${d.totals.bot_rate >= 15 ? 'text-red-400' : 'text-zinc-100'}`}>{d.totals.bot_rate.toFixed(1)}%</p>
                <p className="text-xs text-zinc-500">{d.totals.bots} de {d.totals.visits} visitas</p>
              </div>
              <div className="rounded-xl p-4 border bg-[#283046] border-white/8">
                <p className="text-[11px] text-zinc-400">Gasto em canais/apps suspeitos (7 dias)</p>
                <p className="text-2xl font-bold mt-1 text-amber-300">{brl(d.suspects_cost)}</p>
                <p className="text-xs text-zinc-500">{d.placements.filter((p) => p.suspect && !p.excluded).length} para revisar</p>
              </div>
              <div className="rounded-xl p-4 border bg-[#283046] border-white/8">
                <p className="text-[11px] text-zinc-400">Redes de onde vêm os robôs</p>
                <ul className="text-xs text-zinc-300 mt-1 space-y-0.5">
                  {d.orgs.length === 0 ? <li className="text-zinc-500">Nenhuma ainda</li> : d.orgs.slice(0, 4).map((o) => <li key={o.org}>{o.org} · {o.visits}</li>)}
                </ul>
              </div>
            </div>
            <p className="text-[11px] text-zinc-500 -mt-1">
              A nota de robô começou a ser registrada hoje (visitas de datacenter, navegador automatizado ou robô declarado). Nos próximos dias o histórico enche.
            </p>

            {d.campaigns.some((c) => c.bot_rate >= 10) && (
              <div className="bg-[#283046] border border-white/8 rounded-xl overflow-x-auto">
                <div className="px-5 py-3 border-b border-white/6 text-sm font-semibold text-zinc-100 flex items-center gap-2"><Bot className="w-4 h-4 text-red-400" /> Campanhas/páginas com mais robô</div>
                <table className="w-full text-xs">
                  <tbody>
                    {d.campaigns.filter((c) => c.bot_rate >= 10).slice(0, 10).map((c) => (
                      <tr key={c.hostname + c.campaign} className="border-b border-white/[0.03]">
                        <td className="px-5 py-2 text-zinc-200">{c.campaign}<p className="text-zinc-500">{c.hostname}</p></td>
                        <td className="text-right px-5 py-2"><span className="text-red-400 font-semibold">{c.bot_rate.toFixed(0)}% robô</span> <span className="text-zinc-500">({c.bots}/{c.visits})</span></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
              <div className="px-5 py-3 border-b border-white/6 flex flex-wrap items-center gap-3">
                <Ban className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-zinc-100">Onde o anúncio rodou (7 dias)</h3>
                <label className="text-xs text-zinc-400 flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={onlySuspect} onChange={(e) => setOnlySuspect(e.target.checked)} /> só suspeitos
                </label>
                <div className="ml-auto flex gap-2">
                  <button disabled={busy || sel.size === 0} onClick={() => exclude(selectable.filter((p) => sel.has(key(p))))}
                    className="px-3 py-1.5 rounded-lg bg-red-500/80 text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">
                    {busy ? 'Excluindo…' : `Excluir selecionados (${sel.size})`}
                  </button>
                </div>
              </div>
              {list.length === 0 ? (
                <p className="text-xs text-zinc-500 px-5 py-4">Nenhum canal suspeito agora. {d.updated_at ? '' : '(a primeira coleta sai na próxima rodada do monitor)'}</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-zinc-500 border-b border-white/5">
                        <th className="px-3 py-2 w-8">
                          <input type="checkbox" checked={selectable.length > 0 && selectable.every((p) => sel.has(key(p)))}
                            onChange={(e) => setSel(e.target.checked ? new Set(selectable.map(key)) : new Set())} />
                        </th>
                        <th className="text-left font-medium px-2 py-2">Canal / app / site</th>
                        <th className="text-left font-medium px-3 py-2">Conta</th>
                        <th className="text-right font-medium px-3 py-2">Gasto</th>
                        <th className="text-right font-medium px-3 py-2">Cliques</th>
                        <th className="text-right font-medium px-3 py-2">CTR</th>
                        <th className="text-right font-medium px-3 py-2">Conv.</th>
                        <th className="text-left font-medium px-3 py-2">Por que</th>
                        <th className="px-5 py-2" />
                      </tr>
                    </thead>
                    <tbody>
                      {list.slice(0, 200).map((p) => (
                        <tr key={key(p)} className={`border-b border-white/[0.03] ${p.excluded ? 'opacity-50' : ''}`}>
                          <td className="px-3 py-2 text-center">
                            {p.suspect && !p.excluded && (
                              <input type="checkbox" checked={sel.has(key(p))}
                                onChange={(e) => { const s = new Set(sel); if (e.target.checked) s.add(key(p)); else s.delete(key(p)); setSel(s); }} />
                            )}
                          </td>
                          <td className="px-2 py-2 text-zinc-200 max-w-[260px]">
                            <span className="flex items-center gap-1 truncate">
                              {p.name}
                              {link(p) && <a href={link(p)!} target="_blank" rel="noreferrer" className="text-zinc-500 hover:text-[#E4E6EB]"><ExternalLink className="w-3 h-3" /></a>}
                            </span>
                            <span className="text-zinc-500">{TYPE[p.type] || p.type}</span>
                          </td>
                          <td className="px-3 py-2 text-zinc-400">{p.account}</td>
                          <td className="text-right px-3 py-2 text-zinc-200">{brl(p.cost)}</td>
                          <td className="text-right px-3 py-2 text-zinc-300">{p.clicks}</td>
                          <td className="text-right px-3 py-2 text-zinc-300">{p.ctr.toFixed(1)}%</td>
                          <td className="text-right px-3 py-2 text-zinc-300">{p.conversions.toFixed(0)}</td>
                          <td className="px-3 py-2 text-amber-300">{p.reasons.join(' · ')}</td>
                          <td className="px-5 py-2 text-right">
                            {p.excluded ? <span className="text-zinc-500">excluído</span> : p.suspect ? (
                              <button disabled={busy} onClick={() => exclude([p])} className="px-2 py-1 rounded-md border border-red-500/30 text-red-300 hover:bg-red-500/10 cursor-pointer">Excluir</button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
            <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-sm font-semibold text-zinc-100">Exclusão automática</h3>
                <label className="ml-auto flex items-center gap-2 text-sm text-zinc-100 cursor-pointer">
                  <input type="checkbox" checked={d.auto_enabled} onChange={(e) => toggleAuto(e.target.checked)} /> Ligada
                </label>
              </div>
              <p className="text-xs text-zinc-400">
                De 6 em 6 horas o sistema exclui sozinho (na conta inteira) canal/app/site que, em 7 dias: gastou R$ 10+ com 8+ cliques e 0 conversão · tem CTR 3x acima da
                média da conta (clique acidental/robô) com R$ 5+ e 0 conversão · é app de celular com R$ 5+ e 0 conversão. Máx. 10 por conta a cada rodada, aviso no grupo,
                e dá para desfazer abaixo.
              </p>
              {d.exclusions.length > 0 && (
                <div className="max-h-72 overflow-y-auto divide-y divide-white/[0.04] border border-white/6 rounded-lg">
                  {d.exclusions.map((e) => (
                    <div key={e.id} className="px-3 py-2 text-xs flex flex-wrap items-center gap-x-3">
                      <span className="text-zinc-500">{new Date(e.created_at.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                      <span className="text-zinc-200">{e.name}</span>
                      <span className="text-zinc-500">{e.account}</span>
                      <span className="text-zinc-400">{e.reason}</span>
                      {e.can_undo && <button onClick={() => undo(e.id, e.name)} className="ml-auto px-2 py-0.5 rounded border border-white/10 text-zinc-300 hover:text-white cursor-pointer">Desfazer</button>}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <p className="text-[11px] text-zinc-500">
              &quot;Excluir&quot; bloqueia o canal/app/site na CONTA inteira do Google Ads (todas as campanhas dela). Conversões = as que a própria conta registra (UTMify/tag).
              youtube.com e google.com nunca são excluídos inteiros.
            </p>
          </>
        )}
      </div>
    </div>
  );
}
