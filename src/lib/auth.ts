'use client';

// Login próprio (D1 + cookie httpOnly). O cookie de sessão vai sozinho em toda
// chamada same-origin, então não existe mais token para guardar no navegador.

export type AuthUser = {
  id: string;
  email: string;
  user_metadata: { name: string; company_name: string };
};

async function postJson(url: string, body: unknown) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data;
}

export async function signIn(email: string, password: string) {
  return postJson('/api/auth/login', { email: email.trim().toLowerCase(), password });
}

export async function signUp(name: string, email: string, password: string, companyName?: string) {
  return postJson('/api/auth/register', { name, email: email.trim().toLowerCase(), password, company_name: companyName });
}

export async function signOut() {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => {});
  window.location.href = '/auth/login';
}

/** Usuário logado, ou null se não houver sessão válida. */
export async function getUser(): Promise<AuthUser | null> {
  const res = await fetch('/api/auth/profile', { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  return data?.user ?? null;
}

export async function getSession() {
  const user = await getUser();
  return user ? { user } : null;
}

export async function waitForSession() {
  return getSession();
}

// Mantido por compatibilidade com as telas antigas: não há mais token no navegador.
export async function getAccessToken(): Promise<string | null> {
  return null;
}

/**
 * Toda chamada autenticada passa por aqui. Sessão expirada (401) mandava a pessoa ver um erro cru tipo
 * "Requisição falhou (401) ... Unauthorized" em cada quadro da tela — agora manda ela de volta pro login,
 * com um aviso, em vez de deixar a tela quebrada.
 */
export async function fetchAuth(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, { ...init, credentials: 'same-origin' });
  if (res.status === 401 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/auth/')) {
    window.location.href = '/auth/login?expirou=1';
  }
  return res;
}

// Fetch autenticado que retorna JSON, com blindagem contra respostas HTML.
export async function fetchAuthJson<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetchAuth(url, init);
  const contentType = res.headers.get('content-type') ?? '';

  if (!res.ok) {
    const body = await res.text().catch(() => '');
    const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 180);
    throw new Error(`Requisição falhou (${res.status}) em ${url}${snippet ? ` — ${snippet}` : ''}`);
  }
  if (!contentType.includes('application/json')) {
    const body = await res.text().catch(() => '');
    const snippet = body.replace(/\s+/g, ' ').trim().slice(0, 120);
    throw new Error(
      `Resposta não-JSON em ${url} (content-type: ${contentType || 'desconhecido'})${snippet ? ` — ${snippet}` : ''}`
    );
  }
  return res.json() as Promise<T>;
}
