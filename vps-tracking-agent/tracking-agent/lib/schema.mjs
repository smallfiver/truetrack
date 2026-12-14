import chalk from 'chalk';
import { query } from './d1.mjs';

/**
 * Schema do banco de rastreamento (Cloudflare D1 / SQLite).
 *
 * events    -> todo hit de navegacao e conversao
 * purchases -> tudo que chega por webhook das plataformas de venda
 * leads     -> pessoa consolidada por email/telefone, com atribuicao
 */

export const EVENT_COLUMNS = [
  'event_name',
  'event_id',
  'source',
  'tsid',
  'client_id',
  'session_id',
  'gclid',
  'gbraid',
  'wbraid',
  'fbclid',
  'ttclid',
  'msclkid',
  'fbc',
  'fbp',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'hostname',
  'page_location',
  'page_referrer',
  'page_title',
  'transaction_id',
  'value',
  'currency',
  'items',
  'product_id',
  'product_name',
  'purchase_type',
  'email',
  'phone',
  'name',
  'document',
  'city',
  'state',
  'zip',
  'country',
  'geo_lat',
  'geo_lon',
  'geo_city',
  'geo_region',
  'geo_country',
  'user_agent',
  'device_type',
  'browser',
  'os',
  'engagement_type',
  'engagement_value',
  'ip',
  'raw_params',
  // Qualidade do tráfego (tela Tráfego de Robô): rede de origem + nota 0–100
  'asn', 'as_org', 'bot_score'
];

export const PURCHASE_COLUMNS = [
  'event_name',
  'platform',
  'status',
  'hostname',
  'transaction_id',
  'order_id',
  'value',
  'currency',
  'commission',
  'product_id',
  'product_name',
  'offer_name',
  'purchase_type',
  'payment_method',
  'installments',
  'coupon_code',
  'original_value',
  'customer_name',
  'first_name',
  'customer_email',
  'email_hash',
  'customer_phone',
  'phone_hash',
  'customer_document',
  'customer_city',
  'customer_state',
  'customer_zip',
  'customer_country',
  'ip',
  'tsid',
  'client_id',
  'session_id',
  'gclid',
  'gbraid',
  'wbraid',
  'fbclid',
  'fbc',
  'fbp',
  'ttclid',
  'msclkid',
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'device_type',
  'browser',
  'os',
  'geo_country',
  'geo_region',
  'geo_city',
  'attribution_source',
  'raw_payload'
];

const COLUMN_TYPES = {
  attempts: 'INTEGER DEFAULT 0',
  value: 'REAL',
  commission: 'REAL',
  installments: 'INTEGER',
  engagement_value: 'REAL',
  original_value: 'REAL',
  geo_lat: 'REAL',
  geo_lon: 'REAL',
  asn: 'INTEGER',
  bot_score: 'INTEGER'
};

