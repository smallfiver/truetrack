'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Settings, KeyRound, Package, CreditCard, Bot } from 'lucide-react';
import { LogoFull } from '@/components/ui/Logo';
import { cn } from '@/lib/utils';
import { useState, useEffect, Suspense } from 'react';
import { fetchAuth } from '@/lib/auth';
import { useProduct } from '@/contexts/ProductContext';
import { SidebarArvore } from './SidebarArvore';

interface NavItem {
  label: string;
  href: string;
  icon: React.ReactNode;
  badge?: number;
  children?: { label: string; href: string }[];
}

// O menu antigo em grupos (navGroups) saiu: não era mais desenhado — o menu é a árvore do SidebarArvore.

// Menu de conta, embaixo — igual à UTMify: Assinatura, Minha conta e Avançado (dashboards, contas, produtos, API e equipe).
// Notificações saiu daqui: já é aba fixa de cada dashboard.
const bottomItems: NavItem[] = [
  // Agente saiu do menu em 07/11/2026 (dono: painel enxuto); a tela segue em /dashboard/agente.
  {
    label: 'Conectar ao Claude',
    href: '/dashboard/claude',
    icon: <Bot className="w-4.5 h-4.5" />,
  },
  {
    label: 'Assinatura',
    href: '/dashboard/settings?aba=billing',
    icon: <CreditCard className="w-4.5 h-4.5" />,
  },
  {
    label: 'Minha conta',
    href: '/dashboard/settings',
    icon: <KeyRound className="w-4.5 h-4.5" />,
  },
  {
    label: 'Avançado',
    href: '/dashboard/avancado',
    icon: <Settings className="w-4.5 h-4.5" />,
  },
];

export function Sidebar() {
  const pathname = usePathname();
  const [productOpen, setProductOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  const { products, activeProductId, activeProduct, setActiveProductId, createProduct } = useProduct();

  useEffect(() => {
    fetchAuth('/api/notifications?unread=true')
      .then(r => r.ok ? r.json() : { unread_count: 0 })
      .then(d => setUnreadCount(d.unread_count ?? 0))
      .catch(() => {});
    // Recheck a cada 60s
    const interval = setInterval(() => {
      fetchAuth('/api/notifications?unread=true')
        .then(r => r.ok ? r.json() : { unread_count: 0 })
        .then(d => setUnreadCount(d.unread_count ?? 0))
        .catch(() => {});
    }, 60000);
    return () => clearInterval(interval);
  }, []);
  const [showNewProduct, setShowNewProduct] = useState(false);
  const [newProductName, setNewProductName] = useState('');
  const [creatingProduct, setCreatingProduct] = useState(false);

  const handleCreateProduct = async () => {
    const name = newProductName.trim();
    if (!name || creatingProduct) return;
    setCreatingProduct(true);
    const short = `PD${products.length + 1}`;
    const product = await createProduct(name, short);
    if (product) {
      setActiveProductId(product.id);
      setNewProductName('');
      setShowNewProduct(false);
    }
    setCreatingProduct(false);
  };

  const isActive = (href: string) => {
    if (href === '/dashboard') return pathname === '/dashboard';
    if (href.includes('?')) return false; // atalho para uma aba (ex.: Assinatura); "Minha conta" já acende

    return pathname.startsWith(href);
  };

  return (
    <>
    <aside className="hidden md:flex w-64 flex-shrink-0 bg-[#283046] shadow-[0_0_15px_0_rgba(34,41,47,0.05)] flex-col h-full" style={{ fontFamily: 'var(--font-menu), var(--font-app), sans-serif' }}>
      {/* Logo */}
      <div className="px-5 py-5 border-b border-white/6">
        <Link href="/dashboard" className="block hover:opacity-80 transition-opacity">
          <LogoFull />
        </Link>
      </div>

      {/* O seletor de produto saiu: a árvore abaixo já faz isso (DASH GERAL = todos; nó do produto = só ele). */}

      {/* Main nav — árvore no padrão UTMify (Dashboards → geral + um nó por produto) */}
      <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Navegação principal">
        <Suspense fallback={null}>
          <SidebarArvore pathname={pathname} products={products} onEntrarProduto={(id) => setActiveProductId(id)} />
        </Suspense>
      </nav>

      {/* Bottom */}
      <div className="px-3 pb-4 border-t border-white/6 pt-3 space-y-0.5">
        {bottomItems.map((item) => {
          const active = isActive(item.href);
          const badgeCount = item.href === '/dashboard/notifications' ? unreadCount : (item.badge ?? 0);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150',
                active
                  ? 'nav-active'
                  : 'text-zinc-400 hover:text-zinc-200 hover:bg-white/5'
              )}
              aria-current={active ? 'page' : undefined}
            >
              <span className={cn(active ? 'text-[#E4E6EB]' : '')}>{item.icon}</span>
              <span className="flex-1">{item.label}</span>
              {badgeCount > 0 && (
                <span className="flex items-center justify-center w-5 h-5 text-[10px] font-bold bg-red-500 text-white rounded-full">
                  {badgeCount > 9 ? '9+' : badgeCount}
                </span>
              )}
            </Link>
          );
        })}

        {/* O bloco "Usuário · Pro" com Sair saiu: o usuário e o "Sair da conta" (que encerra a sessão de verdade) ficam no topo, como na UTMify. */}
      </div>
    </aside>

      {/* ── Novo Produto Modal ── */}
      {showNewProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4" onClick={() => setShowNewProduct(false)}>
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
          <div
            className="relative bg-[#283046] border border-white/12 rounded-2xl p-6 w-full max-w-sm shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 mb-5">
              <div className="w-9 h-9 rounded-xl bg-[#E4E6EB]/15 flex items-center justify-center text-[#E4E6EB]">
                <Package className="w-4.5 h-4.5" />
              </div>
              <div>
                <p className="text-sm font-semibold text-zinc-100">Novo Produto</p>
                <p className="text-xs text-zinc-500">Adicione um produto para rastrear</p>
              </div>
              <button
                onClick={() => setShowNewProduct(false)}
                className="ml-auto w-7 h-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-300 hover:bg-white/8 transition-all cursor-pointer"
              >✕</button>
            </div>
            <div className="space-y-3">
              <div>
                <label className="text-xs font-medium text-zinc-400 mb-1.5 block">Nome do produto</label>
                <input
                  type="text"
                  value={newProductName}
                  onChange={(e) => setNewProductName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') void handleCreateProduct(); }}
                  placeholder="Ex: Curso de Marketing Digital"
                  autoFocus
                  className="w-full h-9 bg-[#161D31]/60 border border-white/10 rounded-xl text-sm text-zinc-300 px-3 placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-[#E4E6EB]/40"
                />
              </div>
              <div className="flex gap-2 pt-1">
                <button
                  onClick={() => { setShowNewProduct(false); setNewProductName(''); }}
                  className="flex-1 h-9 rounded-xl border border-white/10 text-sm text-zinc-400 hover:text-zinc-200 hover:bg-white/5 transition-all cursor-pointer"
                >Cancelar</button>
                <button
                  onClick={() => void handleCreateProduct()}
                  disabled={creatingProduct || !newProductName.trim()}
                  className="flex-1 h-9 rounded-xl bg-[#005AE3] hover:bg-[#005AE3]/90 text-sm font-medium text-white transition-all cursor-pointer disabled:opacity-50"
                >{creatingProduct ? 'Criando...' : 'Criar'}</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
