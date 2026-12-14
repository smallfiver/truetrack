#!/usr/bin/env node
/**
 * Gera kv_config.PRODUCT_LIST (o que o Worker le) a partir das tabelas
 * upfiy_products + upfiy_product_tokens, mostrando antes a diferenca exata
 * para a lista que esta no ar.
 *
 *   node scripts/gerar-product-list.mjs                 -> so mostra a diferenca
 *   node scripts/gerar-product-list.mjs --apply         -> grava
 *   node scripts/gerar-product-list.mjs --mover "<token>=<produto destino>" [...]
 *        move um token de produto antes de gerar (vale com ou sem --apply)
 *
 * O painel UPFIY faz o mesmo a cada alteracao por tela (src/lib/produtos.ts);
 * este script e para manutencao e conferencia pelo terminal.
 */
import chalk from 'chalk';
import { query } from '../lib/d1.mjs';
import { readProfiles, getProfile, applyProfileToEnv } from '../lib/profiles.mjs';
import { compileProductList, normalizeList } from '../lib/produtos.mjs';

const APPLY = process.argv.includes('--apply');
const movimentos = [];
process.argv.forEach((a, i) => {
  if (a === '--mover') {
    for (const m of process.argv.slice(i + 1)) {
      if (m.startsWith('--')) break;
      const k = m.indexOf('=');
      movimentos.push({ token: m.slice(0, k).trim(), destino: m.slice(k + 1).trim() });
    }
  }
});

applyProfileToEnv(getProfile(readProfiles().activeProfile));
const ctx = {
  accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
  apiToken: process.env.CLOUDFLARE_API_TOKEN,
  databaseId: process.env.CLOUDFLARE_D1_DATABASE_ID
};

async function carregar() {
  const linhas = await query(ctx,
    `SELECT p.id, p.name, p.kind, p.position, p.active, t.id AS tid, t.token, t.type FROM upfiy_products p
     LEFT JOIN upfiy_product_tokens t ON t.product_id = p.id ORDER BY p.position, p.id, t.id`);
  const mapa = new Map();
  for (const l of linhas) {
    if (!mapa.has(l.id)) mapa.set(l.id, { id: l.id, name: l.name, kind: l.kind, position: l.position, active: l.active, tokens: [] });
    if (l.token) mapa.get(l.id).tokens.push({ id: l.tid, token: l.token, type: l.type });
  }
  return [...mapa.values()];
}

let produtos = await carregar();

// Movimentos pedidos: valida tudo antes de tocar no banco.
const plano = [];
for (const mv of movimentos) {
  const destino = produtos.find((p) => p.name === mv.destino);
  if (!destino) { console.log(chalk.red(`✗ produto destino nao existe: ${mv.destino}`)); process.exit(1); }
  let achou = null;
  for (const p of produtos) for (const t of p.tokens) if (t.token.toLowerCase() === mv.token.toLowerCase()) achou = { de: p, t };
  if (!achou) { console.log(chalk.red(`✗ token nao encontrado: ${mv.token}`)); process.exit(1); }
  if (achou.de.id === destino.id) { console.log(chalk.gray(`  ${mv.token} ja esta em ${destino.name}`)); continue; }
  plano.push({ ...achou, para: destino });
  console.log(`  mover ${chalk.cyan(mv.token)}: ${achou.de.name}  →  ${destino.name}`);
}
if (plano.length && APPLY) {
  for (const m of plano) await query(ctx, 'UPDATE upfiy_product_tokens SET product_id = ? WHERE id = ?', [m.para.id, m.t.id]);
  produtos = await carregar();
} else if (plano.length) {
  // simulacao: aplica so em memoria
  for (const m of plano) {
    m.de.tokens = m.de.tokens.filter((t) => t.id !== m.t.id);
    m.para.tokens.push(m.t);
  }
}

const nova = compileProductList(produtos);
const kv = await query(ctx, "SELECT value FROM kv_config WHERE key = 'PRODUCT_LIST' LIMIT 1");
const atual = JSON.parse(kv[0]?.value || '[]');

const A = new Map(normalizeList(atual).map((p) => [p.name, p]));
const B = new Map(normalizeList(nova).map((p) => [p.name, p]));
let mudancas = 0;
for (const [nome, b] of B) {
  const a = A.get(nome);
  if (!a) { console.log(chalk.green(`  + produto novo: ${nome}`)); mudancas++; continue; }
  const sa = new Set(a.match.map((x) => x.toLowerCase())), sb = new Set(b.match.map((x) => x.toLowerCase()));
  for (const t of sb) if (!sa.has(t)) { console.log(chalk.green(`  + ${nome}: ${t}`)); mudancas++; }
  for (const t of sa) if (!sb.has(t)) { console.log(chalk.red(`  - ${nome}: ${t}`)); mudancas++; }
  if (a.kind !== b.kind) { console.log(chalk.yellow(`  ~ ${nome}: etapa ${a.kind} → ${b.kind}`)); mudancas++; }
}
for (const nome of A.keys()) if (!B.has(nome)) { console.log(chalk.red(`  - produto some da lista: ${nome}`)); mudancas++; }
const ordemA = [...A.keys()].filter((n) => B.has(n)).join('|'), ordemB = [...B.keys()].filter((n) => A.has(n)).join('|');
if (ordemA !== ordemB) { console.log(chalk.yellow('  ~ a ORDEM dos produtos mudou (o primeiro que casar ganha)')); mudancas++; }

if (!mudancas) { console.log(chalk.green('✓ Lista gerada identica a que esta no ar. Nada a gravar.')); process.exit(0); }
if (!nova.length) { console.log(chalk.red('✗ Lista vazia — nao gravo.')); process.exit(1); }
if (!APPLY) { console.log(chalk.yellow(`\n${mudancas} diferenca(s). Simulacao — rode com --apply para gravar.`)); process.exit(0); }

const json = JSON.stringify(nova);
await query(ctx,
  `INSERT INTO kv_config (key, value, updated_at) VALUES ('PRODUCT_LIST', ?, CURRENT_TIMESTAMP)
   ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`, [json]);
// guarda a anterior, para desfazer se preciso
await query(ctx,
  `INSERT INTO kv_config (key, value, updated_at) VALUES ('PRODUCT_LIST_ANTERIOR', ?, CURRENT_TIMESTAMP)
   ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`, [kv[0]?.value || '[]']);
console.log(chalk.green(`✓ PRODUCT_LIST gravado (${nova.length} produtos, ${(json.length / 1024).toFixed(1)}kB). O Worker pega em ate 60s. Anterior salvo em PRODUCT_LIST_ANTERIOR.`));
