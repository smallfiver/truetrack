'use client';

import { useEffect, useState } from 'react';
import { MessageCircle, Smartphone, Save } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { EmailRecoveryBox } from '@/components/dashboard/EmailRecoveryBox';
import { brl } from '@/lib/ui';

type KindCfg = { enabled: boolean; delay_min: number; pt: string; es: string };
type Config = {
  enabled: boolean; start_hour: number; end_hour: number; max_per_day: number; max_per_run: number;
  pix: KindCfg; abandoned_checkout: KindCfg; payment_refused: KindCfg;
};
type Msg = { id: number; kind: string; phone: string; customer_name: string; product_name: string; value: number; status: string; error: string | null; sent_at: string; recovered_value: number | null };
type Data = { config: Partial<Config>; stats: { kind: string; sent: number; recovered: number; revenue: number }[]; potential: { event_name: string; n: number }[]; recent: Msg[]; comando?: { funisLigados: boolean; whatsappOficial: boolean } };

// Mesmos padrões do monitor (vps-ads-monitor/monitor.py → RECOVERY_DEFAULTS).
const DEFAULTS: Config = {
  enabled: false, start_hour: 8, end_hour: 21, max_per_day: 100, max_per_run: 8,
  pix: { enabled: true, delay_min: 10,
    pt: 'Oi {nome}! Vi que você gerou o Pix do *{produto}* e ainda não finalizou. O código ainda vale: é só copiar a próxima mensagem e colar no app do banco (Pix copia e cola). Qualquer dúvida, me responde aqui 🙏',
    es: '¡Hola {nome}! Vi que generaste el pago de *{produto}* y todavía no lo completaste. El código sigue válido: copia el próximo mensaje y pégalo en tu banco. Cualquier duda, respóndeme aquí 🙏' },
  abandoned_checkout: { enabled: true, delay_min: 30,
    pt: 'Oi {nome}! Você começou a garantir o *{produto}* e parou no meio. Ficou alguma dúvida? Seu acesso ainda está reservado aqui: {link}',
    es: '¡Hola {nome}! Empezaste a asegurar *{produto}* y te detuviste. ¿Te quedó alguna duda? Tu acceso sigue reservado aquí: {link}' },
  payment_refused: { enabled: true, delay_min: 5,
    pt: 'Oi {nome}, o pagamento do *{produto}* não passou no cartão (acontece muito por limite ou segurança do banco). Dá pra tentar de novo ou pagar no Pix por aqui: {link}',
    es: 'Hola {nome}, el pago de *{produto}* no pasó con la tarjeta (pasa mucho por límite o seguridad del banco). Puedes intentar de nuevo aquí: {link}' },
};
const KIND_PT: Record<string, string> = { pix: 'Pix não pago', abandoned_checkout: 'Checkout abandonado', payment_refused: 'Cartão recusado' };
const EVENT_KIND: Record<string, string> = { pix_generated: 'pix', abandoned_checkout: 'abandoned_checkout', payment_refused: 'payment_refused' };

function merge(saved: Partial<Config>): Config {
  const c: any = JSON.parse(JSON.stringify(DEFAULTS));
  for (const [k, v] of Object.entries(saved || {})) {
    c[k] = v && typeof v === 'object' ? { ...c[k], ...(v as object) } : v;
  }
  return c;
}

