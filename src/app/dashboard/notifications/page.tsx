'use client';

import { useState, useEffect, useCallback } from 'react';
import { Bell, CheckCheck, Trash2, ShieldAlert, TrendingUp, Bot, Zap, DollarSign } from 'lucide-react';
import { TopBar } from '@/components/dashboard/TopBar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import type { Notification, NotificationType } from '@/types';
import { fetchAuth } from '@/lib/auth';
import { ConfigSons } from '@/components/dashboard/ConfigSons';
import { NotificacoesGeral } from '@/components/dashboard/NotificacoesUtmify';

const typeConfig: Record<NotificationType, { icon: React.ReactNode; color: string; bg: string }> = {
  sale:                { icon: <DollarSign className="w-4 h-4" />, color: 'text-[#E4E6EB]', bg: 'bg-[#E4E6EB]/10' },
  chargeback:          { icon: <TrendingUp className="w-4 h-4" />, color: 'text-red-400', bg: 'bg-red-500/10' },
  refund:              { icon: <TrendingUp className="w-4 h-4" />, color: 'text-amber-400', bg: 'bg-amber-500/10' },
  alert:               { icon: <Bell className="w-4 h-4" />, color: 'text-blue-400', bg: 'bg-blue-500/10' },
  account_suspended:   { icon: <ShieldAlert className="w-4 h-4" />, color: 'text-red-400', bg: 'bg-red-500/10' },
  account_health_alert:{ icon: <ShieldAlert className="w-4 h-4" />, color: 'text-amber-400', bg: 'bg-amber-500/10' },
  ai_recommendation:   { icon: <Bot className="w-4 h-4" />, color: 'text-violet-400', bg: 'bg-violet-500/10' },
  rule_triggered:      { icon: <Zap className="w-4 h-4" />, color: 'text-[#E4E6EB]', bg: 'bg-[#E4E6EB]/10' },
};


function timeAgo(dateStr: string): string {
  const diff = Date.now() - new Date(dateStr).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 60) return `há ${min}min`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `há ${hr}h`;
  return `há ${Math.floor(hr / 24)}d`;
}

export default function NotificationsPage() {
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [loading, setLoading] = useState(true);
  const [aba, setAba] = useState<'config' | 'caixa'>('config');

  const loadNotifications = useCallback(() => {
    fetchAuth('/api/notifications')
      .then(r => r.ok ? r.json() : { notifications: [] })
      .then(d => { setNotifications(d.notifications ?? []); setLoading(false); })
      .catch(() => setLoading(false));
  }, []);

  useEffect(() => { loadNotifications(); }, [loadNotifications]);

  const markAllRead = () => {
    setNotifications((n) => n.map((item) => ({ ...item, is_read: true })));
    fetchAuth('/api/notifications', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mark_all_read: true }) }).catch(() => {});
  };
  const markRead = (id: string) => {
    setNotifications((n) => n.map((item) => item.id === id ? { ...item, is_read: true } : item));
    fetchAuth('/api/notifications', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => {});
  };
  const deleteNotif = (id: string) => {
    setNotifications((n) => n.filter((item) => item.id !== id));
    fetchAuth(`/api/notifications?id=${id}`, { method: 'DELETE' }).catch(() => {});
  };

  const filtered = filter === 'unread'
    ? notifications.filter((n) => !n.is_read)
    : notifications;

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <div className="flex flex-col min-h-full">
      <TopBar
        title="Notificações"
        subtitle={unreadCount > 0 ? `${unreadCount} não lidas` : 'Tudo em dia'}
        showDateFilter={false}
        actions={
          aba === 'caixa' && unreadCount > 0 ? (
            <Button variant="ghost" size="sm" icon={<CheckCheck className="w-4 h-4" />} onClick={markAllRead}>
              Marcar todas como lidas
            </Button>
          ) : undefined
        }
      />

      <div className="flex-1 p-6 space-y-4">
        {/* Padrão UTMify: a tela abre nas opções; a caixa de avisos (alertas, vendas, IA) fica na outra aba. */}
        <div className="flex items-center gap-2" role="tablist">
          {([['config', 'Configurar'], ['caixa', `Caixa de avisos${unreadCount ? ` (${unreadCount})` : ''}`]] as const).map(([k, l]) => (
            <button key={k} role="tab" aria-selected={aba === k} onClick={() => setAba(k)}
              className={`px-4 py-2 rounded-[5px] text-sm font-medium cursor-pointer ${aba === k ? 'bg-[#005AE3] text-white' : 'bg-[#283046] text-zinc-400 hover:text-zinc-200'}`}>{l}</button>
          ))}
        </div>
        {aba === 'config' ? <NotificacoesGeral /> : <>
        <ConfigSons />
        {/* Filter tabs */}
        <div className="flex items-center gap-2">
          {(['all', 'unread'] as const).map((f) => (
            <button
              key={f}
              onClick={() => setFilter(f)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all cursor-pointer ${
                filter === f ? 'bg-[#005AE3] text-white' : 'bg-[#283046] border border-white/8 text-zinc-400 hover:text-zinc-200'
              }`}
              aria-pressed={filter === f}
            >
              {f === 'all' ? 'Todas' : 'Não lidas'}
              {f === 'unread' && unreadCount > 0 && (
                <span className="flex items-center justify-center w-5 h-5 text-[10px] font-bold bg-[#161D31] text-[#E4E6EB] rounded-full">
                  {unreadCount}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* List */}
        {loading ? (
          <div className="flex items-center justify-center py-16 text-zinc-500 text-sm">Carregando...</div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Bell className="w-7 h-7" />}
            title={filter === 'unread' ? 'Nenhuma notificação não lida' : 'Nenhuma notificação'}
            description="Você está em dia! Notificações de vendas, alertas e recomendações de IA aparecerão aqui."
          />
        ) : (
          <div className="space-y-2">
            {filtered.map((notif) => {
              const config = typeConfig[notif.type as NotificationType] ?? typeConfig['alert'];
              return (
                <div
                  key={notif.id}
                  className={`bg-[#283046] border rounded-xl p-4 flex items-start gap-4 transition-all ${
                    !notif.is_read ? 'border-white/12' : 'border-white/6 opacity-70'
                  }`}
                >
                  {/* Icon */}
                  <div className={`w-9 h-9 rounded-xl flex items-center justify-center flex-shrink-0 ${config.bg} ${config.color}`}>
                    {config.icon}
                  </div>

                  {/* Content */}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <h3 className={`text-sm font-semibold ${!notif.is_read ? 'text-zinc-100' : 'text-zinc-400'}`}>
                        {notif.title}
                        {!notif.is_read && (
                          <span className="ml-2 w-2 h-2 bg-[#005AE3] rounded-full inline-block align-middle" aria-label="Não lida" />
                        )}
                      </h3>
                      <span className="text-xs text-zinc-600 flex-shrink-0">{timeAgo(notif.created_at)}</span>
                    </div>
                    <p className="text-xs text-zinc-500 leading-relaxed">{notif.message}</p>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1 flex-shrink-0">
                    {!notif.is_read && (
                      <button
                        onClick={() => markRead(notif.id)}
                        className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-[#E4E6EB] hover:bg-[#E4E6EB]/10 transition-all cursor-pointer"
                        aria-label="Marcar como lida"
                      >
                        <CheckCheck className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      onClick={() => deleteNotif(notif.id)}
                      className="w-7 h-7 flex items-center justify-center rounded-lg text-zinc-600 hover:text-red-400 hover:bg-red-500/10 transition-all cursor-pointer"
                      aria-label="Deletar notificação"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        </>}
      </div>
    </div>
  );
}
