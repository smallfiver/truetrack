/**
 * Regras dos produtos, num lugar so — usadas pela migracao, pelos testes e
 * (espelhadas em TypeScript) pelo painel UPFIY em src/lib/produtos.ts.
 *
 * As tabelas upfiy_products / upfiy_product_tokens sao a fonte da verdade; o
 * JSON kv_config.PRODUCT_LIST que o Worker le e GERADO por compileProductList.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DOMINIO = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i;

/** checkout (UUID) | regex (re:...) | domain | text */
export function tokenType(token) {
  const t = String(token || '').trim();
  if (t.startsWith('re:')) return 'regex';
  if (UUID.test(t)) return 'checkout';
  if (DOMINIO.test(t)) return 'domain';
  return 'text';
}

/** Mesmo vocabulario do Worker (stepFromProductList): front | order_bump | upsell | downsell */
export function kindOf(entry) {
  const step = String(entry?.step || '').trim();
  if (['order_bump', 'upsell', 'downsell', 'front'].includes(step)) return step;
  return entry?.bump ? 'order_bump' : 'front';
}

/** Tabelas -> o JSON que o Worker entende. A ORDEM importa: o primeiro que casar ganha. */
export function compileProductList(products) {
  return [...products]
    .filter((p) => p.active === undefined || p.active === null || Number(p.active) === 1)
    .sort((x, y) => Number(x.position) - Number(y.position))
    .map((p) => {
      const out = { name: p.name, match: (p.tokens || []).map((t) => t.token) };
      if (p.kind && p.kind !== 'front') {
        out.bump = true;
        if (p.kind !== 'order_bump') out.step = p.kind;
      }
      return out;
    });
}

/** Forma canonica para comparar duas listas pelo que o Worker de fato enxerga. */
export function normalizeList(list) {
  return (list || []).map((p) => {
    const vistos = new Set();
    const match = [];
    for (const bruto of [].concat(p.match || [], p.item_id || [])) {
      const t = String(bruto || '').trim();
      if (!t || vistos.has(t.toLowerCase())) continue;
      vistos.add(t.toLowerCase());
      match.push(t);
    }
    return { name: p.name, match, kind: kindOf(p) };
  });
}

/**
 * Colisoes de um token novo contra os outros produtos. O Worker casa por
 * TRECHO, entao "manuscrito" colide com "manuscrito-mirror.lovable.app" de
 * outro produto (nos dois sentidos), e tambem com o NOME do outro produto.
 * Regex (re:) nao entra na checagem por trecho.
 */
export function findCollisions(token, ownProductName, products) {
  const t = String(token || '').trim().toLowerCase();
  const out = [];
  if (!t || t.startsWith('re:')) return out;
  for (const p of products) {
    if (p.name === ownProductName) continue;
    const outros = (p.tokens || []).map((x) => String(x.token || x).trim().toLowerCase()).concat(String(p.name).toLowerCase());
    for (const o of outros) {
      if (!o || o.startsWith('re:')) continue;
      if (o === t) out.push({ product: p.name, token: o, how: 'igual' });
      else if (o.includes(t)) out.push({ product: p.name, token: o, how: 'contido' });
      else if (t.includes(o)) out.push({ product: p.name, token: o, how: 'contem' });
    }
  }
  return out;
}
