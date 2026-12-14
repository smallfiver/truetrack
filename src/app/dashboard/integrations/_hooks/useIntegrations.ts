'use client';

import { useState, useEffect, useCallback } from 'react';
import { fetchAuth, getUser, getSession } from '@/lib/auth';
import type { WebhookPlatform } from '@/types';

// ─── Types ────────────────────────────────────────────────────────────────────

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
  /** Login dono da conta (Google) e último erro (Meta: token expirado etc.). */
  email?: string | null;
  erro?: string | null;
}

export type TabId = 'anuncios' | 'webhooks' | 'utms' | 'pixel' | 'testes';

export function useIntegrations() {
  const [activeTab, setActiveTab] = useState<TabId>('anuncios');
  const [webhooks, setWebhooks] = useState<WebhookItem[]>([]);
  const [adAccounts, setAdAccounts] = useState<AdAccount[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [newPlatform, setNewPlatform] = useState<string>('hotmart');
  const [createdWebhook, setCreatedWebhook] = useState<{ url: string; platform: WebhookPlatform } | null>(null);
  const [utmModal, setUtmModal] = useState<any | null>(null); // Type this properly if needed
  const [syncing, setSyncing] = useState(false);
  const [syncingMeta, setSyncingMeta] = useState(false);
  const [metaAccounts, setMetaAccounts] = useState<AdAccount[]>([]);
  const [showAddPixel, setShowAddPixel] = useState(false);
  const [oauthLink, setOauthLink] = useState<string | null>(null);
  const [loadingLink, setLoadingLink] = useState(false);
  const [metaOauthLink, setMetaOauthLink] = useState<string | null>(null);
  const [loadingMetaLink, setLoadingMetaLink] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [showTokenModal, setShowTokenModal] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [tokenLoading, setTokenLoading] = useState(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  
  const [pixels, setPixels] = useState([
    { id: 'px1', name: 'Google Ads – Conversão Principal', type: 'Google', product: 'Qualquer', status: true },
    { id: 'px2', name: 'Meta Pixel – Retargeting', type: 'Meta', product: 'PD1', status: false },
  ]);
  const [newPixel, setNewPixel] = useState({ name: '', type: 'Google', product: '' });

  const handleCopyOauthLink = async () => {
    setLoadingLink(true);
    try {
      const stateParam = userId ? `&state=${userId}` : '';
      const r = await fetch(`/api/auth/google?mode=link${stateParam}`);
      const d = await r.json();
      setOauthLink(d.url);
    } catch {
      setOauthLink(null);
    } finally {
      setLoadingLink(false);
    }
  };

  // Resolve a identidade NO CLICK (não no render). getSession() lê o
  // localStorage sem round-trip de rede, então não falha por instabilidade e
  // não depende do timing do useEffect. Sem state, o callback OAuth — que é uma
  // navegação top-level — nunca descobre quem é o usuário → not_authenticated.
  const resolveUserId = async (): Promise<string | null> => {
    if (userId) return userId;
    try {
      const s = await getSession();
      if (s?.user?.id) return s.user.id;
    } catch { /* cai no getUser */ }
    try {
      const u = await getUser();
      return u?.id ?? null;
    } catch {
      return null;
    }
  };

  const handleConnectGoogle = async () => {
    const uid = await resolveUserId();
    window.location.href = uid ? `/api/auth/google?state=${uid}` : '/auth/login?error=session_missing';
  };

  const handleConnectMeta = async () => {
    const uid = await resolveUserId();
    window.location.href = uid ? `/api/auth/meta?state=${uid}` : '/auth/login?error=session_missing';
  };

  const handleCopyMetaOauthLink = async () => {
    setLoadingMetaLink(true);
    try {
      const stateParam = userId ? `&state=${userId}` : '';
      const r = await fetch(`/api/auth/meta?mode=link${stateParam}`);
      const d = await r.json();
      setMetaOauthLink(d.url);
    } catch {
      setMetaOauthLink(null);
    } finally {
      setLoadingMetaLink(false);
    }
  };

  const handleSyncMeta = async () => {
    setSyncingMeta(true);
    try {
      await fetchAuth('/api/meta-ads/sync', { method: 'POST' });
      const r = await fetchAuth('/api/meta-ads/accounts');
      if (r.ok) {
        const d = await r.json();
        const mapped: AdAccount[] = (d.accounts ?? []).map((a: any) => ({
          id: a.id,
          name: a.account_name ?? 'Conta Meta Ads',
          erro: a.last_error ?? null,
          platform: 'meta',
          status: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(a.account_status) ? 'Suspensa' : a.enabled ? 'Ativa' : 'Desabilitada',
          enabled: a.enabled !== false,
          email: a.google_email ?? null,
        }));
        setMetaAccounts(mapped);
      }
    } catch {
      // keep state
    } finally {
      setSyncingMeta(false);
    }
  };

  const handleConnectToken = async () => {
    if (!tokenInput.trim()) return;
    setTokenLoading(true);
    setTokenError(null);
    try {
      const r = await fetchAuth('/api/meta-ads/connect-token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: tokenInput.trim() }),
      });
      const d = await r.json();
      if (!r.ok) {
        setTokenError(d.error ?? 'Erro ao conectar.');
        return;
      }
      // Reload accounts
      const r2 = await fetchAuth('/api/meta-ads/accounts');
      if (r2.ok) {
        const d2 = await r2.json();
        const mapped: AdAccount[] = (d2.accounts ?? []).map((a: any) => ({
          id: a.id,
          name: a.account_name ?? 'Conta Meta Ads',
          erro: a.last_error ?? null,
          platform: 'meta',
          status: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(a.account_status) ? 'Suspensa' : a.enabled ? 'Ativa' : 'Desabilitada',
          enabled: a.enabled !== false,
          email: a.google_email ?? null,
        }));
        setMetaAccounts(mapped);
      }
      setShowTokenModal(false);
      setTokenInput('');
    } catch {
      setTokenError('Erro de conexão. Tente novamente.');
    } finally {
      setTokenLoading(false);
    }
  };

  const toggleMetaAccount = async (id: string) => {
    const account = metaAccounts.find((a) => a.id === id);
    if (!account) return;
    const newEnabled = !account.enabled;
    setMetaAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: newEnabled, status: newEnabled ? 'Ativa' : 'Desabilitada' } : a)));
    try {
      await fetchAuth('/api/meta-ads/accounts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: id, enabled: newEnabled }),
      });
    } catch {
      setMetaAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: !newEnabled, status: !newEnabled ? 'Ativa' : 'Desabilitada' } : a)));
    }
  };

  const handleCopy = async (text: string, id: string) => {
    try { await navigator.clipboard.writeText(text); } catch { /* fallback */ }
    setCopied(id);
    setTimeout(() => setCopied(null), 2000);
  };

  const toggleAccount = async (id: string) => {
    const account = adAccounts.find((a) => a.id === id);
    if (!account) return;
    const newEnabled = !account.enabled;
    setAdAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: newEnabled, status: newEnabled ? 'Ativa' : 'Desabilitada' } : a)));
    try {
      await fetchAuth('/api/google-ads/accounts', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId: id, enabled: newEnabled }),
      });
    } catch {
      setAdAccounts((prev) => prev.map((a) => (a.id === id ? { ...a, enabled: !newEnabled, status: !newEnabled ? 'Ativa' : 'Desabilitada' } : a)));
    }
  };

  const enableAll = async () => {
    setAdAccounts((prev) => prev.map((a) => ({ ...a, enabled: true, status: 'Ativa' as const })));
    for (const acc of adAccounts) {
      if (!acc.enabled) {
        fetchAuth('/api/google-ads/accounts', {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ accountId: acc.id, enabled: true }),
        }).catch(() => {});
      }
    }
  };

  const handleSync = async () => {
    setSyncing(true);
    try {
      await fetchAuth('/api/google-ads/sync', { method: 'POST' });
      const r = await fetchAuth('/api/google-ads/accounts');
      if (r.ok) {
        const d = await r.json();
        const mapped: AdAccount[] = (d.accounts ?? []).map((a: any) => ({
          id: a.id,
          name: a.account_name ?? 'Conta Google Ads',
          platform: 'google',
          status: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(a.account_status) ? 'Suspensa' : a.enabled ? 'Ativa' : 'Desabilitada',
          enabled: a.enabled !== false,
          email: a.google_email ?? null,
        }));
        setAdAccounts(mapped);
      }
    } catch {
      // keep state
    } finally {
      setSyncing(false);
    }
  };

  const handleCreateWebhook = async () => {
    setShowAdd(false);
    try {
      const res = await fetchAuth('/api/webhooks', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ platform: newPlatform }),
      });
      if (res.ok) {
        const d = await res.json();
        const w = d.webhook;
        if (w) {
          setWebhooks((prev) => [
            {
              id: w.id,
              platform: w.platform as WebhookPlatform,
              webhook_url: w.webhook_url,
              status: w.active ? 'active' : 'inactive',
              last_received_at: w.last_received_at ?? null,
              sales_count: w.total_sales ?? 0,
            },
            ...prev.filter((x) => x.platform !== w.platform),
          ]);
          setCreatedWebhook({ url: w.webhook_url, platform: w.platform as WebhookPlatform });
        }
      }
    } catch {
      // keep state
    }
  };

  const handleDeleteWebhook = async (id: string) => {
    setWebhooks((prev) => prev.filter((w) => w.id !== id));
    try {
      await fetchAuth(`/api/webhooks?id=${id}`, { method: 'DELETE' });
    } catch {
      // already removed from UI
    }
  };

  useEffect(() => {
    fetchAuth('/api/webhooks')
      .then((r) => r.ok ? r.json() : { webhooks: [] })
      .then((d) => {
        const mapped: WebhookItem[] = (d.webhooks ?? []).map((w: any) => ({
          id: w.id,
          platform: w.platform as WebhookPlatform,
          webhook_url: w.webhook_url,
          status: w.active ? 'active' : 'inactive',
          last_received_at: w.last_received_at ?? null,
          sales_count: w.total_sales ?? 0,
        }));
        setWebhooks(mapped);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    // Prioriza getSession (localStorage, sem rede). getUser fica de fallback.
    getSession()
      .then((s) => {
        if (s?.user?.id) { setUserId(s.user.id); return; }
        return getUser().then((u) => { if (u) setUserId(u.id); });
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchAuth('/api/google-ads/accounts')
      .then((r) => r.ok ? r.json() : { accounts: [] })
      .then((d) => {
        const mapped: AdAccount[] = (d.accounts ?? []).map((a: any) => ({
          id: a.id,
          name: a.account_name ?? 'Conta Google Ads',
          platform: 'google',
          status: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(a.account_status) ? 'Suspensa' : a.enabled ? 'Ativa' : 'Desabilitada',
          enabled: a.enabled !== false,
          email: a.google_email ?? null,
        }));
        setAdAccounts(mapped);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchAuth('/api/meta-ads/accounts')
      .then((r) => r.ok ? r.json() : { accounts: [] })
      .then((d) => {
        const mapped: AdAccount[] = (d.accounts ?? []).map((a: any) => ({
          id: a.id,
          name: a.account_name ?? 'Conta Meta Ads',
          erro: a.last_error ?? null,
          platform: 'meta',
          status: ['SUSPENDED', 'CANCELED', 'CLOSED'].includes(a.account_status) ? 'Suspensa' : a.enabled ? 'Ativa' : 'Desabilitada',
          enabled: a.enabled !== false,
          email: a.google_email ?? null,
        }));
        setMetaAccounts(mapped);
      })
      .catch(() => {});
  }, []);

  return {
    activeTab, setActiveTab,
    webhooks, setWebhooks,
    adAccounts, setAdAccounts,
    showAdd, setShowAdd,
    copied, setCopied,
    newPlatform, setNewPlatform,
    createdWebhook, setCreatedWebhook,
    utmModal, setUtmModal,
    syncing, setSyncing,
    syncingMeta, setSyncingMeta,
    metaAccounts, setMetaAccounts,
    showAddPixel, setShowAddPixel,
    oauthLink, setOauthLink,
    loadingLink, setLoadingLink,
    metaOauthLink, setMetaOauthLink,
    loadingMetaLink, setLoadingMetaLink,
    userId, setUserId,
    showTokenModal, setShowTokenModal,
    tokenInput, setTokenInput,
    tokenLoading, setTokenLoading,
    tokenError, setTokenError,
    pixels, setPixels,
    newPixel, setNewPixel,
    handleConnectGoogle,
    handleConnectMeta,
    handleCopyOauthLink,
    handleCopyMetaOauthLink,
    handleSyncMeta,
    handleConnectToken,
    toggleMetaAccount,
    handleCopy,
    toggleAccount,
    enableAll,
    handleSync,
    handleCreateWebhook,
    handleDeleteWebhook,
  };
}
