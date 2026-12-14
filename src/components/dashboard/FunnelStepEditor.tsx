'use client';

import { useEffect, useRef, useState } from 'react';
import { Mail, MessageCircle, Trash2, Save, Send, Sparkles } from 'lucide-react';
import { post } from '@/lib/ui';

export type Step = {
  id?: number; product: string; kind: string; delay_min: number; channel: 'email' | 'whatsapp'; enabled: number | boolean;
  subject_pt: string | null; subject_es: string | null; body_pt: string | null; body_es: string | null;
  wa_template_pt?: string | null; wa_template_es?: string | null; wa_status_pt?: string | null; wa_status_es?: string | null;
  stats?: { sent: number; errors: number; opened?: number; recovered: number } | null;
};

const WA_STATUS: Record<string, { l: string; c: string }> = {
  APPROVED: { l: 'aprovado pela Meta', c: 'text-[#28C76F]' }, PENDING: { l: 'em análise na Meta', c: 'text-amber-300' }, REJECTED: { l: 'recusado pela Meta', c: 'text-red-400' },
};
const VARS = [
  { v: '{nome}', l: 'Nome da pessoa' },
  { v: '{produto}', l: 'Nome do produto' },
  { v: '{link}', l: 'Link do checkout / código Pix / acesso' },
  { v: '{valor}', l: 'Valor da compra' },
];
// Reembolso e chargeback não vendem nada: nesses dois o {link} é opcional no WhatsApp.
const LINK_OPCIONAL = new Set(['refund', 'chargeback']);
const SAMPLE = { pt: { nome: 'Maria', produto: 'Jornada 7D', valor: 'R$ 97,00' }, es: { nome: 'María', produto: 'El Capítulo Prohibido', valor: 'US$ 19.90' } };
// Botão e rodapé que o monitor da VPS acrescenta em cada tipo de e-mail (_email_html):
// recuperação chama pra finalizar; compra aprovada aponta pro acesso; reembolso e
// chargeback não têm botão (não se vende nada neles).
const RODAPE: Record<string, { btn: { pt: string; es: string } | null; foot: { pt: string; es: string } }> = {
  recovery: { btn: { pt: 'Finalizar minha compra', es: 'Terminar mi compra' }, foot: { pt: 'Se você já finalizou, pode ignorar este e-mail.', es: 'Si ya lo completaste, ignora este correo.' } },
  purchase: { btn: { pt: 'Acessar meu produto', es: 'Acceder a mi producto' }, foot: { pt: 'Guarde este e-mail: ele tem o seu link de acesso.', es: 'Guarda este correo: tiene tu enlace de acceso.' } },
  refund: { btn: null, foot: { pt: 'Este é um aviso sobre a sua compra. Dúvidas? Responda este e-mail.', es: 'Este es un aviso sobre tu compra. ¿Dudas? Responde este correo.' } },
  chargeback: { btn: null, foot: { pt: 'Este é um aviso sobre a sua compra. Dúvidas? Responda este e-mail.', es: 'Este es un aviso sobre tu compra. ¿Dudas? Responde este correo.' } },
};
const rodape = (kind: string) => RODAPE[kind] || RODAPE.recovery;
// Marketing leva link de descadastro; transacional (reembolso, chargeback e o 1º e-mail da compra) não.
const temDescadastro = (kind: string, index: number) => !(kind === 'refund' || kind === 'chargeback' || (kind === 'purchase' && index === 0));

