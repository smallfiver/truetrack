import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { cacheOuBusca } from '@/lib/cache';
import { ehNossaAcao, gaqlForAccount, listConversionActions, tagNoPadrao } from '@/lib/google-ads-d1';
import { type Bloco, type DetalheBanco, type DetalheGoogle, diaBrt, isoUtc } from '@/lib/contas-controle';

/**
 * CONTROLE DE CONTAS — detalhe de UMA conta.
 *   GET ?conta=<id>                o que está no banco (campanhas, gasto dos últimos dias, ocorrências). Não gasta cota.
 *   GET ?conta=<id>&fonte=google   leitura AO VIVO no Google Ads: 8 consultas, guardadas por 10 min.
 *
 * COTA: a leitura ao vivo só roda a pedido (botão "Ler do Google agora"), uma conta por vez. Só lê: não altera nada na conta.
 * A primeira consulta (dados da conta) vai sozinha: se o Google recusar o login ou a conta, as outras 7 nem saem.
 */
const TTL_BANCO_MS = 45_000;
const TTL_GOOGLE_MS = 10 * 60_000;

const num = (v: unknown) => Number(v) || 0;
const reais = (micros: unknown) => num(micros) / 1e6;

/** Falha que vale para a conta inteira (login, credencial, cota): vira um aviso só, sem bloco nenhum. */
class ErroDaConta extends Error {
  constructor(message: string, public status = 502) { super(message); }
}

/** Erro do Google em português simples. */
function traduzir(msg: string): string {
  if (/CLIENT_ID_2|SECRET_2/.test(msg)) return 'Esta conta entrou pelo segundo projeto OAuth e este computador não tem a credencial dele. No painel publicado a leitura funciona.';
  if (/invalid_grant|expired or revoked|invalid_client|unauthorized_client|client secret/i.test(msg)) return 'O Google recusou o login desta conta. Reconecte a conta em Contas & Permissões.';
  if (/CUSTOMER_NOT_ENABLED|not yet enabled|has been deactivated/i.test(msg)) return 'O Google diz que esta conta não está habilitada (encerrada ou ainda não ativada).';
  if (/RESOURCE_EXHAUSTED|quota|Too many requests/i.test(msg)) return 'A cota do Google Ads acabou por hoje. Tente amanhã.';
  if (/PERMISSION_DENIED|does not have permission|USER_PERMISSION_DENIED/i.test(msg)) return 'Este login não tem permissão nesta conta.';
  return msg.slice(0, 200);
}

async function doBanco(cid: string): Promise<DetalheBanco> {
  const agora = Date.now();
  const hoje = diaBrt(agora), d30 = diaBrt(agora, 29), d14 = diaBrt(agora, 13);
  // As três consultas usam a conta como filtro (chave primária em meta e daily; ads_policy_events tem poucas linhas).
  const [camps, gastos, ocorr] = await Promise.all([
    d1Query('SELECT campaign_id, name, status, primary_status, channel_type, bidding, budget FROM upfiy_campaign_meta WHERE customer_id = ?', [cid]),
    d1Query('SELECT campaign_id, date, cost FROM upfiy_campaign_daily WHERE customer_id = ?', [cid]),
    d1Query(
      `SELECT kind, severity, policy_label, suspension_reason, campaign_name, domain, changes_before, first_seen, resolved_at
       FROM ads_policy_events WHERE customer_id = ? ORDER BY first_seen DESC LIMIT 30`, [cid]),
  ]);

  const porCampanha = new Map<string, { hoje: number; d30: number; total: number }>();
  const porDia = new Map<string, number>();
  for (const g of gastos) {
    const id = String(g.campaign_id), data = String(g.date), custo = num(g.cost);
    const c = porCampanha.get(id) || { hoje: 0, d30: 0, total: 0 };
    c.total += custo;
    if (data >= d30) c.d30 += custo;
    if (data === hoje) c.hoje += custo;
    porCampanha.set(id, c);
    if (data >= d14) porDia.set(data, (porDia.get(data) || 0) + custo);
  }

  return {
    customerId: cid,
    dias: Array.from({ length: 14 }, (_, i) => diaBrt(agora, 13 - i)).map((data) => ({ data, gasto: porDia.get(data) || 0 })),
    campanhas: camps.map((c) => {
      const g = porCampanha.get(String(c.campaign_id));
      return {
        id: String(c.campaign_id), nome: String(c.name || c.campaign_id), situacao: String(c.status || ''),
        situacaoPrincipal: c.primary_status ? String(c.primary_status) : null, canal: c.channel_type ? String(c.channel_type) : null,
        lance: c.bidding ? String(c.bidding) : null, orcamentoDia: c.budget != null ? num(c.budget) : null,
        gastoHoje: g?.hoje || 0, gasto30: g?.d30 || 0, gastoTotal: g?.total || 0,
      };
    }).sort((a, b) => b.gastoHoje - a.gastoHoje || b.gasto30 - a.gasto30 || b.gastoTotal - a.gastoTotal),
    ocorrencias: ocorr.map((o) => {
      let antes: string[] = [];
      try { const a = JSON.parse(String(o.changes_before || '[]')); if (Array.isArray(a)) antes = a.map(String).slice(0, 8); } catch { antes = []; }
      return {
        tipo: String(o.kind || ''), grave: o.severity === 'critical' || o.severity === 'high',
        rotulo: o.suspension_reason || o.policy_label ? String(o.suspension_reason || o.policy_label) : null,
        campanha: o.campaign_name ? String(o.campaign_name) : null, dominio: o.domain ? String(o.domain) : null,
        desde: isoUtc(o.first_seen), resolvidaEm: isoUtc(o.resolved_at), antes,
      };
    }),
  };
}

