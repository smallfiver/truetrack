'use client';

import { UltimosEnviosFunil, type Envio } from '@/components/dashboard/UltimosEnviosFunil';
import { useEffect, useState } from 'react';
import { Workflow, Mail, MessageCircle, Plus, Trash2, Save, Globe, Send } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { FunnelStepEditor } from '@/components/dashboard/FunnelStepEditor';
import { FunnelFlow } from '@/components/dashboard/FunnelFlow';
import { brl, post, inp } from '@/lib/ui';

type Step = {
  id?: number; product: string; kind: string; delay_min: number; channel: 'email' | 'whatsapp'; enabled: number | boolean;
  subject_pt: string | null; subject_es: string | null; body_pt: string | null; body_es: string | null;
  wa_template_pt?: string | null; wa_template_es?: string | null; wa_status_pt?: string | null; wa_status_es?: string | null;
  stats?: { sent: number; errors: number; opened?: number; recovered: number } | null;
};
type Data = {
  enabled: boolean; connections: { resend: boolean; whatsapp: boolean }; products: string[]; customized: string[];
  replyTo?: string; optoutReady?: boolean;
  senders: { product: string; from_addr: string }[]; steps: Step[]; inherits: boolean;
  totals: { channel: string; sent: number; opened?: number; recovered: number }[]; revenue: number;
  recent: Envio[];
};
type Wa = { connected: boolean; number?: string; name?: string; quality?: string; error?: string };
type Domain = { id: string; name: string; status: string };

const KINDS: { v: string; l: string; soEmail?: boolean }[] = [
  { v: 'pix', l: 'Pix não pago' },
  { v: 'payment_refused', l: 'Cartão recusado' },
  { v: 'abandoned_checkout', l: 'Checkout abandonado' },
  // Depois da compra: boas-vindas, entrega do acesso e a próxima oferta.
  { v: 'purchase', l: 'Venda aprovada' },
  // Devolução: só confirma e orienta; nada de vender de novo.
  { v: 'refund', l: 'Reembolso' },
  { v: 'chargeback', l: 'Chargeback' },
];

