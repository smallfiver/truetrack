'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Bell, ShoppingCart, RefreshCw, AlertTriangle, Info, Check, CheckCheck, ExternalLink } from 'lucide-react';
import { cn } from '@/lib/utils';
import { LogoMark } from '@/components/ui/Logo';
import { useRealtimeNotifications, type AppNotification } from '@/hooks/useRealtimeNotifications';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';

// ─── Ícone por tipo de notificação ────────────────────────────────────────────
function NotifIcon({ type }: { type: string }) {
  if (type === 'sale')
    return <ShoppingCart className="w-4 h-4 text-[#E4E6EB]" />;
  if (type === 'refund')
    return <RefreshCw className="w-4 h-4 text-yellow-400" />;
  if (type === 'chargeback')
    return <AlertTriangle className="w-4 h-4 text-red-400" />;
  if (type === 'ai_recommendation' || type === 'rule_triggered')
    return <Info className="w-4 h-4 text-blue-400" />;
  return <Info className="w-4 h-4 text-zinc-400" />;
}

// ─── Item individual de notificação ──────────────────────────────────────────
function NotifItem({
  notif,
  onRead,
}: {
  notif: AppNotification;
  onRead: (id: string) => void;
}) {
  const relativeTime = (() => {
    try {
      return formatDistanceToNow(new Date(notif.created_at), {
        addSuffix: true,
        locale: ptBR,
      });
    } catch {
      return '';
    }
  })();

  return (
    <div
      className={cn(
        'flex items-start gap-3 px-4 py-3 hover:bg-zinc-700/30 transition-colors cursor-pointer group',
        !notif.is_read && 'bg-[#E4E6EB]/5'
      )}
      onClick={() => !notif.is_read && onRead(notif.id)}
    >
      {/* Ícone por tipo */}
      <div className="flex-shrink-0 mt-0.5 w-8 h-8 rounded-full bg-zinc-700/50 flex items-center justify-center">
        <NotifIcon type={notif.type} />
      </div>

      {/* Conteúdo */}
      <div className="flex-1 min-w-0">
        <p
          className={cn(
            'text-sm leading-snug',
            notif.is_read ? 'text-zinc-300 font-normal' : 'text-zinc-100 font-semibold'
          )}
        >
          {notif.title}
        </p>
        <p className="text-xs text-zinc-400 mt-0.5 truncate">{notif.message}</p>
        <p className="text-[11px] text-zinc-500 mt-1">{relativeTime}</p>
      </div>

      {/* Bolinha de não lida */}
      {!notif.is_read && (
        <div className="flex-shrink-0 mt-1.5 w-2 h-2 rounded-full bg-[#005AE3]" />
      )}
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────────────────────
export function NotificationBell() {
  const [open, setOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const { unreadCount, notifications, markAsRead, markAllAsRead } =
    useRealtimeNotifications();

  // Fecha ao clicar fora
  const handleOutsideClick = useCallback((e: MouseEvent) => {
    if (
      dropdownRef.current &&
      !dropdownRef.current.contains(e.target as Node) &&
      buttonRef.current &&
      !buttonRef.current.contains(e.target as Node)
    ) {
      setOpen(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      document.addEventListener('mousedown', handleOutsideClick);
    }
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open, handleOutsideClick]);

  return (
    <div className="relative">
      {/* Botão sino */}
      <button
        ref={buttonRef}
        onClick={() => setOpen((v) => !v)}
        className={cn(
          'relative w-9 h-9 rounded-xl flex items-center justify-center transition-all',
          'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-700/50',
          open && 'bg-zinc-700/50 text-zinc-200'
        )}
        aria-label="Notificações"
        aria-expanded={open}
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] font-bold flex items-center justify-center leading-none">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {/* Dropdown */}
      {open && (
        <div
          ref={dropdownRef}
          className="absolute right-0 top-11 w-[360px] rounded-2xl border border-zinc-700/60 bg-[#283046] shadow-2xl shadow-black/40 overflow-hidden z-50"
        >
          {/* Header do dropdown com logo TrueTrack */}
          <div className="flex items-center justify-between px-4 py-3 border-b border-zinc-700/50">
            <div className="flex items-center gap-2.5">
              <LogoMark size={22} />
              <span className="text-sm font-semibold text-zinc-100">Notificações</span>
              {unreadCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-[#E4E6EB]/15 text-[#E4E6EB] text-[10px] font-bold">
                  {unreadCount} nova{unreadCount !== 1 ? 's' : ''}
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                onClick={markAllAsRead}
                className="flex items-center gap-1 text-xs text-zinc-400 hover:text-[#E4E6EB] transition-colors"
                title="Marcar todas como lidas"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                <span>Todas lidas</span>
              </button>
            )}
          </div>

          {/* Lista de notificações */}
          <div className="max-h-[380px] overflow-y-auto divide-y divide-zinc-700/30">
            {notifications.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-12 px-4 gap-3">
                <div className="w-12 h-12 rounded-full bg-zinc-700/40 flex items-center justify-center">
                  <Bell className="w-5 h-5 text-zinc-500" />
                </div>
                <p className="text-sm text-zinc-500 text-center">
                  Nenhuma notificação ainda.
                  <br />
                  <span className="text-xs">As vendas aparecerão aqui em tempo real.</span>
                </p>
              </div>
            ) : (
              notifications.map((n) => (
                <NotifItem key={n.id} notif={n} onRead={markAsRead} />
              ))
            )}
          </div>

          {/* Footer */}
          <div className="border-t border-zinc-700/50 px-4 py-2.5">
            <Link
              href="/dashboard/notifications"
              onClick={() => setOpen(false)}
              className="flex items-center justify-center gap-1.5 text-xs text-zinc-400 hover:text-[#E4E6EB] transition-colors py-1"
            >
              <span>Ver todas as notificações</span>
              <ExternalLink className="w-3 h-3" />
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
