'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  LayoutDashboard,
  BarChart3,
  ShoppingCart,
  AlertTriangle,
  Settings,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { useRealtimeNotifications } from '@/hooks/useRealtimeNotifications';

const NAV_ITEMS = [
  {
    label: 'Início',
    href: '/dashboard',
    icon: LayoutDashboard,
    exact: true,
  },
  {
    label: 'Campanhas',
    href: '/dashboard/google-ads',
    icon: BarChart3,
    exact: false,
  },
  {
    label: 'Vendas',
    href: '/dashboard/notifications',
    icon: ShoppingCart,
    exact: false,
    badge: true,
  },
  {
    label: 'Alertas',
    href: '/dashboard/disconnected',
    icon: AlertTriangle,
    exact: false,
  },
  {
    label: 'Config.',
    href: '/dashboard/settings',
    icon: Settings,
    exact: false,
  },
];

export function MobileNav() {
  const pathname = usePathname();
  const { unreadCount } = useRealtimeNotifications();

  return (
    <nav
      className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#161D31]/95 backdrop-blur-sm border-t border-zinc-800/70 safe-area-inset-bottom"
      aria-label="Navegação mobile"
    >
      <div className="flex items-stretch h-16">
        {NAV_ITEMS.map((item) => {
          const isActive = item.exact
            ? pathname === item.href
            : pathname.startsWith(item.href);
          const Icon = item.icon;
          const count = item.badge ? unreadCount : 0;

          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex-1 flex flex-col items-center justify-center gap-1 relative transition-colors',
                isActive
                  ? 'text-[#E4E6EB]'
                  : 'text-zinc-500 hover:text-zinc-300 active:text-zinc-200'
              )}
              aria-current={isActive ? 'page' : undefined}
            >
              {/* Indicador ativo */}
              {isActive && (
                <span className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-[#005AE3]" />
              )}

              {/* Ícone com badge */}
              <span className="relative">
                <Icon className="w-5 h-5" strokeWidth={isActive ? 2.5 : 1.8} />
                {count > 0 && (
                  <span className="absolute -top-1.5 -right-1.5 min-w-[16px] h-4 px-0.5 rounded-full bg-red-500 text-white text-[9px] font-bold flex items-center justify-center leading-none">
                    {count > 99 ? '99+' : count}
                  </span>
                )}
              </span>

              {/* Label */}
              <span className={cn('text-[10px] font-medium leading-none', isActive && 'font-semibold')}>
                {item.label}
              </span>
            </Link>
          );
        })}
      </div>
      {/* Safe area para iPhones com notch */}
      <div className="h-safe-area-inset-bottom bg-[#161D31]" />
    </nav>
  );
}
