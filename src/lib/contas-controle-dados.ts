// Leitura do CONTROLE DE CONTAS, saída da rota /api/geral/contas-controle para ser usada também pelo Subidor e pelo MCP.
import { d1Query, type D1Row } from './d1';
import { type ContaControle, type ListaContas, type Situacao, caida, diaBrt, erroEmPortugues, isoUtc, motivoEmPortugues, numeroDaConta } from './contas-controle';
import { hierarquiaDeContas, papelDaConta } from './hierarquia-contas';
import { estadoTagNativa } from './tag-nativa';

/**
 * CONTROLE DE CONTAS — a lista de TODAS as contas do Google Ads (ativas, suspensas, sem login, desativadas),
 * com situação, gasto, campanhas, queda, login, produto, TAG e problemas em aberto.
 *
 * NÃO consulta o Google: só lê o que o monitor da VPS e o Worker gravaram no banco. Quem lê o Google é a rota
 * /api/geral/contas-controle/detalhe, uma conta por vez, a pedido.
 *
 * Banco: 8 consultas simples, em paralelo, agregadas por conta; a junção é feita aqui. Guardado por 50 s.
 */
export const TTL_CONTAS_MS = 50_000;
/** Conta ativa sem leitura há mais que isto = atrasada. Conta caída é lida mais devagar (1 vez por hora ou por dia). */
const ATRASO_ATIVA_MIN = 120;
const ATRASO_CAIDA_MIN = 36 * 60;
/** Queda vista até isto depois de a conta entrar no painel = já entrou caída (o dia real da queda não é conhecido). */
const JA_ENTROU_CAIDA_MS = 2 * 3600_000;

const num = (v: unknown) => Number(v) || 0;
const lista = (json: unknown): string[] => {
  try { const a = JSON.parse(String(json || '[]')); return Array.isArray(a) ? a.map(String).filter(Boolean) : []; } catch { return []; }
};
const objeto = (json: unknown): Record<string, unknown> => {
  try { const o = JSON.parse(String(json || '{}')); return o && typeof o === 'object' ? o : {}; } catch { return {}; }
};
const diasEntre = (de: string, ate: string) => Math.round((Date.parse(ate.slice(0, 10)) - Date.parse(de.slice(0, 10))) / 86400_000);

