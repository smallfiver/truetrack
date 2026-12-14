'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircle, Send, RefreshCw, ShoppingBag, CircleAlert } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { brl, post, card } from '@/lib/ui';

type Conversa = { phone: string; nome: string | null; ultima: { texto: string; minha: boolean } | null; em: string; naoLidas: number; total: number };
type Mensagem = { id: number; direction: 'in' | 'out'; text: string; created_at: string; source: string; push_name: string | null };
type Historico = { customer_name: string | null; first_name: string | null; customer_email: string | null; product_name: string | null; event_name: string; valor: number; created_at: string };

const telefoneBonito = (p: string) =>
  p.length >= 12 ? `+${p.slice(0, 2)} ${p.slice(2, 4)} ${p.slice(4, -4)}-${p.slice(-4)}` : `+${p}`;
const hora = (d: string) => String(d || '').slice(5, 16).replace('T', ' ');

const EVENTO: Record<string, string> = {
  purchase: 'comprou', pix_generated: 'gerou Pix', abandoned_checkout: 'abandonou o checkout',
  payment_refused: 'cartão recusado', refund: 'pediu reembolso', chargeback: 'abriu chargeback', canceled: 'cancelou',
};

export default function ConversasPage() {
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [aberta, setAberta] = useState<string | null>(null);
  const [mensagens, setMensagens] = useState<Mensagem[]>([]);
  const [historico, setHistorico] = useState<Historico[]>([]);
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const fim = useRef<HTMLDivElement>(null);

  const carregarLista = useCallback(() => {
    fetchAuthJson<{ conversas: Conversa[] }>('/api/recovery/wa/inbox')
      .then((d) => setConversas(d.conversas || []))
      .catch(() => {});
  }, []);

  const abrir = useCallback(async (phone: string) => {
    setAberta(phone);
    const d = await fetchAuthJson<{ mensagens: Mensagem[]; historico: Historico[] }>(`/api/recovery/wa/inbox?phone=${phone}`);
    setMensagens(d.mensagens || []);
    setHistorico(d.historico || []);
    await fetchAuth('/api/recovery/wa/inbox', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ phone }) });
    carregarLista();
    setTimeout(() => fim.current?.scrollIntoView({ behavior: 'smooth' }), 80);
  }, [carregarLista]);

  useEffect(() => { carregarLista(); }, [carregarLista]);
  // A conversa continua chegando enquanto a tela está aberta.
  useEffect(() => {
    const t = setInterval(() => { carregarLista(); if (aberta) abrir(aberta); }, 30000);
    return () => clearInterval(t);
  }, [aberta, abrir, carregarLista]);

  const responder = async () => {
    if (!aberta || !texto.trim()) return;
    setEnviando(true); setMsg(null);
    const res = await post('/api/recovery/wa', { responder: true, phone: aberta, text: texto.trim() });
    const b = await res.json().catch(() => ({}));
    setEnviando(false);
    if (!res.ok) return setMsg(b.error || 'Não consegui enviar');
    setTexto('');
    abrir(aberta);
  };

  const naoLidas = conversas.reduce((a, c) => a + c.naoLidas, 0);

  return (
    <div className="min-h-screen">
      <TopBar title="Conversas do WhatsApp" subtitle="O que o cliente respondeu na recuperação — e a sua resposta" showDateFilter={false} />
      <div className="p-4 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-zinc-400">
            {conversas.length} conversa(s){naoLidas > 0 && <> · <b className="text-[#E4E6EB]">{naoLidas} sem resposta</b></>}
          </span>
          <button onClick={carregarLista} className="text-xs text-zinc-400 hover:text-white cursor-pointer flex items-center gap-1">
            <RefreshCw className="w-3.5 h-3.5" /> atualizar
          </button>
        </div>

        {conversas.length === 0 && (
          <div className={card}>
            <p className="text-xs text-zinc-300 flex items-start gap-2">
              <CircleAlert className="w-4 h-4 text-sky-300 shrink-0" />
              <span>Nenhuma conversa ainda. A partir de agora, toda resposta que chegar no chip da recuperação aparece aqui —
              antes disso as respostas se perdiam, porque o sistema só sabia enviar.</span>
            </p>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {/* lista */}
          <div className={`${card} p-0 overflow-hidden lg:max-h-[70vh] lg:overflow-y-auto`}>
            {conversas.map((c) => (
              <button key={c.phone} onClick={() => abrir(c.phone)}
                className={`w-full text-left px-4 py-3 border-b border-white/5 cursor-pointer hover:bg-white/5 ${aberta === c.phone ? 'bg-white/5' : ''}`}>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-zinc-100 font-medium">{c.nome || telefoneBonito(c.phone)}</span>
                  {c.naoLidas > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[#005AE3] text-white font-bold">{c.naoLidas}</span>}
                  <span className="ml-auto text-[10px] text-zinc-500">{hora(c.em)}</span>
                </div>
                {c.ultima && (
                  <p className="text-[11px] text-zinc-400 truncate mt-0.5">
                    {c.ultima.minha ? 'Você: ' : ''}{c.ultima.texto}
                  </p>
                )}
              </button>
            ))}
          </div>

          {/* conversa */}
          <div className="lg:col-span-2 space-y-3">
            {!aberta && conversas.length > 0 && <p className="text-xs text-zinc-500">Escolha uma conversa ao lado.</p>}
            {aberta && (
              <>
                {historico.length > 0 && (
                  <div className={`${card} py-3`}>
                    <p className="text-[11px] text-zinc-400 flex items-center gap-1 mb-1.5"><ShoppingBag className="w-3.5 h-3.5" /> Histórico desta pessoa</p>
                    {historico.map((h, i) => (
                      <p key={i} className="text-[11px] text-zinc-300">
                        {hora(h.created_at)} · <b>{EVENTO[h.event_name] || h.event_name}</b>
                        {h.product_name ? <> · {h.product_name}</> : null}
                        {h.valor ? <> · {brl(h.valor)}</> : null}
                        {h.customer_email ? <> · {h.customer_email}</> : null}
                      </p>
                    ))}
                  </div>
                )}

                <div className={`${card} space-y-2 max-h-[46vh] overflow-y-auto`}>
                  {mensagens.map((m) => (
                    <div key={m.id} className={`flex ${m.direction === 'out' ? 'justify-end' : 'justify-start'}`}>
                      <div className={`max-w-[80%] rounded-xl px-3 py-2 text-xs whitespace-pre-wrap ${
                        m.direction === 'out' ? 'bg-[#005C4B] text-zinc-50' : 'bg-[#1F2C34] text-zinc-100'}`}>
                        {m.text}
                        <span className="block text-[10px] text-zinc-400 mt-1">{hora(m.created_at)}</span>
                      </div>
                    </div>
                  ))}
                  <div ref={fim} />
                </div>

                <div className={`${card} space-y-2`}>
                  <textarea value={texto} onChange={(e) => setTexto(e.target.value)} rows={3}
                    placeholder="Escreva a resposta…"
                    className="w-full bg-[#161D31] border border-white/10 rounded-lg px-3 py-2 text-sm text-zinc-100 outline-none" />
                  <div className="flex items-center gap-2">
                    <button onClick={responder} disabled={!texto.trim() || enviando}
                      className="px-3 py-2 rounded-lg bg-[#005AE3] text-white text-xs font-semibold disabled:opacity-40 cursor-pointer flex items-center gap-1">
                      <Send className="w-3.5 h-3.5" /> {enviando ? 'Enviando…' : 'Responder'}
                    </button>
                    <span className="text-[11px] text-zinc-500 flex items-center gap-1">
                      <MessageCircle className="w-3 h-3" /> sai pelo mesmo chip da recuperação
                    </span>
                  </div>
                  {msg && <p className="text-xs text-amber-300">{msg}</p>}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
