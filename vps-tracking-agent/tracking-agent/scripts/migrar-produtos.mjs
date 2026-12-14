#!/usr/bin/env node
/**
 * Migra os produtos do JSON kv_config.PRODUCT_LIST para as tabelas
 * upfiy_products + upfiy_product_tokens (a nova fonte unica da verdade).
 *
 *   node scripts/migrar-produtos.mjs            -> so mostra o que faria
 *   node scripts/migrar-produtos.mjs --apply    -> cria as tabelas e migra
 *
 * Seguro de rodar de novo: se as tabelas ja tem produto, nao mexe em nada.
 * NAO altera o PRODUCT_LIST: antes de gravar, confere que a lista gerada a
 * partir das tabelas e identica a que o Worker usa hoje (ida e volta). Se nao
 * for, para sem gravar — o Worker nao pode passar a classificar diferente por
 * causa de uma migracao.
 */
import chalk from 'chalk';
import { query } from '../lib/d1.mjs';
import { readProfiles, getProfile, applyProfileToEnv } from '../lib/profiles.mjs';
import { tokenType, kindOf, compileProductList, normalizeList } from '../lib/produtos.mjs';

const APPLY = process.argv.includes('--apply');

applyProfileToEnv(getProfile(readProfiles().activeProfile));
const ctx = {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
  apiToken: process.env.CLOUDFLARE_API_TOKEN,
  databaseId: process.env.CLOUDFLARE_D1_DATABASE_ID
};

const DDL = [
  `CREATE TABLE IF NOT EXISTS upfiy_products (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL UNIQUE,
     label TEXT,
     kind TEXT NOT NULL DEFAULT 'front',
     position INTEGER NOT NULL DEFAULT 0,
     cpa_target REAL,
     ga4_property_id TEXT,
     vturb_players TEXT,
     active INTEGER NOT NULL DEFAULT 1,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_product_tokens (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     product_id INTEGER NOT NULL,
     token TEXT NOT NULL,
     type TEXT NOT NULL DEFAULT 'text',
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_product_tokens_token ON upfiy_product_tokens (token)',
  'CREATE INDEX IF NOT EXISTS idx_product_tokens_product ON upfiy_product_tokens (product_id)'
];

const kv = await query(ctx, "SELECT value FROM kv_config WHERE key = 'PRODUCT_LIST' LIMIT 1");
const atual = JSON.parse(kv[0]?.value || '[]');
console.log(chalk.blue(`→ PRODUCT_LIST atual: ${atual.length} produtos`));

// Monta o que iria para as tabelas.
const produtos = atual.map((p, i) => {
  const vistos = new Set();
  const tokens = [];
  for (const bruto of [].concat(p.match || [], p.item_id || [])) {
    const t = String(bruto || '').trim();
    const chave = t.toLowerCase();
    if (!t || vistos.has(chave)) continue;
    vistos.add(chave);
    tokens.push({ token: t, type: tokenType(t) });
  }
  return { name: p.name, kind: kindOf(p), position: i, tokens };
});

// Ida e volta: o que as tabelas gerariam tem de ser igual ao que esta no ar.
const gerada = compileProductList(produtos);
const a = JSON.stringify(normalizeList(atual));
const b = JSON.stringify(normalizeList(gerada));
if (a !== b) {
  console.log(chalk.red('✗ A lista gerada NAO bate com a atual — nada foi gravado.'));
  const na = normalizeList(atual), nb = normalizeList(gerada);
  na.forEach((p, i) => { if (JSON.stringify(p) !== JSON.stringify(nb[i])) console.log('  difere:', p.name, '\n   atual :', JSON.stringify(p).slice(0, 300), '\n   gerada:', JSON.stringify(nb[i]).slice(0, 300)); });
  process.exit(1);
}
console.log(chalk.green('✓ Ida e volta confere: o Worker continuaria classificando exatamente igual.'));

// Token repetido entre produtos quebraria o indice unico — avisa antes.
const dono = new Map();
const repetidos = [];
for (const p of produtos) for (const t of p.tokens) {
  const k = t.token.toLowerCase();
  if (dono.has(k) && dono.get(k) !== p.name) repetidos.push(`${t.token}: ${dono.get(k)} × ${p.name}`);
  dono.set(k, p.name);
}
if (repetidos.length) {
  console.log(chalk.red(`✗ ${repetidos.length} token(s) identicos em dois produtos — resolver antes:`));
  repetidos.forEach((r) => console.log('  ', r));
  process.exit(1);
}

for (const p of produtos) {
  const porTipo = p.tokens.reduce((m, t) => ((m[t.type] = (m[t.type] || 0) + 1), m), {});
  console.log(`  ${String(p.position).padStart(2)} ${p.kind.padEnd(10)} ${p.name.slice(0, 46).padEnd(46)} ${JSON.stringify(porTipo)}`);
}

if (!APPLY) {
  console.log(chalk.yellow('\nSimulacao. Rode com --apply para criar as tabelas e migrar.'));
  process.exit(0);
}

for (const sql of DDL) await query(ctx, sql);
const ja = await query(ctx, 'SELECT COUNT(*) AS n FROM upfiy_products');
if (Number(ja[0]?.n) > 0) {
  console.log(chalk.yellow(`As tabelas ja tem ${ja[0].n} produto(s) — nao migrei de novo.`));
  process.exit(0);
}

for (const p of produtos) {
  await query(ctx, 'INSERT INTO upfiy_products (name, label, kind, position) VALUES (?, ?, ?, ?)', [p.name, p.name, p.kind, p.position]);
  const id = (await query(ctx, 'SELECT id FROM upfiy_products WHERE name = ?', [p.name]))[0].id;
  for (const t of p.tokens) {
    await query(ctx, 'INSERT INTO upfiy_product_tokens (product_id, token, type) VALUES (?, ?, ?)', [id, t.token, t.type]);
  }
}

// Confere lendo de volta do banco.
const linhas = await query(ctx,
  `SELECT p.name, p.kind, p.position, t.token, t.type FROM upfiy_products p
   LEFT JOIN upfiy_product_tokens t ON t.product_id = p.id ORDER BY p.position, t.id`);
const mapa = new Map();
for (const l of linhas) {
  if (!mapa.has(l.name)) mapa.set(l.name, { name: l.name, kind: l.kind, position: l.position, tokens: [] });
  if (l.token) mapa.get(l.name).tokens.push({ token: l.token, type: l.type });
}
const doBanco = compileProductList([...mapa.values()]);
if (JSON.stringify(normalizeList(doBanco)) !== a) {
  console.log(chalk.red('✗ O que ficou no banco nao gera a mesma lista — investigar. PRODUCT_LIST nao foi tocado.'));
  process.exit(1);
}
console.log(chalk.green(`✓ ${produtos.length} produtos migrados e conferidos. PRODUCT_LIST intacto.`));
