'use client';

import { useEffect } from 'react';
import { fetchAuth } from '@/lib/auth';

// ─── Converte base64 para Uint8Array (necessário para VAPID) ─────────────────
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding   = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64    = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData   = atob(base64);
  const outputArr = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i++) outputArr[i] = rawData.charCodeAt(i);
  return outputArr;
}

// ─── Mostra notificação nativa do browser ─────────────────────────────────────
// Chamada pelo hook useRealtimeNotifications quando chega nova venda
export function showBrowserNotification(
  title: string,
  message: string,
  url: string = '/dashboard/notifications'
) {
  if (typeof window === 'undefined') return;
  if (!('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;

  // Tenta usar o service worker para notificação nativa (funciona em background)
  if (navigator.serviceWorker?.controller) {
    navigator.serviceWorker.ready.then((reg) => {
      reg.showNotification(title, {
        body: message,
        icon: '/images/icon-192.png',
        badge: '/images/icon-192.png',
        tag: 'upfiy-sale',
        data: { url },
      } as NotificationOptions);
    });
  } else {
    // Fallback: Notification API direto (funciona apenas em foreground)
    new Notification(title, {
      body: message,
      icon: '/images/icon-192.png',
    });
  }
}

// ─── Inscreve no Web Push (VAPID) para notificações em background ────────────
async function subscribeToPush(reg: ServiceWorkerRegistration) {
  const vapidKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  if (!vapidKey) return; // VAPID não configurado

  try {
    // Verifica se já está inscrito
    const existing = await reg.pushManager.getSubscription();
    if (existing) {
      // Atualiza no servidor (pode ter mudado)
      await fetchAuth('/api/push/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(existing),
      }).catch(() => {});
      return;
    }

    // Nova inscrição
    const sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(vapidKey) as unknown as ArrayBuffer,
    });

    await fetchAuth('/api/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(sub),
    }).catch(() => {});

    console.log('[Push] Inscrito em Web Push');
  } catch (err) {
    console.warn('[Push] Falha ao inscrever:', err);
  }
}

// ─── Solicita permissão de notificação de forma não-intrusiva ─────────────────
async function requestNotificationPermission(reg: ServiceWorkerRegistration) {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'denied') return;

  const current = Notification.permission;

  if (current !== 'granted') {
    // Aguarda 3s antes de pedir (UX: não perguntar imediatamente ao abrir)
    await new Promise((r) => setTimeout(r, 3000));
    const granted = await Notification.requestPermission();
    if (granted === 'granted') await subscribeToPush(reg);
  } else {
    await subscribeToPush(reg);
  }
}

// ─── Registra o service worker e configura push ───────────────────────────────
async function registerSW() {
  if (!('serviceWorker' in navigator)) return;
  // Nunca em localhost: o SW guarda os arquivos JS em cache (cache-first pra
  // /_next/static/) e passa a servir versão velha do código sempre que o
  // Turbopack recompila — dá exatamente o erro "module factory is not
  // available" e parece bug do Next, mas é o nosso próprio SW atrapalhando
  // o próprio desenvolvimento.
  const h = window.location.hostname;
  if (h === 'localhost' || h === '127.0.0.1' || h.endsWith('.localhost')) {
    // Se já tinha registrado antes (de um teste anterior), desregistra pra limpar.
    try {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    } catch { /* ignora */ }
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
    console.log('[SW] Registrado:', reg.scope);
    await requestNotificationPermission(reg);
  } catch (err) {
    console.warn('[SW] Falha ao registrar:', err);
  }
}

// ─── Componente — apenas efeito colateral, sem renderização ──────────────────
export function ServiceWorkerRegistration() {
  useEffect(() => {
    registerSW();
  }, []);

  return null;
}
