import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { listAccessibleCustomers, listCustomerClients } from '@/lib/google-ads-d1';
import { timingSafeEqual } from 'node:crypto';
import { avisarGrupo } from '@/lib/wa-bridge';

/** Tarefa agendada da VPS (timer upfiy-descobrir-contas, a cada 3 h): header x-tarefa-token = TAREFA_TOKEN do .env. */
function ehTarefa(request: NextRequest): boolean {
  const esperado = process.env.TAREFA_TOKEN || '';
  const veio = request.headers.get('x-tarefa-token') || '';
  return esperado.length >= 32 && veio.length === esperado.length && timingSafeEqual(Buffer.from(veio), Buffer.from(esperado));
}

/**
 * Descobre conta nova e sub-conta (MCC) dos logins já conectados — sem pedir permissão de novo
 * e sem depender do Worker (o /refresh-accounts precisa de TRACKING_WORKER_TASK_TOKEN e não
 * enxerga sub-conta de administradora).
 *
 * Para cada refresh_token distinto:
 *   1. customers:listAccessibleCustomers → contas que o login vê direto (conta nova criada no Google)
 *   2. em cada conta que é administradora (MCC): customer_client → sub-contas, gravadas com
 *      login_customer_id = a administradora (é o header que a API exige para consultar a filha)
 *
 * Nada é apagado; conta que já existe só ganha login_customer_id se estava vazio.
 * POST { customer_id? }  — só o login daquela conta; sem body, todos os logins.
 */
export const maxDuration = 120;

export async function POST(request: NextRequest) {
  const user = await getUserFromRequest(request);
  const tarefa = !user && ehTarefa(request);
  if (!user && !tarefa) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const b = await request.json().catch(() => ({}));
  const filtro = String(b.customer_id || '').replace(/\D/g, '');

  const contas = await d1Query(
    `SELECT id, customer_id, login_customer_id, refresh_token, google_email, label FROM google_ads_accounts WHERE refresh_token IS NOT NULL${filtro ? ' AND customer_id = ?' : ''}`,
    filtro ? [filtro] : []
  );
  if (!contas.length) return NextResponse.json({ error: filtro ? 'Conta não encontrada.' : 'Nenhuma conta conectada ainda: conecte a primeira pelo botão do Google.' }, { status: 404 });

  // Um login = um refresh_token. Quando há filtro, ainda assim pega todas as contas do mesmo login.
  const tokens = [...new Set(contas.map((c) => String(c.refresh_token)))];
  const todas = filtro
    ? await d1Query('SELECT id, customer_id, login_customer_id, refresh_token, google_email FROM google_ads_accounts WHERE refresh_token IN (' + tokens.map(() => '?').join(',') + ')', tokens)
    : contas;
  const existentes = new Map(todas.map((c) => [String(c.customer_id), c]));

  const novas: { customerId: string; nome: string; via: string }[] = [];
  const subContas: { customerId: string; nome: string; mcc: string }[] = [];
  const erros: string[] = [];

  for (const token of tokens) {
    const doLogin = todas.filter((c) => String(c.refresh_token) === token);
    const email = doLogin.find((c) => c.google_email)?.google_email || null;

    // 1. Contas diretas do login
    let diretas: string[] = [];
    try { diretas = await listAccessibleCustomers(token); } catch (e: any) { erros.push(`${email || doLogin[0]?.customer_id}: ${e.message}`); continue; }
    for (const cid of diretas) {
      if (existentes.has(cid)) continue;
      await d1Query(
        `INSERT OR IGNORE INTO google_ads_accounts (label, customer_id, refresh_token, google_email, products, enabled) VALUES (?, ?, ?, ?, '[]', 1)`,
        [`Conta ${cid}`, cid, token, email]
      );
      existentes.set(cid, { customer_id: cid, refresh_token: token, google_email: email, login_customer_id: null });
      novas.push({ customerId: cid, nome: `Conta ${cid}`, via: 'login' });
    }

    // 2. Sub-contas de cada administradora (MCC). Na tarefa automática fica de fora: hoje nenhuma conta é MCC e o passo
    // custaria 1 consulta por conta (~140) a cada rodada. O botão da tela continua fazendo.
    if (tarefa) continue;
    const raizes = [...new Set([...diretas, ...doLogin.map((c) => String(c.customer_id))])];
    for (const mcc of raizes) {
      let filhas;
      try { filhas = await listCustomerClients(token, mcc); } catch { continue; } // conta comum: não é MCC
      for (const f of filhas) {
        if (f.customerId === mcc || f.manager || f.nivel === 0) continue;
        const nome = f.nome || `Conta ${f.customerId}`;
        const ja = existentes.get(f.customerId);
        if (ja) {
          if (!ja.login_customer_id) await d1Query('UPDATE google_ads_accounts SET login_customer_id = ? WHERE customer_id = ? AND login_customer_id IS NULL', [mcc, f.customerId]);
          continue;
        }
        await d1Query(
          `INSERT OR IGNORE INTO google_ads_accounts (label, customer_id, login_customer_id, refresh_token, google_email, products, enabled) VALUES (?, ?, ?, ?, ?, '[]', 1)`,
          [nome, f.customerId, mcc, token, email]
        );
        existentes.set(f.customerId, { customer_id: f.customerId, refresh_token: token, google_email: email, login_customer_id: mcc });
        subContas.push({ customerId: f.customerId, nome, mcc });
      }
    }
  }

  const entraram = [...novas, ...subContas];
  if (entraram.length) {
    const email = (cid: string) => existentes.get(cid)?.google_email || 'login sem e-mail';
    await avisarGrupo(`🆕 *Conta nova do Google no painel* (${entraram.length})\n` +
      entraram.map((c) => `• ${c.nome} (${c.customerId}) · ${email(c.customerId)}`).join('\n') +
      `\n\n👉 Ligar ao produto em Integrações → Contas do Google.`).catch(() => false);
  }
  return NextResponse.json({ ok: true, novas, subContas, erros, logins: tokens.length });
}
