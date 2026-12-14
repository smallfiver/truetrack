import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { credenciaisDoCliente } from '@/lib/google-ads-d1';
import { hierarquiaDeContas, papelDaConta } from '@/lib/hierarquia-contas';

// Contas do Google Ads: quem já pode enviar conversão pela API nova (Data Manager)
// e quem ainda precisa ser reconectada.
//
// Reconectar NÃO gasta cota da API do Google Ads: o fluxo só troca o código do
// OAuth. Por isso dá para reconectar tudo mesmo com a cota do dia estourada.

async function workerUrl() {
  const row = await d1Query("SELECT value FROM kv_config WHERE key = 'WORKER_URL'");
  return String(row[0]?.value || (process.env.TRACKING_WORKER_URL || 'https://track.seudominio.com')).replace(/\/+$/, '');
}

type Estado = { scope: 'ok' | 'falta' | 'quebrado'; em: string; erro?: string };

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const [contas, kv, base] = await Promise.all([
    d1Query(
      `SELECT id, label, customer_id, login_customer_id, conversion_action_id, google_email,
              refresh_token IS NOT NULL AS conectada, last_error, updated_at, enabled
       FROM google_ads_accounts ORDER BY label`
    ),
    d1Query("SELECT value FROM kv_config WHERE key = 'ADS_SCOPE_STATUS'"),
    workerUrl(),
  ]);

  let status: Record<string, Estado> = {};
  try { status = JSON.parse(String(kv[0]?.value || '{}')); } catch { status = {}; }

  // Quem está em espera por erro de permissão (o monitor marca).
  const backoff = await d1Query("SELECT key, value FROM kv_config WHERE key LIKE 'ACC_BACKOFF_%' AND value > datetime('now')");
  const emEspera = new Set(backoff.map((r) => String(r.key).replace('ACC_BACKOFF_', '')));

  // Conta suspensa não vale reconectar. Conta que está gastando, vale — e a
  // ordem certa é pelo dinheiro que passa por ela.
  const [statusRows, gastoRows, vendaRows] = await Promise.all([
    d1Query('SELECT customer_id, account_status FROM ads_account_status'),
    d1Query(
      `SELECT m.customer_id, SUM(d.cost) AS gasto, MAX(d.date) AS ultimo
       FROM upfiy_campaign_daily d JOIN upfiy_campaign_meta m ON m.campaign_id = d.campaign_id
       WHERE d.date >= date('now', '-30 days') GROUP BY m.customer_id`
    ),
    d1Query(
      `SELECT m.customer_id, COUNT(*) AS n FROM purchases p
       JOIN upfiy_campaign_meta m ON m.campaign_id = p.utm_campaign
       WHERE p.event_name = 'purchase' AND p.created_at >= datetime('now', '-30 days')
       GROUP BY m.customer_id`
    ),
  ]);
  const statusPorConta = new Map(statusRows.map((r) => [String(r.customer_id), String(r.account_status)]));
  const gastoPorConta = new Map(gastoRows.map((r) => [String(r.customer_id), { gasto: Number(r.gasto) || 0, ultimo: r.ultimo as string }]));
  const vendaPorConta = new Map(vendaRows.map((r) => [String(r.customer_id), Number(r.n) || 0]));
  const MORTA = ['SUSPENDED', 'CANCELED', 'CLOSED'];
  // Conta principal e subcontas: sai das linhas já lidas (regra em lib/hierarquia-contas.ts).
  const hierarquia = hierarquiaDeContas(contas);

  // Cota do dia: conectar conta NOVA gasta operações; reconectar não gasta nada.
  const hoje = new Date().toISOString().slice(0, 10);
  const cotaRows = await d1Query(
    "SELECT key, value FROM kv_config WHERE key IN (?, 'ADS_QUOTA_BACKOFF', 'ADS_OPS_LIMITE')",
    [`ADS_OPS_${hoje}`]
  );
  const mapa = Object.fromEntries(cotaRows.map((r) => [String(r.key), String(r.value)]));
  const usadas = Number(mapa[`ADS_OPS_${hoje}`] || 0);
  const limite = Number(mapa.ADS_OPS_LIMITE || 0) || null;
  const pausadaAte = mapa.ADS_QUOTA_BACKOFF && mapa.ADS_QUOTA_BACKOFF > new Date().toISOString().slice(0, 19).replace('T', ' ')
    ? mapa.ADS_QUOTA_BACKOFF : null;

  const lista = contas.map((c) => {
    const cid = String(c.customer_id);
    const st = statusPorConta.get(cid) || null;
    const g = gastoPorConta.get(cid) || null;
    const morta = !!st && MORTA.includes(st);
    const rodando = !!g && g.gasto > 0;
    // vale = onde a conversão faz diferença hoje; pular = conta morta.
    const veredito = morta ? 'pular' : rodando ? 'vale' : 'depois';
    return {
      id: c.id,
      label: c.label || c.customer_id,
      customerId: cid,
      conectada: !!Number(c.conectada),
      ativa: Number(c.enabled) === 1, // desativada = o painel e o monitor param de ler a conta (continua cadastrada e pode ser reativada)
      temAcaoDeConversao: !!c.conversion_action_id,
      email: c.google_email || null,
      erro: c.last_error || null,
      emEspera: emEspera.has(cid),
      permissao: status[cid] || null,
      statusConta: st,
      gasto30d: g ? g.gasto : 0,
      ultimoGasto: g ? g.ultimo : null,
      vendas30d: vendaPorConta.get(cid) || 0,
      veredito,
      papel: papelDaConta(hierarquia, cid),
    };
  });
  // Primeiro as que valem, ordenadas pelo gasto; depois as sem movimento; por último as mortas.
  const peso = { vale: 0, depois: 1, pular: 2 } as Record<string, number>;
  lista.sort((a, b) => peso[a.veredito] - peso[b.veredito] || b.gasto30d - a.gasto30d);

  return NextResponse.json({
    workerUrl: base,
    cota: { usadasHoje: usadas, limite, pausadaAte },
    resumo: {
      valeReconectar: lista.filter((c) => c.ativa && c.veredito === 'vale' && c.permissao?.scope !== 'ok').length,
      gastoEmJogo: lista.filter((c) => c.ativa && c.veredito === 'vale').reduce((a, c) => a + c.gasto30d, 0),
      suspensas: lista.filter((c) => c.ativa && c.veredito === 'pular').length,
      semMovimento: lista.filter((c) => c.ativa && c.veredito === 'depois').length,
      desativadas: lista.filter((c) => !c.ativa).length,
    },
    contas: lista,
  });
}

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));

  // Confere o escopo do token de cada conta. Usa só o endpoint de OAuth,
  // então não consome nada da cota diária do Google Ads.
  if (b.action === 'verificar') {
    const creds = await d1Query(
      "SELECT key, value FROM kv_config WHERE key IN ('GOOGLE_ADS_CLIENT_ID', 'GOOGLE_ADS_CLIENT_SECRET')"
    );
    const kv = Object.fromEntries(creds.map((r) => [String(r.key), String(r.value)]));
    const clientId = kv.GOOGLE_ADS_CLIENT_ID || process.env.GOOGLE_ADS_CLIENT_ID;
    const clientSecret = kv.GOOGLE_ADS_CLIENT_SECRET || process.env.GOOGLE_ADS_CLIENT_SECRET;
    if (!clientId || !clientSecret) {
      return NextResponse.json({ error: 'Credenciais do OAuth não configuradas no servidor.' }, { status: 400 });
    }

    const contas = await d1Query(
      'SELECT customer_id, refresh_token, oauth_client FROM google_ads_accounts WHERE refresh_token IS NOT NULL AND enabled = 1'
    );
    const agora = new Date().toISOString().slice(0, 16).replace('T', ' ');
    const status: Record<string, Estado> = {};
    await Promise.all(
      contas.map(async (c) => {
        try {
          // Conta conectada pelo 2º projeto OAuth: o token só vale nas credenciais do cliente 2.
          const cred = Number(c.oauth_client) === 2 ? credenciaisDoCliente(2) : { clientId: String(clientId), clientSecret: String(clientSecret) };
          const res = await fetch('https://oauth2.googleapis.com/token', {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              client_id: cred.clientId, client_secret: cred.clientSecret,
              refresh_token: String(c.refresh_token), grant_type: 'refresh_token',
            }),
          });
          const body = await res.json().catch(() => ({}));
          if (!body.access_token) status[String(c.customer_id)] = { scope: 'quebrado', em: agora, erro: body.error || 'sem token' };
          else if (String(body.scope || '').includes('datamanager')) status[String(c.customer_id)] = { scope: 'ok', em: agora };
          else status[String(c.customer_id)] = { scope: 'falta', em: agora };
        } catch (err) {
          status[String(c.customer_id)] = { scope: 'quebrado', em: agora, erro: err instanceof Error ? err.message : 'erro' };
        }
      })
    );
    await d1Query(
      'INSERT INTO kv_config (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ['ADS_SCOPE_STATUS', JSON.stringify(status)]
    );
    const contagem = Object.values(status).reduce((a, s) => ({ ...a, [s.scope]: (a[s.scope] || 0) + 1 }), {} as Record<string, number>);
    return NextResponse.json({ ok: true, status, contagem });
  }

  // Link de reconexão de uma conta (uso único).
  if (b.action === 'link') {
    const id = Number(b.id);
    const conta = (await d1Query('SELECT id, label FROM google_ads_accounts WHERE id = ?', [id]))[0];
    if (!conta) return NextResponse.json({ error: 'Conta não encontrada' }, { status: 404 });
    const segredo = crypto.randomUUID().replace(/-/g, '');
    await d1Query('UPDATE google_ads_accounts SET oauth_state = ? WHERE id = ?', [segredo, id]);
    const base = await workerUrl();
    return NextResponse.json({ ok: true, url: `${base}/oauth/google/start?state=${conta.id}.${segredo}`, label: conta.label });
  }

  // Ativar/desativar a conta: desativada some das leituras (painel e monitor), mas o cadastro e o token ficam.
  if (b.action === 'ativar') {
    const id = Number(b.id);
    if (!id) return NextResponse.json({ error: 'id obrigatório' }, { status: 400 });
    await d1Query('UPDATE google_ads_accounts SET enabled = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [b.ativa ? 1 : 0, id]);
    return NextResponse.json({ ok: true });
  }

  // Desconectar de verdade (apaga o token). Só quando o usuário pedir: sem o
  // token o painel perde as métricas daquela conta até reconectar.
  if (b.action === 'desconectar') {
    const id = Number(b.id);
    await d1Query('UPDATE google_ads_accounts SET refresh_token = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: 'Ação desconhecida' }, { status: 400 });
}
