import { NextRequest, NextResponse, after } from 'next/server';
import { d1Query } from '@/lib/d1';
import { AI_MODEL } from '@/lib/ai';
import { configDoAgente } from '@/lib/agente/chave';
import { FERRAMENTAS_LEITURA, FERRAMENTAS_ACAO } from '@/lib/agente/ferramentas';
import { rodarAgente, type MsgAgente } from '@/lib/agente/loop';
import { SISTEMA_WHATSAPP } from '@/lib/agente/sistema';
import { createSessionToken, findUserByEmail, SESSION_COOKIE } from '@/lib/session';
import { assinaturaValida, ehConfirmo, ehDono, enviarTexto, extrairMensagens, type MsgWA } from '@/lib/whatsapp-agente';

// Agente geral do TrueTrack no WhatsApp (API oficial da Meta, número Warph Digital, app próprio inscrito
// no número — o app ZEUSAP da Warph segue recebendo tudo). Mesmo agente e ferramentas da tela /dashboard/agente.
// Segurança: só aceita POST assinado pela Meta (AGENTE_WA_APP_SECRET) e só atende o número do dono
// (AGENTE_WA_DONO); qualquer outro número é ignorado em silêncio. Subir campanha: a IA só monta a prévia;
// quem executa é o dono responder CONFIRMO (o mesmo /api/agente/executar do clique na tela).
// Variáveis no .env: AGENTE_WA_DONO, AGENTE_WA_USER_EMAIL (login do dono no painel), AGENTE_WA_PHONE_ID,
// AGENTE_WA_TOKEN, AGENTE_WA_APP_SECRET, AGENTE_WA_VERIFY_TOKEN, ANTHROPIC_API_KEY; opcional AGENTE_WA_MODELO.
export const dynamic = 'force-dynamic';

const FERRAMENTAS = [...FERRAMENTAS_LEITURA, ...FERRAMENTAS_ACAO];
const ORIGEM_INTERNA = process.env.APP_INTERNAL_URL || (process.env.NODE_ENV === 'production' ? 'http://127.0.0.1:3100' : 'http://127.0.0.1:3000');
const MAX_MSGS = 16;
const MAX_CHARS = 4000;
const CONVERSA_TTL_MS = 2 * 3600_000; // 2 h parado: começa conversa nova
const COOKIE_TTL_MS = 3600_000;
const MAX_VISTAS = 500;
const pausaHumana = () => 4_000 + Math.random() * 7_000; // 4 a 11 s entre contas — igual à tela
const SO_TEXTO = 'Por enquanto eu só leio texto. Para falar, use o microfone do *teclado* (ditado): a fala vira texto.';

type Cfg = { dono: string; email: string; phoneId: string; token: string; segredo: string; verify: string; modelo: string };
function config(): Cfg | null {
  const e = (k: string) => String(process.env[k] || '').trim();
  const c: Cfg = {
    dono: e('AGENTE_WA_DONO'), email: e('AGENTE_WA_USER_EMAIL'), phoneId: e('AGENTE_WA_PHONE_ID'), token: e('AGENTE_WA_TOKEN'),
    segredo: e('AGENTE_WA_APP_SECRET'), verify: e('AGENTE_WA_VERIFY_TOKEN'), modelo: e('AGENTE_WA_MODELO') || `claude:${AI_MODEL}`,
  };
  return Object.values(c).every(Boolean) ? c : null;
}

// shortcut: conversa, prévia pendente e fila ficam na memória do processo (o painel roda num processo só
// na VPS); um deploy/reinício apaga a conversa e a prévia pendente. Passar para o D1 se isso incomodar.
type Conversa = { msgs: MsgAgente[]; planoId: number | null; at: number };
let conversa: Conversa = { msgs: [], planoId: null, at: 0 };
const vistas = new Set<string>();
let fila: Promise<void> = Promise.resolve();
let cookieCache: { valor: string; ate: number } | null = null;

function conversaAtual(): Conversa {
  if (Date.now() - conversa.at > CONVERSA_TTL_MS) conversa = { msgs: [], planoId: null, at: Date.now() };
  conversa.at = Date.now();
  return conversa;
}

function lembrar(c: Conversa, role: MsgAgente['role'], content: string) {
  c.msgs.push({ role, content: content.slice(0, MAX_CHARS) });
  while (c.msgs.length > MAX_MSGS) c.msgs.shift();
  while (c.msgs.length && c.msgs[0].role !== 'user') c.msgs.shift(); // a conversa da IA começa pela pessoa
}

/** A Meta reenvia o mesmo evento se demorar: cada mensagem é atendida uma vez só. */
function jaVista(id: string): boolean {
  if (vistas.has(id)) return true;
  if (vistas.size >= MAX_VISTAS) vistas.clear();
  vistas.add(id);
  return false;
}

/** Sessão do dono, criada no servidor, para as ferramentas lerem as rotas do painel. Nunca sai do servidor. */
async function cookieDoDono(email: string): Promise<string> {
  if (cookieCache && cookieCache.ate > Date.now()) return cookieCache.valor;
  const u = await findUserByEmail(email);
  if (!u) throw new Error('AGENTE_WA_USER_EMAIL não existe no painel');
  const { token } = createSessionToken(String(u.id));
  cookieCache = { valor: `${SESSION_COOKIE}=${encodeURIComponent(token)}`, ate: Date.now() + COOKIE_TTL_MS };
  return cookieCache.valor;
}

