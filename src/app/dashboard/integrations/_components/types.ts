import { WebhookPlatform } from '@/types';

export interface WebhookItem {
  id: string;
  platform: WebhookPlatform;
  webhook_url: string;
  status: 'active' | 'inactive';
  last_received_at: string | null;
  sales_count: number;
}

export interface AdAccount {
  id: string;
  name: string;
  platform: 'google' | 'meta';
  status: 'Ativa' | 'Desabilitada' | 'Suspensa';
  enabled: boolean;
  /** Login do Google/Meta dono da conta — agrupa as contas por perfil na tela, como na UTMify. */
  email?: string | null;
}

export interface AdPlatformCard {
  id: string;
  name: string;
  badgeLetter: string;
  badgeColor: string;
  codes: { label: string; code: string }[];
}

export const platformInfo: Record<WebhookPlatform, { name: string; color: string; initials: string }> = {
  hotmart:     { name: 'Hotmart',      color: '#FF6B35', initials: 'HT' },
  kiwify:      { name: 'Kiwify',       color: '#E4E6EB', initials: 'KW' },
  kirvano:     { name: 'Kirvano',      color: '#F97316', initials: 'KV' },
  perfectpay:  { name: 'PerfectPay',   color: '#3B82F6', initials: 'PP' },
  eduzz:       { name: 'Eduzz',        color: '#F59E0B', initials: 'ED' },
  monetizze:   { name: 'Monetizze',    color: '#8B5CF6', initials: 'MN' },
  braip:       { name: 'Braip',        color: '#A855F7', initials: 'BR' },
  yampi:       { name: 'Yampi',        color: '#EF4444', initials: 'YM' },
  hubla:       { name: 'Hubla',        color: '#0EA5E9', initials: 'HB' },
  digistore:   { name: 'Digistore24',  color: '#10B981', initials: 'DS' },
  shopify:     { name: 'Shopify',      color: '#96BF48', initials: 'SH' },
  woocommerce: { name: 'WooCommerce',  color: '#7F54B3', initials: 'WC' },
  cartpanda:   { name: 'CartPanda',    color: '#EC4899', initials: 'CP' },
  generic:     { name: 'Genérico',     color: '#64748B', initials: 'GN' },
};

export const platformGuide: Record<WebhookPlatform, string> = {
  hotmart:     'Acesse Ferramentas → Webhooks → Adicionar Webhook e cole a URL acima.',
  kiwify:      'Acesse Configurações → Integrações → Webhooks e cole a URL acima.',
  kirvano:     'Acesse Configurações → Integrações → Webhooks e cole a URL acima.',
  perfectpay:  'Acesse Configurações → Postback URL e cole a URL acima.',
  eduzz:       'Acesse Ferramentas → Postback e cole a URL acima.',
  monetizze:   'Acesse Configurações → Postback e cole a URL acima.',
  braip:       'Acesse Configurações → Postback / Webhooks e cole a URL acima.',
  yampi:       'Acesse Configurações → Integrações → Webhooks e cole a URL acima.',
  hubla:       'Acesse Configurações → Integrações → Webhooks e cole a URL acima.',
  digistore:   'Acesse Account → Integrations → IPN e cole a URL acima.',
  shopify:     'Acesse Settings → Notifications → Webhooks e cole a URL acima.',
  woocommerce: 'Acesse WooCommerce → Settings → Advanced → Webhooks e cole a URL acima.',
  cartpanda:   'Acesse Configurações → Webhooks e cole a URL acima.',
  generic:     'Cole a URL acima no campo de Postback/Webhook da sua plataforma.',
};

// ATENCAO: isto e so a sugestao inicial. A fonte da verdade e o padrao salvo em
// "Rastreamento > Padrao de UTM" (kv UTM_PADRAO), que a UtmsSection busca na API.
// Usar utm_source=google fixo conflita com as contas, que usam o NOME da campanha.
export const UTM_GOOGLE = `{lpurl}?utm_source=google&utm_campaign={campaignid}&utm_medium={adgroupid}&utm_content={creative}&utm_term={placement}::{keyword}&keyword={keyword}&device={device}&network={network}`;

export const adPlatformCards: AdPlatformCard[] = [
  {
    id: 'google',
    name: 'Código de UTMs do Google',
    badgeLetter: 'G',
    badgeColor: '#4285F4',
    codes: [
      { label: 'Hotmart',   code: UTM_GOOGLE },
      { label: 'Cartpanda', code: UTM_GOOGLE },
      { label: 'Outra',     code: UTM_GOOGLE },
    ],
  },
];