// Modelos prontos por tom. {link} vira o código Pix no funil de Pix.
const PRESETS: Record<string, { l: string; pt: { s: string; b: string }; es: { s: string; b: string } }[]> = {
  all: [
    { l: 'Ajuda / dúvida',
      pt: { s: '{nome}, ficou alguma dúvida sobre o {produto}?', b: 'Oi {nome}! Vi que você se interessou pelo {produto} mas não finalizou. Ficou alguma dúvida? Me responde aqui que eu te ajudo. Seu acesso continua reservado: {link}' },
      es: { s: '{nome}, ¿te quedó alguna duda sobre {produto}?', b: '¡Hola {nome}! Vi que te interesó {produto} pero no terminaste. ¿Te quedó alguna duda? Respóndeme y te ayudo. Tu acceso sigue reservado: {link}' } },
    { l: 'Urgência',
      pt: { s: 'Última chamada: seu acesso ao {produto} expira hoje', b: 'Oi {nome}, passando para avisar que a sua reserva do {produto} expira hoje. Depois disso não consigo garantir a mesma condição. Para finalizar agora: {link}' },
      es: { s: 'Último aviso: tu acceso a {produto} vence hoy', b: 'Hola {nome}, tu reserva de {produto} vence hoy. Después no puedo garantizar la misma condición. Para terminar ahora: {link}' } },
    { l: 'Bônus',
      pt: { s: '{nome}, liberei um bônus para você no {produto}', b: 'Oi {nome}! Como você chegou até o final, liberei um bônus especial para quem garantir o {produto} hoje. É só finalizar por aqui: {link}' },
      es: { s: '{nome}, liberé un bono para ti en {produto}', b: '¡Hola {nome}! Como llegaste hasta el final, liberé un bono especial para quien asegure {produto} hoy. Termina aquí: {link}' } },
    { l: 'Depoimento / fé',
      pt: { s: 'O que mudou para quem começou o {produto}', b: 'Oi {nome}, muita gente me escreve contando o que mudou depois de começar o {produto}. Não quero que você fique de fora. Seu acesso ainda está aqui: {link}' },
      es: { s: 'Lo que cambió para quienes empezaron {produto}', b: 'Hola {nome}, muchas personas me escriben contando lo que cambió después de empezar {produto}. No quiero que te quedes fuera. Tu acceso sigue aquí: {link}' } },
  ],
};

// Só <b> passa; o resto vira texto (a prévia nunca executa HTML digitado).
const safeHtml = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/&lt;(\/?)b>/g, '<$1b>');

const UNITS = [{ v: 1, l: 'minutos' }, { v: 60, l: 'horas' }, { v: 1440, l: 'dias' }];
const bestUnit = (m: number) => (m % 1440 === 0 ? 1440 : m % 60 === 0 ? 60 : 1);

function fill(t: string, lang: 'pt' | 'es', kind: string) {
  const s = SAMPLE[lang];
  const link = kind === 'pix' ? '00020126580014br.gov.bcb.pix0136a1b2c3…5204000053039865802BR' : kind === 'purchase' ? 'https://track.seudominio.com/acesso/abc123' : LINK_OPCIONAL.has(kind) ? '' : 'https://pay.kirvano.com/abc123';
  return (t || '').replace(/\{nome\}/g, s.nome).replace(/\{produto\}/g, s.produto).replace(/\{link\}/g, link).replace(/\{valor\}/g, s.valor);
}

