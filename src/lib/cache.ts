/**
 * Cache em memória de respostas de rotas GET — corta leituras repetidas no D1
 * quando várias abas/usuários abrem a mesma tela (o painel faz polling).
 * Só use em rotas de LEITURA cujos dados podem ficar "velhos" alguns segundos.
 * A chave deve incluir o id do usuário + a URL (query string), pra não
 * cruzar dados de gente diferente nem de filtro diferente.
 */

type Entry = { at: number; value: unknown };
const store = new Map<string, Entry>();
const MAX_KEYS = 1000;

export function cacheGet<T>(key: string, ttlMs: number): T | null {
  const e = store.get(key);
  if (!e) return null;
  if (Date.now() - e.at > ttlMs) {
    store.delete(key);
    return null;
  }
  return e.value as T;
}

export function cacheSet(key: string, value: unknown): void {
  if (store.size >= MAX_KEYS) store.clear(); // reseta tudo quando enche (perda aceitável)
  store.set(key, { at: Date.now(), value });
}

/** Esquece tudo que começa com um destes prefixos (ex.: o painel gravou algo que muda a conta guardada). */
export function cacheLimparPrefixo(...prefixos: string[]): void {
  for (const k of store.keys()) if (prefixos.some((p) => k.startsWith(p))) store.delete(k);
}

// Pedidos iguais que chegam JUNTOS (a tela dispara várias rotas de uma vez) dividem a mesma busca em
// andamento, em vez de cada um refazer as mesmas consultas no D1 — cada ida ao D1 custa ~0,2 s de rede.
const emAndamento = new Map<string, Promise<unknown>>();

/** Cache curto + busca em andamento compartilhada. Erro não fica guardado: o próximo pedido tenta de novo. */
export async function cacheOuBusca<T>(key: string, ttlMs: number, buscar: () => Promise<T>): Promise<T> {
  const hit = cacheGet<T>(key, ttlMs);
  if (hit !== null) return hit;
  const andando = emAndamento.get(key);
  if (andando) return andando as Promise<T>;
  const p = buscar()
    .then((v) => { if (emAndamento.get(key) === p) cacheSet(key, v); return v; }) // limparam no meio do caminho: não guarda dado velho
    .finally(() => { if (emAndamento.get(key) === p) emAndamento.delete(key); });
  emAndamento.set(key, p);
  return p;
}

/** Como cacheLimparPrefixo, e também solta as buscas em andamento (o resultado delas já nasceria velho). */
export function cacheEsquecer(...prefixos: string[]): void {
  cacheLimparPrefixo(...prefixos);
  for (const k of emAndamento.keys()) if (prefixos.some((p) => k.startsWith(p))) emAndamento.delete(k);
}
