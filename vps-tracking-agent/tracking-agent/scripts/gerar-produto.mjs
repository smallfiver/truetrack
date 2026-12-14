import chalk from 'chalk';
import path from 'path';
import {
  adminClient,
  resolveAccount,
  ensureProperty,
  ensureMeasurementProtocolSecret,
  ensureCustomDimension,
  ensureAudiences,
  defaultAudiences,
  videoAudiences
} from '../lib/ga4.mjs';
import { setupGTM, publishContainer } from '../lib/gtm.mjs';
import { query } from '../lib/d1.mjs';
import {
  getProfile,
  getActiveProfile,
  applyProfileToEnv,
  saveProfile,
  readProfiles,
  SERVICE_ACCOUNT_PATH
} from '../lib/profiles.mjs';

/**
 * Rastreamento completo de UM produto, em um comando — e o que o botao
 * "Gerar script" do painel (Integracoes > UTMs) roda na VPS:
 *
 *   1. propriedade GA4 dedicada (com dimensoes e publicos), reaproveitada se existir
 *   2. container GTM dedicado apontando pro Worker, publicado
 *   3. mapas gravados no D1 (kv_config): PRODUCT_GA4_PROPERTIES (o Worker le
 *      de la, sem redeploy) e PRODUCT_GTM_MAP (o painel mostra o snippet)
 *
 * O D1 e a fonte da verdade dos dois mapas: o script le o que ja esta la,
 * junta o produto novo e grava de volta — assim tanto faz rodar daqui ou da
 * VPS. O perfil local recebe uma copia so por compatibilidade com os
 * scripts antigos (auditoria, deploy-worker).
 *
 *   node scripts/gerar-produto.mjs --produto="Nome exato"            simula
 *   node scripts/gerar-produto.mjs --produto="Nome exato" --apply    faz
 *   ... --json   (ultima linha da saida e um JSON com o resultado — pro painel)
 */

const APPLY = process.argv.includes('--apply');
const JSON_OUT = process.argv.includes('--json');
const profileId = process.argv.find((a) => a.startsWith('--profile='))?.split('=')[1];
const produtoArg = process.argv.find((a) => a.startsWith('--produto='))?.slice('--produto='.length);

const FUNNEL_VARS = ['FRONT_PRODUCT_IDS', 'ORDER_BUMP_PRODUCT_IDS', 'UPSELL_PRODUCT_IDS', 'DOWNSELL_PRODUCT_IDS', 'PRODUCT_LIST', 'CHECKOUT_DOMAINS'];

function lerMapa(rows) {
  try { return JSON.parse(rows[0]?.value || '[]'); } catch { return []; }
}
async function gravarKv(ctx, key, value) {
  await query(
    ctx,
    `INSERT INTO kv_config (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP`,
    [key, JSON.stringify(value)]
  );
}

