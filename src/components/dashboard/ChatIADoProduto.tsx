'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { Bot, Check, Copy, KeyRound, Plus, Send, Settings2, Sparkles, User } from 'lucide-react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { inp, post } from '@/lib/ui';

// Chat de IA do produto, no padrão ChatGPT/DeepSeek: coluna centralizada, balões com avatar, markdown
// simples (negrito, listas, títulos), Enter envia / Shift+Enter quebra linha, conversa guardada por
// produto no navegador. A IA sugere e PROPÕE ações em cartões — nada muda no Google sem o clique em
// "Aplicar" (confirmação na própria linha; /api/products/ia/executar tem as mesmas travas das regras).
type Acao = { tipo: 'pausar' | 'ativar' | 'orcamento' | 'meta_cpa' | 'duplicar' | 'novo_teste'; campanha_id: string; campanha: string; conta: string; valor?: number; nome?: string; videos?: string[]; motivo: string; para_conta?: string; para_conta_nome?: string };
type Msg = { role: 'user' | 'assistant'; content: string; modelo?: string; em?: number; acoes?: Acao[] };
const ROTULO_ACAO: Record<Acao['tipo'], string> = { pausar: 'Pausar', ativar: 'Ativar', orcamento: 'Orçamento', meta_cpa: 'Meta de CPA', duplicar: 'Duplicar (nasce pausada)', novo_teste: 'Novo teste (nasce pausado)' };

// Cartão de uma ação proposta pela IA. Confirmação inline (window.confirm some depois que o navegador bloqueia).
function CartaoAcao({ a, produto }: { a: Acao; produto: string }) {
  const [confirmando, setConfirmando] = useState(false);
  const [aplicando, setAplicando] = useState(false);
  const [feito, setFeito] = useState<{ ok: boolean; t: string } | null>(null);
  const aplicar = async () => {
    if (!confirmando) { setConfirmando(true); return; }
    setConfirmando(false); setAplicando(true);
    const r = await post('/api/products/ia/executar', { product: produto, acao: a });
    const j = await r.json().catch(() => ({}));
    setAplicando(false);
    setFeito(r.ok && j.ok ? { ok: true, t: `${j.resumo}${j.avisouGrupo ? ' · grupo avisado' : ''}` } : { ok: false, t: j.error || 'Não consegui aplicar.' });
  };
  const detalhe = a.tipo === 'orcamento' ? `R$ ${a.valor?.toFixed(0)}/dia` : a.tipo === 'meta_cpa' ? `R$ ${a.valor?.toFixed(0)}` : [a.nome, a.para_conta_nome ? `→ conta ${a.para_conta_nome}` : ''].filter(Boolean).join(' ');
  return (
    <div className="rounded-xl border border-[#E4E6EB]/25 bg-[#E4E6EB]/5 px-3 py-2.5 space-y-1.5 text-xs">
      <p className="text-zinc-100"><b className="text-[#E4E6EB]">{ROTULO_ACAO[a.tipo]}</b>{detalhe ? ` ${detalhe}` : ''} — {a.campanha} <span className="text-zinc-500">({a.conta})</span></p>
      <p className="text-zinc-400">{a.motivo}</p>
      {feito ? <p className={feito.ok ? 'text-[#28C76F]' : 'text-red-400'}>{feito.t}</p> : confirmando ? (
        <span className="inline-flex items-center gap-2">
          <button onClick={aplicar} className="px-2.5 py-1 rounded-lg bg-[#005AE3] text-white font-semibold cursor-pointer">Confirmar no Google Ads</button>
          <button onClick={() => setConfirmando(false)} className="text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
        </span>
      ) : (
        <button onClick={aplicar} disabled={aplicando} className="px-2.5 py-1 rounded-lg border border-white/10 text-zinc-200 hover:border-[#E4E6EB]/40 cursor-pointer disabled:opacity-40">{aplicando ? 'Aplicando…' : 'Aplicar'}</button>
      )}
    </div>
  );
}
const SUGESTOES: { t: string; d: string }[] = [
  { t: 'Por que o CPA subiu?', d: 'compara com o período anterior e aponta a campanha' },
  { t: 'Qual campanha escalar e quanto?', d: 'só CPA real abaixo da meta, em %' },
  { t: 'O que está travando o funil?', d: 'visita → checkout → venda' },
  { t: 'Escreve 5 títulos pro anúncio', d: 'curtos, sem promessa de ganho' },
  { t: 'Resumo da semana em 5 linhas', d: 'pra mandar no grupo' },
  { t: 'Onde está o dinheiro vazando?', d: 'gasto sem venda, contas sem produto' },
];
const chave = (p: string) => `upfiy_ia_${p}`;
const agora = () => Date.now();