function Chip() {
  const [h, setH] = useState<{ online: boolean; connected: boolean; me: string } | null>(null);
  const [number, setNumber] = useState('');
  const [code, setCode] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => fetchAuthJson<any>('/api/recovery/wa').then(setH).catch(() => setH({ online: false, connected: false, me: '' }));
  useEffect(() => {
    load();
    const t = setInterval(load, 8000);
    return () => clearInterval(t);
  }, []);
  const pair = async () => {
    setErr(null);
    setCode(null);
    const res = await fetchAuth('/api/recovery/wa', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ number }) });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setErr(b.error ?? 'Erro');
    setCode(b.code);
  };
  return (
    <div className="bg-[#283046] border border-white/8 rounded-xl p-5">
      <div className="flex items-center gap-2 mb-3">
        <Smartphone className="w-4 h-4 text-[#E4E6EB]" />
        <h3 className="text-sm font-semibold text-zinc-100">Chip de recuperação</h3>
        <span className={`ml-auto text-xs px-2 py-0.5 rounded-md ${h?.connected ? 'bg-[#28C76F]/10 text-[#28C76F]' : 'bg-red-500/10 text-red-400'}`}>
          {h == null ? '…' : h.connected ? `Conectado · +${h.me}` : h.online ? 'Desconectado' : 'Ponte fora do ar'}
        </span>
      </div>
      {!h?.connected && (
        <>
          <p className="text-xs text-zinc-400 mb-3">
            Use um chip SÓ para isso (não o do grupo). Digite o número com DDI e clique em Gerar código. No celular desse chip:
            WhatsApp → Dispositivos conectados → Conectar dispositivo → &quot;Conectar com número de telefone&quot; → digite o código.
          </p>
          <div className="flex gap-2">
            <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="5511999999999"
              className="flex-1 bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
            <button onClick={pair} disabled={number.replace(/\D/g, '').length < 12}
              className="px-4 py-2 rounded-lg bg-[#005AE3] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer">Gerar código</button>
          </div>
          {code && <p className="mt-3 text-2xl font-bold tracking-widest text-[#E4E6EB]">{code}</p>}
          {err && <p className="mt-2 text-xs text-red-400">{err}</p>}
        </>
      )}
    </div>
  );
}

