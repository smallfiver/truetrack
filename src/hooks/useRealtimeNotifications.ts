'use client';

import { useEffect, useCallback, useSyncExternalStore } from 'react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { useToast } from '@/components/ui/Toast';
import { liberarAudioNoPrimeiroClique, tocarParaNotificacao } from '@/lib/sons';

export interface AppNotification {
  id: string;
  type: string;
  title: string;
  message: string;
  data: Record<string, unknown> | null;
  is_read: boolean;
  created_at: string;
}

// ── Estado ÚNICO, dividido por todos que usam o hook ───────────────────────
// O hook é montado duas vezes na mesma tela (sino do topo + barra do celular). Cada um tinha o
// seu relógio, então /api/notifications saía em dobro a cada 30 s — e o aviso de notificação
// nova também. Agora existe uma checagem só, e os dois leem o mesmo resultado.
type Estado = { notifications: AppNotification[]; unreadCount: number };
type Resposta = { notifications?: AppNotification[]; unread_count?: number };
const VAZIO: Estado = { notifications: [], unreadCount: 0 };
let estado: Estado = VAZIO;
const ouvintes = new Set<() => void>();
const avisadores: Array<(n: AppNotification) => void> = []; // quem mostra o toast: só o primeiro montado avisa
let vistos: Set<string> | null = null;
let relogio: ReturnType<typeof setInterval> | null = null;

function publicar(novo: Estado) {
  estado = novo;
  for (const f of ouvintes) f();
}

// `avisar` = checagem periódica: na primeira só registra o que já existe; a partir da segunda,
// o que aparecer de novo vira toast. Sem `avisar` (refetch manual) só atualiza a lista.
async function buscar(avisar: boolean) {
  try {
    const json = await fetchAuthJson<Resposta>('/api/notifications?unread=false');
    const list: AppNotification[] = json.notifications ?? [];
    if (avisar) {
      if (!ouvintes.size) return; // todo mundo saiu da tela enquanto a resposta vinha
      if (vistos) {
        for (const n of list) if (!vistos.has(n.id)) avisadores[0]?.(n);
      }
      vistos = new Set(list.map((n) => n.id));
    }
    publicar({
      notifications: list.slice(0, 20),
      unreadCount: json.unread_count ?? list.filter((n) => !n.is_read).length,
    });
  } catch {
    // silencioso — não crítico (inclui 401 antes da sessão hidratar)
  }
}

// O relógio liga com o primeiro que montar e desliga quando o último sair.
function assinar(f: () => void) {
  ouvintes.add(f);
  if (!relogio) {
    void buscar(true);
    relogio = setInterval(() => void buscar(true), 30_000);
  }
  return () => {
    ouvintes.delete(f);
    if (!ouvintes.size && relogio) {
      clearInterval(relogio);
      relogio = null;
      vistos = null;
    }
  };
}
const lerEstado = () => estado;
const lerEstadoServidor = () => VAZIO;

export function useRealtimeNotifications() {
  const { notifications, unreadCount } = useSyncExternalStore(assinar, lerEstado, lerEstadoServidor);
  const { toast } = useToast();

  // ── Busca contagem de não lidas e últimas notificações ───────────────────
  const fetchNotifications = useCallback(() => buscar(false), []);

  // ── Marca uma notificação como lida ──────────────────────────────────────
  const markAsRead = useCallback(async (id: string) => {
    await fetchAuth('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    publicar({
      notifications: estado.notifications.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
      unreadCount: Math.max(0, estado.unreadCount - 1),
    });
  }, []);

  // ── Marca todas como lidas ───────────────────────────────────────────────
  const markAllAsRead = useCallback(async () => {
    await fetchAuth('/api/notifications', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ markAll: true }),
    });
    publicar({ notifications: estado.notifications.map((n) => ({ ...n, is_read: true })), unreadCount: 0 });
  }, []);

  // ── Exibe toast ao receber notificação nova ──────────────────────────────
  const showToastForNotification = useCallback(
    (notif: AppNotification) => {
      tocarParaNotificacao(notif); // som configurado em Notificações → Sons (o mesmo aviso não toca 2x)
      if (notif.type === 'sale') {
        toast({ type: 'success', title: notif.title, message: notif.message, duration: 6000 });
      } else if (notif.type === 'refund') {
        toast({ type: 'warning', title: notif.title, message: notif.message, duration: 6000 });
      } else if (notif.type === 'chargeback') {
        toast({ type: 'error', title: notif.title, message: notif.message, duration: 8000 });
      } else {
        toast({ type: 'info', title: notif.title, message: notif.message, duration: 5000 });
      }
      // Sem notificação nativa aqui: o Worker já manda o Web Push de verdade (funciona
      // com o app fechado). Chamar de novo aqui duplicava o aviso quando o app estava
      // aberto (toast + notificação nativa chegando juntas, 2x a mesma venda).
    },
    [toast]
  );

  // ── Checagem periódica (substitui o Realtime do Supabase) ─────────────────
  // A checagem em si é a de cima (uma só para a tela); aqui cada componente só se
  // inscreve para mostrar o toast.
  useEffect(() => {
    liberarAudioNoPrimeiroClique();
    avisadores.push(showToastForNotification);
    return () => {
      const i = avisadores.indexOf(showToastForNotification);
      if (i >= 0) avisadores.splice(i, 1);
    };
  }, [showToastForNotification]);

  return {
    unreadCount,
    notifications,
    markAsRead,
    markAllAsRead,
    refetch: fetchNotifications,
  };
}
