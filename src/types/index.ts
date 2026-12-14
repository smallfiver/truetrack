// ─── Google Ads ────────────────────────────────────────────────────────────────

export type CampaignStatus = 'ENABLED' | 'PAUSED' | 'REMOVED';

export type CampaignType =
  | 'SEARCH'
  | 'DISPLAY'
  | 'SHOPPING'
  | 'VIDEO'
  | 'SMART'
  | 'PERFORMANCE_MAX';

export interface GoogleAdsAccount {
  id: string;
  user_id: string;
  platform: string;
  account_id: string;
  customer_id?: string;           // alias for account_id used in some views
  account_name: string | null;
  enabled: boolean;
  suspension_reason?: string | null;
  last_synced_at: string | null;
  last_sync_at?: string | null;   // alias for last_synced_at
  created_at: string;
}

export interface Campaign {
  id: string;
  user_id: string;
  ad_account_id: string | null;
  google_campaign_id: string;
  name: string;
  status: CampaignStatus;
  campaign_type: CampaignType | null;
  daily_budget: number | null;
  cpa_target: number | null;
  synced_at: string | null;
  created_at: string;
  updated_at: string;
}

// ─── Dashboard / Charts ────────────────────────────────────────────────────────

export interface ChartDataPoint {
  date: string;
  revenue: number;
  spend: number;
  profit: number;
  roas: number;
  clicks: number;
  conversions: number;
}

// ─── Webhooks ──────────────────────────────────────────────────────────────────

export type WebhookPlatform =
  | 'hotmart'
  | 'kiwify'
  | 'kirvano'
  | 'perfectpay'
  | 'eduzz'
  | 'monetizze'
  | 'braip'
  | 'yampi'
  | 'hubla'
  | 'digistore'
  | 'shopify'
  | 'woocommerce'
  | 'cartpanda'
  | 'generic';

export interface WebhookConfig {
  id: string;
  user_id: string;
  platform: WebhookPlatform;
  webhook_url: string;
  secret_key: string;
  active: boolean;
  last_received_at: string | null;
  total_sales: number;
  created_at: string;
}

// ─── Sales ─────────────────────────────────────────────────────────────────────

export interface Sale {
  id: string;
  user_id: string;
  platform: string;
  transaction_id: string;
  status: 'approved' | 'refunded' | 'chargeback' | 'pending';
  amount: number;
  product_name: string | null;
  customer_email: string | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  utm_content: string | null;
  utm_term: string | null;
  utm_keyword: string | null;
  utm_device: string | null;
  utm_network: string | null;
  src: string | null;
  received_at: string;
}

// ─── Automation Rules ──────────────────────────────────────────────────────────

export interface AutomationRule {
  id: string;
  user_id: string;
  google_ads_account_id?: string | null;
  name: string;
  description?: string;
  is_active: boolean;
  active?: boolean;
  scope: 'campaign' | 'campaigns' | 'ad_group' | 'ad_groups' | 'ads';
  filter_name_contains?: string | null;
  condition: {
    metric: string;
    operator: string;
    value: number;
    period: string;
  };
  action: {
    type: string;
    params?: Record<string, unknown>;
  };
  metric?: string;
  operator?: string;
  threshold?: number;
  period?: string;
  action_value?: number | null;
  frequency: string;
  max_executions?: number;
  max_executions_per_day?: number;
  last_executed_at: string | null;
  executions_today?: number;
  created_at: string;
  updated_at?: string;
}

// ─── Notifications ─────────────────────────────────────────────────────────────

export type NotificationType =
  | 'sale'
  | 'chargeback'
  | 'refund'
  | 'alert'
  | 'account_suspended'
  | 'account_health_alert'
  | 'ai_recommendation'
  | 'rule_triggered';

export interface Notification {
  id: string;
  user_id?: string;
  type: NotificationType;
  title: string;
  message: string;
  data?: unknown;
  read?: boolean;
  is_read?: boolean;
  created_at: string;
  action_url?: string;
  action_label?: string;
}

// ─── AI Recommendations ────────────────────────────────────────────────────────

export type AIRecommendationType =
  | 'increase_budget'
  | 'decrease_budget'
  | 'pause_campaign'
  | 'enable_campaign'
  | 'optimize_keywords'
  | 'ad_copy'
  | 'audience'
  | 'bidding';

export interface AIRecommendation {
  id: string;
  user_id?: string;
  campaign_id?: string;
  campaign_name?: string;
  type: AIRecommendationType | string;
  title: string;
  description: string;
  recommendation?: Record<string, unknown>;
  confidence: number;
  estimated_impact?: Record<string, unknown>;
  impact_display?: string;
  status: 'pending' | 'accepted' | 'rejected';
  applied_at: string | null;
  dismissed?: boolean;
  applied?: boolean;
  created_at: string;
}

// ─── Products ──────────────────────────────────────────────────────────────────

export interface Product {
  id: string;
  user_id: string;
  name: string;
  short_label: string;
  created_at: string;
}

// ─── Profile ───────────────────────────────────────────────────────────────────

export interface Profile {
  id: string;
  name: string | null;
  company_name: string | null;
  plan: 'free' | 'starter' | 'pro' | 'enterprise';
  created_at: string;
  updated_at: string;
}
