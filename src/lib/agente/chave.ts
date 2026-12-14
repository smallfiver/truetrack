/**
 * Chave de IA do agente geral: SÓ do .env do servidor. Regra do dono (17/10/2026): chave de API nunca
 * fica no banco, nunca vai pro navegador e nunca tem campo de colar na tela.
 *
 * O dono escolhe o MODELO na tela (17/10/2026); só aparecem os modelos das IAs que têm chave no .env.
 * Padrão: AGENTE_PROVEDOR no .env (deepseek | openai | claude | gemini); sem ele, a primeira com chave,
 * nesta ordem. DeepSeek primeiro: é a IA que o dono escolheu.
 */
import { AI_MODEL } from '../ai';

export type ProvedorAgente = 'claude' | 'openai' | 'deepseek' | 'gemini';

type Cfg = { nome: string; env: string; modelos: { id: string; nome: string }[]; base: string };
export const PROVEDORES_AGENTE: Record<ProvedorAgente, Cfg> = {
  deepseek: {
    nome: 'DeepSeek', env: 'DEEPSEEK_API_KEY', base: 'https://api.deepseek.com/chat/completions',
    modelos: [{ id: 'deepseek-chat', nome: 'DeepSeek Chat (rápido)' }, { id: 'deepseek-reasoner', nome: 'DeepSeek Reasoner (pensa mais, mais lento)' }],
  },
  openai: {
    nome: 'ChatGPT', env: 'OPENAI_API_KEY', base: 'https://api.openai.com/v1/chat/completions',
    modelos: [{ id: 'gpt-4o-mini', nome: 'GPT-4o mini (barato)' }, { id: 'gpt-4.1-mini', nome: 'GPT-4.1 mini' }, { id: 'gpt-4.1', nome: 'GPT-4.1' }],
  },
  claude: { nome: 'Claude', env: 'ANTHROPIC_API_KEY', base: '', modelos: [{ id: AI_MODEL, nome: `Claude (${AI_MODEL})` }] },
  gemini: {
    nome: 'Gemini', env: 'GEMINI_API_KEY', base: 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions',
    modelos: [{ id: 'gemini-2.0-flash', nome: 'Gemini 2.0 Flash' }],
  },
};
const ORDEM: ProvedorAgente[] = ['deepseek', 'openai', 'claude', 'gemini'];

export type ConfigAgente = { provedor: ProvedorAgente; chave: string; cfg: Cfg; modelo: string };
/** Modelo que a tela pode mostrar: id = "provedor:modelo". Nunca leva chave. */
export type OpcaoModelo = { id: string; nome: string; ia: string };

function chaveDe(p: ProvedorAgente): string {
  return String(process.env[PROVEDORES_AGENTE[p].env] || '').trim();
}

/** IAs com chave no .env, com a padrão (AGENTE_PROVEDOR) primeiro. */
function provedoresComChave(): ProvedorAgente[] {
  const pedido = String(process.env.AGENTE_PROVEDOR || '').trim().toLowerCase() as ProvedorAgente;
  const ordem = pedido in PROVEDORES_AGENTE ? [pedido, ...ORDEM.filter((p) => p !== pedido)] : ORDEM;
  return ordem.filter((p) => chaveDe(p));
}

/** Lista para o seletor da tela. A primeira é a padrão. */
export function modelosDisponiveis(): OpcaoModelo[] {
  return provedoresComChave().flatMap((p) =>
    PROVEDORES_AGENTE[p].modelos.map((m) => ({ id: `${p}:${m.id}`, nome: m.nome, ia: PROVEDORES_AGENTE[p].nome })));
}

/**
 * Provedor, chave e modelo em uso, ou null se o .env não tem nenhuma chave. `escolhido` vem da tela
 * ("provedor:modelo"); fora da lista permitida, vale a padrão. A chave nunca sai do servidor.
 */
export function configDoAgente(escolhido?: string | null): ConfigAgente | null {
  const lista = modelosDisponiveis();
  if (!lista.length) return null;
  const op = lista.find((m) => m.id === escolhido) || lista[0];
  const [provedor, ...resto] = op.id.split(':') as [ProvedorAgente, ...string[]];
  return { provedor, chave: chaveDe(provedor), cfg: PROVEDORES_AGENTE[provedor], modelo: resto.join(':') };
}

/** Saldo da DeepSeek (dinheiro, não tokens). null se não tem chave ou a consulta falhou. */
export async function saldoDeepSeek(): Promise<{ moeda: string; total: number; disponivel: boolean } | null> {
  const chave = chaveDe('deepseek');
  if (!chave) return null;
  try {
    const r = await fetch('https://api.deepseek.com/user/balance', { headers: { authorization: `Bearer ${chave}` }, signal: AbortSignal.timeout(10_000) });
    if (!r.ok) return null;
    const j: any = await r.json();
    const b = (j?.balance_infos || []).find((x: any) => x.currency === 'USD') || j?.balance_infos?.[0];
    if (!b) return null;
    return { moeda: String(b.currency), total: Number(b.total_balance) || 0, disponivel: !!j.is_available };
  } catch {
    return null;
  }
}
