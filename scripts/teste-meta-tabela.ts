// AUTOTESTE das contas da tabela do Meta (src/lib/meta-ads-tabela.ts). Não toca em banco nem no Meta.
//   node scripts/teste-meta-tabela.ts        (Node 23.6+ tira os tipos sozinho; no 22 use --experimental-strip-types)
import assert from 'node:assert/strict';

type Mod = typeof import('../src/lib/meta-ads-tabela');
const M: Mod = await import(new URL('../src/lib/meta-ads-tabela.ts', import.meta.url).href);

const perto = (a: number | null, b: number) => assert.ok(a != null && Math.abs(a - b) < 1e-9, `${a} != ${b}`);

// 1. derivadas: gasto 100, faturamento 250, 5 vendas, 1000 impressões, 40 cliques
const d = M.derivar({ spend: 100, revenue: 250, sales: 5, clicks: 40, impressions: 1000, conversions: 3 });
perto(d.cpa, 20); perto(d.lucro, 150); perto(d.roas, 2.5); perto(d.roi, 150); perto(d.margem, 60);
perto(d.ctr, 4); perto(d.cpc, 2.5); perto(d.cpm, 100);

// 2. sem gasto / sem venda / sem impressão: N/A (null), nunca divisão por zero
const z = M.derivar({ spend: 0, revenue: 0, sales: 0, clicks: 0, impressions: 0, conversions: 0 });
assert.deepEqual([z.cpa, z.roas, z.roi, z.margem, z.ctr, z.cpc, z.cpm], [null, null, null, null, null, null, null]);
assert.equal(z.lucro, 0);
// prejuízo: margem negativa
perto(M.derivar({ spend: 80, revenue: 50, sales: 1, clicks: 0, impressions: 0, conversions: 0 }).margem, -60);

// 3. soma por conta e total
const linhas = [
  { conta: 'A', spend: 10, revenue: 30, sales: 1, clicks: 5, impressions: 100, conversions: 1 },
  { conta: 'B', spend: 20, revenue: 0, sales: 0, clicks: 2, impressions: 50, conversions: 0 },
  { conta: 'A', spend: 5, revenue: 15, sales: 2, clicks: 1, impressions: 10, conversions: 2 },
];
const porConta = M.somarPor(linhas, (l) => l.conta);
assert.deepEqual(porConta.get('A'), { spend: 15, revenue: 45, sales: 3, clicks: 6, impressions: 110, conversions: 3, n: 2 });
assert.deepEqual(porConta.get('B'), { spend: 20, revenue: 0, sales: 0, clicks: 2, impressions: 50, conversions: 0, n: 1 });
assert.deepEqual(M.somar(linhas), { spend: 35, revenue: 45, sales: 3, clicks: 8, impressions: 160, conversions: 3 });
assert.deepEqual(M.somar([]), { spend: 0, revenue: 0, sales: 0, clicks: 0, impressions: 0, conversions: 0 });

console.log('OK teste-meta-tabela');
