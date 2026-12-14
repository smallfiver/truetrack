'use client';

import { useRouter } from 'next/navigation';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Wallet, Droplets, PlayCircle, ShieldAlert, BarChart3, Bell, Activity } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { brl0 as brl } from '@/lib/ui';
import { SugadoresDeRoi } from '@/components/dashboard/SugadoresDeRoi';
import { ProjecaoEVerba } from '@/components/dashboard/ProjecaoEVerba';

type Money = { sales: number; revenue: number; spend: number; adsSales: number; adsRevenue: number; roas: number | null; profit: number };
type Central = {
  money: { today: Money; yesterday: Money; week: Money };
  leaks: { hostname: string; visitors: number; checkouts: number; sales: number; where: 'checkout' | 'pagina' }[];
  accounts: { active: number; suspended: number; atRisk: { label: string; score: number; reason?: string }[] };
  alerts: { policy_open: number; slow_pages: { url: string; score: number; lcp: number; threat: string | null }[]; videos_down: string[] };
  campaigns: { name: string; account: string; cost: number; sales: number; revenue: number; cpa: number | null; roas: number | null }[];
  system: {
    tracking_last_event_min: number | null; last_sale_min: number | null; google_quota_ok: boolean;
    recovery: { enabled: boolean; chip: boolean | null }; keys: { vturb: boolean; anthropic: boolean; google: boolean };
  };
};
type Vsl = { players: { id: string; name: string; views: number; play_rate: number; pitch_rate: number; pitch_time: number }[]; targets: { play_rate: number; pitch_rate: number } };

const num = (v: number) => Math.round(v || 0).toLocaleString('pt-BR');
const ago = (m: number | null) => (m == null ? '—' : m < 60 ? `há ${m} min` : m < 1440 ? `há ${Math.round(m / 60)}h` : `há ${Math.round(m / 1440)} dia(s)`);

