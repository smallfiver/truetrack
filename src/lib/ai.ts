/**
 * Chave da Anthropic (Claude): vem do .env do servidor ou, se não tiver, da
 * kv_config do D1 (gravada pela própria tela do painel — nunca volta pro navegador).
 */
import Anthropic from '@anthropic-ai/sdk';
import { d1Query } from './d1';

export const AI_MODEL = 'claude-sonnet-5';
let cache: { value: string | null; at: number } | null = null;

export async function getAnthropicKey(): Promise<string | null> {
  if (process.env.ANTHROPIC_API_KEY) return process.env.ANTHROPIC_API_KEY;
  if (cache && Date.now() - cache.at < 60_000) return cache.value;
  const rows = await d1Query("SELECT value FROM kv_config WHERE key = 'ANTHROPIC_API_KEY'");
  cache = { value: rows[0]?.value || null, at: Date.now() };
  return cache.value;
}

export async function saveAnthropicKey(key: string) {
  await d1Query(
    "INSERT OR REPLACE INTO kv_config (key, value, updated_at) VALUES ('ANTHROPIC_API_KEY', ?, CURRENT_TIMESTAMP)",
    [key]
  );
  cache = null;
}

export async function testAnthropicKey(key: string) {
  const client = new Anthropic({ apiKey: key });
  await client.messages.create({ model: AI_MODEL, max_tokens: 5, messages: [{ role: 'user', content: 'ok' }] });
}

/** Chama o Claude e devolve o primeiro objeto JSON da resposta. */
export async function askJson<T>(system: string, user: string, maxTokens = 3000): Promise<T> {
  const key = await getAnthropicKey();
  if (!key) throw new Error('NO_AI_KEY');
  const client = new Anthropic({ apiKey: key });
  const res = await client.messages.create({
    model: AI_MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }],
  });
  const text = res.content.map((c: any) => c.text ?? '').join('');
  const m = text.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('A IA não devolveu um JSON válido');
  return JSON.parse(m[0]) as T;
}
