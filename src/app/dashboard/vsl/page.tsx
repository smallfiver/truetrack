'use client';

import { usePeriodo } from '@/contexts/PeriodoContext';
import { SeletorPeriodo } from '@/components/dashboard/BarraFiltros';

import { useEffect, useState } from 'react';
import { PlayCircle, KeyRound, ChevronRight, ChevronDown, Target, TrendingDown } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, Tooltip, ReferenceLine, CartesianGrid } from 'recharts';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl } from '@/lib/ui';

type Funnel = {
  views: number; plays: number; pitch: number; clicks: number; finished: number; conversions: number;
  revenue_brl: number; play_rate: number; pitch_rate: number; engagement_rate: number; click_rate: number; conversion_rate: number;
};
type PlayerRow = Funnel & { id: string; name: string; duration: number; pitch_time: number };
type Overview = {
  notConfigured?: boolean;
  players: PlayerRow[];
  total_players: number;
  targets: { play_rate: number; pitch_rate: number };
  errors: string[];
};
type UtmRow = Funnel & { value: string; label: string; account?: string | null; spend?: number | null; cost_per_play?: number | null; sales: number; revenue: number; cpa?: number | null };
type Detail = {
  player: { id: string; name: string; duration: number; pitch_time: number };
  stats: Funnel;
  byDay: (Funnel & { date: string })[];
  curve: { average_watched_time: number; points: { second: number; pct: number }[] };
  campaigns: UtmRow[];
  contents: UtmRow[];
  targets: { play_rate: number; pitch_rate: number };
};

const num = (v: number) => Math.round(v || 0).toLocaleString('pt-BR');
const pct = (v: number) => `${(v || 0).toFixed(1)}%`;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

function Rate({ value, target }: { value: number; target: number }) {
  const ok = value >= target;
  const near = !ok && value >= target * 0.8;
  const cls = ok ? 'text-[#28C76F] bg-[#28C76F]/10' : near ? 'text-amber-300 bg-amber-400/10' : 'text-red-400 bg-red-500/10';
  return <span className={`px-2 py-0.5 rounded-md text-xs font-semibold ${cls}`}>{pct(value)}</span>;
}

function ConnectCard({ onSaved, hint }: { onSaved: () => void; hint?: string | null }) {
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const save = async () => {
    setSaving(true);
    setMsg(null);
    const res = await fetchAuth('/api/vturb/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token }),
    });
    const body = await res.json().catch(() => ({}));
    setSaving(false);
    if (!res.ok) return setMsg(body.error ?? 'Erro ao salvar');
    setToken('');
    onSaved();
  };
  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl p-5 max-w-xl">
      <div className="flex items-center gap-2 mb-2">
        <KeyRound className="w-4 h-4 text-[#E4E6EB]" />
        <h3 className="text-sm font-semibold text-zinc-100">{hint ? 'Trocar token da VTurb' : 'Conectar a VTurb'}</h3>
      </div>
      <ol className="text-xs text-zinc-400 space-y-1 mb-4 list-decimal pl-4">
        <li>Abra <span className="text-zinc-200">app.vturb.com → Configurações → API do Analytics</span></li>
        <li>Gere (ou copie) o token da API</li>
        <li>Cole aqui embaixo e clique em Salvar — ele fica guardado no servidor e não aparece mais na tela</li>
      </ol>
      <div className="flex gap-2">
        <input
          type="password"
          autoComplete="off"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder={hint ? `atual: ${hint}` : 'Token da API da VTurb'}
          className="flex-1 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none focus:border-[#E4E6EB]/50"
        />
        <button
          onClick={save}
          disabled={saving || token.trim().length < 10}
          className="px-4 py-2 rounded-lg bg-[#005AE3] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer"
        >
          {saving ? 'Testando…' : 'Salvar'}
        </button>
      </div>
      {msg && <p className="text-xs text-red-400 mt-2">{msg}</p>}
    </div>
  );
}