const BASE_TABLES = [
  `CREATE TABLE IF NOT EXISTS events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     event_name TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS purchases (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     event_name TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS conversions_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     destination TEXT,
     event_name TEXT,
     event_id TEXT,
     transaction_id TEXT,
     value REAL,
     currency TEXT,
     status TEXT,
     detail TEXT,
     attempts INTEGER DEFAULT 0,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Uma linha por conta do Google Ads conectada. O refresh token e por conta:
  // e assim que damos conta de varias contas sem depender de uma MCC unica.
  // client_id/client_secret/developer_token continuam sendo do app (bindings do
  // Worker) — o que muda por conta e quem autorizou e para onde a venda vai.
  `CREATE TABLE IF NOT EXISTS google_ads_accounts (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     label TEXT,
     customer_id TEXT,
     login_customer_id TEXT,
     conversion_action_id TEXT,
     refresh_token TEXT,
     google_email TEXT,
     products TEXT,
     enabled INTEGER DEFAULT 1,
     oauth_state TEXT,
     last_error TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS leads (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     email TEXT,
     phone TEXT,
     name TEXT,
     document TEXT,
     tsid TEXT,
     first_gclid TEXT,
     first_utm_source TEXT,
     first_utm_campaign TEXT,
     last_gclid TEXT,
     last_gbraid TEXT,
     last_wbraid TEXT,
     last_fbclid TEXT,
     last_fbc TEXT,
     last_fbp TEXT,
     last_utm_source TEXT,
     last_utm_medium TEXT,
     last_utm_campaign TEXT,
     purchases_count INTEGER DEFAULT 0,
     total_value REAL DEFAULT 0,
     first_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
     last_seen DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Configuracao grande demais para um binding de texto do Worker (o limite da
  // Cloudflare e 5.1kB). PRODUCT_LIST cresce direto proporcional ao numero de
  // paginas de landing cadastradas — com o tempo estoura o binding, entao mora
  // aqui em vez de no deploy. O Worker le com cache curto (ver loadProductList
  // em worker.js); o valor de fallback no binding continua funcionando (e o
  // que os testes usam, sem precisar mockar D1 para isso).
  `CREATE TABLE IF NOT EXISTS kv_config (
     key TEXT PRIMARY KEY,
     value TEXT,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Ultimo status conhecido de cada conta do Google Ads, gravado pelo monitor
  // que roda na VPS (fora do Worker). Serve pra ele saber se algo piorou desde
  // a ultima checagem (e so entao mandar aviso) e pro painel mostrar o status
  // sem precisar consultar a API do Google Ads na hora.
  // Login do painel UPFIY (uso interno). Substitui o Supabase Auth, que saiu
  // do ar. Senha em scrypt (salt:hash em hex), nunca em texto.
  `CREATE TABLE IF NOT EXISTS upfiy_users (
     id TEXT PRIMARY KEY,
     email TEXT NOT NULL UNIQUE,
     name TEXT,
     company_name TEXT,
     plan TEXT DEFAULT 'interno',
     password_hash TEXT NOT NULL,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Sininho de notificações do UPFIY (por usuário do painel).
  `CREATE TABLE IF NOT EXISTS upfiy_notifications (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id TEXT,
     type TEXT,
     title TEXT,
     message TEXT,
     data TEXT,
     is_read INTEGER DEFAULT 0,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // ---- Painel UPFIY (uso interno, um negócio só: sem user_id nos dados de negócio) ----
  // Entrega: o que cada produto libera, o acesso de cada compra e o log de aberturas.
  `CREATE TABLE IF NOT EXISTS upfiy_deliverables (
     id INTEGER PRIMARY KEY AUTOINCREMENT, product TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT 'link',
     nome TEXT NOT NULL, url TEXT, instrucoes TEXT, ordem INTEGER DEFAULT 0, enabled INTEGER DEFAULT 1,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_access (
     id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL UNIQUE, purchase_id INTEGER, transaction_id TEXT,
     product TEXT, customer_email TEXT, customer_name TEXT, status TEXT DEFAULT 'ativo', revoked_reason TEXT,
     opens INTEGER DEFAULT 0, first_open_at DATETIME, last_open_at DATETIME, last_ip TEXT, last_device TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_access_log (
     id INTEGER PRIMARY KEY AUTOINCREMENT, access_id INTEGER NOT NULL, deliverable_id INTEGER, acao TEXT,
     ip TEXT, device TEXT, geo TEXT, created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Webhook de saida: avisa um sistema do cliente (app, area de membros) e guarda cada tentativa.
  `CREATE TABLE IF NOT EXISTS upfiy_webhooks_out (
     id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL, url TEXT NOT NULL, product TEXT,
     eventos TEXT DEFAULT 'purchase', secret TEXT NOT NULL, enabled INTEGER DEFAULT 1, last_status TEXT,
     last_at DATETIME, falhas INTEGER DEFAULT 0, created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_webhook_deliveries (
     id INTEGER PRIMARY KEY AUTOINCREMENT, webhook_id INTEGER NOT NULL, event_name TEXT, transaction_id TEXT,
     payload TEXT, status TEXT, http_code INTEGER, erro TEXT, tentativas INTEGER DEFAULT 1,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP, next_try_at DATETIME
   )`,
  // PRODUTOS — fonte unica da verdade. Antes o produto era so uma entrada do
  // JSON PRODUCT_LIST (kv_config), sobrescrito a cada deploy a partir de um
  // arquivo local: nao dava para cadastrar por tela, nao havia trava de colisao
  // e nada ligava produto a meta de CPA, GA4 ou VSL. O Worker continua lendo
  // kv_config.PRODUCT_LIST — que agora e GERADO a partir destas tabelas a cada
  // alteracao (o Worker nao muda).
  //   name  = chave (e o que o Worker grava em purchases.product_name) — nao muda
  //   label = nome de exibicao, editavel
  //   kind  = front | bump | upsell | downsell (um bump NAO tem pai fixo: o
  //           mesmo bump sai com varios fronts, entao o vinculo e por pedido)
  `CREATE TABLE IF NOT EXISTS upfiy_products (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL UNIQUE,
     label TEXT,
     kind TEXT NOT NULL DEFAULT 'front',
     position INTEGER NOT NULL DEFAULT 0,
     cpa_target REAL,
     ga4_property_id TEXT,
     vturb_players TEXT,
     active INTEGER NOT NULL DEFAULT 1,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Tokens que identificam o produto: UUID do checkout, codigo do produto,
  // dominio da landing, trecho do nome, ou regex (prefixo re:). O MESMO token
  // nunca pode estar em dois produtos (indice unico); colisao por trecho
  // ("manuscrito" dentro de "manuscrito-mirror...") e barrada na tela.
  `CREATE TABLE IF NOT EXISTS upfiy_product_tokens (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     product_id INTEGER NOT NULL,
     token TEXT NOT NULL,
     type TEXT NOT NULL DEFAULT 'text',
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Conversas do WhatsApp da recuperacao: o cliente responde a cobranca e
  // alguem precisa ler e responder. Antes disso a resposta se perdia no chip.
  `CREATE TABLE IF NOT EXISTS upfiy_wa_messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     phone TEXT NOT NULL,
     direction TEXT NOT NULL,
     text TEXT,
     wa_id TEXT,
     source TEXT DEFAULT 'chip',
     push_name TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     read_at DATETIME
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_expenses (
     id TEXT PRIMARY KEY,
     description TEXT NOT NULL,
     type TEXT DEFAULT 'unico',
     category TEXT DEFAULT 'Outros',
     date TEXT NOT NULL,
     value REAL NOT NULL,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_tax_configs (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     type TEXT NOT NULL,
     rate REAL NOT NULL,
     calculation_base TEXT DEFAULT 'revenue',
     is_active INTEGER DEFAULT 1,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_rules (
     id TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     active INTEGER DEFAULT 1,
     scope TEXT DEFAULT 'campaigns',
     metric TEXT NOT NULL,
     operator TEXT NOT NULL,
     threshold REAL NOT NULL,
     period TEXT DEFAULT '7d',
     action TEXT NOT NULL,
     action_value REAL,
     frequency TEXT DEFAULT '1h',
     max_executions INTEGER DEFAULT 0,
     last_executed_at DATETIME,
     executions_today INTEGER DEFAULT 0,
     description TEXT,
     filter_name_contains TEXT,
     mode TEXT DEFAULT 'simulacao',
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Recuperação por WhatsApp (chip próprio): uma mensagem por evento (Pix não
  // pago, checkout abandonado, cartão recusado) e se a pessoa comprou depois.
  `CREATE TABLE IF NOT EXISTS upfiy_recovery_messages (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     event_id INTEGER UNIQUE,
     kind TEXT,
     phone TEXT,
     email TEXT,
     customer_name TEXT,
     product_name TEXT,
     value REAL,
     status TEXT,
     error TEXT,
     sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     recovered_purchase_id INTEGER,
     recovered_value REAL,
     recovered_at DATETIME
   )`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_recovery_phone ON upfiy_recovery_messages(phone, sent_at)`,
  // Testes A/B pelo Worker: /ab/<slug> sorteia a versão (fixa por visitante) e
  // redireciona. upfiy_ab_assign guarda visitante -> versão, e o resultado sai
  // do join com purchases.tsid.
  `CREATE TABLE IF NOT EXISTS upfiy_ab_tests (
     slug TEXT PRIMARY KEY,
     name TEXT NOT NULL,
     kind TEXT,
     status TEXT DEFAULT 'ativo',
     variants TEXT NOT NULL,
     winner TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     ended_at DATETIME
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_ab_visits (
     slug TEXT NOT NULL,
     variant TEXT NOT NULL,
     day TEXT NOT NULL,
     n INTEGER DEFAULT 0,
     PRIMARY KEY (slug, variant, day)
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_ab_assign (
     slug TEXT NOT NULL,
     tsid TEXT NOT NULL,
     variant TEXT NOT NULL,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (slug, tsid)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_ab_assign_tsid ON upfiy_ab_assign(tsid)`,
  // Cópia local das campanhas do Google Ads (monitor sincroniza de hora em hora).
  // O painel lê daqui: abre na hora e não gasta a cota diária da API do Google.
  `CREATE TABLE IF NOT EXISTS upfiy_campaign_meta (
     customer_id TEXT NOT NULL,
     campaign_id TEXT NOT NULL,
     account_label TEXT,
     name TEXT,
     status TEXT,
     primary_status TEXT,
     channel_type TEXT,
     bidding TEXT,
     budget REAL,
     budget_rn TEXT,
     budget_shared INTEGER DEFAULT 0,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (customer_id, campaign_id)
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_campaign_daily (
     customer_id TEXT NOT NULL,
     campaign_id TEXT NOT NULL,
     date TEXT NOT NULL,
     cost REAL DEFAULT 0,
     clicks INTEGER DEFAULT 0,
     impressions INTEGER DEFAULT 0,
     conversions REAL DEFAULT 0,
     views INTEGER DEFAULT 0,
     PRIMARY KEY (customer_id, campaign_id, date)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_campaign_daily_date ON upfiy_campaign_daily(date)`,
  // Funil por página (visitantes únicos -> clicaram em comprar), por dia de
  // Brasília. O monitor calcula a partir de events (pesado demais pra fazer ao vivo);
  // vendas/Pix/abandono vêm de purchases na hora de mostrar.
  `CREATE TABLE IF NOT EXISTS upfiy_page_funnel (
     hostname TEXT NOT NULL,
     date TEXT NOT NULL,
     visitors INTEGER DEFAULT 0,
     checkouts INTEGER DEFAULT 0,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (hostname, date)
   )`,
  // Onde o anúncio rodou (canal do YouTube, app, site) nos últimos 7 dias, por
  // conta — o monitor atualiza de 6 em 6h (1 consulta por conta). Base da tela
  // "Tráfego de Robô" pra achar canal que gasta e não converte.
  `CREATE TABLE IF NOT EXISTS upfiy_placements (
     customer_id TEXT NOT NULL,
     placement TEXT NOT NULL,
     type TEXT,
     name TEXT,
     url TEXT,
     cost REAL DEFAULT 0,
     clicks INTEGER DEFAULT 0,
     impressions INTEGER DEFAULT 0,
     conversions REAL DEFAULT 0,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (customer_id, placement)
   )`,
  // Exclusões feitas pelo painel (nível de conta no Google Ads).
  `CREATE TABLE IF NOT EXISTS upfiy_exclusions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     customer_id TEXT NOT NULL,
     placement TEXT NOT NULL,
     type TEXT,
     name TEXT,
     reason TEXT,
     resource_name TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Recuperação por E-MAIL (Resend): um e-mail por evento e se a pessoa comprou depois.
  `CREATE TABLE IF NOT EXISTS upfiy_recovery_emails (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     event_id INTEGER UNIQUE,
     kind TEXT,
     email TEXT,
     customer_name TEXT,
     product_name TEXT,
     value REAL,
     status TEXT,
     error TEXT,
     sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     recovered_purchase_id INTEGER,
     recovered_value REAL,
     recovered_at DATETIME
   )`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_recovery_emails_email ON upfiy_recovery_emails(email, sent_at)`,
  // Inteligência de Canais: histórico permanente de onde o anúncio rodou, por conta,
  // campanha e MÊS (só canal com gasto >= R$1 no mês ou com conversão — o resto é
  // poeira e estouraria o D1). Conversões = as da própria conta do Google Ads.
  `CREATE TABLE IF NOT EXISTS upfiy_channels (
     customer_id TEXT NOT NULL,
     campaign_id TEXT NOT NULL,
     placement TEXT NOT NULL,
     month TEXT NOT NULL,
     type TEXT,
     name TEXT,
     url TEXT,
     cost REAL DEFAULT 0,
     clicks INTEGER DEFAULT 0,
     impressions INTEGER DEFAULT 0,
     conversions REAL DEFAULT 0,
     conv_value REAL DEFAULT 0,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (customer_id, campaign_id, placement, month)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_channels_placement ON upfiy_channels(placement)`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_channels_month ON upfiy_channels(month)`,
  // Totais por conta/mês: o que o Google detalha por canal x o total gasto.
  // A diferença é o "Total: outros" (inventário que o Google não abre por canal).
  `CREATE TABLE IF NOT EXISTS upfiy_channel_totals (
     customer_id TEXT NOT NULL,
     month TEXT NOT NULL,
     total_cost REAL DEFAULT 0,
     total_conv REAL DEFAULT 0,
     placed_cost REAL DEFAULT 0,
     placed_conv REAL DEFAULT 0,
     channels INTEGER DEFAULT 0,
     truncated INTEGER DEFAULT 0,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (customer_id, month)
   )`,
  // Funis de recuperação (tela Funis): sequência de passos por tipo de evento e por
  // produto (product = '' é o funil padrão, usado por todo produto sem funil próprio).
  `CREATE TABLE IF NOT EXISTS upfiy_funnel_steps (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     product TEXT NOT NULL DEFAULT '',
     kind TEXT NOT NULL,
     position INTEGER DEFAULT 0,
     delay_min INTEGER NOT NULL,
     channel TEXT NOT NULL,
     enabled INTEGER DEFAULT 1,
     subject_pt TEXT, subject_es TEXT,
     body_pt TEXT, body_es TEXT,
     wa_template_pt TEXT, wa_template_es TEXT,
     wa_status_pt TEXT, wa_status_es TEXT,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_funnel_steps ON upfiy_funnel_steps(product, kind)`,
  `CREATE TABLE IF NOT EXISTS upfiy_funnel_sends (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     event_id INTEGER NOT NULL,
     step_id INTEGER NOT NULL,
     kind TEXT, product TEXT, channel TEXT,
     person TEXT, dest TEXT,
     status TEXT, error TEXT, provider_id TEXT,
     sent_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     recovered_value REAL, recovered_at DATETIME,
     UNIQUE (event_id, step_id)
   )`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_funnel_sends_person ON upfiy_funnel_sends(person, sent_at)`,
  // Remetente de e-mail por produto (domínio verificado no Resend).
  `CREATE TABLE IF NOT EXISTS upfiy_email_senders (
     product TEXT PRIMARY KEY,
     from_addr TEXT NOT NULL
   )`,
  // O que cada regra fez (ou faria, no modo simulação) — motor roda no monitor da VPS.
  `CREATE TABLE IF NOT EXISTS upfiy_rule_executions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     rule_id TEXT,
     rule_name TEXT,
     mode TEXT,
     customer_id TEXT,
     account_label TEXT,
     campaign_id TEXT,
     campaign_name TEXT,
     action TEXT,
     metric_value REAL,
     before_value REAL,
     after_value REAL,
     result TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_rule_exec_camp ON upfiy_rule_executions(campaign_id, created_at)`,
  // Campanha do Google Ads -> produto (e CPA alvo). É o que permite gasto e
  // lucro por produto sem depender de uma conta = um produto.
  `CREATE TABLE IF NOT EXISTS upfiy_campaign_settings (
     customer_id TEXT NOT NULL,
     campaign_id TEXT NOT NULL,
     product_name TEXT,
     cpa_target REAL,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     PRIMARY KEY (customer_id, campaign_id)
   )`,
  // Contas do Meta Ads conectadas no UPFIY (token por conta).
  `CREATE TABLE IF NOT EXISTS upfiy_meta_accounts (
     id TEXT PRIMARY KEY,
     name TEXT,
     access_token TEXT NOT NULL,
     token_expires_at DATETIME,
     currency TEXT,
     enabled INTEGER DEFAULT 1,
     last_error TEXT,
     last_synced_at DATETIME,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE TABLE IF NOT EXISTS upfiy_push_subscriptions (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id TEXT,
     endpoint TEXT NOT NULL UNIQUE,
     p256dh TEXT,
     auth TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Variações de hook/CTA geradas pela IA pra um criativo campeão, e o teste
  // de cada uma (id do anúncio novo no Google -> vendas pelo utm_content).
  `CREATE TABLE IF NOT EXISTS upfiy_creative_ideas (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     creative_key TEXT NOT NULL,
     creative_label TEXT,
     kind TEXT NOT NULL,
     text TEXT NOT NULL,
     status TEXT DEFAULT 'ideia',
     test_ad_id TEXT,
     created_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  `CREATE INDEX IF NOT EXISTS idx_upfiy_creative_ideas_key ON upfiy_creative_ideas(creative_key)`,
  `CREATE TABLE IF NOT EXISTS upfiy_ai_recommendations (
     id TEXT PRIMARY KEY,
     user_id TEXT,
     campaign_id TEXT,
     type TEXT,
     status TEXT,
     updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`,
  // Ocorrências de política (anúncio reprovado, conta suspensa), gravadas pelo
  // monitor da VPS. Base da tela "Padrões de bloqueio": motivo, domínio,
  // produto e o que foi alterado nas 48h antes de cada bloqueio.
  `CREATE TABLE IF NOT EXISTS ads_policy_events (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     event_key TEXT NOT NULL UNIQUE,
     customer_id TEXT,
     account_label TEXT,
     kind TEXT,
     severity TEXT,
     policy_topic TEXT,
     policy_type TEXT,
     policy_label TEXT,
     campaign_id TEXT,
     campaign_name TEXT,
     ad_id TEXT,
     evidence TEXT,
     final_url TEXT,
     domain TEXT,
     product_name TEXT,
     suspension_reason TEXT,
     changes_before TEXT,
     first_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
     last_seen DATETIME DEFAULT CURRENT_TIMESTAMP,
     resolved_at DATETIME
   )`,
  `CREATE TABLE IF NOT EXISTS ads_account_status (
     customer_id TEXT PRIMARY KEY,
     label TEXT,
     account_status TEXT,
     campaigns_json TEXT,
     last_alert TEXT,
     checked_at DATETIME DEFAULT CURRENT_TIMESTAMP
   )`
];

const INDEXES = [
  'CREATE INDEX IF NOT EXISTS idx_events_created ON events (created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_events_email ON events (email)',
  'CREATE INDEX IF NOT EXISTS idx_events_tsid ON events (tsid)',
  'CREATE INDEX IF NOT EXISTS idx_events_txn ON events (transaction_id)',
  'CREATE INDEX IF NOT EXISTS idx_events_name ON events (event_name)',
  'CREATE INDEX IF NOT EXISTS idx_events_hostname ON events (hostname)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_wa_msg_waid ON upfiy_wa_messages (wa_id) WHERE wa_id IS NOT NULL',
  'CREATE INDEX IF NOT EXISTS idx_wa_msg_phone ON upfiy_wa_messages (phone, id DESC)',
  'CREATE INDEX IF NOT EXISTS idx_wa_msg_novas ON upfiy_wa_messages (read_at, id DESC)',
  'CREATE INDEX IF NOT EXISTS idx_purchases_hostname ON purchases (hostname)',
  'CREATE INDEX IF NOT EXISTS idx_purchases_type ON purchases (purchase_type)',
  'CREATE INDEX IF NOT EXISTS idx_events_device ON events (device_type)',
  'CREATE INDEX IF NOT EXISTS idx_purchases_device ON purchases (device_type)',
  'CREATE INDEX IF NOT EXISTS idx_events_type ON events (purchase_type)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_events_event_id ON events (event_id) WHERE event_id IS NOT NULL',
  'CREATE INDEX IF NOT EXISTS idx_purchases_created ON purchases (created_at DESC)',
  'CREATE INDEX IF NOT EXISTS idx_purchases_email ON purchases (customer_email)',
  // session_id e product_name faltavam aqui — sao os dois campos mais pesados
  // do dashboard (COUNT DISTINCT session_id e GROUP BY product_name em toda
  // consulta de funil/produto). Sem indice, cada um vira varredura completa da
  // tabela; com events passando de 600 mil linhas isso ficou de 4 a 13
  // segundos por consulta e travava o painel inteiro.
  'CREATE INDEX IF NOT EXISTS idx_events_session ON events (session_id)',
  'CREATE INDEX IF NOT EXISTS idx_events_product ON events (product_name)',
  'CREATE INDEX IF NOT EXISTS idx_purchases_product ON purchases (product_name)',
  'CREATE INDEX IF NOT EXISTS idx_purchases_campaign ON purchases (utm_campaign)',
  'CREATE INDEX IF NOT EXISTS idx_purchases_tsid ON purchases (tsid)',
  // event_name em purchases nunca teve indice — e a condicao mais repetida do
  // sistema (WHERE event_name = 'purchase'/'refund'/...). Hoje a tabela e
  // pequena e nao doia, mas cresce ~500 linhas/dia; melhor ja deixar coberto.
  'CREATE INDEX IF NOT EXISTS idx_purchases_name ON purchases (event_name)',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_purchases_txn ON purchases (transaction_id, event_name) WHERE transaction_id IS NOT NULL',
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_email ON leads (email) WHERE email IS NOT NULL',
  // Garante que a mesma conversao nunca seja enviada duas vezes ao mesmo destino,
  // mesmo se a plataforma reenviar o webhook.
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_conversions_unique ON conversions_log (destination, event_id)',
  'CREATE INDEX IF NOT EXISTS idx_conversions_created ON conversions_log (created_at DESC)',
  // Duas contas nunca podem apontar para o mesmo customer_id do Google Ads:
  // a venda ficaria ambigua e seria enviada duas vezes.
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_gads_customer ON google_ads_accounts (customer_id) WHERE customer_id IS NOT NULL',
  // Um token so pode pertencer a UM produto — dois produtos com o mesmo
  // identificador fazem um roubar as vendas do outro em silencio.
  'CREATE UNIQUE INDEX IF NOT EXISTS idx_product_tokens_token ON upfiy_product_tokens (token)',
  'CREATE INDEX IF NOT EXISTS idx_product_tokens_product ON upfiy_product_tokens (product_id)'
];

async function existingColumns(ctx, table) {
  const rows = await query(ctx, `PRAGMA table_info(${table})`);
  return new Set(rows.map((r) => String(r.name)));
}

async function ensureColumns(ctx, table, wanted) {
  const have = await existingColumns(ctx, table);
  let added = 0;
  for (const col of wanted) {
    if (have.has(col)) continue;
    await query(ctx, `ALTER TABLE ${table} ADD COLUMN ${col} ${COLUMN_TYPES[col] || 'TEXT'}`);
    added++;
  }
  return added;
}

/**
 * Cria e migra o schema. Roda quantas vezes quiser: tabelas usam IF NOT EXISTS
 * e colunas novas entram por ALTER TABLE, entao nada e perdido.
 */
export async function setupSchema(ctx) {
  console.log(chalk.blue('→ D1: criando/migrando schema...'));

  for (const sql of BASE_TABLES) await query(ctx, sql);

  const a = await ensureColumns(ctx, 'events', EVENT_COLUMNS);
  const b = await ensureColumns(ctx, 'purchases', PURCHASE_COLUMNS);
  // Reenvio de conversoes: quantas vezes ja tentamos (teto de 6 no Worker).
  await ensureColumns(ctx, 'conversions_log', ['attempts']);
  // De onde veio a ligacao campanha->produto (manual | dominio | vendas) e o
  // dominio da pagina do anuncio que a justificou.
  await ensureColumns(ctx, 'upfiy_campaign_settings', ['product_source', 'final_domain']);

  for (const sql of INDEXES) {
    try {
      await query(ctx, sql);
    } catch (err) {
      console.log(chalk.yellow(`  aviso (indice): ${err.message}`));
    }
  }

  console.log(
    chalk.green(`✓ Schema pronto (events: +${a} colunas, purchases: +${b} colunas, leads ok).`)
  );
}