/* Markdown enxuto → React (sem HTML cru, sem injeção). */
function inline(s: string, k: string) {
  const partes = s.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return partes.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**')) return <strong key={k + i} className="text-zinc-50">{p.slice(2, -2)}</strong>;
    if (p.startsWith('`') && p.endsWith('`')) return <code key={k + i} className="px-1 rounded bg-white/10 text-[12px] font-mono">{p.slice(1, -1)}</code>;
    return <Fragment key={k + i}>{p}</Fragment>;
  });
}
export function Markdown({ texto }: { texto: string }) {
  const linhas = texto.replace(/\r/g, '').split('\n');
  const blocos: React.ReactNode[] = [];
  let lista: { tipo: 'ul' | 'ol'; itens: string[] } | null = null;
  const fecha = () => {
    if (!lista) return;
    const L = lista.tipo === 'ul' ? 'ul' : 'ol';
    blocos.push(<L key={'l' + blocos.length} className={`${lista.tipo === 'ul' ? 'list-disc' : 'list-decimal'} pl-5 space-y-1`}>{lista.itens.map((it, i) => <li key={i}>{inline(it, 'i' + i)}</li>)}</L>);
    lista = null;
  };
  linhas.forEach((l, i) => {
    const m = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (m) { const tipo = /^\s*\d/.test(l) ? 'ol' : 'ul'; if (!lista || lista.tipo !== tipo) { fecha(); lista = { tipo, itens: [] }; } lista.itens.push(m[1]); return; }
    fecha();
    if (!l.trim()) return;
    const h = l.match(/^(#{1,3})\s+(.*)$/);
    if (h) { blocos.push(<p key={'h' + i} className="font-semibold text-zinc-50 mt-2">{inline(h[2], 'h' + i)}</p>); return; }
    blocos.push(<p key={'p' + i}>{inline(l, 'p' + i)}</p>);
  });
  fecha();
  return <div className="space-y-2">{blocos}</div>;
}

type ProvInfo = { id: string; nome: string; modelo: string; prefixo: string; onde: string; custo: string; configured: boolean; hint: string | null };
type ProvResp = { atual: string; provedores: ProvInfo[]; pronto: boolean };

// Painel de provedores: escolhe qual IA responde e guarda a chave de cada uma. Explica o custo por uso.
function Provedores({ dados, onMudou, onFechar }: { dados: ProvResp; onMudou: () => void; onFechar?: () => void }) {
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ id: string; ok: boolean; t: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const enviar = async (id: string, comChave: boolean) => {
    setOcupado(id); setMsg(null);
    const r = await fetchAuth('/api/ai/provedor', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ provedor: id, key: comChave ? keys[id] || '' : '' }) });
    const j = await r.json().catch(() => ({}));
    setOcupado(null);
    if (!r.ok) { setMsg({ id, ok: false, t: j.error || 'Não deu.' }); return; }
    setKeys((k) => ({ ...k, [id]: '' })); setMsg({ id, ok: true, t: comChave ? 'Chave testada e salva. Em uso.' : 'Em uso.' }); onMudou();
  };
  return (
    <div className="rounded-xl border border-white/10 bg-[#283046] p-4 space-y-3 max-w-2xl mx-auto">
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold text-zinc-100 flex items-center gap-2 flex-1"><KeyRound className="w-4 h-4 text-[#E4E6EB]" /> Qual IA responde aqui</p>
        {onFechar && <button onClick={onFechar} className="text-xs text-zinc-400 hover:text-white cursor-pointer">fechar</button>}
      </div>
      <div className="rounded-lg bg-[#161D31] border border-white/8 p-3 text-[11px] text-zinc-400 space-y-1">
        <p className="text-zinc-200 font-semibold">Como funciona o custo (pra equipe entender)</p>
        <p>Não é assinatura: é <b>pago por uso</b>, tipo conta de luz. Cada pergunta manda pra IA um pacote de texto (o resumo do produto + a sua pergunta) e recebe a resposta; cobra-se pelo tamanho desse texto, em &quot;tokens&quot; (≈ 4 letras cada). Uma pergunta aqui gasta uns 3 a 6 mil tokens.</p>
        <p>Na prática: <b>DeepSeek</b> e <b>GPT-4o-mini</b> ≈ R$ 0,01–0,05 por pergunta (100 perguntas/dia ≈ R$ 30–60/mês). <b>Claude Sonnet</b> ≈ R$ 0,10–0,30 por pergunta. <b>Gemini Flash</b> tem cota grátis diária e depois custa como a DeepSeek. O plano ChatGPT Plus <b>não</b> serve aqui — a API é um crédito separado, que você põe no site do provedor.</p>
        <p className="text-zinc-600">Vai pra IA só número de campanha e venda — nunca nome, e-mail ou telefone de cliente.</p>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {dados.provedores.map((pv) => {
          const emUso = dados.atual === pv.id;
          return (
            <div key={pv.id} className={`rounded-lg border p-3 space-y-1.5 ${emUso ? 'border-[#E4E6EB]/50 bg-[#E4E6EB]/5' : 'border-white/10'}`}>
              <div className="flex items-center gap-2">
                <p className="text-sm text-zinc-100 flex-1">{pv.nome} <span className="text-[10px] text-zinc-500">{pv.modelo}</span></p>
                {emUso ? <span className="text-[10px] text-[#E4E6EB]">em uso</span> : pv.configured && <button onClick={() => enviar(pv.id, false)} disabled={ocupado === pv.id} className="text-[11px] text-zinc-300 hover:text-white cursor-pointer">usar esta</button>}
              </div>
              <p className="text-[11px] text-zinc-500">{pv.onde} · {pv.custo}</p>
              <div className="flex gap-1.5">
                <input value={keys[pv.id] || ''} onChange={(e) => setKeys((k) => ({ ...k, [pv.id]: e.target.value }))} type="password" placeholder={pv.configured ? `salva ${pv.hint} — colar outra` : `${pv.prefixo}…`} className={`${inp} flex-1 !py-1.5 text-xs`} />
                <button onClick={() => enviar(pv.id, true)} disabled={!keys[pv.id] || ocupado === pv.id} className="px-2.5 py-1.5 rounded-lg bg-[#005AE3] text-white text-[11px] font-semibold cursor-pointer disabled:opacity-40">{ocupado === pv.id ? 'Testando…' : 'Salvar e usar'}</button>
              </div>
              {msg?.id === pv.id && <p className={`text-[11px] ${msg.ok ? 'text-[#28C76F]' : 'text-red-400'}`}>{msg.t}</p>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ChatIADoProduto({ produto, rotulo }: { produto: string; rotulo: string }) {
  const [prov, setProv] = useState<ProvResp | null>(null);
  const pronto: boolean | null = prov ? prov.pronto : null;
  const setPronto = (v: boolean) => setProv((p) => (p ? { ...p, pronto: v } : p));
  const [mostrarChave, setMostrarChave] = useState(false);
  // Conversa guardada por produto no navegador (a página do produto remonta ao trocar de produto).
  const [msgs, setMsgs] = useState<Msg[]>(() => { try { const s = localStorage.getItem(chave(produto)); return s ? JSON.parse(s) : []; } catch { return []; } });
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [copiado, setCopiado] = useState<number | null>(null);
  const fim = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLTextAreaElement>(null);

  const conferir = () => fetchAuthJson<ProvResp>('/api/ai/provedor').then(setProv).catch(() => setProv({ atual: 'deepseek', provedores: [], pronto: false }));
  useEffect(() => { conferir(); }, []);
  useEffect(() => { try { localStorage.setItem(chave(produto), JSON.stringify(msgs.slice(-40))); } catch { /* ignora */ } }, [msgs, produto]);
  useEffect(() => { fim.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs, pensando]);
  useEffect(() => { const el = caixa.current; if (!el) return; el.style.height = '0px'; el.style.height = Math.min(el.scrollHeight, 160) + 'px'; }, [texto]);

  const enviar = async (pergunta?: string) => {
    const q = (pergunta ?? texto).trim();
    if (!q || pensando || !pronto) return;
    const novas: Msg[] = [...msgs, { role: 'user', content: q, em: agora() }];
    setMsgs(novas); setTexto(''); setPensando(true); setErro(null);
    const r = await post('/api/products/ia', { product: produto, mensagens: novas.map((m) => ({ role: m.role, content: m.content })) });
    const j = await r.json().catch(() => ({}));
    setPensando(false);
    if (!r.ok) { setErro(j.error === 'NO_AI_KEY' ? 'Sem chave de IA configurada.' : j.error || 'A IA não respondeu.'); if (j.error === 'NO_AI_KEY') setPronto(false); return; }
    setMsgs([...novas, { role: 'assistant', content: String(j.resposta || ''), modelo: j.modelo, em: agora(), acoes: Array.isArray(j.acoes) && j.acoes.length ? j.acoes : undefined }]);
  };
  const copiar = async (i: number, t: string) => { try { await navigator.clipboard.writeText(t); setCopiado(i); setTimeout(() => setCopiado(null), 1500); } catch { /* ignora */ } };
  const nova = () => { setMsgs([]); setErro(null); };
  const hora = (t?: number) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '');

  if (pronto === null) return <p className="text-xs text-zinc-400">Conferindo a chave de IA…</p>;
  const ultimoModelo = [...msgs].reverse().find((m) => m.modelo)?.modelo;

  return (
    <div className="rounded-2xl border border-white/8 bg-[#161D31] flex flex-col h-[calc(100vh-260px)] min-h-[520px]">
      {/* topo */}
      <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
        <span className="w-8 h-8 rounded-full bg-[#E4E6EB]/15 flex items-center justify-center"><Sparkles className="w-4 h-4 text-[#E4E6EB]" /></span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-zinc-100 truncate">IA de {rotulo}</p>
          <p className="text-[11px] text-zinc-500">{ultimoModelo || (prov?.provedores.find((x) => x.id === prov.atual)?.modelo ?? 'sem chave')} · lê vendas reais, gasto, funil e campanhas de 30 dias · propõe ações, você confirma</p>
        </div>
        <button onClick={nova} title="Nova conversa" className="text-xs text-zinc-400 hover:text-white flex items-center gap-1 cursor-pointer"><Plus className="w-3.5 h-3.5" /> Nova</button>
        <button onClick={() => setMostrarChave((v) => !v)} title="Chave de IA" className="text-zinc-400 hover:text-white cursor-pointer"><Settings2 className="w-4 h-4" /></button>
      </div>

      {/* conversa */}
      <div className="flex-1 overflow-y-auto px-4 py-5">
        <div className="max-w-3xl mx-auto space-y-5">
          {(mostrarChave || !pronto) && prov && <Provedores dados={prov} onMudou={conferir} onFechar={pronto ? () => setMostrarChave(false) : undefined} />}
          {msgs.length === 0 && pronto && !mostrarChave && (
            <div className="pt-6 space-y-6">
              <div className="text-center space-y-1">
                <p className="text-lg font-semibold text-zinc-100">Como posso ajudar com {rotulo}?</p>
                <p className="text-xs text-zinc-500">Pergunte em português, como falaria com o gestor de tráfego.</p>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {SUGESTOES.map((s) => (
                  <button key={s.t} onClick={() => enviar(s.t)} className="text-left rounded-xl border border-white/10 hover:border-[#E4E6EB]/40 hover:bg-white/[0.03] px-4 py-3 cursor-pointer">
                    <p className="text-sm text-zinc-100">{s.t}</p>
                    <p className="text-[11px] text-zinc-500">{s.d}</p>
                  </button>
                ))}
              </div>
            </div>
          )}
          {msgs.map((m, i) => (
            <div key={i} className={`flex gap-3 ${m.role === 'user' ? 'justify-end' : ''}`}>
              {m.role === 'assistant' && <span className="w-7 h-7 rounded-full bg-[#E4E6EB]/15 flex items-center justify-center shrink-0 mt-0.5"><Bot className="w-4 h-4 text-[#E4E6EB]" /></span>}
              <div className={`group max-w-[85%] ${m.role === 'user' ? 'order-first' : ''}`}>
                <div className={`rounded-2xl px-4 py-3 text-sm leading-relaxed ${m.role === 'user' ? 'bg-[#E4E6EB]/15 text-zinc-100 rounded-br-md' : 'bg-[#283046] border border-white/8 text-zinc-200 rounded-bl-md'}`}>
                  {m.role === 'user' ? <p className="whitespace-pre-wrap">{m.content}</p> : <Markdown texto={m.content} />}
                </div>
                {m.acoes && m.acoes.length > 0 && (
                  <div className="mt-2 space-y-2">
                    {m.acoes.map((a, k) => <CartaoAcao key={`${i}-${k}`} a={a} produto={produto} />)}
                  </div>
                )}
                <div className={`flex items-center gap-2 mt-1 text-[10px] text-zinc-600 ${m.role === 'user' ? 'justify-end' : ''}`}>
                  <span>{hora(m.em)}</span>
                  {m.role === 'assistant' && (
                    <button onClick={() => copiar(i, m.content)} className="opacity-0 group-hover:opacity-100 flex items-center gap-1 hover:text-zinc-300 cursor-pointer">
                      {copiado === i ? <><Check className="w-3 h-3" /> copiado</> : <><Copy className="w-3 h-3" /> copiar</>}
                    </button>
                  )}
                </div>
              </div>
              {m.role === 'user' && <span className="w-7 h-7 rounded-full bg-white/10 flex items-center justify-center shrink-0 mt-0.5"><User className="w-4 h-4 text-zinc-300" /></span>}
            </div>
          ))}
          {pensando && (
            <div className="flex gap-3">
              <span className="w-7 h-7 rounded-full bg-[#E4E6EB]/15 flex items-center justify-center shrink-0"><Bot className="w-4 h-4 text-[#E4E6EB]" /></span>
              <div className="rounded-2xl rounded-bl-md bg-[#283046] border border-white/8 px-4 py-3 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-bounce" /><span className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-bounce [animation-delay:120ms]" /><span className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-bounce [animation-delay:240ms]" />
                <span className="text-[11px] text-zinc-500 ml-2">lendo o painel…</span>
              </div>
            </div>
          )}
          {erro && <p className="text-xs text-red-400 text-center">{erro}</p>}
          <div ref={fim} />
        </div>
      </div>

      {/* caixa */}
      <div className="px-4 pb-4 pt-2">
        <form onSubmit={(e) => { e.preventDefault(); enviar(); }} className="max-w-3xl mx-auto">
          <div className={`flex items-end gap-2 rounded-2xl border bg-[#283046] px-4 py-2 ${pronto ? 'border-white/10 focus-within:border-[#E4E6EB]/50' : 'border-white/5 opacity-60'}`}>
            <textarea ref={caixa} rows={1} value={texto} onChange={(e) => setTexto(e.target.value)} disabled={!pronto}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } }}
              placeholder={pronto ? `Pergunte sobre ${rotulo}… (Enter envia, Shift+Enter quebra linha)` : 'Escolha a IA e cole a chave acima'}
              className="flex-1 bg-transparent text-sm text-zinc-100 placeholder:text-zinc-500 outline-none resize-none py-1.5 max-h-40" />
            <button type="submit" disabled={!pronto || pensando || !texto.trim()} title="Enviar" className="w-9 h-9 rounded-xl bg-[#005AE3] text-white flex items-center justify-center cursor-pointer disabled:opacity-30 shrink-0 mb-0.5"><Send className="w-4 h-4" /></button>
          </div>
          <p className="text-[10px] text-zinc-600 text-center mt-2">A IA pode errar. Ela propõe ações em cartões; só acontece algo no Google Ads depois do seu clique em Aplicar + Confirmar.</p>
        </form>
      </div>
    </div>
  );
}