/** Lista de todas as contas do Google Ads (só banco). Usada pelo Controle de contas, pelo Subidor e pelo conector MCP. */
export async function montarListaDeContas(): Promise<ListaContas> {
  const agora = Date.now();
  const hoje = diaBrt(agora);
  const [contas, gastos, camps, ocorrencias, kv, envios, ligadas, gestores] = await Promise.all([
    d1Query(
      `SELECT a.id, a.label, a.customer_id, a.login_customer_id, a.google_email, a.oauth_client, a.enabled, a.products, a.conversion_action_id,
              a.gestor_id, a.last_error, a.created_at, (a.refresh_token IS NOT NULL AND a.refresh_token != '') AS com_login,
              s.account_status, s.checked_at
       FROM google_ads_accounts a LEFT JOIN ads_account_status s ON s.customer_id = a.customer_id
       ORDER BY a.label`
    ),
    d1Query(
      `SELECT customer_id, SUM(cost) AS total,
              SUM(CASE WHEN date = ? THEN cost ELSE 0 END) AS hoje,
              SUM(CASE WHEN date >= ? THEN cost ELSE 0 END) AS d7,
              SUM(CASE WHEN date >= ? THEN cost ELSE 0 END) AS d30,
              MIN(CASE WHEN cost > 0 THEN date END) AS primeiro, MAX(CASE WHEN cost > 0 THEN date END) AS ultimo
       FROM upfiy_campaign_daily GROUP BY customer_id`,
      [hoje, diaBrt(agora, 6), diaBrt(agora, 29)]
    ),
    d1Query("SELECT customer_id, COUNT(*) AS total, SUM(CASE WHEN status = 'ENABLED' THEN 1 ELSE 0 END) AS ativas FROM upfiy_campaign_meta GROUP BY customer_id"),
    d1Query("SELECT customer_id, kind, severity, first_seen, resolved_at, suspension_reason FROM ads_policy_events WHERE resolved_at IS NULL OR kind = 'account_suspended'"),
    // Chave é a chave primária: faixa (>= e <) usa o índice; LIKE varreria as ~7 mil linhas do kv_config.
    d1Query(
      "SELECT key, value FROM kv_config WHERE key IN ('RISK_SCORES', 'RAPIDO_ESTADO') " +
      "UNION ALL SELECT key, value FROM kv_config WHERE key >= 'ACC_BACKOFF_' AND key < 'ACC_BACKOFF`'"
    ),
    // O log de conversões guarda a conta no texto ("ok (Data Manager) · conta 8421170235"). Mesma leitura da grade produto × conta.
    d1Query(
      `SELECT substr(detail, instr(detail, 'conta ') + 6, 10) AS cid, COUNT(*) AS n, MAX(created_at) AS ultima FROM conversions_log
       WHERE destination = 'google_ads' AND status = 'sent' AND instr(detail, 'conta ') > 0 AND created_at > datetime('now', '-30 days') GROUP BY cid`
    ).catch(() => [] as D1Row[]),
    d1Query("SELECT DISTINCT customer_id, product_name FROM upfiy_campaign_settings WHERE product_name IS NOT NULL AND product_name <> ''"),
    d1Query('SELECT id, nome FROM upfiy_gestores'),
  ]);

  const tagNativa = await estadoTagNativa([]); // só a leitura guardada (sem Google): tag nativa + META COMPRA
  const gasto = new Map(gastos.map((g) => [String(g.customer_id), g]));
  const camp = new Map(camps.map((c) => [String(c.customer_id), c]));
  const envio = new Map(envios.map((e) => [String(e.cid), e]));
  const gestor = new Map(gestores.map((g) => [Number(g.id), String(g.nome)]));
  const produtosDasCampanhas = new Map<string, string[]>();
  for (const l of ligadas) {
    const cid = String(l.customer_id);
    produtosDasCampanhas.set(cid, [...(produtosDasCampanhas.get(cid) || []), String(l.product_name)]);
  }

  // Ocorrências de política: a última suspensão de cada conta + anúncios reprovados/limitados ainda em aberto.
  const queda = new Map<string, D1Row>();
  const reprovados = new Map<string, number>();
  const limitados = new Map<string, number>();
  for (const o of ocorrencias) {
    const cid = String(o.customer_id);
    if (o.kind === 'account_suspended') {
      const atual = queda.get(cid);
      if (!atual || String(o.first_seen) > String(atual.first_seen)) queda.set(cid, o);
    } else if (!o.resolved_at && o.kind === 'ad_disapproved') reprovados.set(cid, (reprovados.get(cid) || 0) + 1);
    else if (!o.resolved_at && o.kind === 'ad_limited' && o.severity === 'high') limitados.set(cid, (limitados.get(cid) || 0) + 1);
  }

  const kvMapa = new Map(kv.map((r) => [String(r.key), String(r.value ?? '')]));
  const riscos = (objeto(kvMapa.get('RISK_SCORES')).accounts || {}) as Record<string, { score?: number; level?: string; reasons?: unknown }>;
  const rapido = objeto(kvMapa.get('RAPIDO_ESTADO')) as Record<string, { t?: number }>;
  const agoraSql = new Date(agora).toISOString().slice(0, 19).replace('T', ' ');
  // Conta principal e subcontas: sai das mesmas linhas já lidas, sem consulta a mais.
  const hierarquia = hierarquiaDeContas(contas);

  const linhas: ContaControle[] = contas.map((r) => {
    const cid = String(r.customer_id);
    const comLogin = Number(r.com_login) === 1;
    const desativada = Number(r.enabled) !== 1;
    const statusGoogle = r.account_status ? String(r.account_status).toUpperCase() : null;
    const situacao: Situacao =
      statusGoogle === 'SUSPENDED' ? 'suspensa'
      : statusGoogle === 'CANCELED' || statusGoogle === 'CLOSED' ? 'cancelada'
      : !comLogin ? 'sem_login'
      : desativada ? 'desativada'
      : !statusGoogle ? 'nunca_lida'
      : 'ativa';
    const estaCaida = caida(situacao);

    const g = gasto.get(cid);
    const primeiroGasto = g?.primeiro ? String(g.primeiro) : null;
    const ultimoGasto = g?.ultimo ? String(g.ultimo) : null;
    const criadaEm = isoUtc(r.created_at);

    // Queda: só vale enquanto a conta está caída e a ocorrência segue aberta.
    const q = estaCaida ? queda.get(cid) : undefined;
    const caiuEm = q && !q.resolved_at ? isoUtc(q.first_seen) : null;
    const caidaAoConectar = !!caiuEm && !!criadaEm && Date.parse(caiuEm) - Date.parse(criadaEm) < JA_ENTROU_CAIDA_MS;
    let durouDias: number | null = null;
    if (estaCaida && primeiroGasto) {
      // Entrou caída: o dia da queda não é conhecido, então conta só até o último dia com gasto.
      const exata = !!caiuEm && !caidaAoConectar;
      const fim = exata ? diaBrt(Date.parse(caiuEm!)) : ultimoGasto;
      const d = fim ? diasEntre(primeiroGasto, fim) : -1;
      if (d >= 0) durouDias = exata ? Math.max(1, d) : d + 1;
    }

    // Última leitura: a mais nova entre a checagem completa (ads_account_status) e a leitura rápida (RAPIDO_ESTADO, em segundos).
    const completa = isoUtc(r.checked_at);
    const tRapida = num(rapido[cid]?.t) * 1000;
    const lidaMs = Math.max(completa ? Date.parse(completa) : 0, tRapida);
    const lidaEm = lidaMs ? new Date(lidaMs).toISOString() : null;
    const idadeMin = lidaMs ? (agora - lidaMs) / 60000 : null;
    const leituraAtrasada = comLogin && !desativada && idadeMin != null && idadeMin > (estaCaida ? ATRASO_CAIDA_MIN : ATRASO_ATIVA_MIN);

    const rs = riscos[cid];
    const risco = rs ? { nota: num(rs.score), nivel: String(rs.level || ''), motivos: Array.isArray(rs.reasons) ? rs.reasons.map(String) : [] } : null;
    const espera = kvMapa.get(`ACC_BACKOFF_${cid}`);
    const esperaAte = espera && espera > agoraSql ? isoUtc(espera) : null;
    const erro = r.last_error ? String(r.last_error).slice(0, 300) : null;
    const temTag = !!r.conversion_action_id; // destino do envio de vendas (TAG TrueTrack existente): só informativo
    const temTagNativa = tagNativa.has(cid) ? tagNativa.get(cid)! : null;
    const e = envio.get(cid);

    const problemas: ContaControle['problemas'] = [];
    const nRep = reprovados.get(cid) || 0, nLim = limitados.get(cid) || 0;
    if (nRep) problemas.push({ texto: `${nRep} reprovado${nRep > 1 ? 's' : ''}`, dica: 'Anúncios reprovados em aberto', grave: true });
    if (nLim) problemas.push({ texto: `${nLim} limitado${nLim > 1 ? 's' : ''}`, dica: 'Anúncios limitados por política grave, em aberto' });
    if (risco && !estaCaida && (risco.nivel === 'alto' || risco.nivel === 'medio')) {
      problemas.push({ texto: `risco ${risco.nivel === 'alto' ? 'alto' : 'médio'}`, dica: risco.motivos.join(' · '), grave: risco.nivel === 'alto' });
    }
    if (erro) problemas.push({ texto: 'erro do Google', dica: erroEmPortugues(erro), grave: true });
    if (esperaAte) problemas.push({ texto: 'em espera', dica: 'O Google recusou a leitura (sem permissão) e o monitor deu um tempo.' });
    if (situacao === 'nunca_lida') problemas.push({ texto: 'nunca lida', dica: 'O monitor ainda não conseguiu ler esta conta.' });
    else if (leituraAtrasada) problemas.push({ texto: 'leitura atrasada', dica: 'O monitor não lê esta conta há mais tempo que o esperado.' });
    if (temTagNativa === false && !estaCaida && num(g?.d7) > 0) problemas.push({ texto: 'gasta sem tag nativa', dica: 'Gastou nos últimos 7 dias e não tem a tag nativa de compra + META COMPRA: a campanha não otimiza pelas compras.', grave: true });

    return {
      id: Number(r.id), customerId: cid, numero: numeroDaConta(cid), nome: r.label ? String(r.label) : `Conta ${numeroDaConta(cid)}`,
      situacao, statusGoogle, comLogin, desativada,
      email: r.google_email ? String(r.google_email) : null, oauth: Number(r.oauth_client) === 2 ? 2 : 1,
      mcc: r.login_customer_id ? numeroDaConta(String(r.login_customer_id)) : null,
      gastoHoje: num(g?.hoje), gasto7: num(g?.d7), gasto30: num(g?.d30), gastoTotal: num(g?.total), primeiroGasto, ultimoGasto,
      campAtivas: num(camp.get(cid)?.ativas), campTotal: num(camp.get(cid)?.total),
      criadaEm, caiuEm, caidaAoConectar, motivoQueda: motivoEmPortugues(q?.suspension_reason ? String(q.suspension_reason) : null),
      durouDias, durouAprox: durouDias != null && (!caiuEm || caidaAoConectar),
      lidaEm, leituraAtrasada,
      produtos: [...new Set([...lista(r.products), ...(produtosDasCampanhas.get(cid) || [])])],
      gestor: r.gestor_id != null ? gestor.get(Number(r.gestor_id)) || null : null,
      temTag, temTagNativa, enviadas30: num(e?.n), ultimoEnvio: isoUtc(e?.ultima),
      risco, reprovados: nRep, limitados: nLim, erro, esperaAte, problemas,
      papel: papelDaConta(hierarquia, cid),
    };
  });

  const seteDias = agora - 7 * 86400_000;
  const viva = (c: ContaControle) => !caida(c.situacao);
  return {
    agora: new Date(agora).toISOString(),
    hoje,
    resumo: {
      total: linhas.length,
      ativas: linhas.filter((c) => c.situacao === 'ativa').length,
      suspensas: linhas.filter((c) => caida(c.situacao)).length,
      semLogin: linhas.filter((c) => !c.comLogin).length,
      nuncaLidas: linhas.filter((c) => c.situacao === 'nunca_lida').length,
      desativadas: linhas.filter((c) => c.desativada).length,
      gastandoHoje: linhas.filter((c) => c.gastoHoje > 0).length,
      gastoHoje: linhas.reduce((s, c) => s + c.gastoHoje, 0),
      gasto30: linhas.reduce((s, c) => s + c.gasto30, 0),
      cairam7: linhas.filter((c) => c.caiuEm && !c.caidaAoConectar && Date.parse(c.caiuEm) >= seteDias).length,
      entraramCaidas7: linhas.filter((c) => c.caiuEm && c.caidaAoConectar && Date.parse(c.caiuEm) >= seteDias).length,
      comProblema: linhas.filter((c) => viva(c) && c.problemas.length > 0).length,
      principais: hierarquia.grupos.length,
      emGrupo: linhas.length - hierarquia.avulsas.length,
      avulsas: hierarquia.avulsas.length,
    },
    contas: linhas,
    grupos: hierarquia.grupos,
  };
}