function UtmTable({ rows, targets, withSpend }: { rows: UtmRow[]; targets: Detail['targets']; withSpend: boolean }) {
  if (!rows.length)
    return <p className="text-xs text-zinc-500 px-5 py-4">Sem dados com esse parâmetro no período (a URL da página precisa carregar as UTMs até o player).</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-zinc-500 border-b border-white/5">
            <th className="text-left font-medium px-5 py-2">{withSpend ? 'Campanha' : 'Anúncio (utm_content)'}</th>
            {withSpend && <th className="text-right font-medium px-3 py-2">Investido</th>}
            <th className="text-right font-medium px-3 py-2">Viram</th>
            <th className="text-right font-medium px-3 py-2">Play rate</th>
            <th className="text-right font-medium px-3 py-2">Pitch</th>
            <th className="text-right font-medium px-3 py-2">Cliques</th>
            {withSpend && <th className="text-right font-medium px-3 py-2">Custo/play</th>}
            <th className="text-right font-medium px-3 py-2">Vendas</th>
            {withSpend && <th className="text-right font-medium px-5 py-2">Custo/venda</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.value} className="border-b border-white/[0.03]">
              <td className="px-5 py-2 text-zinc-200 max-w-[260px] truncate" title={r.value}>
                {r.label}
                {r.account && <span className="text-zinc-500"> · {r.account}</span>}
              </td>
              {withSpend && <td className="text-right px-3 py-2 text-zinc-300">{r.spend != null ? brl(r.spend) : '—'}</td>}
              <td className="text-right px-3 py-2 text-zinc-400">{num(r.views)}</td>
              <td className="text-right px-3 py-2"><Rate value={r.play_rate} target={targets.play_rate} /></td>
              <td className="text-right px-3 py-2"><Rate value={r.pitch_rate} target={targets.pitch_rate} /></td>
              <td className="text-right px-3 py-2 text-zinc-300">{num(r.clicks)}</td>
              {withSpend && <td className="text-right px-3 py-2 text-zinc-300">{r.cost_per_play != null ? brl(r.cost_per_play) : '—'}</td>}
              <td className="text-right px-3 py-2 text-zinc-200">{r.sales || 0}</td>
              {withSpend && (
                <td className={`text-right px-5 py-2 ${r.cpa ? 'text-[#28C76F]' : 'text-zinc-600'}`}>{r.cpa ? brl(r.cpa) : '—'}</td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PlayerDetail({ id, range }: { id: string; range: string }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setD(null);
    setErr(null);
    fetchAuthJson<Detail>(`/api/vturb/player/${encodeURIComponent(id)}?range=${range}`).then(setD).catch((e) => setErr(e.message));
  }, [id, range]);

  if (err) return <p className="text-xs text-red-400 px-5 py-4">{err}</p>;
  if (!d) return <p className="text-xs text-zinc-500 px-5 py-4">Carregando o funil…</p>;

  const s = d.stats;
  const steps = [
    { l: 'Viram o player', v: s.views },
    { l: 'Deram play', v: s.plays, rate: s.play_rate, target: d.targets.play_rate },
    { l: 'Chegaram no pitch', v: s.pitch, rate: s.pitch_rate, target: d.targets.pitch_rate },
    { l: 'Clicaram no botão', v: s.clicks, rate: s.click_rate },
    { l: 'Compraram (VTurb)', v: s.conversions, rate: s.conversion_rate },
  ];
  const max = Math.max(s.views, 1);
  const pitchSec = d.player.pitch_time;

  // Maior queda da curva (onde o público mais abandona).
  let worst: { second: number; drop: number } | null = null;
  for (let i = 1; i < d.curve.points.length; i++) {
    const drop = d.curve.points[i - 1].pct - d.curve.points[i].pct;
    if (!worst || drop > worst.drop) worst = { second: d.curve.points[i].second, drop };
  }

  return (
    <div className="px-5 py-4 space-y-5 bg-[#161D31]/40">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div>
          <h4 className="text-xs uppercase tracking-wider text-zinc-500 mb-3">Funil da VSL</h4>
          <div className="space-y-2">
            {steps.map((st) => (
              <div key={st.l}>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-zinc-300">{st.l}</span>
                  <span className="text-zinc-400">
                    {num(st.v)}{' '}
                    {st.rate != null && (st.target ? <Rate value={st.rate} target={st.target} /> : <span className="text-zinc-300">{pct(st.rate)}</span>)}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-white/5 overflow-hidden">
                  <div className="h-full bg-[#005AE3]/60" style={{ width: `${(st.v / max) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
          <p className="text-[11px] text-zinc-500 mt-3">
            Tempo médio assistido: {mmss(d.curve.average_watched_time)} de {mmss(d.player.duration)}
            {pitchSec ? ` · pitch em ${mmss(pitchSec)}` : ' · pitch não configurado na VTurb (configure pra medir a retenção do pitch)'}
          </p>
        </div>
        <div>
          <h4 className="text-xs uppercase tracking-wider text-zinc-500 mb-3">Curva de retenção</h4>
          {d.curve.points.length ? (
            <div className="h-52">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={d.curve.points} margin={{ top: 5, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid stroke="rgba(255,255,255,0.05)" vertical={false} />
                  <XAxis dataKey="second" tickFormatter={mmss} tick={{ fill: '#64748b', fontSize: 10 }} />
                  <YAxis domain={[0, 100]} tick={{ fill: '#64748b', fontSize: 10 }} unit="%" />
                  <Tooltip
                    contentStyle={{ background: '#161D31', border: '1px solid rgba(255,255,255,0.1)', fontSize: 12 }}
                    labelFormatter={(v) => `Minuto ${mmss(Number(v))}`}
                    formatter={(v) => [`${Number(v).toFixed(1)}%`, 'ainda assistindo']}
                  />
                  <ReferenceLine y={d.targets.pitch_rate} stroke="#f59e0b" strokeDasharray="4 4" />
                  {pitchSec > 0 && <ReferenceLine x={pitchSec} stroke="#E4E6EB" strokeDasharray="4 4" label={{ value: 'pitch', fill: '#E4E6EB', fontSize: 10 }} />}
                  <Area type="monotone" dataKey="pct" stroke="#38bdf8" fill="#38bdf8" fillOpacity={0.15} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <p className="text-xs text-zinc-500">Sem dados de retenção no período.</p>
          )}
          {worst && worst.drop > 3 && (
            <p className="text-[11px] text-amber-300 mt-2 flex items-center gap-1">
              <TrendingDown className="w-3.5 h-3.5" /> Maior abandono perto de {mmss(worst.second)} (−{worst.drop.toFixed(1)} pontos) — revise esse trecho do vídeo.
            </p>
          )}
        </div>
      </div>

      <div>
        <h4 className="text-xs uppercase tracking-wider text-zinc-500 mb-2">Por campanha do Google Ads</h4>
        <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
          <UtmTable rows={d.campaigns} targets={d.targets} withSpend />
        </div>
      </div>
      <div>
        <h4 className="text-xs uppercase tracking-wider text-zinc-500 mb-2">Por anúncio</h4>
        <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
          <UtmTable rows={d.contents} targets={d.targets} withSpend={false} />
        </div>
      </div>

      {d.byDay.length > 1 && (
        <div>
          <h4 className="text-xs uppercase tracking-wider text-zinc-500 mb-2">Dia a dia</h4>
          <div className="bg-[#283046] border border-white/8 rounded-xl overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-zinc-500 border-b border-white/5">
                  <th className="text-left font-medium px-5 py-2">Dia</th>
                  <th className="text-right font-medium px-3 py-2">Viram</th>
                  <th className="text-right font-medium px-3 py-2">Play rate</th>
                  <th className="text-right font-medium px-3 py-2">Pitch</th>
                  <th className="text-right font-medium px-3 py-2">Cliques</th>
                  <th className="text-right font-medium px-5 py-2">Vendas</th>
                </tr>
              </thead>
              <tbody>
                {d.byDay.map((r) => (
                  <tr key={r.date} className="border-b border-white/[0.03]">
                    <td className="px-5 py-2 text-zinc-300">{r.date.split('-').reverse().slice(0, 2).join('/')}</td>
                    <td className="text-right px-3 py-2 text-zinc-400">{num(r.views)}</td>
                    <td className="text-right px-3 py-2"><Rate value={r.play_rate} target={d.targets.play_rate} /></td>
                    <td className="text-right px-3 py-2"><Rate value={r.pitch_rate} target={d.targets.pitch_rate} /></td>
                    <td className="text-right px-3 py-2 text-zinc-300">{num(r.clicks)}</td>
                    <td className="text-right px-5 py-2 text-zinc-200">{r.conversions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export default function VslPage() {
  const { periodo: range } = usePeriodo(); // período global do painel
  const [token, setToken] = useState<{ configured: boolean; hint: string | null } | null>(null);
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [editToken, setEditToken] = useState(false);

  const loadToken = () => fetchAuthJson<{ configured: boolean; hint: string | null }>('/api/vturb/token').then(setToken).catch(() => setToken({ configured: false, hint: null }));
  useEffect(() => { loadToken(); }, []);

  useEffect(() => {
    if (!token?.configured) return;
    setData(null);
    setError(null);
    fetchAuthJson<Overview>(`/api/vturb/overview?range=${range}`).then(setData).catch((e) => setError(e.message));
  }, [range, token?.configured]);

  const t = data?.targets ?? { play_rate: 90, pitch_rate: 30 };
  const tot = (data?.players ?? []).reduce(
    (a, p) => ({ views: a.views + p.views, plays: a.plays + p.plays, pitch: a.pitch + p.pitch, clicks: a.clicks + p.clicks, conv: a.conv + p.conversions }),
    { views: 0, plays: 0, pitch: 0, clicks: 0, conv: 0 }
  );

  return (
    <div className="flex flex-col min-h-full">
      <TopBar title="Funil da VSL" subtitle="VTurb: play rate, retenção até o pitch e cliques — cruzados com as campanhas e as vendas" />
      <div className="flex-1 p-4 md:p-6 space-y-5">
        {token && (!token.configured || editToken) && (
          <ConnectCard hint={token.hint} onSaved={() => { setEditToken(false); loadToken(); }} />
        )}

        {token?.configured && (
          <>
            <div className="flex flex-wrap items-center gap-2">
          <SeletorPeriodo />
              <button onClick={() => setEditToken((v) => !v)} className="ml-auto text-[11px] text-zinc-500 hover:text-zinc-300 cursor-pointer">
                VTurb conectada ({token.hint}) · trocar token
              </button>
            </div>

            <div className="flex flex-wrap gap-3 text-xs text-zinc-400">
              <span className="flex items-center gap-1"><Target className="w-3.5 h-3.5 text-[#E4E6EB]" /> Metas: play rate ≥ {t.play_rate}% · retenção até o pitch ≥ {t.pitch_rate}%</span>
            </div>

            {error && <div className="text-sm text-red-400">{error}</div>}
            {!data && !error && <div className="text-sm text-zinc-500">Consultando a VTurb…</div>}

            {data && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
                  {[
                    { l: 'Viram o player', v: num(tot.views) },
                    { l: 'Play rate', v: pct(tot.views ? (tot.plays / tot.views) * 100 : 0) },
                    { l: 'Retenção até o pitch', v: pct(tot.plays ? (tot.pitch / tot.plays) * 100 : 0) },
                    { l: 'Cliques no botão', v: num(tot.clicks) },
                    { l: 'Vendas (VTurb)', v: num(tot.conv) },
                  ].map((k) => (
                    <div key={k.l} className="rounded-xl p-3.5 border bg-[#283046] border-white/8">
                      <p className="text-[11px] text-zinc-400">{k.l}</p>
                      <p className="text-lg font-bold text-zinc-100 mt-1">{k.v}</p>
                    </div>
                  ))}
                </div>

                <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
                  <div className="px-5 py-3.5 border-b border-white/6 flex items-center gap-2">
                    <PlayCircle className="w-4 h-4 text-sky-400" />
                    <h3 className="text-sm font-semibold text-zinc-100">VSLs com tráfego no período</h3>
                    <span className="text-[11px] text-zinc-500 ml-auto">clique numa VSL pra ver a curva e as campanhas</span>
                  </div>
                  {data.players.length === 0 ? (
                    <p className="text-xs text-zinc-500 px-5 py-4">Nenhuma VSL teve visualização no período.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead>
                          <tr className="text-zinc-500 border-b border-white/5">
                            <th className="text-left font-medium px-5 py-2">VSL</th>
                            <th className="text-right font-medium px-3 py-2">Viram</th>
                            <th className="text-right font-medium px-3 py-2">Play rate</th>
                            <th className="text-right font-medium px-3 py-2">Pitch</th>
                            <th className="text-right font-medium px-3 py-2">Engajamento</th>
                            <th className="text-right font-medium px-3 py-2">Cliques</th>
                            <th className="text-right font-medium px-5 py-2">Vendas</th>
                          </tr>
                        </thead>
                        <tbody>
                          {data.players.map((p) => (
                            <FragmentRow key={p.id} p={p} t={t} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} range={range} />
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
                {data.errors.length > 0 && <p className="text-[11px] text-amber-400">Algumas VSLs não carregaram: {data.errors.join('; ')}</p>}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function FragmentRow({ p, t, open, onToggle, range }: { p: PlayerRow; t: Overview['targets']; open: boolean; onToggle: () => void; range: string }) {
  return (
    <>
      <tr onClick={onToggle} className="border-b border-white/[0.03] hover:bg-white/[0.02] cursor-pointer">
        <td className="px-5 py-2.5 text-zinc-200">
          <span className="flex items-center gap-1.5">
            {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
            {p.name}
          </span>
        </td>
        <td className="text-right px-3 py-2.5 text-zinc-400">{num(p.views)}</td>
        <td className="text-right px-3 py-2.5"><Rate value={p.play_rate} target={t.play_rate} /></td>
        <td className="text-right px-3 py-2.5">{p.pitch_time ? <Rate value={p.pitch_rate} target={t.pitch_rate} /> : <span className="text-zinc-600">sem pitch</span>}</td>
        <td className="text-right px-3 py-2.5 text-zinc-300">{pct(p.engagement_rate)}</td>
        <td className="text-right px-3 py-2.5 text-zinc-300">{num(p.clicks)}</td>
        <td className="text-right px-5 py-2.5 text-zinc-200">{p.conversions}</td>
      </tr>
      {open && (
        <tr>
          <td colSpan={7} className="p-0">
            <PlayerDetail id={p.id} range={range} />
          </td>
        </tr>
      )}
    </>
  );
}