export default function RecuperacaoPage() {
  const [data, setData] = useState<Data | null>(null);
  const [cfg, setCfg] = useState<Config>(DEFAULTS);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const load = () => fetchAuthJson<Data>('/api/recovery').then((d) => { setData(d); setCfg(merge(d.config)); }).catch(() => {});
  useEffect(() => { load(); }, []);

  const save = async (next = cfg) => {
    setSaving(true);
    await fetchAuth('/api/recovery', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
    setSaving(false);
    setSaved(true);
    setTimeout(() => setSaved(false), 2000);
  };
  const setKind = (k: keyof Config, patch: Partial<KindCfg>) => setCfg((c) => ({ ...c, [k]: { ...(c[k] as KindCfg), ...patch } }));

  const stat = (k: string) => data?.stats.find((s) => s.kind === k);
  const pot = (k: string) => data?.potential.find((p) => EVENT_KIND[p.event_name] === k)?.n ?? 0;
  const totRev = (data?.stats ?? []).reduce((a, s) => a + Number(s.revenue || 0), 0);
  const totRec = (data?.stats ?? []).reduce((a, s) => a + Number(s.recovered || 0), 0);

  return (
    <div className="flex flex-col min-h-full">
      <TopBar title="Recuperação WhatsApp" subtitle="Pix não pago, checkout abandonado e cartão recusado: WhatsApp (chip de recuperação) e e-mail" showDateFilter={false} />
        {data?.comando?.funisLigados && data?.comando?.whatsappOficial && (
          <div className="bg-[#283046] border border-sky-500/20 rounded-xl p-4 mb-4">
            <p className="text-xs text-zinc-300">
              <b className="text-sky-300">Quem está enviando agora são os Funis de Recuperação.</b> Como o WhatsApp oficial está conectado,
              o robô desligou o chip desta tela sozinho — assim o cliente nunca recebe a mesma cobrança duas vezes.
              Para mexer nas mensagens, vá em <a href="/dashboard/funis" className="text-[#E4E6EB] underline">Funis de Recuperação</a>.
              Esta tela continua útil para ver o histórico e o estado do chip.
            </p>
          </div>
        )}
      <div className="flex-1 p-4 md:p-6 space-y-5">
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Chip />
          <div className="bg-[#283046] border border-white/8 rounded-xl p-5">
            <div className="flex items-center gap-2 mb-3">
              <MessageCircle className="w-4 h-4 text-sky-400" />
              <h3 className="text-sm font-semibold text-zinc-100">Últimos 7 dias</h3>
            </div>
            <div className="grid grid-cols-2 gap-3 mb-3">
              <div><p className="text-[11px] text-zinc-400">Vendas recuperadas</p><p className="text-xl font-bold text-[#E4E6EB]">{totRec}</p></div>
              <div><p className="text-[11px] text-zinc-400">Faturamento recuperado</p><p className="text-xl font-bold text-[#28C76F]">{brl(totRev)}</p></div>
            </div>
            {(['pix', 'payment_refused', 'abandoned_checkout'] as const).map((k) => (
              <p key={k} className="text-xs text-zinc-400">
                {KIND_PT[k]}: <span className="text-zinc-200">{pot(k)}</span> com telefone · {stat(k)?.sent ?? 0} mensagens · {stat(k)?.recovered ?? 0} compraram
              </p>
            ))}
          </div>
        </div>

        <EmailRecoveryBox />

        <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-zinc-100 cursor-pointer">
              <input type="checkbox" checked={cfg.enabled} onChange={(e) => { const n = { ...cfg, enabled: e.target.checked }; setCfg(n); save(n); }} />
              Recuperação ligada
            </label>
            <span className="text-xs text-zinc-500">
              Das <input type="number" value={cfg.start_hour} onChange={(e) => setCfg({ ...cfg, start_hour: Number(e.target.value) })} className="w-12 bg-[#161D31] border border-white/10 rounded px-1 text-zinc-200" />h
              às <input type="number" value={cfg.end_hour} onChange={(e) => setCfg({ ...cfg, end_hour: Number(e.target.value) })} className="w-12 bg-[#161D31] border border-white/10 rounded px-1 text-zinc-200" />h ·
              máx. <input type="number" value={cfg.max_per_day} onChange={(e) => setCfg({ ...cfg, max_per_day: Number(e.target.value) })} className="w-14 bg-[#161D31] border border-white/10 rounded px-1 text-zinc-200" /> por dia
            </span>
            <button onClick={() => save()} className="ml-auto flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#005AE3] text-white text-xs font-semibold cursor-pointer">
              <Save className="w-3.5 h-3.5" /> {saving ? 'Salvando…' : saved ? 'Salvo' : 'Salvar'}
            </button>
          </div>
          <p className="text-[11px] text-zinc-500">
            Travas: 1 mensagem por pessoa a cada 24h · não manda para quem já comprou · só até 12h depois do evento · intervalo de 10–25s entre mensagens.
            Variáveis: {'{nome}'}, {'{produto}'}, {'{link}'} (link do checkout). No Pix, o código copia-e-cola vai numa segunda mensagem. Número de fora do Brasil recebe a versão em espanhol.
          </p>
          {(['pix', 'payment_refused', 'abandoned_checkout'] as const).map((k) => (
            <div key={k} className="rounded-lg border border-white/6 p-3 space-y-2">
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-zinc-200 cursor-pointer">
                  <input type="checkbox" checked={cfg[k].enabled} onChange={(e) => setKind(k, { enabled: e.target.checked })} />
                  {KIND_PT[k]}
                </label>
                <span className="text-xs text-zinc-500">
                  manda <input type="number" value={cfg[k].delay_min} onChange={(e) => setKind(k, { delay_min: Number(e.target.value) })}
                    className="w-14 bg-[#161D31] border border-white/10 rounded px-1 text-zinc-200" /> min depois
                </span>
              </div>
              <textarea value={cfg[k].pt} onChange={(e) => setKind(k, { pt: e.target.value })} rows={2}
                className="w-full bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-200 outline-none" />
              <textarea value={cfg[k].es} onChange={(e) => setKind(k, { es: e.target.value })} rows={2}
                className="w-full bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-xs text-zinc-400 outline-none" />
            </div>
          ))}
        </div>

        {data && data.recent.length > 0 && (
          <div className="bg-[#283046] border border-white/8 rounded-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-white/6 text-sm font-semibold text-zinc-100">Últimas mensagens</div>
            <div className="divide-y divide-white/[0.04]">
              {data.recent.map((m) => (
                <div key={m.id} className="px-5 py-2 text-xs flex flex-wrap gap-x-3">
                  <span className="text-zinc-500">{new Date(m.sent_at.replace(' ', 'T') + 'Z').toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                  <span className="text-zinc-300">{KIND_PT[m.kind]}</span>
                  <span className="text-zinc-200">{m.customer_name} · {m.product_name}</span>
                  <span className={m.status === 'enviada' ? 'text-sky-300' : m.status === 'erro' ? 'text-red-400' : 'text-zinc-500'}>
                    {m.status}{m.error ? ` (${m.error})` : ''}
                  </span>
                  {m.recovered_value != null && <span className="text-[#28C76F]">comprou {brl(m.recovered_value)}</span>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
