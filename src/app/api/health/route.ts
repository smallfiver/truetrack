import { NextRequest, NextResponse } from 'next/server';
import { getUserFromRequest } from '@/lib/supabase';
import { d1Query } from '@/lib/d1';
import { acharProduto, contasDoProduto, lerProduto } from '@/lib/produtos';

/**
 * Saúde de Contas — lê do D1 o que o monitor da VPS (vps-ads-monitor, a cada 15 min)
 * gravou em `ads_account_status`, cruzado com as contas cadastradas em
 * `google_ads_accounts`. Esta rota NÃO chama a API do Google Ads: só mostra a
 * última checagem do monitor.
 */

type Severity = 'info' | 'warning' | 'critical';
type Issue = { title: string; severity: Severity; description: string; action: string };

type Campaign = {
  id: string | number;
  name: string;
  status: string;          // ENABLED | PAUSED
  primary_status: string;  // ELIGIBLE | PAUSED | NOT_ELIGIBLE | LIMITED | PENDING | ENDED | LEARNING ...
  reasons: string[];
};

const MONITOR_INTERVAL_MIN = 15;
const STALE_AFTER_MIN = 60; // 4 ciclos perdidos = monitor provavelmente parado

const ACCOUNT_STATUS_LABEL: Record<string, string> = {
  ENABLED:   'Ativa',
  SUSPENDED: 'Suspensa',
  CANCELED:  'Cancelada',
  CLOSED:    'Encerrada',
  UNKNOWN:   'Desconhecido',
};
const BAD_ACCOUNT_STATUS = new Set(['SUSPENDED', 'CANCELED', 'CLOSED']);

const REASON_LABEL: Record<string, string> = {
  CAMPAIGN_PAUSED:                  'campanha pausada',
  CAMPAIGN_REMOVED:                 'campanha removida',
  CAMPAIGN_ENDED:                   'campanha encerrada (data final atingida)',
  CAMPAIGN_PENDING:                 'campanha ainda não começou',
  CAMPAIGN_DRAFT:                   'campanha em rascunho',
  CAMPAIGN_GROUP_PAUSED:            'grupo de campanhas pausado',
  BIDDING_STRATEGY_MISCONFIGURED:   'estratégia de lance mal configurada',
  BIDDING_STRATEGY_LIMITED:         'estratégia de lance limitada',
  BIDDING_STRATEGY_LEARNING:        'estratégia de lance em aprendizado',
  BIDDING_STRATEGY_CONSTRAINED:     'estratégia de lance restrita',
  BUDGET_CONSTRAINED:               'limitada pelo orçamento',
  BUDGET_MISCONFIGURED:             'orçamento mal configurado',
  SEARCH_VOLUME_LIMITED:            'baixo volume de pesquisa',
  AD_GROUPS_PAUSED:                 'grupos de anúncios pausados',
  NO_AD_GROUPS:                     'sem grupos de anúncios',
  KEYWORDS_PAUSED:                  'palavras-chave pausadas',
  NO_KEYWORDS:                      'sem palavras-chave',
  AD_GROUP_ADS_PAUSED:              'anúncios pausados',
  NO_AD_GROUP_ADS:                  'sem anúncios',
  HAS_ADS_LIMITED_BY_POLICY:        'anúncios limitados por política',
  HAS_ADS_DISAPPROVED:              'anúncios reprovados',
  MOST_ADS_UNDER_REVIEW:            'maioria dos anúncios em análise',
  HAS_ASSET_GROUPS_DISAPPROVED:     'grupos de recursos reprovados',
  HAS_ASSET_GROUPS_LIMITED_BY_POLICY: 'grupos de recursos limitados por política',
  MOST_ASSET_GROUPS_UNDER_REVIEW:   'maioria dos grupos de recursos em análise',
  NO_ASSET_GROUPS:                  'sem grupos de recursos',
  ASSET_GROUPS_PAUSED:              'grupos de recursos pausados',
  LOW_QUALITY_SCORE:                'índice de qualidade baixo',
  PAYMENT_DECLINED:                 'pagamento recusado',
  MISSING_BILLING_SETUP:            'faturamento não configurado',
};

// Motivos que travam a veiculação de verdade (não é só "pausei porque quis").
const CRITICAL_REASONS = new Set([
  'HAS_ADS_DISAPPROVED', 'HAS_ASSET_GROUPS_DISAPPROVED', 'PAYMENT_DECLINED', 'MISSING_BILLING_SETUP',
  'BIDDING_STRATEGY_MISCONFIGURED', 'BUDGET_MISCONFIGURED',
]);

function reasonText(reasons: string[]): string {
  if (!reasons?.length) return 'sem motivo informado pelo Google';
  return reasons.map((r) => REASON_LABEL[r] ?? r.replace(/_/g, ' ').toLowerCase()).join(', ');
}

