export interface Database {
  public: {
    Tables: {
      campaigns: {
        Row: {
          id: string;
          user_id: string;
          product_id: string | null;
          ad_account_id: string | null;
          google_campaign_id: string;
          name: string;
          status: string;
          campaign_type: string | null;
          daily_budget: number | null;
          cpa_target: number | null;
          synced_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          product_id?: string | null;
          ad_account_id?: string | null;
          google_campaign_id: string;
          name: string;
          status?: string;
          campaign_type?: string | null;
          daily_budget?: number | null;
          cpa_target?: number | null;
          synced_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          product_id?: string | null;
          ad_account_id?: string | null;
          google_campaign_id?: string;
          name?: string;
          status?: string;
          campaign_type?: string | null;
          daily_budget?: number | null;
          cpa_target?: number | null;
          synced_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
      };
      products: {
        Row: {
          id: string;
          user_id: string;
          name: string;
          short_label: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          name: string;
          short_label?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          user_id?: string;
          name?: string;
          short_label?: string | null;
          created_at?: string;
        };
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
  };
}
