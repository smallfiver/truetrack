import { createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'crypto';
import { d1Query } from './d1';

/**
 * Login próprio do TrueTrack, no D1 (tabela upfiy_users). Substitui o Supabase Auth.
 *
 * Sessão = cookie httpOnly assinado com HMAC (SESSION_SECRET). O navegador
 * manda o cookie sozinho em toda chamada same-origin, então as rotas não
 * precisam de header Authorization.
 */

export const SESSION_COOKIE = 'upfiy_session';
const SESSION_DAYS = 30;

function secret(): string {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) throw new Error('SESSION_SECRET ausente ou curto demais (mínimo 32 caracteres).');
  return s;
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64);
  return `${salt.toString('hex')}:${hash.toString('hex')}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [saltHex, hashHex] = String(stored || '').split(':');
  if (!saltHex || !hashHex) return false;
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(password, Buffer.from(saltHex, 'hex'), expected.length);
  return timingSafeEqual(expected, actual);
}

function sign(payload: string): string {
  return createHmac('sha256', secret()).update(payload).digest('base64url');
}

export function createSessionToken(userId: string): { token: string; maxAge: number } {
  const maxAge = SESSION_DAYS * 24 * 60 * 60;
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + maxAge * 1000 })).toString('base64url');
  return { token: `${payload}.${sign(payload)}`, maxAge };
}

function readToken(token: string | undefined | null): string | null {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const { uid, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8'));
    if (!uid || typeof exp !== 'number' || exp < Date.now()) return null;
    return uid;
  } catch {
    return null;
  }
}

function cookieFrom(request: Request): string | null {
  const header = request.headers.get('cookie') || '';
  const match = header.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE}=([^;]+)`));
  return match ? decodeURIComponent(match[1]) : null;
}

export type SessionUser = {
  id: string;
  email: string;
  user_metadata: { name: string; company_name: string };
};

export async function findUserByEmail(email: string) {
  const rows = await d1Query('SELECT * FROM upfiy_users WHERE email = ?', [email.trim().toLowerCase()]);
  return rows[0] || null;
}

export async function findUserById(id: string) {
  const rows = await d1Query('SELECT * FROM upfiy_users WHERE id = ?', [id]);
  return rows[0] || null;
}

export async function countUsers(): Promise<number> {
  const rows = await d1Query('SELECT COUNT(*) AS n FROM upfiy_users');
  return Number(rows[0]?.n || 0);
}

export async function createUser(input: { email: string; password: string; name: string; company_name?: string }) {
  const id = randomUUID();
  await d1Query(
    'INSERT INTO upfiy_users (id, email, name, company_name, password_hash) VALUES (?, ?, ?, ?, ?)',
    [id, input.email.trim().toLowerCase(), input.name.trim(), (input.company_name || '').trim(), hashPassword(input.password)]
  );
  return id;
}

export function toSessionUser(row: any): SessionUser {
  return {
    id: row.id,
    email: row.email,
    user_metadata: { name: row.name || '', company_name: row.company_name || '' },
  };
}

// LOGIN EM MEMÓRIA — toda rota começava com `SELECT * FROM upfiy_users` (~0,2 s de rede), e uma tela dispara 10–20 rotas
// de uma vez. O usuário fica guardado por 60 s por id de sessão; pedidos que chegam juntos dividem a mesma leitura.
// A assinatura e a validade do cookie continuam conferidas em TODO pedido (readToken): só a leitura do cadastro é poupada.
// Logout, troca de senha e alteração de perfil chamam esquecerUsuario(). Usuário apagado direto no banco sai em até 60 s.
const TTL_USUARIO_MS = 60_000;
const usuarios = new Map<string, { at: number; p: Promise<SessionUser | null> }>();

/** Esquece o usuário guardado: a próxima rota lê o cadastro no D1 de novo. */
export function esquecerUsuario(uid: string | null | undefined): void {
  if (uid) usuarios.delete(uid);
}

/** Id do usuário do cookie (assinatura e validade conferidas), sem ir ao banco. */
export function idDaSessao(request: Request): string | null {
  return readToken(cookieFrom(request));
}

/** Usuário logado a partir do cookie da requisição, ou null. */
export async function getSessionUser(request: Request): Promise<SessionUser | null> {
  const uid = readToken(cookieFrom(request));
  if (!uid) return null;
  let e = usuarios.get(uid);
  if (!e || Date.now() - e.at > TTL_USUARIO_MS) {
    if (usuarios.size > 500) usuarios.clear();
    const nova = { at: Date.now(), p: findUserById(uid).then((row) => (row ? toSessionUser(row) : null)) };
    usuarios.set(uid, nova);
    // "não achei" e erro do banco não ficam guardados: o próximo pedido confere de novo
    const soltar = () => { if (usuarios.get(uid) === nova) usuarios.delete(uid); };
    nova.p.then((u) => { if (!u) soltar(); }, soltar);
    e = nova;
  }
  const u = await e.p;
  return u ? { ...u, user_metadata: { ...u.user_metadata } } : null; // cópia: uma rota não mexe no usuário guardado da outra
}

export function sessionCookieHeader(token: string, maxAge: number): string {
  const secure = process.env.NODE_ENV === 'production' ? '; Secure' : '';
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function clearSessionCookieHeader(): string {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
}