/** 1234567890 → 123-456-7890 (formato usado no Google Ads e no painel de contingência). */
function formatCustomerId(id: string | null | undefined): string {
  const digits = String(id ?? '').replace(/\D/g, '');
  if (digits.length !== 10) return String(id ?? '');
  return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
}

/** 'YYYY-MM-DD HH:MM:SS' (UTC do SQLite) → ISO com Z. */
function sqliteUtcToIso(v: string | null | undefined): string | null {
  if (!v) return null;
  const s = String(v).trim();
  const iso = s.includes('T') ? s : s.replace(' ', 'T');
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

function parseCampaigns(json: string | null | undefined): Campaign[] {
  if (!json) return [];
  try {
    const arr = JSON.parse(json);
    if (!Array.isArray(arr)) return [];
    return arr.map((c: any) => ({
      id: c?.id ?? '',
      name: String(c?.name ?? `Campanha ${c?.id ?? ''}`),
      status: String(c?.status ?? ''),
      primary_status: String(c?.primary_status ?? ''),
      reasons: Array.isArray(c?.reasons) ? c.reasons.map(String) : [],
    }));
  } catch {
    return [];
  }
}

function listNames(camps: Campaign[], max = 5): string {
  const names = camps.slice(0, max).map((c) => `"${c.name}"`).join(', ');
  return camps.length > max ? `${names} e mais ${camps.length - max}` : names;
}

export async function GET(request: NextRequest) {
  const user = await getUserFromRequest(request);
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  let rows: any[];
  try {
    rows = await d1Query(
      `SELECT a.id, a.label, a.customer_id, a.enabled, a.last_error, a.products,
              a.created_at, a.updated_at,
              s.account_status, s.campaigns_json, s.last_alert, s.checked_at, s.label AS status_label
         FROM google_ads_accounts a
         LEFT JOIN ads_account_status s
           ON REPLACE(s.customer_id, '-', '') = REPLACE(a.customer_id, '-', '')
        ORDER BY a.enabled DESC, a.label COLLATE NOCASE`
    );
  } catch (err: any) {
    return NextResponse.json({ health: [], error: `Erro ao consultar o banco: ${err.message}` }, { status: 500 });
  }

  // ?product_id=<nome>: só as contas ligadas ao produto (mesma regra da tela Contas do produto).
  const nomeProduto = lerProduto(new URL(request.url).searchParams);
  if (nomeProduto) {
    const produto = await acharProduto(nomeProduto);
    if (!produto) return NextResponse.json({ health: [], error: 'Produto não encontrado.' }, { status: 404 });
    const sem = (v: unknown) => String(v ?? '').replace(/-/g, '');
    const doProduto = new Set([...(await contasDoProduto(produto.name))].map(sem));
    rows = rows.filter((r) => doProduto.has(sem(r.customer_id)));
  }

  const now = Date.now();

  const health = rows.map((r) => {
    const issues: Issue[] = [];
    let status: 'healthy' | 'warning' | 'suspended' = 'healthy';
    let score = 100;
    const bump = (sev: Severity) => {
      if (sev === 'critical') { score = Math.min(score, 40); if (status === 'healthy') status = 'warning'; }
      else if (sev === 'warning') { score = Math.min(score, 70); if (status === 'healthy') status = 'warning'; }
      else score = Math.min(score, 90);
    };
    const add = (issue: Issue) => { issues.push(issue); bump(issue.severity); };

    const enabled = Number(r.enabled) === 1;
    const accountStatus = r.account_status ? String(r.account_status).toUpperCase() : null;
    const checkedIso = sqliteUtcToIso(r.checked_at);
    const campaigns = parseCampaigns(r.campaigns_json);

    // ── Status da conta ─────────────────────────────────────────────────────
    if (accountStatus && BAD_ACCOUNT_STATUS.has(accountStatus)) {
      status = 'suspended';
      score = 0;
      issues.push({
        title: `Conta ${ACCOUNT_STATUS_LABEL[accountStatus]?.toLowerCase() ?? accountStatus} no Google Ads`,
        severity: 'critical',
        description: `O Google Ads retornou status ${accountStatus} para esta conta${r.last_alert ? ` (alerta em ${r.last_alert})` : ''}. Nenhuma campanha veicula enquanto a conta estiver assim.`,
        action: 'Abra a contestação no painel de contingência (botão "Contestar Conta") e acompanhe o caso por lá.',
      });
    } else if (!accountStatus) {
      add({
        title: 'Conta ainda não verificada',
        severity: 'warning',
        description: enabled
          ? 'O monitor de contas (VPS) ainda não gravou nenhuma checagem desta conta.'
          : 'Conta desativada no rastreamento — o monitor só verifica contas ativas.',
        action: enabled
          ? 'Confirme que a conta tem refresh token válido e que o serviço ads-monitor está rodando na VPS.'
          : 'Reative a conta em Configurações → Google Ads se ela deve ser monitorada.',
      });
    } else if (accountStatus === 'UNKNOWN') {
      add({
        title: 'Status da conta desconhecido',
        severity: 'warning',
        description: 'O monitor não conseguiu ler o status da conta na última checagem.',
        action: 'Verifique se a conta de acesso (MCC/login_customer_id) ainda tem permissão sobre esta conta.',
      });
    }

    // ── Monitor atrasado ───────────────────────────────────────────────────
    if (checkedIso && enabled) {
      const ageMin = (now - new Date(checkedIso).getTime()) / 60000;
      if (ageMin > STALE_AFTER_MIN) {
        add({
          title: 'Checagem desatualizada',
          severity: 'warning',
          description: `Última checagem há ${Math.round(ageMin / 60) >= 1 ? `${Math.round(ageMin / 60)} h` : `${Math.round(ageMin)} min`} (o monitor roda a cada ${MONITOR_INTERVAL_MIN} min). Os dados abaixo podem estar velhos.`,
          action: 'Verifique o timer ads-monitor na VPS (systemctl status ads-monitor.timer).',
        });
      }
    }

    if (!enabled && accountStatus) {
      add({
        title: 'Conta desativada no rastreamento',
        severity: 'info',
        description: 'Esta conta está desativada em google_ads_accounts — não recebe conversões nem é monitorada.',
        action: 'Reative em Configurações → Google Ads se ela ainda estiver em uso.',
      });
    }

    // ── Último erro de envio/integração ────────────────────────────────────
    if (r.last_error) {
      add({
        title: 'Erro na integração com o Google Ads',
        severity: 'warning',
        description: String(r.last_error).slice(0, 400),
        action: 'Confira o token de acesso e a ação de conversão da conta em Configurações → Google Ads.',
      });
    }

    // ── Campanhas (só relevante se a conta não estiver suspensa) ───────────
    if (status !== 'suspended' && campaigns.length) {
      const enabledCamps = campaigns.filter((c) => c.status === 'ENABLED');

      const blocked = enabledCamps.filter((c) =>
        c.primary_status === 'NOT_ELIGIBLE' || c.reasons.some((x) => CRITICAL_REASONS.has(x)));
      for (const c of blocked.slice(0, 10)) {
        add({
          title: `Campanha sem veicular: ${c.name}`,
          severity: 'critical',
          description: `Ativa, mas o Google não está veiculando — ${reasonText(c.reasons)}.`,
          action: 'Abra a campanha no Google Ads e corrija o motivo indicado (anúncio reprovado, faturamento, lance ou orçamento).',
        });
      }

      const limited = enabledCamps.filter((c) =>
        !blocked.includes(c) && c.primary_status === 'LIMITED');
      if (limited.length) {
        add({
          title: `${limited.length} campanha${limited.length > 1 ? 's' : ''} com veiculação limitada`,
          severity: 'warning',
          description: limited.slice(0, 5).map((c) => `"${c.name}": ${reasonText(c.reasons)}`).join(' · ')
            + (limited.length > 5 ? ` · e mais ${limited.length - 5}` : ''),
          action: 'Revise orçamento, lances e anúncios limitados por política nessas campanhas.',
        });
      }

      const paused = campaigns.filter((c) => c.status === 'PAUSED');
      if (paused.length) {
        add({
          title: `${paused.length} campanha${paused.length > 1 ? 's' : ''} pausada${paused.length > 1 ? 's' : ''}`,
          severity: 'info',
          description: `Pausadas: ${listNames(paused)}.`,
          action: 'Nenhuma ação necessária se a pausa foi intencional.',
        });
      }

      if (!enabledCamps.length && accountStatus === 'ENABLED') {
        add({
          title: 'Nenhuma campanha ativa',
          severity: 'info',
          description: 'A conta está ativa, mas todas as campanhas estão pausadas.',
          action: 'Ative uma campanha se a conta deveria estar rodando.',
        });
      }
    }

    const statusCampaigns = campaigns.map((c) => ({
      id: String(c.id),
      name: c.name,
      status: c.status,
      primary_status: c.primary_status,
      reasons: c.reasons,
      reasons_label: reasonText(c.reasons),
    }));

    return {
      account_id:     String(r.id),
      account_name:   r.label || r.status_label || `Conta ${formatCustomerId(r.customer_id)}`,
      customer_id:    formatCustomerId(r.customer_id),
      platform:       'google' as const,
      status,
      score,
      issues,
      // A página exige uma data; sem checagem, usa agora (e a issue acima avisa que nunca foi verificada).
      last_checked:   checkedIso ?? new Date().toISOString(),
      monitor_checked_at: checkedIso,
      account_status: accountStatus,
      enabled,
      last_alert:     r.last_alert ?? null,
      campaigns:      statusCampaigns,
    };
  });

  return NextResponse.json({ health, checked_at: new Date().toISOString() });
}