// Primeiro passo sugerido de cada gatilho — evita começar com "Oi {nome}!" vazio.
const MODELO: Record<string, { subject: string; body: string; delay: number }> = {
  purchase: {
    delay: 5,
    subject: '{nome}, seu acesso ao {produto} está liberado 🎉',
    body: 'Oi {nome}, obrigado pela confiança!\n\nSeu acesso ao <b>{produto}</b> já está liberado: {link}\n\nQualquer dúvida é só responder este e-mail — a gente lê tudo.',
  },
  pix: { delay: 60, subject: '{nome}, seu Pix do {produto} ainda está te esperando', body: 'Oi {nome}!\n\nO código do Pix continua válido: é só copiar e colar no app do banco.\n\n{link}' },
  payment_refused: { delay: 60, subject: '{nome}, o pagamento do {produto} não passou', body: 'Oi {nome},\n\nO pagamento não passou no cartão — costuma ser limite ou segurança do banco. Dá para tentar de novo aqui: {link}' },
  abandoned_checkout: { delay: 60, subject: 'Ainda dá tempo: {produto}', body: 'Oi {nome},\n\nVocê começou a garantir o <b>{produto}</b> e parou no meio. Seu acesso continua reservado: {link}' },
  refund: {
    delay: 30,
    subject: '{nome}, seu reembolso do {produto} foi feito',
    body: 'Oi {nome}, aqui é da equipe do {produto}. Confirmamos que o reembolso da sua compra foi feito. O valor volta pelo mesmo meio que você usou: no Pix, costuma cair em poucos dias úteis; no cartão, aparece como crédito na fatura atual ou na seguinte, conforme o banco.\n\nSe não aparecer nesse prazo ou ficou alguma dúvida, responda esta mensagem que a gente confere para você.\n\nPara não receber mais mensagens, responda SAIR.',
  },
  chargeback: {
    delay: 60,
    subject: '{nome}, sobre a contestação da compra do {produto}',
    body: 'Oi {nome}, aqui é da equipe do {produto}. Recebemos um aviso do banco de que a compra foi contestada. Isso acontece, por exemplo, quando o valor não é reconhecido na fatura do cartão ou quando houve algum problema com o acesso.\n\nSe você não reconheceu a compra ou teve alguma dificuldade, responda aqui: a gente ajuda a resolver da melhor forma, sem burocracia. Se preferir só encerrar, tudo bem também.\n\nPara não receber mais mensagens, responda SAIR.',
  },
};
const delayLabel = (m: number) => (m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} dia(s)`);
const WA_STATUS: Record<string, { l: string; c: string }> = {
  APPROVED: { l: 'aprovado pela Meta', c: 'text-[#28C76F]' }, PENDING: { l: 'em análise na Meta', c: 'text-amber-300' },
  REJECTED: { l: 'recusado pela Meta', c: 'text-red-400' },
};

function Connections({ d, reload, canal }: { d: Data; reload: () => void; canal: 'email' | 'whatsapp' }) {
  const [wa, setWa] = useState<Wa | null>(null);
  const [f, setF] = useState({ token: '', phone_id: '', waba_id: '' });
  const [rkey, setRkey] = useState('');
  const [replyTo, setReplyTo] = useState(d.replyTo || '');
  const [msg, setMsg] = useState<string | null>(null);
  const [domains, setDomains] = useState<Domain[]>([]);
  const [domErr, setDomErr] = useState<string | null>(null);
  const [newDom, setNewDom] = useState('');
  const [records, setRecords] = useState<any[] | null>(null);
  const loadWa = () => fetchAuthJson<Wa>('/api/funnels/whatsapp').then(setWa).catch(() => setWa({ connected: false }));
  const loadDom = () => fetchAuthJson<any>('/api/funnels/domains').then((r) => { setDomains(r.domains || []); setDomErr(r.error || null); }).catch(() => {});
  useEffect(() => { loadWa(); loadDom(); }, []);

  const connectWa = async () => {
    setMsg('Testando na Meta…');
    const res = await post('/api/funnels/whatsapp', { action: 'connect', ...f });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? `WhatsApp conectado: ${b.name} (${b.number})` : b.error);
    if (res.ok) { setF({ token: '', phone_id: '', waba_id: '' }); loadWa(); reload(); }
  };
  const saveResend = async () => {
    const res = await post('/api/recovery/email', { key: rkey });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? 'Chave do Resend salva' : b.error);
    if (res.ok) { setRkey(''); reload(); loadDom(); }
  };
  const saveReplyTo = async () => {
    const res = await post('/api/funnels', { action: 'reply_to', reply_to: replyTo });
    const b = await res.json().catch(() => ({}));
    setMsg(res.ok ? (replyTo.trim() ? 'Endereço de resposta salvo' : 'Endereço de resposta apagado') : b.error);
    if (res.ok) reload();
  };
  const showRecords = async (id: string) => setRecords((await fetchAuthJson<any>(`/api/funnels/domains?id=${id}`)).records || []);
  const addDomain = async () => {
    const res = await post('/api/funnels/domains', { name: newDom });
    const b = await res.json().catch(() => ({}));
    if (!res.ok) return setMsg(b.error);
    setNewDom(''); setRecords(b.records || []); loadDom();
  };
  const verify = async (id: string) => { await post('/api/funnels/domains', { verify: id }); setMsg('Verificação pedida. O Resend confere o DNS em alguns minutos.'); loadDom(); };

  return (
    <div className={`grid grid-cols-1 gap-4 ${canal === 'whatsapp' ? '' : 'xl:grid-cols-1'}`}>
      {canal === 'whatsapp' && (
      <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><MessageCircle className="w-4 h-4 text-[#E4E6EB]" /> WhatsApp oficial (Meta)
          <span className={`ml-auto text-xs px-2 py-0.5 rounded-md ${wa?.connected ? 'bg-[#E4E6EB]/10 text-[#E4E6EB]' : 'bg-white/5 text-zinc-400'}`}>{wa?.connected ? `${wa.name} · ${wa.number} · qualidade ${wa.quality ?? '—'}` : 'não conectado'}</span></h3>
        {!wa?.connected && (
          <>
            <p className="text-xs text-zinc-400">No Gerenciador de Negócios da Meta: Contas do WhatsApp → sua conta → copie o <b>ID da conta (WABA)</b> e o <b>ID do número</b>. Token: Usuários do sistema → gerar token permanente com as permissões <i>whatsapp_business_messaging</i> e <i>whatsapp_business_management</i>.</p>
            <input value={f.phone_id} onChange={(e) => setF({ ...f, phone_id: e.target.value })} placeholder="ID do número (Phone Number ID)" className={`${inp} w-full`} />
            <input value={f.waba_id} onChange={(e) => setF({ ...f, waba_id: e.target.value })} placeholder="ID da conta do WhatsApp Business (WABA ID)" className={`${inp} w-full`} />
            <input type="password" autoComplete="off" value={f.token} onChange={(e) => setF({ ...f, token: e.target.value })} placeholder="Token permanente" className={`${inp} w-full`} />
            <button onClick={connectWa} disabled={f.token.length < 50 || !f.phone_id || !f.waba_id} className="px-4 py-2 rounded-lg bg-[#005AE3] text-white text-sm font-semibold disabled:opacity-40 cursor-pointer">Conectar</button>
            {wa?.error && <p className="text-xs text-red-400">{wa.error}</p>}
          </>
        )}
      </div>
      )}
      {canal === 'email' && (
      <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-3">
        <h3 className="text-sm font-semibold text-zinc-100 flex items-center gap-2"><Globe className="w-4 h-4 text-sky-400" /> E-mail (Resend) e domínios
          <span className={`ml-auto text-xs px-2 py-0.5 rounded-md ${d.connections.resend ? 'bg-[#E4E6EB]/10 text-[#E4E6EB]' : 'bg-white/5 text-zinc-400'}`}>{d.connections.resend ? 'chave salva' : 'sem chave'}</span></h3>
        <div className="flex gap-2">
          <input type="password" autoComplete="off" value={rkey} onChange={(e) => setRkey(e.target.value)} placeholder={d.connections.resend ? 'trocar a chave (re_…)' : 'Chave do Resend (re_…) com acesso total'} className={`${inp} flex-1`} />
          <button onClick={saveResend} disabled={rkey.length < 10} className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer">Salvar</button>
        </div>
        {/* Quem recebe as respostas das pessoas (reply_to). O remetente fica mais abaixo, por produto. */}
        <div className="flex gap-2">
          <input value={replyTo} onChange={(e) => setReplyTo(e.target.value)} placeholder="E-mail que recebe as respostas (ex.: suporte@seudominio.com)" className={`${inp} flex-1`} />
          <button onClick={saveReplyTo} className="px-3 py-2 rounded-lg border border-white/10 text-xs text-zinc-200 cursor-pointer">Salvar resposta</button>
        </div>
        {!d.optoutReady && <p className="text-[11px] text-amber-300">Link de descadastro ainda não ativo (falta o segredo FUNNEL_OPTOUT_SECRET; o script scripts/funis-email-eventos.ts --aplicar cria). Sem ele, só os e-mails transacionais saem.</p>}
        {domErr && <p className="text-[11px] text-amber-300">{domErr}</p>}
        {domains.map((x) => (
          <div key={x.id} className="flex items-center gap-2 text-xs">
            <span className="text-zinc-200">{x.name}</span>
            <span className={x.status === 'verified' ? 'text-[#28C76F]' : 'text-amber-300'}>{x.status === 'verified' ? 'verificado' : x.status}</span>
            <button onClick={() => showRecords(x.id)} className="ml-auto text-zinc-400 hover:text-white cursor-pointer">ver DNS</button>
            {x.status !== 'verified' && <button onClick={() => verify(x.id)} className="text-zinc-400 hover:text-white cursor-pointer">verificar</button>}
          </div>
        ))}
        <div className="flex gap-2">
          <input value={newDom} onChange={(e) => setNewDom(e.target.value)} placeholder="novo domínio (ex.: mail.seuproduto.com)" className={`${inp} flex-1`} />
          <button onClick={addDomain} disabled={!newDom || !d.connections.resend} className="px-3 py-2 rounded-lg border border-white/10 text-xs text-zinc-200 disabled:opacity-40 cursor-pointer">Adicionar</button>
        </div>
        {records && (
          <div className="rounded-lg border border-white/8 p-3 text-[11px] text-zinc-300 space-y-1 overflow-x-auto">
            <p className="text-zinc-400">Coloque estes registros no DNS do domínio (Cloudflare → DNS → Add record, com a nuvem laranja DESLIGADA) e clique em verificar:</p>
            {records.map((r, i) => <p key={i} className="font-mono whitespace-nowrap">{r.type} · {r.name} → {r.value}{r.priority ? ` (prioridade ${r.priority})` : ''}</p>)}
          </div>
        )}
      </div>
      )}
      {msg && <p className="text-xs text-zinc-200 bg-white/5 rounded-lg px-3 py-2">{msg}</p>}
    </div>
  );
}

// `produtoFixo`: embutido no dash do produto — o funil já abre nele, sem seletor e sem TopBar.
export function FunilRecuperacao({ canal, produtoFixo }: { canal: 'email' | 'whatsapp'; produtoFixo?: string }) {
  const [d, setD] = useState<Data | null>(null);
  const [productLivre, setProduct] = useState('');
  const product = produtoFixo ?? productLivre;
  const [kind, setKind] = useState('pix');
  const [sender, setSender] = useState('');
  const load = () => fetchAuthJson<Data>(`/api/funnels?product=${encodeURIComponent(product)}`).then((x) => { setD(x); setSender(x.senders.find((s) => s.product === product)?.from_addr ?? ''); }).catch(() => {});
  useEffect(() => { load(); }, [product]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (body: object) => { await post('/api/funnels', { product, ...body }); load(); };
  const steps = (d?.steps ?? []).filter((s) => s.kind === kind && s.channel === canal);
  // Clicar num passo do fluxo rola a tela até o editor dele e pisca a borda.
  const irParaPasso = (id: number) => {
    const el = document.getElementById(`passo-${id}`);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    el.classList.add('ring-2', 'ring-[#E4E6EB]');
    setTimeout(() => el.classList.remove('ring-2', 'ring-[#E4E6EB]'), 1600);
  };
  const novoPasso = () => {
    const m = MODELO[kind] || MODELO.abandoned_checkout;
    const ultimo = steps.reduce((a, s) => Math.max(a, s.delay_min), 0);
    act({
      action: 'save_step',
      step: {
        kind, channel: canal, delay_min: ultimo ? ultimo * 2 : m.delay, enabled: true,
        subject_pt: m.subject, body_pt: m.body, subject_es: m.subject, body_es: m.body,
      },
    });
  };
  const sent = (d?.totals ?? []).reduce((a, t) => a + Number(t.sent || 0), 0);
  const rec = (d?.totals ?? []).reduce((a, t) => a + Number(t.recovered || 0), 0);
  const abriram = (d?.totals ?? []).filter((t) => t.channel === 'email').reduce((a, t) => a + Number(t.opened || 0), 0);
  const enviadosEmail = (d?.totals ?? []).filter((t) => t.channel === 'email').reduce((a, t) => a + Number(t.sent || 0), 0);

  return (
    <div className="flex flex-col min-h-full">
      {!produtoFixo && <TopBar
        title={canal === 'email' ? 'Funil de E-mail' : 'Funil de WhatsApp'}
        subtitle={canal === 'email'
          ? 'Sequência de e-mails por produto: Pix não pago, cartão recusado, checkout abandonado, venda aprovada, reembolso e chargeback'
          : 'Sequência de WhatsApp por produto (oficial da Meta ou, sem ele, o chip de recuperação): Pix não pago, cartão recusado, checkout abandonado, venda aprovada, reembolso e chargeback'}
        showDateFilter={false} />}
      <div className={`flex-1 space-y-4 ${produtoFixo ? '' : 'p-4 md:p-6'}`}>
        {!d && <p className="text-sm text-zinc-500">Carregando…</p>}
        {d && (
          <>
            <div className="bg-[#283046] border border-white/8 rounded-xl p-5 flex flex-wrap items-center gap-4">
              <Workflow className="w-5 h-5 text-violet-400" />
              <label className="flex items-center gap-2 text-sm text-zinc-100 cursor-pointer">
                <input type="checkbox" checked={d.enabled} onChange={(e) => { if (!e.target.checked || window.confirm('Ligar os funis? A partir de agora as mensagens saem sozinhas para eventos NOVOS (nada antigo é disparado).')) act({ action: 'toggle', enabled: e.target.checked }); }} />
                Funis ligados
              </label>
              <span className="text-xs text-zinc-400">30 dias: <b className="text-zinc-200">{sent}</b> mensagens{canal === 'email' && enviadosEmail > 0 && <> · <b className="text-sky-300" title="Pixel de abertura: quem bloqueia imagens não conta e o Apple Mail pode inflar">{abriram}</b> abriram ({Math.round((abriram / enviadosEmail) * 100)}%)</>} · <b className="text-[#28C76F]">{rec}</b> pessoas compraram depois · <b className="text-[#28C76F]">{brl(d.revenue)}</b></span>
              <span className="text-[11px] text-zinc-500 w-full">Travas: a sequência para quando a pessoa compra · 1 mensagem por pessoa por rodada (15 min) · WhatsApp só das 8h às 21h · até 500 e-mails e 300 WhatsApp por dia · ao ligar, eventos antigos não disparam.</span>
            </div>

            <Connections d={d} reload={load} canal={canal} />

            <div className="bg-[#283046] border border-white/8 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                {produtoFixo
                  ? <span className="text-sm text-zinc-100 font-semibold">{canal === 'email' ? 'Funil de e-mail' : 'Funil de WhatsApp'} de {produtoFixo}</span>
                  : (
                    <select value={product} onChange={(e) => setProduct(e.target.value)} className="bg-[#161D31] border border-white/10 rounded-lg text-sm text-zinc-100 px-3 py-2">
                      <option value="">Funil padrão (todos os produtos)</option>
                      {d.products.map((p) => <option key={p} value={p}>{d.customized.includes(p) ? '★ ' : ''}{p}</option>)}
                    </select>
                  )}
                {product && (
                  d.inherits
                    ? <button onClick={() => act({ action: 'copy_default' })} className="px-3 py-2 rounded-lg border border-white/10 text-xs text-zinc-200 cursor-pointer">Personalizar este produto (copia o padrão)</button>
                    : <button onClick={() => window.confirm('Voltar este produto para o funil padrão?') && act({ action: 'reset_product' })} className="px-3 py-2 rounded-lg border border-white/10 text-xs text-zinc-400 cursor-pointer">Voltar ao padrão</button>
                )}
                <div className="ml-auto flex items-center gap-2">
                  <input value={sender} onChange={(e) => setSender(e.target.value)} placeholder={product ? 'Remetente deste produto: Nome <contato@dominio.com>' : 'Remetente padrão: Nome <contato@dominio.com>'} className={`${inp} w-72 text-xs`} />
                  <button onClick={() => act({ action: 'sender', from: sender })} className="px-3 py-2 rounded-lg border border-white/10 text-xs text-zinc-200 cursor-pointer">Salvar remetente</button>
                </div>
              </div>
              {product && d.inherits && <p className="text-xs text-zinc-400">Este produto usa o <b>funil padrão</b>. Clique em &quot;Personalizar&quot; para ele ter textos e prazos próprios.</p>}

              <div className="flex flex-wrap gap-2">
                {KINDS.filter((k) => canal === 'email' || !k.soEmail).map((k) => <button key={k.v} onClick={() => setKind(k.v)} className={`px-3 py-1.5 rounded-lg text-xs border cursor-pointer ${kind === k.v ? 'bg-white/10 border-white/20 text-white' : 'border-white/10 text-zinc-400'}`}>{k.l}</button>)}
              </div>
              {!(product && d.inherits) && (
                <>
                  <FunnelFlow
                    kindLabel={KINDS.find((k) => k.v === kind)?.l || kind}
                    steps={steps}
                    waConnected={d.connections.whatsapp}
                    temRemetente={d.senders.some((x) => x.product === (product || '')) || d.senders.some((x) => x.product === '')}
                    onSelect={irParaPasso}
                    onAdd={novoPasso}
                  />
                  <div className="space-y-3 relative before:absolute before:left-[11px] before:top-6 before:bottom-6 before:w-px before:bg-white/10">
                    {steps.map((s, i) => <FunnelStepEditor key={s.id} step={s} index={i} reload={load} waConnected={d.connections.whatsapp} canalFixo />)}
                  </div>
                  <button onClick={novoPasso}
                    className="flex items-center gap-1 px-3 py-2 rounded-lg border border-dashed border-white/15 text-xs text-zinc-300 cursor-pointer"><Plus className="w-3.5 h-3.5" /> Adicionar passo</button>
                </>
              )}
            </div>

            {d.recent.some((r) => r.channel === canal) && <UltimosEnviosFunil envios={d.recent.filter((r) => r.channel === canal)} mostrarProduto={!produtoFixo} />}
          </>
        )}
      </div>
    </div>
  );
}