export function FunnelStepEditor({ step, index, reload, waConnected, canalFixo }: { step: Step; index: number; reload: () => void; waConnected: boolean; canalFixo?: boolean }) {
  const [s, setS] = useState<Step>(step);
  const [lang, setLang] = useState<'pt' | 'es'>('pt');
  const [unit, setUnit] = useState(bestUnit(step.delay_min));
  const [msg, setMsg] = useState<string | null>(null);
  const [testTo, setTestTo] = useState('');
  const [dirty, setDirty] = useState(false);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { setS(step); setUnit(bestUnit(step.delay_min)); setDirty(false); }, [step]);

  const set = (patch: Partial<Step>) => { setS((x) => ({ ...x, ...patch })); setDirty(true); };
  const body = (lang === 'pt' ? s.body_pt : s.body_es) ?? '';
  const subject = (lang === 'pt' ? s.subject_pt : s.subject_es) ?? '';
  const insertVar = (v: string) => {
    const el = bodyRef.current;
    const pos = el ? el.selectionStart : body.length;
    set({ [`body_${lang}`]: body.slice(0, pos) + v + body.slice(pos) } as Partial<Step>);
    setTimeout(() => { el?.focus(); el?.setSelectionRange(pos + v.length, pos + v.length); }, 0);
  };
  const applyPreset = (i: number) => {
    const p = PRESETS.all[i];
    set({ subject_pt: p.pt.s, body_pt: p.pt.b, subject_es: p.es.s, body_es: p.es.b });
  };
  const save = async () => {
    const res = await post('/api/funnels', { action: 'save_step', product: s.product, step: { ...s, enabled: !!s.enabled } });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Salvo' : b.error);
    if (res.ok) reload();
  };
  const submit = async () => {
    if (dirty) return setMsg('Salve o passo antes de enviar o modelo.');
    setMsg('Enviando para a Meta…');
    const res = await post('/api/funnels/whatsapp', { action: 'submit_template', step_id: s.id, lang });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Modelo enviado. A Meta costuma aprovar em minutos.' : b.error);
    reload();
  };
  const sendTest = async () => {
    if (dirty) return setMsg('Salve o passo antes de enviar o teste.');
    setMsg('Enviando teste…');
    const res = await post('/api/funnels/test', { step_id: s.id, lang, to: testTo });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? `Teste enviado para ${testTo}` : b.error);
  };
  const del = async () => {
    if (!window.confirm('Remover este passo do funil?')) return;
    await post('/api/funnels', { action: 'delete_step', id: s.id });
    reload();
  };
  const st = lang === 'pt' ? s.wa_status_pt : s.wa_status_es;
  const missing = s.channel === 'whatsapp' ? VARS.filter((v) => !body.includes(v.v) && !(v.v === '{link}' && LINK_OPCIONAL.has(s.kind))).map((v) => v.v) : [];

  return (
    <div id={`passo-${s.id}`} className="relative pl-8 rounded-xl transition-all">
      <span className="absolute left-0 top-4 w-6 h-6 rounded-full bg-[#161D31] border border-white/15 text-[11px] text-zinc-300 flex items-center justify-center">{index + 1}</span>
      <div className={`rounded-xl border p-4 ${s.enabled ? 'border-white/10 bg-[#161D31]/40' : 'border-white/5 opacity-60'}`}>
        <div className="flex flex-wrap items-center gap-2 text-xs mb-3">
          {/* Com uma tela por canal, o passo não troca de canal aqui — só mostra qual é. */}
          {canalFixo ? (
            <span className={`flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-white/10 ${s.channel === 'email' ? 'text-sky-200' : 'text-[#7ff0c4]'}`}>
              {s.channel === 'email' ? <><Mail className="w-3.5 h-3.5" /> E-mail</> : <><MessageCircle className="w-3.5 h-3.5" /> WhatsApp</>}
            </span>
          ) : (
            <div className="flex rounded-lg overflow-hidden border border-white/10">
              <button onClick={() => set({ channel: 'email' })} className={`flex items-center gap-1 px-2.5 py-1.5 cursor-pointer ${s.channel === 'email' ? 'bg-sky-500/20 text-sky-200' : 'text-zinc-400'}`}><Mail className="w-3.5 h-3.5" /> E-mail</button>
              <button onClick={() => set({ channel: 'whatsapp' })} className={`flex items-center gap-1 px-2.5 py-1.5 cursor-pointer ${s.channel === 'whatsapp' ? 'bg-[#E4E6EB]/20 text-[#7ff0c4]' : 'text-zinc-400'}`}><MessageCircle className="w-3.5 h-3.5" /> WhatsApp</button>
            </div>
          )}
          <span className="text-zinc-400">enviar</span>
          <input type="number" min={1} value={Math.max(1, Math.round(s.delay_min / unit))} onChange={(e) => set({ delay_min: Math.max(1, Number(e.target.value)) * unit })}
            className="w-16 bg-[#161D31] border border-white/10 rounded px-2 py-1.5 text-zinc-100" />
          <select value={unit} onChange={(e) => { const u = Number(e.target.value); set({ delay_min: Math.max(1, Math.round(s.delay_min / unit)) * u }); setUnit(u); }}
            className="bg-[#161D31] border border-white/10 rounded px-2 py-1.5 text-zinc-100">{UNITS.map((u) => <option key={u.v} value={u.v}>{u.l}</option>)}</select>
          <span className="text-zinc-400">depois</span>
          <label className="flex items-center gap-1 text-zinc-300 cursor-pointer ml-2"><input type="checkbox" checked={!!s.enabled} onChange={(e) => set({ enabled: e.target.checked })} /> ativo</label>
          <div className="ml-auto flex items-center gap-1">
            {(['pt', 'es'] as const).map((l) => <button key={l} onClick={() => setLang(l)} className={`px-2 py-1 rounded cursor-pointer ${lang === l ? 'bg-white/10 text-white' : 'text-zinc-500'}`}>{l === 'pt' ? '🇧🇷 Português' : '🇪🇸 Espanhol'}</button>)}
            <button onClick={del} className="ml-1 text-zinc-500 hover:text-red-400 cursor-pointer" title="Remover passo"><Trash2 className="w-3.5 h-3.5" /></button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Editor */}
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <Sparkles className="w-3.5 h-3.5 text-violet-400" /><span className="text-zinc-500">Modelos prontos:</span>
              {PRESETS.all.map((p, i) => <button key={p.l} onClick={() => applyPreset(i)} className="px-2 py-0.5 rounded-md border border-white/10 text-zinc-300 hover:bg-white/5 cursor-pointer">{p.l}</button>)}
            </div>
            {s.channel === 'email' && (
              <input value={subject} onChange={(e) => set({ [`subject_${lang}`]: e.target.value } as Partial<Step>)} placeholder="Assunto do e-mail"
                className="w-full bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
            )}
            <textarea ref={bodyRef} rows={6} value={body} onChange={(e) => set({ [`body_${lang}`]: e.target.value } as Partial<Step>)} placeholder="Escreva a mensagem…"
              className="w-full bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none leading-relaxed" />
            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
              <span className="text-zinc-500">Inserir:</span>
              {VARS.map((v) => <button key={v.v} onClick={() => insertVar(v.v)} title={v.l} className="px-2 py-0.5 rounded-md bg-violet-500/15 text-violet-200 hover:bg-violet-500/25 cursor-pointer">{v.l}</button>)}
              <span className="ml-auto text-zinc-600">{body.length} caracteres</span>
            </div>
            {missing.length > 0 && <p className="text-[11px] text-amber-300">No WhatsApp o modelo da Meta precisa das variáveis{LINK_OPCIONAL.has(s.kind) ? ' (aqui o {link} é opcional)' : ''}. Falta: {missing.join(', ')}</p>}
          </div>

          {/* Pré-visualização */}
          <div>
            <p className="text-[11px] text-zinc-500 mb-1.5">Como a pessoa vai ver (exemplo com {SAMPLE[lang].nome}):</p>
            {s.channel === 'whatsapp' ? (
              <div className="rounded-2xl p-3 bg-[#0b141a] border border-white/10 max-w-sm" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,0.03) 1px, transparent 1px)', backgroundSize: '14px 14px' }}>
                <div className="bg-[#005c4b] text-[#e9edef] text-[13px] leading-snug rounded-lg rounded-tr-none px-3 py-2 ml-6 whitespace-pre-wrap break-words shadow">
                  {fill(body, lang, s.kind) || <span className="opacity-50">mensagem vazia</span>}
                  <span className="block text-right text-[10px] opacity-60 mt-1">09:41 ✓✓</span>
                </div>
              </div>
            ) : (
              <div className="rounded-xl bg-white text-[#222] max-w-md overflow-hidden border border-white/10">
                <div className="px-4 py-2.5 border-b border-black/10 bg-[#f6f7f9]">
                  <p className="text-[11px] text-[#666]">Assunto</p>
                  <p className="text-[13px] font-semibold">{fill(subject, lang, s.kind) || '(sem assunto)'}</p>
                </div>
                <div className="px-4 py-3 text-[13px] leading-relaxed">
                  <div className="whitespace-pre-wrap" dangerouslySetInnerHTML={{ __html: safeHtml(fill(body, lang, s.kind)) }} />
                  {s.kind === 'pix' && (
                    <>
                      <p className="mt-3 text-[12px] text-[#555]">{lang === 'pt' ? 'Código Pix (copia e cola):' : 'Código de pago:'}</p>
                      <div className="p-2.5 bg-[#f4f4f5] rounded-md font-mono text-[11px] break-all">00020126580014br.gov.bcb.pix0136a1b2c3…</div>
                    </>
                  )}
                  {rodape(s.kind).btn && <p className="mt-4"><span className="inline-block bg-[#16a34a] text-white font-bold px-4 py-2.5 rounded-lg text-[13px]">{rodape(s.kind).btn![lang]}</span></p>}
                  <p className="mt-4 text-[11px] text-[#999]">{rodape(s.kind).foot[lang]}{temDescadastro(s.kind, index) && <><br />{lang === 'pt' ? 'Não quer mais receber estes e-mails? ' : '¿No quieres recibir más estos correos? '}<u>{lang === 'pt' ? 'Descadastrar' : 'Darse de baja'}</u>.</>}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs mt-3 pt-3 border-t border-white/5">
          <button onClick={save} className={`flex items-center gap-1 px-3 py-1.5 rounded-lg font-semibold cursor-pointer ${dirty ? 'bg-[#005AE3] text-white' : 'bg-white/5 text-zinc-400'}`}><Save className="w-3.5 h-3.5" /> {dirty ? 'Salvar alterações' : 'Salvo'}</button>
          {s.channel === 'email' && s.id && (
            <>
              <input value={testTo} onChange={(e) => setTestTo(e.target.value)} placeholder="seu@email.com" className="w-44 bg-[#161D31] border border-white/10 rounded-lg px-2 py-1.5 text-zinc-100 outline-none" />
              <button onClick={sendTest} disabled={!/.+@.+\..+/.test(testTo)} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 text-zinc-200 disabled:opacity-40 cursor-pointer"><Send className="w-3.5 h-3.5" /> Enviar teste para mim</button>
            </>
          )}
          {s.channel === 'whatsapp' && s.id && (
            <>
              <button onClick={submit} disabled={!waConnected || missing.length > 0} className="flex items-center gap-1 px-3 py-1.5 rounded-lg border border-white/10 text-zinc-200 disabled:opacity-40 cursor-pointer"><Send className="w-3.5 h-3.5" /> Enviar modelo para a Meta ({lang})</button>
              <span className={st ? WA_STATUS[st]?.c ?? 'text-zinc-400' : 'text-zinc-500'}>{st ? WA_STATUS[st]?.l ?? st : waConnected ? 'modelo ainda não enviado' : 'conecte o WhatsApp oficial acima'}</span>
            </>
          )}
          {s.stats && <span className="text-zinc-400 ml-auto">30 dias: {s.stats.sent} enviados{s.channel === 'email' ? ` · ${s.stats.opened ?? 0} abriram` : ''} · <b className="text-[#E4E6EB]">{s.stats.recovered}</b> compraram{s.stats.errors ? ` · ${s.stats.errors} erros` : ''}</span>}
        </div>
        {msg && <p className="text-xs text-zinc-300 mt-2">{msg}</p>}
      </div>
    </div>
  );
}
