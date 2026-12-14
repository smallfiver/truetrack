// npx tsx scripts/teste-premios.ts — confere a conta da barra de Prêmios e a limpeza das metas.
import assert from 'node:assert/strict';
import { progressoMeta, limparMetas, curto, METAS_PADRAO } from '../src/components/dashboard/PremiosDoTopo';

const M = METAS_PADRAO; // 50K 100K 500K 1M 5M 10M
assert.deepEqual(progressoMeta(0, M), { proxima: 50_000, anterior: 0, pct: 0 });
assert.deepEqual(progressoMeta(75_000, M), { proxima: 100_000, anterior: 50_000, pct: 50 });
assert.equal(progressoMeta(5_400_000, M).proxima, 10_000_000);
assert.equal(Math.round(progressoMeta(5_400_000, M).pct), 8); // igual UTMify: 5,4M entre 5M e 10M
assert.equal(progressoMeta(12_000_000, M).pct, 100);
assert.equal(progressoMeta(100_000, M).proxima, 500_000); // bateu a meta exata: já mira a próxima

assert.deepEqual(limparMetas([100, '50', -1, 100, 'x']), [50, 100]);
assert.deepEqual(limparMetas('lixo'), M);
assert.deepEqual(limparMetas([]), M);

assert.equal(curto(5_400_000), 'R$ 5,4M');
assert.equal(curto(50_000), 'R$ 50K');
console.log('teste-premios: ok');
