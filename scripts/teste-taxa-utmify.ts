// Autoteste (sem banco de produção): a taxa da plataforma do painel = o que sobra para a UTMify.
// Roda o MESMO SQL de lib/taxas-plataforma num SQLite em memória.  npx tsx scripts/teste-taxa-utmify.ts
import assert from 'node:assert/strict';
import { sqlFracaoDaTaxa } from '@/lib/taxas-plataforma';
import { agruparVendas } from '@/lib/vendas-unificadas';

const { DatabaseSync } = require('node:sqlite') as { DatabaseSync: new (p: string) => any }; // node 22+
const db = new DatabaseSync(':memory:');
db.exec(`CREATE TABLE purchases (id INTEGER, platform TEXT, value REAL, commission REAL, raw_payload TEXT)`);
const pp = (bruto: number, produtor: number, tarifa: number) => JSON.stringify({ sale_amount: bruto, commission: [
  { affiliation_type_enum: 1, commission_amount: produtor }, { affiliation_type_enum: 0, commission_amount: tarifa }] });
const ins = db.prepare('INSERT INTO purchases VALUES (?, ?, ?, ?, ?)');
ins.run(1, 'kirvano', 97, 93.12, null);              // Kirvano: comissão na coluna (4%)
ins.run(2, 'perfectpay', 28.42, null, pp(28.42, 23.10, 3.75)); // PerfectPay: comissão do produtor só no aviso
ins.run(3, 'kirvano', 97, null, null);               // Kirvano sem comissão: cai na taxa configurada (4%)
ins.run(4, 'kashpay', 50, null, null);               // plataforma sem config e sem comissão: taxa 0
ins.run(5, 'perfectpay', 10, 12, pp(10, 15, 1));     // comissão maior que o valor (dado ruim): ignora coluna e aviso, taxa 0

const fracao = sqlFracaoDaTaxa({ kirvano: 4 });
const r = db.prepare(`SELECT id, value * (1 - ${fracao}) AS liquido FROM purchases ORDER BY id`).all() as { id: number; liquido: number }[];
const liq = Object.fromEntries(r.map((x) => [x.id, Math.round(x.liquido * 100) / 100]));
assert.equal(liq[1], 93.12, 'Kirvano usa a comissão do aviso');
assert.equal(liq[2], 23.10, 'PerfectPay usa a comissão do produtor (era o bruto US$ 28,42)');
assert.equal(liq[3], 93.12, 'sem comissão, usa FIN_FEE');
assert.equal(liq[4], 50, 'sem config, taxa 0');
assert.equal(liq[5], 10, 'comissão inválida não vira taxa negativa');
assert.equal(sqlFracaoDaTaxa({}).includes('ELSE 0 END'), true, 'sem config o fallback é 0');

// Contagem igual à UTMify: pedido Kirvano com 4 produtos (front + 3 bumps no mesmo aviso) + upsell = 5 vendas; líquido soma tudo.
const t0 = Date.parse('2026-11-08T12:00:00Z');
const L = (id: number, tipo: string, qtd: number, brl: number, liq: number, dt = 0) => ({ id, created_at: new Date(t0 + dt).toISOString().slice(0, 19).replace('T', ' '),
  produto: 'Gênesis', tipo, camp: '1', src: null, order: 'A', buyer: 'x', brl, liq, qtd, t: t0 + dt });
const [v] = agruparVendas([L(1, 'front', 4, 233.95, 204.37), L(2, 'upsell', 1, 47, 45.12, 60_000)], '2026-11-08 03:00:00', '2026-11-09 02:59:59');
assert.equal(v.qtdItens, 5, 'itens = produtos do pedido + upsell');
assert.equal(Math.round(v.liquido * 100), 24949, 'líquido = soma das comissões');
assert.equal(Math.round(v.receita * 100), 28095, 'bruto = soma do valor pago');
console.log('teste-taxa-utmify: 9 ok', liq);