// ── leitura ao vivo ───────────────────────────────────────────────────────────

const Q_CONTA = `SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.status, customer.test_account,
  customer.manager, customer.auto_tagging_enabled, customer.optimization_score, customer.tracking_url_template, customer.final_url_suffix,
  customer.conversion_tracking_setting.conversion_tracking_status, customer.conversion_tracking_setting.conversion_tracking_id,
  customer.conversion_tracking_setting.accepted_customer_data_terms, customer.conversion_tracking_setting.enhanced_conversions_for_leads_enabled,
  customer.pay_per_conversion_eligibility_failure_reasons FROM customer`;
const Q_FATURAMENTO = `SELECT billing_setup.id, billing_setup.status, billing_setup.payments_account_info.payments_account_id,
  billing_setup.payments_account_info.payments_account_name, billing_setup.payments_account_info.payments_profile_id,
  billing_setup.payments_account_info.payments_profile_name, billing_setup.start_date_time, billing_setup.end_date_time FROM billing_setup`;
const Q_ORCAMENTO = `SELECT account_budget.id, account_budget.status, account_budget.approved_spending_limit_micros, account_budget.approved_spending_limit_type,
  account_budget.amount_served_micros, account_budget.total_adjustments_micros, account_budget.approved_start_date_time,
  account_budget.approved_end_date_time FROM account_budget`;
// segments.date só no WHERE: campanha sem entrega hoje continua vindo, com gasto zero.
const Q_CAMPANHAS = `SELECT campaign.id, campaign.name, campaign.status, campaign.primary_status, campaign.primary_status_reasons,
  campaign.advertising_channel_type, campaign.bidding_strategy_type, campaign_budget.amount_micros, metrics.cost_micros, metrics.impressions,
  metrics.clicks, metrics.conversions FROM campaign WHERE segments.date DURING TODAY AND campaign.status != 'REMOVED'
  ORDER BY metrics.cost_micros DESC LIMIT 60`;
const Q_REPROVADOS = `SELECT ad_group_ad.ad.id, ad_group_ad.ad.name, ad_group_ad.ad.type, ad_group_ad.policy_summary.approval_status,
  ad_group_ad.policy_summary.policy_topic_entries, ad_group.name, campaign.name FROM ad_group_ad
  WHERE ad_group_ad.policy_summary.approval_status IN ('DISAPPROVED', 'APPROVED_LIMITED', 'AREA_OF_INTEREST_ONLY')
    AND ad_group_ad.status != 'REMOVED' AND campaign.status != 'REMOVED' LIMIT 40`;
