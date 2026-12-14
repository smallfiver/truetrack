-- ─────────────────────────────────────────────────────────────────────────────
-- Migration: 001_google_ads_hierarchy
-- Adds full Google Ads hierarchy: campaigns, ad groups, ads
-- ─────────────────────────────────────────────────────────────────────────────

-- Campaigns
CREATE TABLE IF NOT EXISTS google_ads_campaigns (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    UUID NOT NULL,
  product_id      UUID,
  account_id      UUID NOT NULL REFERENCES google_ads_accounts(id) ON DELETE CASCADE,
  campaign_id     TEXT NOT NULL,                         -- Google Ads campaign ID
  campaign_name   TEXT NOT NULL,
  campaign_type   TEXT NOT NULL DEFAULT 'SEARCH',        -- SEARCH | DISPLAY | SHOPPING | VIDEO | PERFORMANCE_MAX
  status          TEXT NOT NULL DEFAULT 'ENABLED',       -- ENABLED | PAUSED | REMOVED
  daily_budget    NUMERIC(14, 2),                        -- daily budget in BRL
  spend           NUMERIC(14, 2) NOT NULL DEFAULT 0,
  revenue         NUMERIC(14, 2) NOT NULL DEFAULT 0,
  impressions     BIGINT NOT NULL DEFAULT 0,
  clicks          BIGINT NOT NULL DEFAULT 0,
  conversions     INTEGER NOT NULL DEFAULT 0,
  synced_at       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (account_id, campaign_id)
);

-- Ad Groups
CREATE TABLE IF NOT EXISTS google_ads_ad_groups (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    UUID NOT NULL,
  product_id      UUID,
  campaign_id     UUID NOT NULL REFERENCES google_ads_campaigns(id) ON DELETE CASCADE,
  ad_group_id     TEXT NOT NULL,                         -- Google Ads ad group ID
  ad_group_name   TEXT NOT NULL,
  status          TEXT NOT NULL DEFAULT 'ENABLED',       -- ENABLED | PAUSED
  spend           NUMERIC(14, 2) NOT NULL DEFAULT 0,
  revenue         NUMERIC(14, 2) NOT NULL DEFAULT 0,
  impressions     BIGINT NOT NULL DEFAULT 0,
  clicks          BIGINT NOT NULL DEFAULT 0,
  conversions     INTEGER NOT NULL DEFAULT 0,
  synced_at       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (campaign_id, ad_group_id)
);

-- Ads
CREATE TABLE IF NOT EXISTS google_ads_ads (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  workspace_id    UUID NOT NULL,
  product_id      UUID,
  ad_group_id     UUID NOT NULL REFERENCES google_ads_ad_groups(id) ON DELETE CASCADE,
  campaign_id     UUID NOT NULL REFERENCES google_ads_campaigns(id) ON DELETE CASCADE,
  ad_id           TEXT NOT NULL,                         -- Google Ads ad ID
  ad_headline     TEXT,                                  -- primary headline
  ad_description  TEXT,
  ad_type         TEXT NOT NULL DEFAULT 'RSA',           -- RSA | ETA | Display | Shopping | Video | P.Max
  status          TEXT NOT NULL DEFAULT 'ENABLED',       -- ENABLED | PAUSED | DISAPPROVED
  spend           NUMERIC(14, 2) NOT NULL DEFAULT 0,
  revenue         NUMERIC(14, 2) NOT NULL DEFAULT 0,
  impressions     BIGINT NOT NULL DEFAULT 0,
  clicks          BIGINT NOT NULL DEFAULT 0,
  conversions     INTEGER NOT NULL DEFAULT 0,
  synced_at       TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (ad_group_id, ad_id)
);

-- Indexes for common queries
CREATE INDEX IF NOT EXISTS idx_campaigns_account    ON google_ads_campaigns (account_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_workspace  ON google_ads_campaigns (workspace_id);
CREATE INDEX IF NOT EXISTS idx_campaigns_status     ON google_ads_campaigns (status);
CREATE INDEX IF NOT EXISTS idx_ad_groups_campaign   ON google_ads_ad_groups (campaign_id);
CREATE INDEX IF NOT EXISTS idx_ad_groups_workspace  ON google_ads_ad_groups (workspace_id);
CREATE INDEX IF NOT EXISTS idx_ads_ad_group         ON google_ads_ads (ad_group_id);
CREATE INDEX IF NOT EXISTS idx_ads_campaign         ON google_ads_ads (campaign_id);
CREATE INDEX IF NOT EXISTS idx_ads_workspace        ON google_ads_ads (workspace_id);

-- Auto-update updated_at
CREATE OR REPLACE FUNCTION trigger_set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DO $$ BEGIN
  CREATE TRIGGER set_campaigns_updated_at
    BEFORE UPDATE ON google_ads_campaigns
    FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_ad_groups_updated_at
    BEFORE UPDATE ON google_ads_ad_groups
    FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TRIGGER set_ads_updated_at
    BEFORE UPDATE ON google_ads_ads
    FOR EACH ROW EXECUTE FUNCTION trigger_set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- RLS (Row-Level Security) — enable and add workspace policy
ALTER TABLE google_ads_campaigns ENABLE ROW LEVEL SECURITY;
ALTER TABLE google_ads_ad_groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE google_ads_ads       ENABLE ROW LEVEL SECURITY;

-- Policies: users only see rows belonging to their workspace
CREATE POLICY "campaigns_workspace_isolation"
  ON google_ads_campaigns FOR ALL
  USING (workspace_id = (SELECT id FROM workspaces WHERE owner_id = auth.uid() LIMIT 1));

CREATE POLICY "ad_groups_workspace_isolation"
  ON google_ads_ad_groups FOR ALL
  USING (workspace_id = (SELECT id FROM workspaces WHERE owner_id = auth.uid() LIMIT 1));

CREATE POLICY "ads_workspace_isolation"
  ON google_ads_ads FOR ALL
  USING (workspace_id = (SELECT id FROM workspaces WHERE owner_id = auth.uid() LIMIT 1));
