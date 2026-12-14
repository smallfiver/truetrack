-- ─── Extensions ───────────────────────────────────────────────────────────────
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ─── Profiles (estende auth.users do Supabase) ────────────────────────────────
CREATE TABLE IF NOT EXISTS profiles (
  id            UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  name          TEXT,
  company_name  TEXT,
  plan          TEXT DEFAULT 'free' CHECK (plan IN ('free','starter','pro','enterprise')),
  created_at    TIMESTAMPTZ DEFAULT NOW(),
  updated_at    TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário vê próprio perfil"     ON profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY "Usuário atualiza próprio perfil" ON profiles FOR UPDATE USING (auth.uid() = id);

-- Cria perfil automaticamente ao cadastrar
CREATE OR REPLACE FUNCTION handle_new_user()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER AS $$
BEGIN
  INSERT INTO profiles (id, name, company_name)
  VALUES (
    NEW.id,
    NEW.raw_user_meta_data->>'name',
    NEW.raw_user_meta_data->>'company_name'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION handle_new_user();

-- ─── Contas de Anúncio (Google Ads conectado) ─────────────────────────────────
CREATE TABLE IF NOT EXISTS ad_accounts (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform          TEXT NOT NULL DEFAULT 'google',
  account_id        TEXT NOT NULL,        -- Customer ID do Google (ex: 123-456-7890)
  account_name      TEXT,
  access_token      TEXT,                 -- token OAuth (renovado automaticamente)
  refresh_token     TEXT,                 -- token de renovação (permanente)
  token_expires_at  TIMESTAMPTZ,
  manager_id        TEXT,                 -- MCC account ID, se aplicável
  enabled           BOOLEAN DEFAULT true,
  last_synced_at    TIMESTAMPTZ,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  updated_at        TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, account_id)
);

ALTER TABLE ad_accounts ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário gerencia próprias contas" ON ad_accounts FOR ALL USING (auth.uid() = user_id);
CREATE INDEX idx_ad_accounts_user ON ad_accounts(user_id);

-- ─── Campanhas (sincronizadas do Google Ads) ──────────────────────────────────
CREATE TABLE IF NOT EXISTS campaigns (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  ad_account_id        UUID REFERENCES ad_accounts(id) ON DELETE CASCADE,
  google_campaign_id   TEXT NOT NULL,
  name                 TEXT NOT NULL,
  status               TEXT DEFAULT 'ENABLED' CHECK (status IN ('ENABLED','PAUSED','REMOVED')),
  campaign_type        TEXT,              -- SEARCH, DISPLAY, SHOPPING, VIDEO, PERFORMANCE_MAX
  daily_budget         NUMERIC(12,2),     -- em BRL
  cpa_target           NUMERIC(12,2),     -- CPA desejado (definido pelo usuário)
  synced_at            TIMESTAMPTZ DEFAULT NOW(),
  created_at           TIMESTAMPTZ DEFAULT NOW(),
  updated_at           TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, google_campaign_id)
);

ALTER TABLE campaigns ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário gerencia próprias campanhas" ON campaigns FOR ALL USING (auth.uid() = user_id);
CREATE INDEX idx_campaigns_user ON campaigns(user_id);
CREATE INDEX idx_campaigns_google_id ON campaigns(user_id, google_campaign_id);

-- ─── Grupos de Anúncios ───────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS ad_groups (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  campaign_id          UUID REFERENCES campaigns(id) ON DELETE CASCADE,
  google_adgroup_id    TEXT NOT NULL,
  google_campaign_id   TEXT NOT NULL,
  name                 TEXT NOT NULL,
  status               TEXT DEFAULT 'ENABLED',
  synced_at            TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, google_adgroup_id)
);

ALTER TABLE ad_groups ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário gerencia próprios grupos" ON ad_groups FOR ALL USING (auth.uid() = user_id);

-- ─── Métricas Diárias (sincronizadas do Google Ads) ───────────────────────────
CREATE TABLE IF NOT EXISTS ad_metrics (
  id                   UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id              UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  campaign_id          UUID REFERENCES campaigns(id) ON DELETE SET NULL,
  google_campaign_id   TEXT NOT NULL,
  google_adgroup_id    TEXT,
  date                 DATE NOT NULL,
  spend                NUMERIC(12,2) DEFAULT 0,   -- gasto em BRL
  impressions          INTEGER DEFAULT 0,
  clicks               INTEGER DEFAULT 0,
  conversions          NUMERIC(8,2) DEFAULT 0,
  conversion_value     NUMERIC(12,2) DEFAULT 0,
  synced_at            TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, google_campaign_id, google_adgroup_id, date)
);