// O Google só guarda 30 dias de histórico e exige filtro de data e LIMIT.
const Q_ALTERACOES = `SELECT change_event.change_date_time, change_event.user_email, change_event.client_type, change_event.change_resource_type,
  change_event.resource_change_operation, change_event.changed_fields, campaign.name FROM change_event
  WHERE change_event.change_date_time DURING LAST_14_DAYS ORDER BY change_event.change_date_time DESC LIMIT 25`;
const Q_ACESSOS = `SELECT customer_user_access.email_address, customer_user_access.access_role, customer_user_access.access_creation_date_time
  FROM customer_user_access`;

async function doGoogle(cid: string): Promise<DetalheGoogle> {
  const [contas, kv] = await Promise.all([
    d1Query('SELECT customer_id, login_customer_id, refresh_token, conversion_action_id FROM google_ads_accounts WHERE customer_id = ?', [cid]),
    d1Query("SELECT value FROM kv_config WHERE key = 'ADS_QUOTA_BACKOFF'"),
  ]);
  const r = contas[0];
  if (!r) throw new ErroDaConta('Conta não encontrada.', 404);
  if (!r.refresh_token) throw new ErroDaConta('Esta conta está sem login: o painel não consegue ler o Google. Reconecte em Contas & Permissões.', 409);
  const pausa = String(kv[0]?.value || '');
  if (pausa > new Date().toISOString().slice(0, 19).replace('T', ' ')) {
    throw new ErroDaConta('O Google recusou leituras por cota e o sistema deu um tempo. Tente mais tarde.', 429);
  }
  const acc = { customerId: cid, loginCustomerId: r.login_customer_id ? String(r.login_customer_id) : null, _refreshToken: String(r.refresh_token) };

  // 1ª consulta sozinha: se ela falhar, o motivo vale para a conta toda e as outras 7 não gastam cota.
  let c: Awaited<ReturnType<typeof gaqlForAccount>>[number];
  try {
    c = (await gaqlForAccount(acc, Q_CONTA))[0]?.customer || {};
  } catch (err) {
    throw new ErroDaConta(traduzir(err instanceof Error ? err.message : String(err)));
  }
  const rast = c.conversionTrackingSetting || {};

  const bloco = async <T,>(ler: () => Promise<T>): Promise<Bloco<T>> => {
    try { return { ok: true, dados: await ler() }; } catch (err) { return { ok: false, erro: traduzir(err instanceof Error ? err.message : String(err)) }; }
  };
  const [faturamento, orcamentoDaConta, conversoes, campanhas, reprovados, alteracoes, acessos] = await Promise.all([
    bloco(async () => (await gaqlForAccount(acc, Q_FATURAMENTO)).map((x) => {
      const b = x.billingSetup || {}, p = b.paymentsAccountInfo || {};
      return {
        situacao: String(b.status || ''), contaDePagamentos: p.paymentsAccountId || null, nomeDaConta: p.paymentsAccountName || null,
        perfil: p.paymentsProfileId || null, nomeDoPerfil: p.paymentsProfileName || null, desde: b.startDateTime || null, ate: b.endDateTime || null,
      };
    })),
    bloco(async () => (await gaqlForAccount(acc, Q_ORCAMENTO)).map((x) => {
      const o = x.accountBudget || {};
      return {
        situacao: String(o.status || ''), semLimite: o.approvedSpendingLimitType === 'INFINITE',
        limite: o.approvedSpendingLimitMicros != null ? reais(o.approvedSpendingLimitMicros) : null,
        servido: reais(o.amountServedMicros), ajustes: reais(o.totalAdjustmentsMicros),
        desde: o.approvedStartDateTime || null, ate: o.approvedEndDateTime || null,
      };
    })),
    bloco(async () => (await listConversionActions(acc)).map((a) => ({
      id: a.id, nome: a.name, tipo: a.type, categoria: a.category, situacao: a.status, principal: a.primary, contagem: a.contagem, janelaDias: a.janelaDias,
      nossa: ehNossaAcao(a.name), noPadrao: tagNoPadrao(a), usadaPeloPainel: !!r.conversion_action_id && String(r.conversion_action_id) === a.id,
    })).sort((a, b) => Number(b.usadaPeloPainel) - Number(a.usadaPeloPainel) || Number(b.nossa) - Number(a.nossa) || Number(b.principal) - Number(a.principal))),
    bloco(async () => (await gaqlForAccount(acc, Q_CAMPANHAS)).map((x) => ({
      id: String(x.campaign?.id || ''), nome: String(x.campaign?.name || ''), situacao: String(x.campaign?.status || ''),
      situacaoPrincipal: x.campaign?.primaryStatus || null,
      motivos: ((x.campaign?.primaryStatusReasons || []) as string[]).filter((m) => m !== 'UNKNOWN' && m !== 'UNSPECIFIED'),
      canal: x.campaign?.advertisingChannelType || null, lance: x.campaign?.biddingStrategyType || null,
      orcamentoDia: x.campaignBudget?.amountMicros != null ? reais(x.campaignBudget.amountMicros) : null,
      gastoHoje: reais(x.metrics?.costMicros), impressoes: num(x.metrics?.impressions), cliques: num(x.metrics?.clicks), conversoes: num(x.metrics?.conversions),
    }))),
    bloco(async () => (await gaqlForAccount(acc, Q_REPROVADOS)).map((x) => {
      const ad = x.adGroupAd?.ad || {}, pol = x.adGroupAd?.policySummary || {};
      return {
        id: String(ad.id || ''), nome: ad.name || null, tipo: ad.type || null, aprovacao: String(pol.approvalStatus || ''),
        campanha: x.campaign?.name || null, grupo: x.adGroup?.name || null,
        motivos: [...new Set(((pol.policyTopicEntries || []) as { topic?: string }[]).map((t) => String(t.topic || '')).filter(Boolean))],
      };
    })),
    bloco(async () => (await gaqlForAccount(acc, Q_ALTERACOES)).map((x) => {
      const e = x.changeEvent || {};
      return {
        quando: String(e.changeDateTime || '').slice(0, 16), quem: e.userEmail || null, por: e.clientType || null,
        oQue: String(e.changeResourceType || ''), operacao: String(e.resourceChangeOperation || ''),
        campos: String(e.changedFields || '').split(',').map((s) => s.trim()).filter(Boolean).slice(0, 6), campanha: x.campaign?.name || null,
      };
    })),
    bloco(async () => (await gaqlForAccount(acc, Q_ACESSOS)).map((x) => {
      const u = x.customerUserAccess || {};
      return { email: u.emailAddress || null, papel: String(u.accessRole || ''), desde: u.accessCreationDateTime || null };
    })),
  ]);

  return {
    customerId: cid,
    lidoEm: new Date().toISOString(),
    consultas: 8,
    conta: {
      nome: String(c.descriptiveName || ''), moeda: String(c.currencyCode || ''), fuso: String(c.timeZone || ''), situacao: String(c.status || ''),
      teste: !!c.testAccount, administradora: !!c.manager, marcacaoAutomatica: !!c.autoTaggingEnabled,
      notaOtimizacao: c.optimizationScore != null ? num(c.optimizationScore) : null,
      rastreamento: rast.conversionTrackingStatus || null, idRastreamento: rast.conversionTrackingId ? String(rast.conversionTrackingId) : null,
      aceitouTermosDeDados: !!rast.acceptedCustomerDataTerms, conversoesOtimizadasLeads: !!rast.enhancedConversionsForLeadsEnabled,
      inelegivel: ((c.payPerConversionEligibilityFailureReasons || []) as string[]).map(String),
      modeloDeUrl: c.trackingUrlTemplate || null, sufixoDeUrl: c.finalUrlSuffix || null,
    },
    faturamento, orcamentoDaConta, conversoes, campanhas, reprovados, alteracoes, acessos,
  };
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const sp = new URL(request.url).searchParams;
  const cid = (sp.get('conta') || '').replace(/\D/g, '');
  if (!cid) return NextResponse.json({ error: 'Informe a conta.' }, { status: 400 });
  try {
    if (sp.get('fonte') === 'google') return NextResponse.json(await cacheOuBusca(`contas-controle-google:${cid}`, TTL_GOOGLE_MS, () => doGoogle(cid)));
    return NextResponse.json(await cacheOuBusca(`contas-controle-banco:${cid}`, TTL_BANCO_MS, () => doBanco(cid)));
  } catch (err) {
    const status = err instanceof ErroDaConta ? err.status : 500;
    return NextResponse.json({ error: err instanceof Error ? err.message : 'Erro' }, { status });
  }
}