async function main() {
  const nome = (produtoArg || '').trim();
  if (!nome) throw new Error('Informe --produto="Nome exato do produto".');
  const profile = profileId ? getProfile(profileId) : getActiveProfile();
  if (!profile) throw new Error('Nenhum perfil configurado.');
  applyProfileToEnv(profile);

  const measurementId = profile.ga4MeasurementId || process.env.GA4_MEASUREMENT_ID;
  const accountId = profile.gtmAccountId || process.env.GTM_ACCOUNT_ID;
  if (!measurementId) throw new Error('Perfil sem GA4 Measurement ID (propriedade principal).');
  if (!accountId) throw new Error('Perfil sem GTM Account ID.');

  const ctx = {
    accountId: process.env.CLOUDFLARE_ACCOUNT_ID,
    apiToken: process.env.CLOUDFLARE_API_TOKEN,
    databaseId: process.env.CLOUDFLARE_D1_DATABASE_ID
  };
  const [produtoRows, ga4Rows, gtmRows] = await Promise.all([
    query(ctx, 'SELECT name, kind, active FROM upfiy_products WHERE name = ?', [nome]),
    query(ctx, "SELECT value FROM kv_config WHERE key = 'PRODUCT_GA4_PROPERTIES'"),
    query(ctx, "SELECT value FROM kv_config WHERE key = 'PRODUCT_GTM_MAP'")
  ]);
  const produto = produtoRows[0];
  if (!produto) throw new Error(`Produto "${nome}" nao esta cadastrado no painel (upfiy_products).`);
  if (produto.kind !== 'front') throw new Error(`"${nome}" e ${produto.kind}: bump/upsell/downsell usam o script do produto principal.`);

  // Mapas atuais: D1 primeiro; se ainda vazio, o que o perfil local guardava.
  let mapaGa4 = lerMapa(ga4Rows);
  if (!mapaGa4.length) { try { mapaGa4 = JSON.parse(profile.productGa4Properties || '[]'); } catch { mapaGa4 = []; } }
  let mapaGtm = lerMapa(gtmRows);
  if (!mapaGtm.length) {
    try { mapaGtm = JSON.parse(profile.productGtmContainers || '[]').map((x) => ({ product: x.product, gtm: x.containerId, ga4: x.measurementId })); } catch { mapaGtm = []; }
  }

  const jaTem = mapaGtm.find((m) => m.product === nome);
  console.log(chalk.blue(`→ Perfil: ${profile.name}`));
  console.log(chalk.gray(`  Produto: ${nome}${jaTem ? ` (ja tem ${jaTem.gtm} — vai reaproveitar/publicar de novo)` : ''}`));
  if (!APPLY) {
    console.log(chalk.yellow('\nSimulacao. Rode com --apply para criar de verdade.'));
    if (JSON_OUT) console.log(JSON.stringify({ ok: true, simulado: true, produto: nome, existente: jaTem || null }));
    return;
  }

  const credentialsPath = path.resolve(process.env.GOOGLE_APPLICATION_CREDENTIALS || SERVICE_ACCOUNT_PATH);
  const workerUrl = `https://${profile.trackingDomain || 'track.seudominio.com'}`;

  // 1. GA4
  const admin = adminClient(credentialsPath);
  const account = await resolveAccount(admin, measurementId);
  console.log(chalk.blue(`\n→ GA4 (${account.displayName})`));
  const { property, dataStream, measurementId: novoMeasurementId } = await ensureProperty(admin, account.account, nome, workerUrl);
  const apiSecret = await ensureMeasurementProtocolSecret(admin, dataStream);
  await ensureCustomDimension(admin, property, 'product_name', 'Produto');
  await ensureCustomDimension(admin, property, 'video_mark', 'Marco da VSL');
  const { created, reused } = await ensureAudiences(admin, property, [...defaultAudiences(), ...videoAudiences()]);
  console.log(chalk.green(`  ✓ ${novoMeasurementId} — ${created} publicos criados, ${reused} ja existiam`));

  // 2. GTM
  const funnel = {};
  for (const k of FUNNEL_VARS) if (process.env[k]) funnel[k] = process.env[k];
  const baseName = profile.gtmContainerName || profile.name;
  const containerName = `${baseName} — ${nome.replace(/[:]/g, '').replace(/\s+/g, ' ').trim()}`.slice(0, 55);
  const gtmCtx = await setupGTM({ accountId, containerName, measurementId: novoMeasurementId, credentialsPath, workerUrl, funnel });
  await publishContainer({ gtm: gtmCtx.gtm, workspacePath: gtmCtx.workspacePath, notes: `Container dedicado — ${nome} (${novoMeasurementId})` });
  console.log(chalk.green(`  ✓ GTM ${gtmCtx.container.publicId} publicado`));

  // 3. Mapas no D1 (fonte da verdade) + copia no perfil
  const ga4Item = { product: nome, property, measurementId: novoMeasurementId, apiSecret };
  const gtmItem = { product: nome, gtm: gtmCtx.container.publicId, ga4: novoMeasurementId };
  mapaGa4 = [...mapaGa4.filter((m) => m.product !== nome), ga4Item];
  mapaGtm = [...mapaGtm.filter((m) => m.product !== nome), gtmItem];
  await gravarKv(ctx, 'PRODUCT_GA4_PROPERTIES', mapaGa4);
  await gravarKv(ctx, 'PRODUCT_GTM_MAP', mapaGtm);
  const profileKey = profileId || readProfiles().activeProfile;
  saveProfile(profileKey, {
    productGa4Properties: JSON.stringify(mapaGa4),
    productGtmContainers: JSON.stringify(mapaGtm.map((m) => ({ product: m.product, containerId: m.gtm, measurementId: m.ga4 })))
  });

  console.log(chalk.green(`\n✓ ${nome}: GA4 ${novoMeasurementId} · GTM ${gtmCtx.container.publicId}. O Worker pega o mapa novo em ate 60s; o snippet ja aparece no painel.`));
  if (JSON_OUT) console.log(JSON.stringify({ ok: true, produto: nome, gtm: gtmCtx.container.publicId, ga4: novoMeasurementId, publicos: { criados: created, existiam: reused } }));
}

main().catch((err) => {
  console.error(chalk.red(err.message));
  if (JSON_OUT) console.log(JSON.stringify({ ok: false, erro: err.message }));
  process.exit(1);
});
