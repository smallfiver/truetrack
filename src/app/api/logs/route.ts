import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1SafeQuery } from '@/lib/d1';

// LOGS DO RASTREAMENTO — a resposta pra "a venda chegou no Google?", "o webhook foi?", "quem mexeu nisso?".
// Uma lista só, dos últimos registros, com filtro por tipo e busca por texto (transação, campanha, produto).
// Só lê; tabela que não existe ainda devolve vazio (d1SafeQuery).

export type Tipo = 'conversao' | 'webhook_saida' | 'regra' | 'ia' | 'verba' | 'evento';
const LIMITE = 150;

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const tipo = (sp.get('tipo') || 'todos') as Tipo | 'todos';
  const busca = (sp.get('q') || '').trim().slice(0, 80);
  const like = `%${busca}%`;
  const quer = (t: Tipo) => tipo === 'todos' || tipo === t;

  const [conv, wh, regras, ia, verba, eventos] = await Promise.all([
    quer('conversao') ? d1SafeQuery(
      `SELECT id, created_at, destination, event_name, transaction_id, value, currency, status, detail, attempts FROM conversions_log
       ${busca ? 'WHERE transaction_id LIKE ? OR detail LIKE ?' : ''} ORDER BY id DESC LIMIT ${LIMITE}`, busca ? [like, like] : []) : Promise.resolve({ rows: [] }),
    quer('webhook_saida') ? d1SafeQuery(
      `SELECT d.id, d.created_at, d.event_name, d.transaction_id, d.status, d.http_code, d.erro, d.tentativas, w.nome, w.url FROM upfiy_webhook_deliveries d
       LEFT JOIN upfiy_webhooks_out w ON w.id = d.webhook_id ${busca ? 'WHERE d.transaction_id LIKE ? OR w.nome LIKE ?' : ''} ORDER BY d.id DESC LIMIT ${LIMITE}`, busca ? [like, like] : []) : Promise.resolve({ rows: [] }),
    quer('regra') ? d1SafeQuery(
      `SELECT id, created_at, rule_name, mode, account_label, campaign_name, action, metric_value, before_value, after_value, result FROM upfiy_rule_executions
       ${busca ? 'WHERE rule_name LIKE ? OR campaign_name LIKE ?' : ''} ORDER BY id DESC LIMIT ${LIMITE}`, busca ? [like, like] : []) : Promise.resolve({ rows: [] }),
    quer('ia') ? d1SafeQuery(
      `SELECT id, created_at, user_email, produto, tipo, campanha, antes, depois, motivo, resultado FROM upfiy_ia_acoes
       ${busca ? 'WHERE campanha LIKE ? OR produto LIKE ?' : ''} ORDER BY id DESC LIMIT ${LIMITE}`, busca ? [like, like] : []) : Promise.resolve({ rows: [] }),
    quer('verba') ? d1SafeQuery(
      `SELECT id, created_at, user_email, de_nome, de_antes, de_depois, para_nome, para_antes, para_depois, desfeito_em FROM upfiy_realocacoes
       ${busca ? 'WHERE de_nome LIKE ? OR para_nome LIKE ?' : ''} ORDER BY id DESC LIMIT ${LIMITE}`, busca ? [like, like] : []) : Promise.resolve({ rows: [] }),
    quer('evento') ? d1SafeQuery(
      `SELECT id, created_at, event_name, hostname, utm_campaign, product_name, device_type, geo_city, bot_score, CASE WHEN COALESCE(gclid,'') != '' OR COALESCE(gbraid,'') != '' OR COALESCE(wbraid,'') != '' THEN 1 ELSE 0 END AS tem_clique
       FROM events ${busca ? 'WHERE hostname LIKE ? OR product_name LIKE ? OR utm_campaign LIKE ?' : ''} ORDER BY id DESC LIMIT ${tipo === 'evento' ? LIMITE : 40}`, busca ? [like, like, like] : []) : Promise.resolve({ rows: [] }),
  ]);

  type Item = { id: string; at: string; tipo: Tipo; titulo: string; detalhe: string; ok: boolean | null };
  const itens: Item[] = [];
  for (const r of conv.rows) itens.push({ id: `c${r.id}`, at: String(r.created_at), tipo: 'conversao', ok: r.status === 'sent' ? true : r.status === 'error' ? false : null,
    titulo: `${String(r.destination || '').toUpperCase()} · ${r.event_name}${r.transaction_id ? ` · ${r.transaction_id}` : ''}`,
    detalhe: `${r.status}${r.value != null ? ` · ${r.currency || ''} ${Number(r.value).toFixed(2)}` : ''}${r.attempts > 1 ? ` · ${r.attempts} tentativas` : ''}${r.detail ? ` — ${r.detail}` : ''}` });
  for (const r of wh.rows) itens.push({ id: `w${r.id}`, at: String(r.created_at), tipo: 'webhook_saida', ok: r.status === 'ok' || (Number(r.http_code) >= 200 && Number(r.http_code) < 300),
    titulo: `Webhook → ${r.nome || 'destino removido'} · ${r.event_name}${r.transaction_id ? ` · ${r.transaction_id}` : ''}`,
    detalhe: `${r.status || ''}${r.http_code ? ` · HTTP ${r.http_code}` : ''}${r.tentativas > 1 ? ` · ${r.tentativas} tentativas` : ''}${r.erro ? ` — ${r.erro}` : ''}` });
  for (const r of regras.rows) itens.push({ id: `r${r.id}`, at: String(r.created_at), tipo: 'regra', ok: r.result === 'ok' || r.result === 'simulação' ? true : false,
    titulo: `Regra "${r.rule_name}" · ${r.action} · ${r.campaign_name} (${r.account_label})`,
    detalhe: `${r.mode === 'valendo' ? 'VALENDO' : 'simulação'} · métrica ${Number(r.metric_value).toFixed(2)}${r.before_value != null && r.after_value != null ? ` · R$ ${Number(r.before_value).toFixed(0)} → R$ ${Number(r.after_value).toFixed(0)}` : ''} · ${r.result}` });
  for (const r of ia.rows) itens.push({ id: `i${r.id}`, at: String(r.created_at), tipo: 'ia', ok: r.resultado === 'ok',
    titulo: `IA · ${r.tipo} · ${r.campanha} (${r.produto})`, detalhe: `${r.user_email} · ${r.antes || ''}${r.depois ? ` → ${r.depois}` : ''} · ${r.resultado}${r.motivo ? ` — ${r.motivo}` : ''}` });
  for (const r of verba.rows) itens.push({ id: `v${r.id}`, at: String(r.created_at), tipo: 'verba', ok: !r.desfeito_em,
    titulo: `Verba realocada · ${r.de_nome} → ${r.para_nome}`, detalhe: `${r.user_email} · R$ ${Number(r.de_antes).toFixed(0)}→${Number(r.de_depois).toFixed(0)} e R$ ${Number(r.para_antes).toFixed(0)}→${Number(r.para_depois).toFixed(0)}/dia${r.desfeito_em ? ' · desfeita' : ''}` });
  for (const r of eventos.rows) itens.push({ id: `e${r.id}`, at: String(r.created_at), tipo: 'evento', ok: Number(r.bot_score) >= 50 ? false : null,
    titulo: `${r.event_name} · ${r.hostname || '?'}${r.product_name ? ` · ${r.product_name}` : ''}`,
    detalhe: `${r.utm_campaign ? `campanha ${r.utm_campaign} · ` : ''}${r.tem_clique ? 'com clique do Google · ' : ''}${r.device_type || ''}${r.geo_city ? ` · ${r.geo_city}` : ''}${Number(r.bot_score) >= 50 ? ` · robô (${r.bot_score})` : ''}` });

  itens.sort((a, b) => b.at.localeCompare(a.at));
  return NextResponse.json({ itens: itens.slice(0, 300), tipo, q: busca });
}
