'use client';

import { useCallback, useEffect, useState } from 'react';
import { Tags, Check, AlertTriangle, Save, RotateCcw, ShieldCheck } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { post, card, inpMono as inp } from '@/lib/ui';

type Campaign = {
  id: string; name: string; type: string; template: string; campaignTemplate: string; where: string;
  ads: number; adsTagged: number; adsUntagged: number; suffix: string; missing: string[];
  protectedByCampaign: boolean; expected: string;
};
type Account = { account: string; customerId: string; campaigns: Campaign[]; accountTemplate: string; error: string | null };
type Data = {
  template: string; defaultTemplate: string; required: { key: string; why: string }[];
  accounts: Account[];
  summary: { accounts: number; errors: number; campaigns: number; protectedCampaigns: number; inAd: number; none: number; adsUntagged: number; ads: number; incomplete: number };
};


const GLOSSARY: [string, string][] = [
  ['{lpurl}', 'o link da sua página de vendas — o Google coloca sozinho'],
  ['{campaignid}', 'o número da campanha (é por ele que o painel casa venda com gasto)'],
  ['{adgroupid}', 'o número do grupo de anúncios'],
  ['{creative}', 'o número do anúncio que a pessoa viu'],
  ['{placement}', 'o canal/site onde o anúncio apareceu'],
  ['{device}', 'celular, computador ou tablet'],
  ['{nome}', 'o nome da campanha — a TrueTrack escreve na hora de aplicar'],
];

function AccountBox({ acc, reload }: { acc: Account; reload: () => void }) {
  const [sel, setSel] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = acc.campaigns.filter((c) => !c.protectedByCampaign);
  const toggle = (id: string) => setSel((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const apply = async () => {
    if (!window.confirm(`Isto coloca a etiqueta padrão em ${sel.length} campanha(s) da conta ${acc.account}, dentro do Google Ads.\n\nAnúncio que já tem etiqueta própria continua exatamente como está — o Google sempre prefere a do anúncio. Confirmar?`)) return;
    setBusy(true); setMsg('Aplicando no Google Ads…');
    const res = await post('/api/utm-padrao', { action: 'apply', customer_id: acc.customerId, campaign_ids: sel });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? `Aplicado em ${b.applied} campanha(s)` : b.error);
    setBusy(false); setSel([]);
    if (res.ok) reload();
  };

  return (
    <div className={`${card} space-y-2`}>
      <h3 className="text-sm font-semibold text-zinc-100 flex flex-wrap items-center gap-2">
        {acc.account}
        <span className="text-xs text-zinc-500">{acc.customerId}</span>
        {!acc.error && (
          <span className={`text-xs px-2 py-0.5 rounded-md ${pending.length === 0 ? 'bg-[#28C76F]/10 text-[#28C76F]' : 'bg-amber-500/10 text-amber-300'}`}>
            {pending.length === 0 ? 'protegida' : `${pending.length} de ${acc.campaigns.length} sem rede de proteção`}
          </span>
        )}
      </h3>
      {acc.error && <p className="text-xs text-red-400">Não consegui ler esta conta: {acc.error}</p>}
      {acc.campaigns.map((c) => (
        <label key={c.id} className="flex items-start gap-2 text-xs border-t border-white/5 pt-2 cursor-pointer">
          <input type="checkbox" checked={sel.includes(c.id)} onChange={() => toggle(c.id)} disabled={c.protectedByCampaign} className="mt-0.5 accent-[#005AE3]" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-zinc-200">{c.name}</span>
              <span className="text-zinc-500">{c.type}</span>
              {c.protectedByCampaign
                ? <span className="text-[#E4E6EB]">etiqueta na campanha</span>
                : c.where === 'anúncio'
                  ? <span className={c.adsUntagged > 0 ? 'text-amber-300' : 'text-sky-300'}>etiqueta só nos anúncios ({c.adsTagged} de {c.ads}{c.adsUntagged > 0 ? ` — ${c.adsUntagged} sem etiqueta` : ''})</span>
                  : c.where === 'conta' ? <span className="text-sky-300">etiqueta na conta</span>
                  : <span className="text-red-400">sem etiqueta nenhuma</span>}
              {c.template && c.missing.length > 0 && <span className="text-amber-300">falta: {c.missing.join(', ')}</span>}
            </div>
            <p className="text-[11px] text-zinc-500 font-mono break-all mt-0.5">{c.template || '(nada configurado — venda desta campanha chega sem origem)'}</p>
          </div>
        </label>
      ))}
      {pending.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <button onClick={() => setSel(pending.map((c) => c.id))} className="text-xs text-zinc-400 hover:text-white cursor-pointer">selecionar todas sem proteção</button>
          <button onClick={apply} disabled={sel.length === 0 || busy} className="ml-auto px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">
            Proteger {sel.length} campanha(s)
          </button>
        </div>
      )}
      {msg && <p className="text-xs text-zinc-300">{msg}</p>}
    </div>
  );
}

