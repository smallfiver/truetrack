-- Ensure product_id column exists on campaigns (may already exist via assign-campaigns)
ALTER TABLE campaigns ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES products(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_campaigns_product ON campaigns(user_id, product_id);

-- Add product_id to sales for direct product attribution
ALTER TABLE sales ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES products(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_sales_product ON sales(user_id, product_id);
