'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowUp, Bot, ListChecks, MessageSquare, Plus, Rocket, ShieldAlert, Trash2, TrendingUp, Wrench } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { Markdown } from '@/components/dashboard/ChatIADoProduto';
import { fetchAuthJson } from '@/lib/auth';
import { post } from '@/lib/ui';

// Agente geral do TrueTrack: um chat só para a operação inteira, no estilo do ChatGPT (pedido do dono, 17/10/2026).
// Lê e analisa. Desde a Etapa 2 (18/10) também monta PRÉVIA de subida de campanha — mas quem sobe de
// verdade é o clique em "Confirmar" no cartão, nunca a IA sozinha. A chave da IA fica no .env do
// servidor — esta tela não tem campo de chave de propósito.
type Uso = { nome: string; ok: boolean };
type Tokens = { entrada: number; saida: number };
type ItemPrevia = { customer_id: string; conta: string; nome: string; qtd_criativos: number; pronto: boolean; aviso?: string };
type Previa = {
  plano_id: number | null; produto: string; tipo: 'padrao' | 'teste_qualificacao' | 'validacao';
  campanha_modelo: { conta: string; campanha: string; orcamento_dia_original: number | null };
  mercado: string; orcamento_por_dia: number | string; itens: ItemPrevia[]; avisos_da_campanha_modelo: string[];
  pronto_para_subir: number; bloqueados: number; proximo_passo: string;
};
type ItemResultado = { customer_id: string; conta?: string; nome: string; ok: boolean; campaign_id?: string; erro?: string };
type ResultadoExecucao = { itens: ItemResultado[] };
type Msg = { role: 'user' | 'assistant'; content: string; ferramentas?: Uso[]; modelo?: string; tokens?: Tokens; previas?: Previa[] };
const TIPO_ROTULO: Record<Previa['tipo'], string> = { padrao: 'Subida padrão (1-1-1)', teste_qualificacao: 'Teste de qualificação', validacao: 'Validação' };
type Conversa = { id: string; titulo: string; msgs: Msg[]; em: number };
type Opcao = { id: string; nome: string; ia: string };
type Saldo = { moeda: string; total: number; disponivel: boolean };
type Estado = { pronto: boolean; modelos: Opcao[]; saldo: Saldo | null };

const GUARDA = 'upfiy_agente_conversas';
const GUARDA_ANTIGA = 'upfiy_agente_conversa'; // uma conversa só, antes da lista de recentes
const GUARDA_MODELO = 'upfiy_agente_modelo';
const MAX_CONVERSAS = 30;
const MAX_MSGS_GUARDADAS = 40;
const ALTURA_MAX_CAIXA = 200;
const SEM_ESTADO: Estado = { pronto: false, modelos: [], saldo: null };
const fmtTokens = (n: number) => n.toLocaleString('pt-BR');
const novoId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const NOME_FERRAMENTA: Record<string, string> = {
  listar_produtos: 'produtos', resumo_produto: 'resumo do produto', campanhas: 'campanhas',
  contas_google: 'contas', contas_livres: 'contas livres', fila_do_dia: 'fila do dia',
  subir_campanha_padrao: 'prévia de subida padrão', subir_campanha_teste_qualificacao: 'prévia de teste de qualificação', subir_campanha_validacao: 'prévia de validação',
};
const CARTOES = [
  { icone: TrendingUp, titulo: 'Como está a operação hoje?', texto: 'Vendas, gasto, lucro e ROAS de hoje, por produto.' },
  { icone: Rocket, titulo: 'Quais campanhas escalar e quanto?', texto: 'Só as com CPA real abaixo da meta há vários dias.' },
  { icone: ListChecks, titulo: 'Dash Frequência, vou subir 4 contas: quais estão livres?', texto: 'Contas sem campanha, prontas para subir.' },
  { icone: ShieldAlert, titulo: 'Quais contas estão suspensas?', texto: 'Suspensas, sem login e o que fazer com cada uma.' },
];