function Card({ title, icon, href, children }: { title: string; icon: React.ReactNode; href?: string; children: React.ReactNode }) {
  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
      <div className="px-4 py-3 border-b border-white/6 flex items-center gap-2">
        {icon}
        <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
        {href && <Link href={href} className="ml-auto text-[11px] text-zinc-500 hover:text-[#E4E6EB]">ver tudo →</Link>}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

function Dot({ ok }: { ok: boolean | null }) {
  return <span className={`inline-block w-2 h-2 rounded-full mr-2 ${ok == null ? 'bg-zinc-500' : ok ? 'bg-[#28C76F]' : 'bg-red-500'}`} />;
}

export function CentralConteudo() {
  const [d, setD] = useState<Central | null>(null);
  const [vsl, setVsl] = useState<Vsl | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    fetchAuthJson<Central>('/api/central').then(setD).catch((e) => setErr(e.message));
    fetchAuthJson<Vsl>('/api/vturb/overview?range=today').then(setVsl).catch(() => {});
  }, []);

  const periods = d ? ([['Hoje', d.money.today], ['Ontem', d.money.yesterday], ['7 dias', d.money.week]] as const) : [];

  return (
      <div className="space-y-4">
        {err && <div className="text-sm text-red-400">{err}</div>}
        {!d && !err && <div className="text-sm text-zinc-500">Carregando…</div>}

        {d && (
          <>
            {/* Dinheiro */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {periods.map(([label, m]) => (
                <div key={label} className="bg-[#283046] border border-white/8 rounded-xl p-4">
                  <p className="text-[11px] uppercase tracking-wider text-zinc-500 flex items-center gap-1.5"><Wallet className="w-3.5 h-3.5" /> {label}</p>
                  <p className="text-2xl font-bold text-zinc-100 mt-1">{brl(m.revenue)}</p>
                  <p className="text-xs text-zinc-400 mt-1">{m.sales} vendas no total</p>
                  <p className="text-xs text-zinc-400">Contas conectadas: gasto {brl(m.spend)} → {m.adsSales} vendas · {brl(m.adsRevenue)}</p>
                  <p className="text-xs mt-1">
                    <span className={m.roas == null ? 'text-zinc-500' : m.roas >= 1 ? 'text-[#28C76F]' : 'text-red-400'}>ROAS {m.roas == null ? '—' : `${m.roas.toFixed(2)}x`}</span>
                    <span className={`ml-3 ${m.profit >= 0 ? 'text-[#28C76F]' : 'text-red-400'}`}>{m.profit >= 0 ? 'lucro' : 'prejuízo'} {brl(Math.abs(m.profit))}</span>
                  </p>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500 -mt-2">Valor grande = todas as vendas do rastreamento (dólar convertido para real). ROAS e lucro = só gasto e vendas das campanhas das contas conectadas ao painel.</p>

            <ProjecaoEVerba />
            <SugadoresDeRoi />


            <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
              {/* Vazamentos */}
              <Card title="Onde está vazando (7 dias)" icon={<Droplets className="w-4 h-4 text-red-400" />} href="/dashboard/funil">
                {d.leaks.length === 0 ? <p className="text-xs text-zinc-500">Nenhum vazamento forte.</p> : (
                  <ul className="space-y-2">
                    {d.leaks.map((l) => (
                      <li key={l.hostname} className="text-xs text-zinc-300">
                        <span className="text-red-400">●</span> <b>{l.hostname}</b>
                        <br />
                        <span className="text-zinc-400">
                          {l.where === 'checkout'
                            ? `${num(l.checkouts)} clicaram em comprar → ${l.sales} compras. Problema no CHECKOUT.`
                            : `${num(l.visitors)} visitas, só ${num(l.checkouts)} clicaram. Problema na PÁGINA/VSL.`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {/* VSLs */}
              <Card title="VSLs hoje" icon={<PlayCircle className="w-4 h-4 text-sky-400" />} href="/dashboard/vsl">
                {!vsl ? <p className="text-xs text-zinc-500">Carregando VTurb…</p> : vsl.players.length === 0 ? <p className="text-xs text-zinc-500">Sem visualização hoje ainda.</p> : (
                  <ul className="space-y-1.5">
                    {vsl.players.slice(0, 5).map((p) => (
                      <li key={p.id} className="text-xs text-zinc-300 flex flex-wrap gap-x-2">
                        <span className="text-zinc-100 truncate max-w-[220px]">{p.name}</span>
                        <span className="text-zinc-500">{num(p.views)} viram</span>
                        <span className={p.play_rate >= vsl.targets.play_rate ? 'text-[#28C76F]' : 'text-red-400'}>play {p.play_rate.toFixed(0)}%</span>
                        {p.pitch_time > 0 && <span className={p.pitch_rate >= vsl.targets.pitch_rate ? 'text-[#28C76F]' : 'text-red-400'}>pitch {p.pitch_rate.toFixed(0)}%</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {/* Campanhas */}
              <Card title="Campanhas que mais gastam (7 dias)" icon={<BarChart3 className="w-4 h-4 text-amber-400" />} href="/dashboard/google-ads">
                {d.campaigns.length === 0 ? <p className="text-xs text-zinc-500">Sem gasto nas contas conectadas.</p> : (
                  <ul className="space-y-1.5">
                    {d.campaigns.map((c) => (
                      <li key={c.name} className="text-xs flex flex-wrap gap-x-2">
                        <span className={c.roas != null && c.roas >= 1 ? 'text-[#28C76F]' : c.sales ? 'text-amber-300' : 'text-red-400'}>●</span>
                        <span className="text-zinc-100 truncate max-w-[240px]">{c.name}</span>
                        <span className="text-zinc-500">{c.account}</span>
                        <span className="text-zinc-300">gasto {brl(c.cost)} · {c.sales} venda(s){c.cpa ? ` · CPA ${brl(c.cpa)}` : ''}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>

              {/* Contas */}
              <Card title="Contas do Google Ads" icon={<ShieldAlert className="w-4 h-4 text-violet-400" />} href="/dashboard/risco">
                <p className="text-xs text-zinc-300 mb-2">
                  <span className="text-[#E4E6EB] font-semibold">{d.accounts.active}</span> ativas ·{' '}
                  <span className="text-red-400 font-semibold">{d.accounts.suspended}</span> suspensas ·{' '}
                  <span className="text-amber-300 font-semibold">{d.accounts.atRisk.length}</span> em risco alto
                </p>
                <ul className="space-y-1">
                  {d.accounts.atRisk.map((a) => (
                    <li key={a.label} className="text-xs text-zinc-400 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
                      <span className="text-zinc-200">{a.label}</span> ({a.score}) · {a.reason}
                    </li>
                  ))}
                </ul>
              </Card>

              {/* Alertas */}
              <Card title="Alertas abertos" icon={<Bell className="w-4 h-4 text-amber-400" />}>
                <ul className="space-y-1 text-xs text-zinc-300">
                  <li className={d.alerts.policy_open > 0 ? 'text-red-400' : 'text-zinc-400'}>{d.alerts.policy_open} anúncio(s) reprovado(s)/limitado(s) por política grave</li>
                  <li className={d.alerts.videos_down.length ? 'text-red-400' : 'text-zinc-400'}>{d.alerts.videos_down.length} vídeo(s) de anúncio fora do ar</li>
                  <li className={d.alerts.slow_pages.length ? 'text-amber-300' : 'text-zinc-400'}>{d.alerts.slow_pages.length} página(s) lenta(s) ou com problema</li>
                  {d.alerts.slow_pages.slice(0, 3).map((p) => (
                    <li key={p.url} className={`pl-5 ${p.threat ? 'text-red-400' : 'text-zinc-500'}`}>
                      {p.threat ? `${p.url} marcada como perigosa` : `${p.url}: nota ${p.score} · ${p.lcp}s`}
                    </li>
                  ))}
                </ul>
              </Card>

              {/* Sistema */}
              <Card title="Saúde do sistema" icon={<Activity className="w-4 h-4 text-[#E4E6EB]" />}>
                <ul className="space-y-1.5 text-xs text-zinc-300">
                  <li><Dot ok={d.system.tracking_last_event_min != null && d.system.tracking_last_event_min < 60} />Rastreamento: último evento {ago(d.system.tracking_last_event_min)}</li>
                  <li><Dot ok={d.system.last_sale_min != null && d.system.last_sale_min < 360} />Última venda {ago(d.system.last_sale_min)}</li>
                  <li><Dot ok={d.system.google_quota_ok} />Cota do Google Ads {d.system.google_quota_ok ? 'ok' : 'esgotada (volta às 4h)'}</li>
                  <li><Dot ok={d.system.recovery.enabled ? !!d.system.recovery.chip : null} />Recuperação WhatsApp: {d.system.recovery.enabled ? (d.system.recovery.chip ? 'ligada' : 'ligada, mas chip desconectado') : 'desligada'}</li>
                  <li><Dot ok={d.system.keys.vturb} />VTurb {d.system.keys.vturb ? 'conectada' : 'sem token'}</li>
                  <li><Dot ok={d.system.keys.google} />Chave Google (PageSpeed/Safe Browsing) {d.system.keys.google ? 'ok' : 'faltando'}</li>
                  <li><Dot ok={d.system.keys.anthropic ? true : null} />IA (Anthropic) {d.system.keys.anthropic ? 'conectada' : 'sem chave'}</li>
                </ul>
              </Card>
            </div>
          </>
        )}
      </div>
  );
}

// A Central da Operação É o DASH GERAL (o mesmo lugar, com o menu do geral): quem abrir o endereço antigo cai lá.
export default function CentralPage() {
  const router = useRouter();
  useEffect(() => { router.replace('/dashboard/geral'); }, [router]);
  return null;
}
