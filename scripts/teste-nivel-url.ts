// AUTOTESTE do nível na URL e da ação em lote (src/lib/nivel-url.ts). Não toca em banco nem em plataforma.
//   node scripts/teste-nivel-url.ts        (Node 23.6+ tira os tipos sozinho; no 22 use --experimental-strip-types)
import assert from 'node:assert/strict';

type Mod = typeof import('../src/lib/nivel-url');
const M: Mod = await import(new URL('../src/lib/nivel-url.ts', import.meta.url).href);

const mapa = { advertiser: 'contas', campaign: 'campanhas', adgroup: 'grupos', ad: 'anuncios' } as const;
assert.equal(M.lerNivel(mapa, 'adgroup', 'campanhas'), 'grupos');
assert.equal(M.lerNivel(mapa, 'ad', 'campanhas'), 'anuncios');
assert.equal(M.lerNivel(mapa, null, 'campanhas'), 'campanhas');
assert.equal(M.lerNivel(mapa, 'toString', 'campanhas'), 'campanhas'); // não pega propriedade herdada
assert.equal(M.lerNivel(mapa, 'adset', 'campanhas'), 'campanhas');
assert.equal(M.nivelParaUrl(mapa, 'contas'), 'advertiser');
assert.equal(M.nivelParaUrl(mapa, 'anuncios'), 'ad');
assert.equal(M.levelDaUrl(), null); // fora do navegador

const feitos: number[] = [];
const r = await M.emLote([1, 2, 3], async (n) => { if (n === 2) throw new Error('recusado'); feitos.push(n); });
assert.deepEqual(feitos, [1, 3]);
assert.equal(r.ok, 2);
assert.deepEqual(r.falhas, [{ item: 2, erro: 'recusado' }]);
assert.deepEqual(await M.emLote([], async () => {}), { ok: 0, falhas: [] });

const it = [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }];
assert.deepEqual(M.fixadasPrimeiro(it, ['c', 'zz'], (x) => x.id).map((x) => x.id), ['c', 'a', 'b', 'd']);
assert.deepEqual(M.fixadasPrimeiro(it, ['d', 'b'], (x) => x.id).map((x) => x.id), ['b', 'd', 'a', 'c']); // mantém a ordem da tabela
assert.equal(M.fixadasPrimeiro(it, [], (x) => x.id), it);
assert.deepEqual(M.alternarFixadas(['a'], ['b', 'c']), ['a', 'b', 'c']);
assert.deepEqual(M.alternarFixadas(['a', 'b', 'c'], ['b', 'c']), ['a']);
assert.deepEqual(M.alternarFixadas(['a', 'b'], ['b', 'c']), ['a', 'b', 'c']);

console.log('ok: nivel-url');
