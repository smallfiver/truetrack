import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { modelosDisponiveis, saldoDeepSeek } from '@/lib/agente/chave';
import { FERRAMENTAS_LEITURA, FERRAMENTAS_ACAO } from '@/lib/agente/ferramentas';
import { rodarAgente, type MsgAgente } from '@/lib/agente/loop';
import { SISTEMA } from '@/lib/agente/sistema';

// Agente geral do TrueTrack (tela /dashboard/agente). Lê métricas, campanhas, contas, contas livres
// por dash e fila do dia — e agora (Etapa 2, 18/10) também monta PRÉVIA de subida de campanha (padrão,
// teste de qualificação, validação). A prévia nunca cria nada: a tela mostra o cartão e só o clique em
// "Confirmar" chama /api/agente/executar. Chave da IA só no .env do servidor; esta rota nunca devolve
// chave nem pedaço dela.
export const maxDuration = 120;
const FERRAMENTAS = [...FERRAMENTAS_LEITURA, ...FERRAMENTAS_ACAO];

const MAX_MSGS = 16;
const MAX_CHARS = 4000;
const POR_MINUTO = 6; // perguntas por pessoa por minuto: cada uma pode rodar várias voltas pagas da IA
const JANELA_MS = 60_000;

// Endereço interno fixo do próprio painel (nunca o Host da requisição, que dá para falsificar).
// Produção: deploy/upfiy.service escuta em 127.0.0.1:3100.
const ORIGEM_INTERNA = process.env.APP_INTERNAL_URL || (process.env.NODE_ENV === 'production' ? 'http://127.0.0.1:3100' : 'http://127.0.0.1:3000');

// Limite simples em memória (o painel roda num processo só, na VPS).
const pedidos = new Map<string, number[]>();
const rodando = new Set<string>();
function liberado(quem: string): boolean {
  const agora = Date.now();
  const recentes = (pedidos.get(quem) || []).filter((t) => agora - t < JANELA_MS);
  if (recentes.length >= POR_MINUTO || rodando.has(quem)) return false;
  pedidos.set(quem, [...recentes, agora]);
  return true;
}

function lerMensagens(bruto: unknown): MsgAgente[] {
  if (!Array.isArray(bruto)) return [];
  return bruto
    .filter((m: any) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-MAX_MSGS)
    .map((m: any) => ({ role: m.role, content: String(m.content).slice(0, MAX_CHARS) }));
}

/** GET: se o agente está pronto, os modelos que a tela pode escolher (o 1º é o padrão) e o saldo da DeepSeek. Nunca a chave. */
export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const modelos = modelosDisponiveis();
  return NextResponse.json({ pronto: modelos.length > 0, modelos, saldo: await saldoDeepSeek() });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const mensagens = lerMensagens(body.mensagens);
  // A conversa da IA precisa começar pela pessoa e terminar numa pergunta.
  while (mensagens.length && mensagens[0].role !== 'user') mensagens.shift();
  if (!mensagens.length || mensagens[mensagens.length - 1].role !== 'user') return NextResponse.json({ error: 'Mande uma pergunta.' }, { status: 400 });

  const quem = String(user.id ?? user.email ?? 'anon');
  if (!liberado(quem)) return NextResponse.json({ error: 'Calma: espere a resposta anterior ou um minuto antes de perguntar de novo.' }, { status: 429 });
  rodando.add(quem);

  const ctx = { origem: ORIGEM_INTERNA, cookie: request.headers.get('cookie') || '' };
  try {
    const escolhido = typeof body.modelo === 'string' ? body.modelo.slice(0, 80) : null;
    const r = await rodarAgente(SISTEMA(), mensagens, FERRAMENTAS, ctx, escolhido);
    // previas: só as ferramentas de ação (subir_campanha_*) carregam `dados` — é o plano pro cartão de confirmação.
    const previas = r.ferramentas.filter((f) => f.dados).map((f) => f.dados);
    return NextResponse.json({ ok: true, resposta: r.texto, modelo: r.modelo, ferramentas: r.ferramentas, tokens: r.tokens, previas });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg === 'NO_AI_KEY') return NextResponse.json({ error: 'NO_AI_KEY' }, { status: 400 });
    console.error('[agente]', msg.slice(0, 300));
    return NextResponse.json({ error: 'A IA não respondeu agora. Tente de novo em instantes.' }, { status: 502 });
  } finally {
    rodando.delete(quem);
  }
}
