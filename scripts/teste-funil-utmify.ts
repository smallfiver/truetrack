// Confere a % do funil igual à UTMify (print do dono, 09/11/2026: 0,0,0,5,3 → 0%,0%,0%,100%,60%).
//   npx tsx scripts/teste-funil-utmify.ts
import assert from 'node:assert/strict';
import { percentuaisFunil } from '@/components/dashboard/FunilUtmify';
const e = (vs: number[]) => vs.map((valor, i) => ({ rotulo: String(i), valor }));
assert.deepEqual(percentuaisFunil(e([0, 0, 0, 5, 3])).map(Math.round), [0, 0, 0, 100, 60]);
assert.deepEqual(percentuaisFunil(e([200, 100, 50, 10, 5])).map(Math.round), [100, 50, 50, 20, 50]);
console.log('OK');