function tituloDe(msgs: Msg[]) {
  const q = msgs.find((m) => m.role === 'user')?.content || 'Nova conversa';
  return q.length > 48 ? q.slice(0, 48) + '…' : q;
}
function lerConversas(): Conversa[] {
  try {
    const s = localStorage.getItem(GUARDA);
    if (s) return JSON.parse(s);
    const antiga = localStorage.getItem(GUARDA_ANTIGA);
    const msgs: Msg[] = antiga ? JSON.parse(antiga) : [];
    return msgs.length ? [{ id: novoId(), titulo: tituloDe(msgs), msgs, em: Date.now() }] : [];
  } catch { return []; }
}

export default function AgentePage() {
  const [estado, setEstado] = useState<Estado | null>(null);
  const [conversas, setConversas] = useState<Conversa[]>([]);
  const [atual, setAtual] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [pensando, setPensando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [modelo, setModelo] = useState('');
  const [executando, setExecutando] = useState<Set<number>>(new Set());
  const [planosFeitos, setPlanosFeitos] = useState<Record<number, ResultadoExecucao | 'erro'>>({});
  const fim = useRef<HTMLDivElement>(null);
  const caixa = useRef<HTMLTextAreaElement>(null);

  const msgs = conversas.find((c) => c.id === atual)?.msgs || [];

  useEffect(() => {
    setConversas(lerConversas());
    fetchAuthJson<Estado>('/api/agente').then((e) => {
      setEstado({ ...SEM_ESTADO, ...e, modelos: e?.modelos || [] });
      let salvo = '';
      try { salvo = localStorage.getItem(GUARDA_MODELO) || ''; } catch { /* navegador sem armazenamento */ }
      const lista = e?.modelos || [];
      setModelo(lista.some((m) => m.id === salvo) ? salvo : lista[0]?.id || '');
    }).catch(() => setEstado(SEM_ESTADO));
  }, []);
  useEffect(() => {
    try {
      const enxuta = conversas.slice(0, MAX_CONVERSAS).map((c) => ({ ...c, msgs: c.msgs.slice(-MAX_MSGS_GUARDADAS) }));
      localStorage.setItem(GUARDA, JSON.stringify(enxuta));
      localStorage.removeItem(GUARDA_ANTIGA);
    } catch { /* navegador sem armazenamento */ }
  }, [conversas]);
  useEffect(() => { fim.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs.length, pensando]);
  useEffect(() => {
    const el = caixa.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, ALTURA_MAX_CAIXA)}px`;
  }, [texto]);

  const novoChat = () => { setAtual(null); setErro(null); setTexto(''); caixa.current?.focus(); };
  const apagar = (id: string) => { setConversas((l) => l.filter((c) => c.id !== id)); if (id === atual) setAtual(null); };
  const escolherModelo = (v: string) => { setModelo(v); try { localStorage.setItem(GUARDA_MODELO, v); } catch { /* navegador sem armazenamento */ } };

  const enviar = async (pergunta?: string) => {
    const q = (pergunta ?? texto).trim();
    if (!q || pensando || !estado?.pronto) return;
    const id = atual || novoId();
    const novas: Msg[] = [...msgs, { role: 'user', content: q }];
    const gravar = (lista: Msg[]) => setConversas((cs) => [{ id, titulo: tituloDe(lista), msgs: lista, em: Date.now() }, ...cs.filter((c) => c.id !== id)]);
    gravar(novas); setAtual(id); setTexto(''); setPensando(true); setErro(null);
    try {
      const r = await post('/api/agente', { modelo, mensagens: novas.map((m) => ({ role: m.role, content: m.content })) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setErro(j.error === 'NO_AI_KEY' ? 'O servidor não tem chave de IA no .env.' : j.error || 'O agente não respondeu.'); return; }
      gravar([...novas, { role: 'assistant', content: String(j.resposta || ''), ferramentas: j.ferramentas, modelo: j.modelo, tokens: j.tokens, previas: j.previas }]);
    } catch {
      setErro('Sem conexão com o painel. Tente de novo.');
    } finally {
      setPensando(false);
    }
  };

  const esperar = (ms: number) => new Promise((res) => setTimeout(res, ms));
  const pausaHumana = () => 4_000 + Math.random() * 7_000; // 4 a 11s entre contas — igual ao Duplicar

  // Só aqui a campanha sobe de verdade — depois do clique humano no cartão da prévia. A IA nunca chama
  // isto. Uma conta por vez, com pausa humanizada entre cada (nunca todas no mesmo instante).
  const confirmarPlano = async (planoId: number, totalItens: number) => {
    if (executando.has(planoId) || planosFeitos[planoId]) return;
    setExecutando((s) => new Set(s).add(planoId));
    const itens: ItemResultado[] = [];
    for (let i = 0; i < totalItens; i++) {
      if (i > 0) await esperar(pausaHumana());
      try {
        const r = await post('/api/agente/executar', { plano_id: planoId, index: i });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { setErro(j.error || 'Não consegui subir uma das campanhas.'); itens.push({ customer_id: '', nome: `item ${i + 1}`, ok: false, erro: j.error || 'erro' }); continue; }
        itens.push(j.resultado as ItemResultado);
      } catch {
        setErro('Sem conexão com o painel ao confirmar.');
        itens.push({ customer_id: '', nome: `item ${i + 1}`, ok: false, erro: 'sem conexão' });
      }
      setPlanosFeitos((p) => ({ ...p, [planoId]: { itens: [...itens] } }));
    }
    setExecutando((s) => { const n = new Set(s); n.delete(planoId); return n; });
  };

  const totalTokens = msgs.reduce((t, m) => t + (m.tokens ? m.tokens.entrada + m.tokens.saida : 0), 0);

  const caixaDeTexto = (
    <div className="w-full">
      <div className="rounded-3xl bg-[#343D55] border border-white/10 px-4 pt-3 pb-2 focus-within:border-white/20 transition-colors">
        <textarea ref={caixa} value={texto} onChange={(e) => setTexto(e.target.value)} rows={msgs.length ? 1 : 2} disabled={!estado?.pronto}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); enviar(); } }}
          placeholder={estado?.pronto ? 'Pergunte ao agente… ex.: dash Frequência, vou subir 4 contas' : 'Agente sem chave de IA no servidor'}
          className="w-full resize-none bg-transparent text-[15px] text-zinc-100 placeholder:text-zinc-500 outline-none disabled:opacity-50" />
        <div className="flex items-center gap-2 pt-1">
          <span className="text-[11px] text-zinc-500 px-2 py-1 rounded-full border border-white/10">só leitura</span>
          <div className="flex-1" />
          {!!estado?.modelos.length && (
            <select value={modelo} onChange={(e) => escolherModelo(e.target.value)} aria-label="Modelo da IA"
              className="bg-transparent text-xs text-zinc-300 hover:text-white outline-none cursor-pointer max-w-[220px]">
              {estado.modelos.map((m) => <option key={m.id} value={m.id} className="bg-[#343D55]">{m.ia} · {m.nome}</option>)}
            </select>
          )}
          <button onClick={() => enviar()} disabled={!texto.trim() || pensando || !estado?.pronto} aria-label="Enviar"
            className="w-9 h-9 rounded-full bg-[#E4E6EB] text-[#161D31] flex items-center justify-center disabled:opacity-30 cursor-pointer hover:bg-white transition-colors">
            <ArrowUp className="w-4.5 h-4.5" />
          </button>
        </div>
      </div>
      <p className="text-center text-[11px] text-zinc-600 mt-2">
        {estado?.saldo && <span className={estado.saldo.disponivel ? '' : 'text-amber-400'}>Saldo DeepSeek: {estado.saldo.moeda === 'USD' ? 'US$' : estado.saldo.moeda} {estado.saldo.total.toFixed(2)}{!estado.saldo.disponivel && ' (sem saldo)'} · </span>}
        {msgs.length > 0 && <span>{fmtTokens(totalTokens)} tokens nesta conversa · </span>}
        O agente consulta os dados reais do painel. Confira antes de agir.
      </p>
    </div>
  );

  return (
    <div className="flex flex-col h-full">
      <TopBar title="Agente" subtitle="Um chat para a operação inteira" showDateFilter={false} />
      <div className="flex flex-1 min-h-0">
        {/* Conversas recentes (como a coluna do ChatGPT). Ficam só neste navegador. */}
        <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-white/6 p-3 gap-1 overflow-y-auto">
          <button onClick={novoChat} className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-zinc-200 hover:bg-white/5 cursor-pointer">
            <Plus className="w-4 h-4" /> Novo chat
          </button>
          {conversas.length > 0 && <p className="px-3 pt-4 pb-1 text-[11px] font-semibold text-zinc-500">Recentes</p>}
          {conversas.map((c) => (
            <div key={c.id} className={`group flex items-center rounded-lg ${c.id === atual ? 'bg-white/8' : 'hover:bg-white/5'}`}>
              <button onClick={() => { setAtual(c.id); setErro(null); }} className="flex-1 min-w-0 flex items-center gap-2 px-3 py-2 text-left text-[13px] text-zinc-300 cursor-pointer">
                <MessageSquare className="w-3.5 h-3.5 shrink-0 text-zinc-500" /><span className="truncate">{c.titulo}</span>
              </button>
              <button onClick={() => apagar(c.id)} aria-label="Apagar conversa" className="opacity-0 group-hover:opacity-100 px-2 text-zinc-500 hover:text-red-400 cursor-pointer">
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </aside>

        <main className="flex-1 min-w-0 flex flex-col">
          {estado && !estado.pronto && (
            <div className="m-4 rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-sm text-zinc-200 space-y-1">
              <p className="font-semibold">O agente ainda não tem chave de IA.</p>
              <p className="text-zinc-400 text-xs">Por segurança a chave não é colada aqui. Ela vai no arquivo .env do servidor (DEEPSEEK_API_KEY). Depois, publique o painel de novo.</p>
            </div>
          )}

          {!msgs.length ? (
            <div className="flex-1 overflow-y-auto flex flex-col items-center justify-center px-4 py-10">
              <div className="w-full max-w-3xl space-y-8">
                <h1 className="text-center text-2xl md:text-3xl font-semibold text-zinc-100">No que vamos trabalhar?</h1>
                {caixaDeTexto}
                {erro && <p className="text-sm text-red-400 text-center">{erro}</p>}
                <div className="space-y-3">
                  <p className="text-sm font-medium text-zinc-300">Veja o que o agente pode fazer</p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {CARTOES.map(({ icone: Icone, titulo, texto: t }) => (
                      <button key={titulo} onClick={() => enviar(titulo)} disabled={!estado?.pronto || pensando}
                        className="text-left rounded-2xl border border-white/10 bg-[#283046] hover:border-white/25 p-4 space-y-2 cursor-pointer disabled:opacity-40 transition-colors">
                        <div className="flex items-center justify-between">
                          <Icone className="w-5 h-5 text-[#E4E6EB]" />
                          <span className="text-[11px] px-2.5 py-1 rounded-full bg-white/8 text-zinc-300">Experimentar</span>
                        </div>
                        <p className="text-sm font-medium text-zinc-100">{titulo}</p>
                        <p className="text-xs text-zinc-500">{t}</p>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 overflow-y-auto px-4 py-6">
                <div className="max-w-3xl mx-auto space-y-6">
                  {msgs.map((m, i) => m.role === 'user' ? (
                    <div key={i} className="flex justify-end">
                      <p className="max-w-[80%] rounded-3xl bg-[#343D55] px-4 py-2.5 text-[15px] text-zinc-100 whitespace-pre-wrap">{m.content}</p>
                    </div>
                  ) : (
                    <div key={i} className="flex gap-3">
                      <Bot className="w-5 h-5 text-[#E4E6EB] shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1 text-[15px] text-zinc-200 leading-relaxed">
                        <Markdown texto={m.content} />
                        {(!!m.ferramentas?.length || m.tokens) && (
                          <p className="mt-2 text-[11px] text-zinc-600 flex flex-wrap items-center gap-x-2 gap-y-1">
                            {!!m.ferramentas?.length && <span className="inline-flex items-center gap-1"><Wrench className="w-3 h-3" /> consultou: {[...new Set(m.ferramentas.map((f) => NOME_FERRAMENTA[f.nome] || f.nome))].join(', ')}</span>}
                            {m.ferramentas?.some((f) => !f.ok) && <span className="text-amber-400">alguma consulta falhou</span>}
                            {m.tokens && <span>· {fmtTokens(m.tokens.entrada + m.tokens.saida)} tokens · {m.modelo}</span>}
                          </p>
                        )}
                        {m.previas?.map((p, pi) => p.plano_id == null ? (
                          <div key={pi} className="mt-3 rounded-2xl border border-red-500/30 bg-red-500/5 p-4 text-sm text-zinc-200">
                            Nenhum item ficou pronto para subir nesta prévia — veja os avisos acima.
                          </div>
                        ) : (
                          <div key={pi} className="mt-3 rounded-2xl border border-white/10 bg-[#283046] p-4 space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              <p className="text-sm font-medium text-zinc-100">{TIPO_ROTULO[p.tipo]} · {p.produto}</p>
                              <span className="text-[11px] px-2 py-0.5 rounded-full bg-white/8 text-zinc-300">prévia #{p.plano_id}</span>
                            </div>
                            <div className="space-y-1.5">
                              {p.itens.map((it, ii) => (
                                <div key={ii} className="flex items-center justify-between text-xs rounded-lg bg-black/20 px-3 py-2">
                                  <span className="text-zinc-300 truncate">{it.conta} <span className="text-zinc-500">· {it.nome}</span> <span className="text-zinc-500">· {it.qtd_criativos} criativo(s)</span></span>
                                  <span className={it.pronto ? 'text-emerald-400' : 'text-amber-400'}>{it.pronto ? (it.aviso || 'pronto') : it.aviso || 'bloqueado'}</span>
                                </div>
                              ))}
                            </div>
                            {!!p.avisos_da_campanha_modelo.length && <p className="text-[11px] text-amber-400">{p.avisos_da_campanha_modelo.join(' · ')}</p>}
                            {planosFeitos[p.plano_id] && planosFeitos[p.plano_id] !== 'erro' ? (
                              <div className="text-xs text-zinc-300 space-y-1">
                                {(() => { const itens = (planosFeitos[p.plano_id] as ResultadoExecucao).itens; const ok = itens.filter((r) => r.ok).length; return (
                                  <p className="font-medium text-emerald-400">{ok} campanha(s) criada(s), PAUSADA(s){itens.length - ok ? `, ${itens.length - ok} falha(s)` : ''}{executando.has(p.plano_id) ? ` — subindo (${itens.length}/${p.pronto_para_subir})…` : ''}.</p>
                                ); })()}
                                {(planosFeitos[p.plano_id] as ResultadoExecucao).itens.map((r, ri) => (
                                  <p key={ri} className={r.ok ? 'text-zinc-400' : 'text-amber-400'}>{r.nome}{r.ok ? ` → criada (${r.campaign_id})` : ` → ${r.erro}`}</p>
                                ))}
                              </div>
                            ) : (
                              <button onClick={() => confirmarPlano(p.plano_id as number, p.pronto_para_subir)} disabled={executando.has(p.plano_id) || !p.pronto_para_subir}
                                className="w-full rounded-xl bg-[#E4E6EB] text-[#161D31] text-sm font-medium py-2 disabled:opacity-40 cursor-pointer hover:bg-white transition-colors">
                                {executando.has(p.plano_id) ? 'Subindo…' : `Confirmar e subir ${p.pronto_para_subir} campanha(s)`}
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                  {pensando && (
                    <div className="flex gap-3 items-center text-zinc-500 text-sm">
                      <Bot className="w-5 h-5 text-[#E4E6EB]" />
                      <span className="flex gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-bounce" />
                        <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-bounce [animation-delay:150ms]" />
                        <span className="w-1.5 h-1.5 rounded-full bg-zinc-500 animate-bounce [animation-delay:300ms]" />
                      </span>
                      consultando o painel
                    </div>
                  )}
                  {erro && <p className="text-sm text-red-400 pl-8">{erro}</p>}
                  <div ref={fim} />
                </div>
              </div>
              <div className="px-4 pb-4 pt-2">
                <div className="max-w-3xl mx-auto">{caixaDeTexto}</div>
              </div>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
