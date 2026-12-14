/**
 * Chave pessoal do conector MCP (uma por pessoa do time). Guardada só como hash SHA-256; a chave em si aparece uma vez na tela.
 * shortcut: chave no endereço do conector em vez de OAuth; trocar por OAuth se o conector for aberto para fora da empresa.
 */
import { createHash, randomBytes } from 'crypto';
import { d1Query } from '../d1';
import { findUserById, toSessionUser, type SessionUser } from '../session';

const hash = (chave: string) => createHash('sha256').update(chave).digest('hex');
const tabela = () => d1Query(
  `CREATE TABLE IF NOT EXISTS upfiy_mcp_chaves (user_id TEXT PRIMARY KEY, chave_hash TEXT NOT NULL UNIQUE, criada_em TEXT DEFAULT CURRENT_TIMESTAMP, usada_em TEXT)`);

/** Gera (ou troca) a chave da pessoa. A antiga para de funcionar na hora. */
export async function novaChave(userId: string): Promise<string> {
  await tabela();
  const chave = randomBytes(24).toString('base64url');
  await d1Query(
    `INSERT INTO upfiy_mcp_chaves (user_id, chave_hash) VALUES (?, ?)
     ON CONFLICT(user_id) DO UPDATE SET chave_hash = excluded.chave_hash, criada_em = CURRENT_TIMESTAMP, usada_em = NULL`,
    [userId, hash(chave)]);
  return chave;
}

export async function usuarioDaChave(chave: string): Promise<SessionUser | null> {
  if (!/^[\w-]{20,64}$/.test(chave)) return null;
  await tabela();
  const r = await d1Query('SELECT user_id FROM upfiy_mcp_chaves WHERE chave_hash = ?', [hash(chave)]);
  if (!r[0]) return null;
  const u = await findUserById(String(r[0].user_id));
  if (!u) return null;
  d1Query('UPDATE upfiy_mcp_chaves SET usada_em = CURRENT_TIMESTAMP WHERE user_id = ?', [String(r[0].user_id)]).catch(() => {});
  return toSessionUser(u);
}
