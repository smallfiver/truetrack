/**
 * Laco do agente geral: a IA pede ferramentas, o servidor roda, devolve o resultado e repete até ela
 * responder em texto (ou bater MAX_VOLTAS). Claude pelo SDK; OpenAI, DeepSeek e Gemini pelo formato
 * chat/completions com "tools". Chave só do .env (lib/agente/chave.ts).
 */
import Anthropic from '@anthropic-ai/sdk';
import { configDoAgente, type ConfigAgente } from './chave';
import type { Contexto, Ferramenta } from './ferramentas';

export type MsgAgente = { role: 'user' | 'assistant'; content: string };
// `dados` só vem preenchido para ferramenta de ação (Ferramenta.acao=true): é a prévia pra tela montar
// o cartão de confirmação. Ferramenta de leitura nunca carrega isto — só nome e se deu certo.
export type UsoFerramenta = { nome: string; ok: boolean; dados?: unknown };
export type Tokens = { entrada: number; saida: number };
export type RespostaAgente = { texto: string; modelo: string; ferramentas: UsoFerramenta[]; tokens: Tokens };

const MAX_VOLTAS = 8;
const MAX_TOKENS = 2000;
const MAX_TOKENS_RACIOCINIO = 8000; // modelo que "pensa" gasta tokens no raciocínio antes de responder
const MAX_RESULTADO = 25_000; // caracteres de JSON por ferramenta: o bastante para raciocinar sem estourar o contexto

const SEM_TEXTO = 'Não consegui montar a resposta desta vez. Pode perguntar de novo, de um jeito mais curto?';
const DEMAIS = 'Precisei consultar dados demais nesta pergunta. Pode dividir em perguntas menores?';
const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

type Resultado = { texto: string; erro: boolean };
async function rodarFerramenta(lista: Ferramenta[], nome: string, args: unknown, ctx: Contexto, uso: UsoFerramenta[]): Promise<Resultado> {
  const f = lista.find((x) => x.nome === nome);
  if (!f) { uso.push({ nome, ok: false }); return { texto: JSON.stringify({ erro: `Ferramenta ${nome} não existe.` }), erro: true }; }
  try {
    const r = await f.rodar(args ?? {}, ctx);
    uso.push(f.acao ? { nome, ok: true, dados: r } : { nome, ok: true });
    // Erro do Google pode citar o e-mail de login da conta: nunca vai para a IA.
    const s = JSON.stringify(r).replace(EMAIL, '[e-mail]');
    return { texto: s.length > MAX_RESULTADO ? s.slice(0, MAX_RESULTADO) + '…[cortado: peça um filtro menor]' : s, erro: false };
  } catch (e) {
    uso.push({ nome, ok: false });
    return { texto: JSON.stringify({ erro: String((e as Error)?.message || e).replace(EMAIL, '[e-mail]').slice(0, 200) }), erro: true };
  }
}

async function lacoClaude(cfg: ConfigAgente, system: string, msgs: MsgAgente[], lista: Ferramenta[], ctx: Contexto): Promise<RespostaAgente> {
  const client = new Anthropic({ apiKey: cfg.chave });
  const tools = lista.map((f) => ({ name: f.nome, description: f.descricao, input_schema: f.parametros }));
  const conversa: Anthropic.MessageParam[] = msgs.map((m) => ({ role: m.role, content: m.content }));
  const uso: UsoFerramenta[] = [];
  const tokens: Tokens = { entrada: 0, saida: 0 };
  for (let volta = 0; volta < MAX_VOLTAS; volta++) {
    const res = await client.messages.create({ model: cfg.modelo, max_tokens: MAX_TOKENS, system, tools, messages: conversa });
    tokens.entrada += res.usage?.input_tokens || 0;
    tokens.saida += res.usage?.output_tokens || 0;
    const pedidos = res.content.filter((c): c is Anthropic.ToolUseBlock => c.type === 'tool_use');
    if (res.stop_reason !== 'tool_use' || !pedidos.length) {
      const texto = res.content.map((c) => (c.type === 'text' ? c.text : '')).join('').trim();
      return { texto: texto || SEM_TEXTO, modelo: cfg.modelo, ferramentas: uso, tokens };
    }
    conversa.push({ role: 'assistant', content: res.content });
    const resultados = await Promise.all(pedidos.map(async (p) => {
      const r = await rodarFerramenta(lista, p.name, p.input, ctx, uso);
      return { type: 'tool_result' as const, tool_use_id: p.id, content: r.texto, is_error: r.erro };
    }));
    conversa.push({ role: 'user', content: resultados });
  }
  return { texto: DEMAIS, modelo: cfg.modelo, ferramentas: uso, tokens };
}

async function lacoCompat(cfg: ConfigAgente, system: string, msgs: MsgAgente[], lista: Ferramenta[], ctx: Contexto): Promise<RespostaAgente> {
  const tools = lista.map((f) => ({ type: 'function', function: { name: f.nome, description: f.descricao, parameters: f.parametros } }));
  const conversa: any[] = [{ role: 'system', content: system }, ...msgs];
  const uso: UsoFerramenta[] = [];
  const tokens: Tokens = { entrada: 0, saida: 0 };
  const maxTokens = /reasoner/.test(cfg.modelo) ? MAX_TOKENS_RACIOCINIO : MAX_TOKENS;
  for (let volta = 0; volta < MAX_VOLTAS; volta++) {
    const r = await fetch(cfg.cfg.base, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.chave}` },
      body: JSON.stringify({ model: cfg.modelo, max_tokens: maxTokens, temperature: 0.2, messages: conversa, tools }),
      signal: AbortSignal.timeout(60_000),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.error?.message || `${cfg.cfg.nome} HTTP ${r.status}`);
    tokens.entrada += Number(j?.usage?.prompt_tokens) || 0;
    tokens.saida += Number(j?.usage?.completion_tokens) || 0;
    const msg = j?.choices?.[0]?.message || {};
    const pedidos: any[] = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
    if (!pedidos.length) return { texto: String(msg.content || '').trim() || SEM_TEXTO, modelo: cfg.modelo, ferramentas: uso, tokens };
    // DeepSeek Reasoner exige o raciocínio de volta enquanto a mesma pergunta usa ferramentas.
    conversa.push({ role: 'assistant', content: msg.content || null, tool_calls: pedidos, ...(msg.reasoning_content ? { reasoning_content: msg.reasoning_content } : {}) });
    for (const p of pedidos) {
      let args: unknown = {};
      try { args = JSON.parse(p.function?.arguments || '{}'); } catch { /* argumentos inválidos: a ferramenta recebe vazio */ }
      conversa.push({ role: 'tool', tool_call_id: p.id, content: (await rodarFerramenta(lista, String(p.function?.name), args, ctx, uso)).texto });
    }
  }
  return { texto: DEMAIS, modelo: cfg.modelo, ferramentas: uso, tokens };
}

/**
 * Roda uma pergunta do agente com o modelo escolhido na tela ("provedor:modelo"; fora da lista vale o
 * padrão). Erro 'NO_AI_KEY' quando o .env não tem chave de nenhuma IA.
 */
export async function rodarAgente(system: string, msgs: MsgAgente[], lista: Ferramenta[], ctx: Contexto, escolhido?: string | null): Promise<RespostaAgente> {
  const cfg = configDoAgente(escolhido);
  if (!cfg) throw new Error('NO_AI_KEY');
  return cfg.provedor === 'claude' ? lacoClaude(cfg, system, msgs, lista, ctx) : lacoCompat(cfg, system, msgs, lista, ctx);
}
