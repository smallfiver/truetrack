import { d1Query } from '@/lib/d1';

// Despesas próprias de um produto (kv_config, chave `PROD_DESP:<produto>`). Usado pela API de despesas e
// pelo painel do produto (que desconta do lucro).
export type Despesa = { id: string; data: string; categoria: string; descricao: string; valor: number };

export const chaveDespesas = (p: string) => `PROD_DESP:${p}`;
const DATA = /^\d{4}-\d{2}-\d{2}$/;

export async function lerDespesas(produto: string): Promise<Despesa[]> {
  const r = await d1Query('SELECT value FROM kv_config WHERE key = ?', [chaveDespesas(produto)]);
  try {
    const l = JSON.parse(String(r[0]?.value || '[]'));
    return Array.isArray(l) ? l.filter((x) => x && typeof x.valor === 'number' && DATA.test(String(x.data))) : [];
  } catch { return []; }
}