export default function PadraoUtmPage() {
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tpl, setTpl] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => {
    setErr(null);
    fetchAuthJson<Data>('/api/utm-padrao').then((r) => { setD(r); setTpl(r.template); }).catch((e) => setErr(String(e?.message || e)));
  }, []);
  useEffect(() => { load(); }, [load]);

  const save = async () => {
    const res = await post('/api/utm-padrao', { action: 'save_template', template: tpl });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Padrão salvo — agora aplique nas campanhas abaixo.' : b.error);
    if (res.ok) load();
  };

  return (
    <div className="min-h-screen">
      <TopBar title="Padrão de UTM" subtitle="A etiqueta que toda campanha carrega para a venda chegar com origem" />
      <div className="p-4 sm:p-6 space-y-4">
        <div className={`${card} space-y-2`}>
          <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><Tags className="w-4 h-4 text-[#E4E6EB]" /> O que é isso</h3>
          <p className="text-xs text-zinc-300 leading-relaxed">
            Quando alguém clica no anúncio, o Google cola no fim do link uma etiqueta dizendo <b>de qual campanha, grupo e anúncio</b> veio o clique.
            Essa etiqueta viaja com a pessoa até o checkout e chega no nosso banco junto com a venda. Sem ela, a venda entra como &quot;não sei de onde veio&quot;.
          </p>
          <p className="text-xs text-zinc-300 leading-relaxed">
            Hoje essa etiqueta está configurada <b>anúncio por anúncio</b>. Funciona, mas depende de alguém lembrar toda vez:
            se subir um criativo novo e esquecer, aquela venda chega sem origem e você não sabe qual anúncio pagou.
            Colocando a mesma etiqueta <b>na campanha</b>, ela vira uma rede de proteção: o Google continua usando a do anúncio quando existe,
            e usa a da campanha quando o anúncio não tem. Nada do que já está pronto muda.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 pt-1">
            {GLOSSARY.map(([k, v]) => (
              <p key={k} className="text-[11px] text-zinc-400"><span className="font-mono text-zinc-200">{k}</span> — {v}</p>
            ))}
          </div>
        </div>

        <div className={`${card} space-y-2`}>
          <h3 className="text-sm font-semibold text-zinc-100">O padrão da TrueTrack</h3>
          <textarea value={tpl} onChange={(e) => setTpl(e.target.value)} rows={4} className={`${inp} w-full`} />
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={save} disabled={!tpl || tpl === d?.template} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1"><Save className="w-3.5 h-3.5" /> Salvar padrão</button>
            {d && <button onClick={() => setTpl(d.defaultTemplate)} className="px-3 py-2 rounded-lg bg-white/5 text-zinc-300 text-xs cursor-pointer flex items-center gap-1"><RotateCcw className="w-3.5 h-3.5" /> Voltar ao sugerido</button>}
            {d && <button onClick={() => navigator.clipboard?.writeText(d.template)} className="text-xs text-zinc-400 hover:text-white cursor-pointer">copiar</button>}
          </div>
          {d && <ul className="text-[11px] text-zinc-500 space-y-0.5 pt-1">{d.required.map((r) => <li key={r.key}><span className="font-mono text-zinc-400">{r.key}</span> — {r.why}</li>)}</ul>}
          {msg && <p className="text-xs text-zinc-300">{msg}</p>}
        </div>

        {err && <p className="text-sm text-red-400">{err}</p>}
        {!d && !err && <p className="text-sm text-zinc-400">Lendo as campanhas no Google Ads… (demora alguns segundos)</p>}

        {d && (
          <>
            <div className={`${card} flex flex-wrap gap-6`}>
              {[
                { l: 'Campanhas ativas', v: d.summary.campaigns, c: 'text-zinc-100' },
                { l: 'Com rede de proteção', v: d.summary.protectedCampaigns, c: d.summary.protectedCampaigns ? 'text-[#E4E6EB]' : 'text-zinc-400' },
                { l: 'Etiqueta só no anúncio', v: d.summary.inAd, c: 'text-amber-300' },
                { l: 'Anúncios sem etiqueta', v: `${d.summary.adsUntagged}/${d.summary.ads}`, c: d.summary.adsUntagged ? 'text-red-400' : 'text-zinc-400' },
                { l: 'Contas lidas', v: `${d.summary.accounts - d.summary.errors}/${d.summary.accounts}`, c: 'text-zinc-100' },
              ].map((s) => (
                <div key={s.l}><p className="text-xs text-zinc-400">{s.l}</p><p className={`text-2xl font-bold tabular-nums ${s.c}`}>{s.v}</p></div>
              ))}
            </div>
            {d.summary.adsUntagged > 0 && (
              <div className={`${card} border-red-500/20`}>
                <p className="text-xs text-zinc-300 flex items-start gap-2"><AlertTriangle className="w-4 h-4 text-red-400 shrink-0" />
                  <span><b>{d.summary.adsUntagged} anúncio(s) ativo(s) estão rodando sem etiqueta.</b> Toda venda que vier deles chega sem origem. Proteger a campanha resolve isso sem mexer em nenhum anúncio.</span></p>
              </div>
            )}
            {d.accounts.map((a) => <AccountBox key={a.customerId} acc={a} reload={load} />)}
            <p className="text-[11px] text-zinc-500 flex items-center gap-1"><ShieldCheck className="w-3 h-3" /> Nada muda sozinho: só altera no Google Ads quando você marca as campanhas e confirma. <Check className="w-3 h-3" /> Anúncio com etiqueta própria nunca é sobrescrito.</p>
          </>
        )}
      </div>
    </div>
  );
}