ALTER TABLE ad_metrics ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário vê próprias métricas" ON ad_metrics FOR ALL USING (auth.uid() = user_id);
CREATE INDEX idx_metrics_user_date ON ad_metrics(user_id, date DESC);
CREATE INDEX idx_metrics_campaign_date ON ad_metrics(user_id, google_campaign_id, date DESC);

-- ─── Vendas (recebidas via Webhook) ───────────────────────────────────────────
CREATE TABLE IF NOT EXISTS sales (
  id              UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id         UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform        TEXT NOT NULL,           -- hotmart, kiwify, perfectpay, eduzz, monetizze
  transaction_id  TEXT NOT NULL,
  status          TEXT DEFAULT 'approved', -- approved, refunded, chargeback
  amount          NUMERIC(12,2) NOT NULL,  -- faturamento bruto em BRL
  product_name    TEXT,
  customer_email  TEXT,
  -- UTM params do anúncio Google que gerou a venda
  utm_source      TEXT,   -- 'google'
  utm_medium      TEXT,   -- {adgroupid}
  utm_campaign    TEXT,   -- {campaignid} → chave para cruzar com ad_metrics
  utm_content     TEXT,   -- {creative}
  utm_term        TEXT,   -- {placement}::{keyword}
  utm_keyword     TEXT,   -- {keyword}
  utm_device      TEXT,   -- m / t / c
  utm_network     TEXT,   -- g / s / d
  src             TEXT,   -- src param
  raw_payload     JSONB,  -- payload completo do webhook (debug)
  received_at     TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, platform, transaction_id)
);

ALTER TABLE sales ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário gerencia próprias vendas" ON sales FOR ALL USING (auth.uid() = user_id);
CREATE INDEX idx_sales_user_received ON sales(user_id, received_at DESC);
CREATE INDEX idx_sales_utm_campaign ON sales(user_id, utm_campaign);
CREATE INDEX idx_sales_platform ON sales(user_id, platform);

-- ─── Configuração de Webhooks ─────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS webhook_configs (
  id                UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id           UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  platform          TEXT NOT NULL,
  webhook_url       TEXT NOT NULL,    -- URL que o usuário cola na plataforma
  secret_key        TEXT NOT NULL,    -- token único no query string da URL
  active            BOOLEAN DEFAULT true,
  last_received_at  TIMESTAMPTZ,
  total_sales       INTEGER DEFAULT 0,
  created_at        TIMESTAMPTZ DEFAULT NOW(),
  UNIQUE(user_id, platform)
);

ALTER TABLE webhook_configs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário gerencia próprios webhooks" ON webhook_configs FOR ALL USING (auth.uid() = user_id);

-- ─── Regras de Automação ──────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS automation_rules (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id            UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name               TEXT NOT NULL,
  active             BOOLEAN DEFAULT true,
  scope              TEXT DEFAULT 'campaigns',
  metric             TEXT NOT NULL,      -- cpa, roas, spend, etc.
  operator           TEXT NOT NULL,      -- gt, lt, gte, lte
  threshold          NUMERIC(12,4) NOT NULL,
  period             TEXT DEFAULT '7d',
  action             TEXT NOT NULL,      -- pause, enable, increase_budget, etc.
  action_value       NUMERIC(12,4),
  frequency          TEXT DEFAULT '1h',
  max_executions     INTEGER DEFAULT 0,
  last_executed_at   TIMESTAMPTZ,
  executions_today   INTEGER DEFAULT 0,
  created_at         TIMESTAMPTZ DEFAULT NOW(),
  updated_at         TIMESTAMPTZ DEFAULT NOW()
);

ALTER TABLE automation_rules ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Usuário gerencia próprias regras" ON automation_rules FOR ALL USING (auth.uid() = user_id);

-- ─── Triggers de updated_at ───────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN NEW.updated_at = NOW(); RETURN NEW; END;
$$;

DO $$ BEGIN
  CREATE TRIGGER trg_profiles_updated_at        BEFORE UPDATE ON profiles        FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  CREATE TRIGGER trg_ad_accounts_updated_at     BEFORE UPDATE ON ad_accounts     FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  CREATE TRIGGER trg_campaigns_updated_at       BEFORE UPDATE ON campaigns       FOR EACH ROW EXECUTE FUNCTION set_updated_at();
  CREATE TRIGGER trg_automation_rules_updated_at BEFORE UPDATE ON automation_rules FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
