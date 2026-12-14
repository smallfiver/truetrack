-- ─── Tax configs ───────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS tax_configs (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id          UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  name             TEXT NOT NULL,
  type             TEXT NOT NULL CHECK (type IN ('tax','fee')),
  rate             NUMERIC(6,2) NOT NULL,
  calculation_base TEXT NOT NULL DEFAULT 'revenue' CHECK (calculation_base IN ('revenue','spending')),
  is_active        BOOLEAN NOT NULL DEFAULT true,
  created_at       TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE tax_configs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user owns tax_configs" ON tax_configs FOR ALL USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_tax_configs_user ON tax_configs(user_id);

-- ─── Expenses ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS expenses (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  description TEXT NOT NULL,
  type        TEXT NOT NULL DEFAULT 'unico' CHECK (type IN ('unico','recorrente')),
  category    TEXT NOT NULL DEFAULT 'Outros',
  date        DATE NOT NULL DEFAULT CURRENT_DATE,
  value       NUMERIC(12,2) NOT NULL,
  created_at  TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user owns expenses" ON expenses FOR ALL USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_expenses_user ON expenses(user_id);

-- ─── Notifications ─────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  message    TEXT NOT NULL,
  data       JSONB,
  is_read    BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ DEFAULT NOW()
);
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "user owns notifications" ON notifications FOR ALL USING (auth.uid() = user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_unread ON notifications(user_id, is_read);
