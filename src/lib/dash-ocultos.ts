import { d1Query } from '@/lib/d1';

// Dashboards ocultos (07/11/2026, dono: "um botão só de ocultar, depois ativa caso queira"): só some do menu.
// NÃO é o "active" do produto — esse desliga o produto no Worker e venda atrasada/reembolso ficaria sem dono.
// Guardado no servidor (kv_config), vale para qualquer aparelho. Lista de nomes de produto (purchases.product_name).
const CHAVE = 'DASH_OCULTOS';

export async function lerOcultos(): Promise<string[]> {
  const r = await d1Query('SELECT value FROM kv_config WHERE key = ?', [CHAVE]);
  try {
    const l = JSON.parse(String(r[0]?.value || '[]'));
    return Array.isArray(l) ? l.map(String) : [];
  } catch { return []; }
}

export async function marcarOculto(produto: string, oculto: boolean): Promise<string[]> {
  const atual = (await lerOcultos()).filter((n) => n !== produto);
  const novo = oculto ? [...atual, produto] : atual;
  await d1Query('INSERT INTO kv_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', [CHAVE, JSON.stringify(novo)]);
  return novo;
}
