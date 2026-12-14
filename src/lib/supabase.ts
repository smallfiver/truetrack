import { getSessionUser } from './session';

// O Supabase foi desligado: login e dados agora ficam no D1 (lib/session.ts e
// lib/d1.ts). Este arquivo só mantém o nome antigo para as ~40 rotas que
// importam getUserFromRequest daqui.

/** Usuário logado (sessão por cookie, no D1). */
export async function getUserFromRequest(request: Request) {
  return getSessionUser(request);
}