/** Sobe de verdade cada item da prévia, um por vez, pela mesma rota do clique "Confirmar" da tela. */
async function executarPlano(planoId: number, cookie: string): Promise<string> {
  const linha = (await d1Query('SELECT payload FROM upfiy_agente_planos WHERE id = ?', [planoId]))[0];
  let total = 0;
  try { total = JSON.parse(String(linha?.payload)).itens.length; } catch { total = 0; }
  if (!total) return 'Não achei essa prévia. Peça uma nova.';
  const linhas: string[] = [];
  let criadas = 0;
  for (let i = 0; i < total; i++) {
    if (i > 0) await new Promise((r) => setTimeout(r, pausaHumana()));
    const r = await fetch(`${ORIGEM_INTERNA}/api/agente/executar`, {
      method: 'POST', headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ plano_id: planoId, index: i }), cache: 'no-store', signal: AbortSignal.timeout(150_000),
    });
    const j: any = await r.json().catch(() => ({}));
    if (!r.ok) {
      linhas.push(`- item ${i + 1}: ❌ ${j?.error || `erro ${r.status}`}`);
      if (/expirad|já foi executada/i.test(String(j?.error))) break; // prévia inteira inválida: não adianta seguir
      continue;
    }
    const res = j.resultado || {};
    if (res.ok) criadas++;
    linhas.push(res.ok ? `- ✅ ${res.nome} (${res.conta || res.customer_id})` : `- ❌ ${res.nome}: ${res.erro}`);
  }
  return `*${criadas} de ${total} campanha(s) criada(s).* Nascem PAUSADAS: revise antes de ativar.\n${linhas.join('\n')}`;
}

async function atender(m: MsgWA, c: Cfg): Promise<void> {
  const responder = (t: string) => enviarTexto(c.phoneId, c.token, m.from, t);
  if (m.tipo !== 'text' || !m.texto) return responder(SO_TEXTO);
  const conv = conversaAtual();
  const cookie = await cookieDoDono(c.email);

  if (ehConfirmo(m.texto)) {
    const planoId = conv.planoId;
    conv.planoId = null; // uma prévia só sobe uma vez
    if (!planoId) return responder('Não tenho prévia esperando confirmação. Peça a subida primeiro.');
    await responder('Subindo agora, uma conta por vez.');
    const resumo = await executarPlano(planoId, cookie);
    lembrar(conv, 'user', m.texto);
    lembrar(conv, 'assistant', resumo);
    return responder(resumo);
  }

  if (configDoAgente(c.modelo)?.provedor !== 'claude') return responder('Falta a ANTHROPIC_API_KEY no servidor do painel.');
  lembrar(conv, 'user', m.texto);
  try {
    const r = await rodarAgente(SISTEMA_WHATSAPP(), conv.msgs, FERRAMENTAS, { origem: ORIGEM_INTERNA, cookie }, c.modelo);
    const plano = r.ferramentas.map((f) => Number((f.dados as { plano_id?: unknown } | undefined)?.plano_id)).filter((n) => n > 0).pop();
    if (plano) conv.planoId = plano;
    lembrar(conv, 'assistant', r.texto);
    await responder(r.texto);
  } catch (e) {
    if (conv.msgs[conv.msgs.length - 1]?.role === 'user') conv.msgs.pop(); // pergunta sem resposta não fica na conversa
    throw e;
  }
}

async function atenderSemCair(m: MsgWA, c: Cfg): Promise<void> {
  try {
    await atender(m, c);
  } catch (e) {
    console.error('[whatsapp-agente]', String((e as Error)?.message || e).slice(0, 300));
    await enviarTexto(c.phoneId, c.token, m.from, 'A IA não respondeu agora. Tente de novo em instantes.').catch(() => undefined);
  }
}

/** Verificação do webhook pela Meta (handshake). */
export async function GET(request: NextRequest) {
  const c = config();
  const q = request.nextUrl.searchParams;
  if (c && q.get('hub.mode') === 'subscribe' && q.get('hub.verify_token') === c.verify) {
    return new NextResponse(q.get('hub.challenge') || '', { status: 200, headers: { 'content-type': 'text/plain' } });
  }
  return new NextResponse('forbidden', { status: 403 });
}

export async function POST(request: NextRequest) {
  const c = config();
  if (!c) return NextResponse.json({ error: 'agente do WhatsApp não configurado' }, { status: 503 });
  const corpo = await request.text();
  if (!assinaturaValida(corpo, request.headers.get('x-hub-signature-256'), c.segredo)) return NextResponse.json({ error: 'assinatura inválida' }, { status: 401 });
  let payload: unknown;
  try { payload = JSON.parse(corpo); } catch { return NextResponse.json({ ok: true }); }
  const novas = extrairMensagens(payload).filter((m) => m.id && m.phoneId === c.phoneId && ehDono(m.from, c.dono) && !jaVista(m.id));
  // Responde 200 na hora (a Meta reenvia se demorar) e atende depois, uma mensagem por vez, na ordem.
  if (novas.length) {
    after(() => {
      for (const m of novas) fila = fila.then(() => atenderSemCair(m, c));
      return fila;
    });
  }
  return NextResponse.json({ ok: true });
}
