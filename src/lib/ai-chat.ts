/**
 * Chat de IA por produto, com provedor à escolha: DeepSeek, OpenAI (ChatGPT), Claude ou Gemini.
 * Todos falam o formato "chat/completions" da OpenAI, menos o Claude (SDK próprio).
 * Chaves em kv_config (<PROVEDOR>_API_KEY) — gravadas pela tela, nunca voltam pro navegador.
 * O provedor em uso fica em kv_config IA_PROVEDOR. Nunca mandamos dado pessoal de cliente: só números.
 */
import Anthropic from '@anthropic-ai/sdk';
import { d1Query } from './d1';
import { AI_MODEL, getAnthropicKey, saveAnthropicKey } from './ai';

export type Provedor = 'deepseek' | 'openai' | 'claude' | 'gemini';
export const PROVEDORES: Record<Provedor, { nome: string; modelo: string; kv: string; prefixo: string; base: string; onde: string; custo: string }> = {
  deepseek: { nome: 'DeepSeek', modelo: 'deepseek-chat', kv: 'DEEPSEEK_API_KEY', prefixo: 'sk-', base: 'https://api.deepseek.com/chat/completions', onde: 'platform.deepseek.com → API keys', custo: 'centavos por pergunta' },
  openai: { nome: 'OpenAI (ChatGPT)', modelo: 'gpt-4o-mini', kv: 'OPENAI_API_KEY', prefixo: 'sk-', base: 'https://api.openai.com/v1/chat/completions', onde: 'platform.openai.com → API keys (é separado do plano Plus)', custo: 'centavos por pergunta (gpt-4o-mini)' },
  claude: { nome: 'Claude (Anthropic)', modelo: AI_MODEL, kv: 'ANTHROPIC_API_KEY', prefixo: 'sk-ant-', base: '', onde: 'console.anthropic.com → API keys', custo: 'a mesma chave da IA & Recomendações' },
  gemini: { nome: 'Gemini (Google)', modelo: 'gemini-2.0-flash', kv: 'GEMINI_API_KEY', prefixo: 'AIza', base: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions', onde: 'aistudio.google.com → Get API key', custo: 'tem cota grátis por dia' },
};
export type ChatMsg = { role: 'user' | 'assistant'; content: string };

const cache = new Map<string, { value: string | null; at: number }>();
async function lerKv(key: string): Promise<string | null> {
  const c = cache.get(key);
  if (c && Date.now() - c.at < 60_000) return c.value;
  const rows = await d1Query('SELECT value FROM kv_config WHERE key = ?', [key]);
  const v = rows[0]?.value ? String(rows[0].value) : null;
  cache.set(key, { value: v, at: Date.now() });
  return v;
}
async function gravarKv(key: string, value: string) {
  await d1Query('INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)', [key, value]);
  cache.delete(key);
}

export async function getChave(p: Provedor): Promise<string | null> {
  if (p === 'claude') return getAnthropicKey();
  const env = process.env[PROVEDORES[p].kv];
  if (env) return env;
  return lerKv(PROVEDORES[p].kv);
}
export async function salvarChave(p: Provedor, key: string) {
  if (p === 'claude') return saveAnthropicKey(key);
  return gravarKv(PROVEDORES[p].kv, key);
}
export async function getProvedor(): Promise<Provedor> {
  const v = await lerKv('IA_PROVEDOR');
  return v && v in PROVEDORES ? (v as Provedor) : 'deepseek';
}
export async function setProvedor(p: Provedor) { await gravarKv('IA_PROVEDOR', p); }

/** Compatível com DeepSeek, OpenAI e Gemini (endpoint OpenAI). */
async function chatCompat(p: Provedor, key: string, system: string, messages: ChatMsg[], maxTokens: number): Promise<string> {
  const cfg = PROVEDORES[p];
  const res = await fetch(cfg.base, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
    body: JSON.stringify({ model: cfg.modelo, max_tokens: maxTokens, temperature: 0.3, messages: [{ role: 'system', content: system }, ...messages] }),
    signal: AbortSignal.timeout(60_000),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j?.error?.message || `${cfg.nome} HTTP ${res.status}`);
  return String(j?.choices?.[0]?.message?.content || '');
}
async function chatClaude(key: string, system: string, messages: ChatMsg[], maxTokens: number): Promise<string> {
  const client = new Anthropic({ apiKey: key });
  const res = await client.messages.create({ model: AI_MODEL, max_tokens: maxTokens, system, messages });
  return res.content.map((c: any) => c.text ?? '').join('');
}

export async function testarChave(p: Provedor, key: string) {
  const r = p === 'claude' ? await chatClaude(key, 'Responda só: ok', [{ role: 'user', content: 'ok' }], 5) : await chatCompat(p, key, 'Responda só: ok', [{ role: 'user', content: 'ok' }], 5);
  if (!r) throw new Error('resposta vazia');
}

/** Chat livre (texto) com o provedor escolhido. Devolve também qual modelo respondeu. */
export async function chatIA(system: string, messages: ChatMsg[], maxTokens = 1500): Promise<{ texto: string; modelo: string }> {
  const p = await getProvedor();
  const key = await getChave(p);
  if (!key) throw new Error('NO_AI_KEY');
  const texto = p === 'claude' ? await chatClaude(key, system, messages, maxTokens) : await chatCompat(p, key, system, messages, maxTokens);
  return { texto, modelo: PROVEDORES[p].modelo };
}
