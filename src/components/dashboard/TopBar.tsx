'use client';

import { Bell, Search, RefreshCw, X, ChevronDown, Check, Palette, Settings, LogOut } from 'lucide-react';
import Link from 'next/link';
import { useState, useRef, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { cn } from '@/lib/utils';
import { btnPrimario } from '@/lib/ui';
import { useTheme } from '@/hooks/useTheme';
import { useProduct } from '@/contexts/ProductContext';
import { fetchAuthJson, signOut } from '@/lib/auth';
import { PremiosDoTopo } from '@/components/dashboard/PremiosDoTopo';

import { OPCOES_PERIODO as dateRangeOptions, lerCustom, usePeriodo, periodoInicial } from '@/contexts/PeriodoContext';
export { periodoInicial };

// Período: é o GLOBAL (contexts/PeriodoContext). O TopBar só mostra o seletor e o calendário;
// quem guarda o valor é o provider do layout, então toda tela montada reage na hora.
// O personalizado viaja no próprio valor: "custom&from=…&to=…" -> ?range=custom&from=…&to=…
const hojeIso = () => new Date().toISOString().slice(0, 10);
const brCurto = (iso: string) => iso.slice(8, 10) + '/' + iso.slice(5, 7);

// Fecha balão/menu ao clicar fora dele (seletor, aparência e menu do usuário usam).
function useFechaFora(ref: React.RefObject<HTMLElement | null>, fechar: () => void) {
  const fecharRef = useRef(fechar);
  fecharRef.current = fechar;
  useEffect(() => {
    const aoClicarFora = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) fecharRef.current();
    };
    document.addEventListener('mousedown', aoClicarFora);
    return () => document.removeEventListener('mousedown', aoClicarFora);
  }, [ref]);
}

// Seletor de dashboard (topo): "DASH GERAL" + todos os produtos, com o ativo marcado.
// Fica na faixa logo abaixo do cartão do topo, nas telas que filtram por produto (no Resumo
// e no painel do produto o filtro Produto já está no cartão "Resumo").
function SeletorDashboard() {
  const { products, activeProductId, activeProduct, setActiveProductId } = useProduct();
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useFechaFora(ref, () => setAberto(false));

  const rotulo = activeProduct ? (activeProduct.short_label || activeProduct.name) : 'DASH GERAL';

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setAberto((v) => !v)}
        className="flex items-center gap-1.5 h-[38px] px-3.5 rounded-[5px] bg-[#283046] border border-[#404656] text-sm text-zinc-300 max-w-[150px] sm:max-w-[220px] cursor-pointer hover:border-[#005AE3] transition-colors"
        aria-label="Trocar de dashboard"
      >
        <span className="truncate font-medium">{rotulo}</span>
        <ChevronDown className={cn('w-3.5 h-3.5 shrink-0 text-zinc-500 transition-transform', aberto && 'rotate-180')} />
      </button>

      {aberto && (
        <div className="absolute left-0 top-full mt-2 z-50 w-64 max-h-[70vh] overflow-y-auto bg-[#283046] rounded-[5px] shadow-[0_4px_24px_0_rgba(0,0,0,0.24)] py-2">
          <button
            onClick={() => { setActiveProductId(null); setAberto(false); }}
            className={cn('w-full text-left px-[18px] py-[9px] text-sm flex items-center justify-between hover:bg-[#005AE3]/[0.12] hover:text-[#005AE3] transition-colors',
              !activeProductId ? 'bg-[#005AE3] text-white hover:bg-[#005AE3] hover:text-white' : 'text-zinc-300')}
          >
            DASH GERAL
            {!activeProductId && <Check className="w-4 h-4 shrink-0" />}
          </button>
          <div className="border-t border-[#3B4253] my-1" />
          {products.map((p) => (
            <button
              key={p.id}
              onClick={() => { setActiveProductId(p.id); setAberto(false); }}
              className={cn('w-full text-left px-[18px] py-[9px] text-sm flex items-center justify-between gap-2 hover:bg-[#005AE3]/[0.12] hover:text-[#005AE3] transition-colors',
                activeProductId === p.id ? 'bg-[#005AE3] text-white hover:bg-[#005AE3] hover:text-white' : 'text-zinc-300')}
            >
              <span className="truncate">{p.short_label || p.name}</span>
              {activeProductId === p.id && <Check className="w-4 h-4 shrink-0" />}
            </button>
          ))}
          {products.length === 0 && (
            <p className="px-4 py-3 text-xs text-zinc-500">Nenhum produto cadastrado ainda.</p>
          )}
        </div>
      )}
    </div>
  );
}

// Balão "APARÊNCIA" da UTMify: paleta ao lado do título abre duas miniaturas (Claro / Escuro).
// Medidas tiradas da UTMify: balão 220px, raio 12, borda #3B4253, padding 14, sombra 0 8 32 .22;
// cartão 58×70, raio 8, borda 2px (azul #005AE3 no ativo) e ✓ azul de 16px no canto.
const TEMAS = [
  { id: 'light' as const, rotulo: 'Claro', bg: '#f8f8f8', bg2: '#ffffff', borda: '#ebe9f1' },
  { id: 'dark' as const, rotulo: 'Escuro', bg: '#161d31', bg2: '#283046', borda: '#3b4253' },
];

function BotaoAparencia() {
  const { theme, set } = useTheme();
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useFechaFora(ref, () => setAberto(false));
  return (
    <div ref={ref} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setAberto((v) => !v)}
        className="w-[34px] h-[34px] flex items-center justify-center rounded-lg text-zinc-300 hover:text-[#005AE3] transition-colors cursor-pointer"
        aria-label="Selecionar tema"
        aria-expanded={aberto}
      >
        <Palette className="w-[22px] h-[22px]" />
      </button>
      {aberto && (
        <div className="absolute left-0 top-full mt-1.5 z-50 w-[220px] p-[14px] rounded-xl bg-[#283046] border border-[#3B4253] shadow-[0_8px_32px_0_rgba(0,0,0,0.22)]">
          <p className="mb-2.5 text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-300">Aparência</p>
          <div className="flex gap-2">
            {TEMAS.map((t) => {
              const ativo = theme === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => set(t.id)}
                  className={cn('relative w-[58px] p-1.5 rounded-lg border-2 flex flex-col items-center gap-1.5 cursor-pointer transition-colors',
                    ativo ? 'border-[#005AE3]' : 'border-transparent hover:border-[#3B4253]')}
                  aria-pressed={ativo}
                >
                  {/* Miniatura do painel: menu à esquerda, barra do topo e dois cartões (cores fixas de cada tema). */}
                  <span className="w-[42px] h-8 rounded-[5px] flex overflow-hidden" style={{ background: t.bg, border: `1px solid ${t.borda}` }}>
                    <span className="w-[11px] h-full" style={{ background: t.bg2 }} />
                    <span className="flex-1 p-1 flex flex-col gap-1">
                      <span className="h-1 rounded-[3px]" style={{ background: t.bg2 }} />
                      <span className="h-[5px] rounded-[3px]" style={{ background: t.bg2, border: `1px solid ${t.borda}` }} />
                      <span className="h-1 rounded-[3px]" style={{ background: t.bg2, border: `1px solid ${t.borda}` }} />
                    </span>
                  </span>
                  <span className="text-[11px] font-semibold text-zinc-100">{t.rotulo}</span>
                  {ativo && (
                    <span className="absolute top-1 right-1 w-4 h-4 rounded-full bg-[#005AE3] text-white flex items-center justify-center">
                      <Check className="w-2.5 h-2.5" strokeWidth={3} />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// Bandeira + "PT-BR" (só há português; fica como selo, igual ao da UTMify: bandeira 22×16, texto 12px 600).
function SeloIdioma() {
  return (
    <span className="hidden md:flex items-center gap-1.5 shrink-0" title="Português (Brasil)">
      <svg viewBox="0 0 640 480" className="w-[22px] h-4 rounded-[2px]" aria-hidden="true">
        <rect width="640" height="480" fill="#009c3b" />
        <polygon points="320,39.6 588,240 320,440.4 52,240" fill="#ffdf00" />
        <circle cx="320" cy="240" r="115" fill="#002776" />
        <path d="M195,240 Q320,160 445,240 Q320,200 195,240Z" fill="#fff" />
      </svg>
      <span className="text-xs font-semibold tracking-[0.02em] text-zinc-100">PT-BR</span>
    </span>
  );
}

// Nome da conta + avatar no canto, como na UTMify ("Sua Empresa / Usuário" + bolinha azul 40px).
// Clicar abre o menu com o que saiu do topo: busca, notificações, minha conta e sair.
let cachePerfil: { nome: string } | null = null;
function UsuarioDoTopo({ onBuscar }: { onBuscar: () => void }) {
  const [nome, setNome] = useState<string | null>(cachePerfil?.nome ?? null);
  const [aberto, setAberto] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useFechaFora(ref, () => setAberto(false));
  useEffect(() => {
    if (cachePerfil) return;
    fetchAuthJson<{ user: { name?: string; company_name?: string; email?: string } }>('/api/auth/profile')
      .then((d) => {
        const n = d.user?.company_name || d.user?.name || 'Minha conta';
        cachePerfil = { nome: n };
        setNome(n);
      })
      .catch(() => {});
  }, []);
  const rotulo = nome || 'Minha conta';
  const iniciais = rotulo.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase();
  const item = 'w-full flex items-center gap-2.5 px-[18px] py-[9px] text-sm text-zinc-300 hover:bg-[#005AE3]/[0.12] hover:text-[#005AE3] transition-colors cursor-pointer';
  return (
    <div ref={ref} className="relative shrink-0">
      <button type="button" onClick={() => setAberto((v) => !v)} className="flex items-center gap-[11px] cursor-pointer" aria-label="Menu da conta" aria-expanded={aberto}>
        <span className="hidden sm:block text-right leading-tight">
          <span className="block text-sm font-semibold text-zinc-100 max-w-[160px] truncate">{rotulo}</span>
          <span className="block text-[11.67px] text-zinc-100">Usuário</span>
        </span>
        <span className="w-10 h-10 rounded-full bg-[#005AE3] text-white text-sm font-semibold flex items-center justify-center">{iniciais}</span>
      </button>
      {aberto && (
        <div className="absolute right-0 top-full mt-2 z-50 w-56 py-2 bg-[#283046] rounded-[5px] shadow-[0_4px_24px_0_rgba(0,0,0,0.24)]">
          <button type="button" onClick={() => { setAberto(false); onBuscar(); }} className={item}>
            <Search className="w-4 h-4" /> Buscar <span className="ml-auto text-[10px] font-mono text-zinc-500">Ctrl+K</span>
          </button>
          <Link href="/dashboard/notifications" onClick={() => setAberto(false)} className={item}>
            <Bell className="w-4 h-4" /> Notificações
          </Link>
          <Link href="/dashboard/settings" onClick={() => setAberto(false)} className={item}>
            <Settings className="w-4 h-4" /> Minha conta
          </Link>
          <div className="border-t border-[#3B4253] my-1" />
          <button type="button" onClick={() => signOut()} className={item}>
            <LogOut className="w-4 h-4" /> Sair da conta
          </button>
        </div>
      )}
    </div>
  );
}

// Global search index (mock)
const SEARCH_INDEX = [
  { label: 'Dashboard Geral', href: '/dashboard', type: 'página' },
  { label: 'UTMs & Origens', href: '/dashboard/utms', type: 'página' },
  { label: 'Integrações', href: '/dashboard/geral/integracoes', type: 'página' },
  { label: 'Relatórios', href: '/dashboard/reports', type: 'página' },
  { label: 'Regras de Automação', href: '/dashboard/rules', type: 'página' },
  { label: 'IA & Recomendações', href: '/dashboard/ai', type: 'página' },
  { label: 'Saúde de Contas', href: '/dashboard/health', type: 'página' },
  { label: 'Padrões de Bloqueio', href: '/dashboard/policy', type: 'página' },
  { label: 'Central da Operação (visão de tudo)', href: '/dashboard/central', type: 'página' },
  { label: 'Ao Vivo (funil de hoje em tempo real)', href: '/dashboard/ao-vivo', type: 'página' },
  { label: 'Pedidos e vendas rastreadas (gclid, UTMs, jornada)', href: '/dashboard/geral/rastreadas', type: 'página' },
  { label: 'Despesas', href: '/dashboard/geral/despesas', type: 'página' },
  { label: 'Taxas e impostos', href: '/dashboard/geral/taxas', type: 'página' },
  { label: 'Configuração de UTM (etiqueta das campanhas)', href: '/dashboard/padrao-utm', type: 'página' },
  { label: 'Contas & Permissões (reconectar Google Ads)', href: '/dashboard/contas', type: 'página' },
  { label: 'Conversões no Google (vendeu x Google ficou sabendo)', href: '/dashboard/conversoes', type: 'página' },
  { label: 'Conversas do WhatsApp (responder cliente)', href: '/dashboard/conversas', type: 'página' },
  { label: 'Entrega & Insights (YouTube, horário, público)', href: '/dashboard/insights', type: 'página' },
  { label: 'Funil da VSL (VTurb: play rate, pitch)', href: '/dashboard/vsl', type: 'página' },
  { label: 'Funil por página (visitou, clicou, comprou)', href: '/dashboard/funil', type: 'página' },
  { label: 'Analytics por produto (GA4: engajamento, VSL)', href: '/dashboard/ga4', type: 'página' },
  { label: 'Criativos (ranking por venda, hooks com IA)', href: '/dashboard/criativos', type: 'página' },
  { label: 'Recuperação WhatsApp (Pix, checkout, cartão)', href: '/dashboard/recuperacao', type: 'página' },
  { label: 'Controle de contas (todas as contas do Google Ads)', href: '/dashboard/geral/contas-controle', type: 'página' },
  { label: 'Risco das contas e revisão antes de subir', href: '/dashboard/risco', type: 'página' },
  { label: 'Tráfego de robô e canais ruins', href: '/dashboard/robos', type: 'página' },
  { label: 'Inteligência de Canais (canais que vendem)', href: '/dashboard/canais', type: 'página' },
  { label: 'Testes A/B (oferta, preço, checkout)', href: '/dashboard/testes-ab', type: 'página' },
];

interface TopBarProps {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  showDateFilter?: boolean;
  dateRange?: string;
  onDateRangeChange?: (value: string) => void;
  syncing?: boolean;
  onSync?: () => void;
  /** A tela respeita o produto escolhido: mostra o seletor de dashboard na faixa abaixo do topo. */
  filtraProduto?: boolean;
}

// Telas cujo cartão "Resumo" (CabecalhoResumo) já tem Período, Produto e o botão Atualizar:
// nelas a faixa de ferramentas não repete esses três.
// O Resumo do DASH GERAL é /dashboard/geral (o /dashboard só redireciona): sem ele aqui, Período, Produto e Atualizar apareciam duas vezes.
const ehResumoGeral = (p: string) => p === '/dashboard' || /^\/dashboard\/geral(\/metricas)?\/?$/.test(p);
const ehDashboard = (p: string) => ehResumoGeral(p) || /^\/dashboard\/products\/[^/]+\/?$/.test(p);

export function TopBar({
  title,
  subtitle,
  actions,
  showDateFilter = true,
  dateRange: _dateRangeProp,
  onDateRangeChange,
  syncing = false,
  onSync,
  filtraProduto = false,
}: TopBarProps) {
  const pathname = usePathname() || '';
  const { activeProduct } = useProduct();
  const [searchOpen, setSearchOpen] = useState(false);
  const [calendario, setCalendario] = useState(false);
  // Período global. Telas antigas que ainda passam dateRange/onDateRangeChange continuam funcionando:
  // o valor exibido é sempre o global e a troca avisa as duas pontas.
  const { periodo: dateRange, setPeriodo } = usePeriodo();
  void _dateRangeProp;
  const custom = lerCustom(dateRange);
  const [de, setDe] = useState(custom?.from || hojeIso());
  const [ate, setAte] = useState(custom?.to || hojeIso());

  const trocarPeriodo = (valor: string) => {
    setPeriodo(valor);
    onDateRangeChange?.(valor);
  };
  const aplicarDatas = () => {
    if (!de || !ate) return;
    const [ini, fim] = de <= ate ? [de, ate] : [ate, de];
    setCalendario(false);
    trocarPeriodo(`custom&from=${ini}&to=${fim}`);
  };
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  const results = query.trim().length > 0
    ? SEARCH_INDEX.filter((item) =>
        item.label.toLowerCase().includes(query.toLowerCase())
      ).slice(0, 6)
    : [];

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => inputRef.current?.focus(), 50);
    } else {
      setQuery('');
    }
  }, [searchOpen]);

  // Close on Escape
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSearchOpen(false);
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);

  // Título no padrão UTMify: "Dashboard - DASH GERAL" no Resumo, "Dashboard - <produto>" no painel do produto.
  const titulo = ehResumoGeral(pathname)
    ? `Dashboard - ${activeProduct ? (activeProduct.short_label || activeProduct.name) : 'DASH GERAL'}`
    : pathname.startsWith('/dashboard/products/') && title ? `Dashboard - ${title}` : title;

  // O que saiu do cartão do topo e não pode sumir: seletor de produto, período e sincronizar
  // vão para uma faixa logo abaixo, só quando a tela usa (e não duplicam o cartão "Resumo").
  const dash = ehDashboard(pathname);
  const mostraProduto = filtraProduto && !dash;
  const mostraPeriodo = showDateFilter && !dash;
  const mostraSync = !!onSync && !dash;
  const temFaixa = mostraProduto || mostraPeriodo || mostraSync || !!actions;

  return (
    <div className="flex-shrink-0 sticky top-0 z-10 px-4 sm:px-6 pt-[18px] pb-2 bg-[#161D31]">
    {/* Cartão flutuante da UTMify: #283046, raio 6px, 62px de altura, sombra 0 4 24 rgba(34,41,47,.1). */}
    <header className="h-[62px] flex items-center gap-3 pl-4 pr-4 sm:pl-[21px] sm:pr-[27px] rounded-md bg-[#283046] shadow-[0_4px_24px_0_rgba(34,41,47,0.1)]">
      <div className="flex-1 min-w-0 flex items-center gap-4">
        {titulo && (
          <h1 className="min-w-0 text-base sm:text-[19.6px] font-medium text-zinc-100 truncate" title={subtitle || titulo}>{titulo}</h1>
        )}
        <BotaoAparencia />
      </div>

      <div className="flex items-center gap-6 shrink-0">
        <SeloIdioma />
        <PremiosDoTopo />
        <UsuarioDoTopo onBuscar={() => setSearchOpen(true)} />
      </div>
    </header>

    {temFaixa && (
      <div className="mt-3 flex flex-wrap items-center gap-3">
        {mostraProduto && <SeletorDashboard />}
        <div className="ml-auto flex flex-wrap items-center justify-end gap-3">
          {mostraPeriodo && (
            <div className="relative">
              <select
                value={custom ? 'custom' : dateRange}
                onChange={(e) => (e.target.value === 'custom' ? setCalendario(true) : trocarPeriodo(e.target.value))}
                onClick={() => { if (custom) setCalendario(true); }}
                className="h-[38px] px-3.5 pr-8 text-sm bg-[#283046] border border-[#404656] rounded-[5px] text-zinc-300 appearance-none cursor-pointer focus:outline-none focus:border-[#005AE3] transition-colors"
                aria-label="Período de análise"
              >
                {dateRangeOptions.map((opt) => (
                  <option key={opt.value} value={opt.value} className="bg-[#283046]">
                    {opt.label}
                  </option>
                ))}
                <option value="custom" className="bg-[#283046]">
                  {custom ? `${brCurto(custom.from)} → ${brCurto(custom.to)}` : 'Escolher datas…'}
                </option>
              </select>
  
              {calendario && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setCalendario(false)} />
                  <div className="absolute right-0 top-full mt-2 z-40 bg-[#283046] rounded-[5px] p-4 shadow-[0_4px_24px_0_rgba(0,0,0,0.24)] space-y-3 w-72">
                    <p className="text-xs text-zinc-400">Escolha o começo e o fim do período.</p>
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-zinc-400 w-8">De</label>
                      <input type="date" max={hojeIso()} value={de} onChange={(e) => setDe(e.target.value)}
                        className="bg-[#283046] border border-[#404656] rounded-[5px] px-3.5 py-2 text-sm text-zinc-300 outline-none focus:border-[#005AE3] flex-1" />
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-xs text-zinc-400 w-8">Até</label>
                      <input type="date" max={hojeIso()} value={ate} onChange={(e) => setAte(e.target.value)}
                        className="bg-[#283046] border border-[#404656] rounded-[5px] px-3.5 py-2 text-sm text-zinc-300 outline-none focus:border-[#005AE3] flex-1" />
                    </div>
                    <div className="flex items-center gap-2">
                      <button onClick={aplicarDatas}
                        className={cn(btnPrimario, 'h-[31px] px-3.5 text-[12.6px]')}>Aplicar</button>
                      <button onClick={() => setCalendario(false)} className="text-xs text-zinc-400 hover:text-white cursor-pointer">cancelar</button>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
          {mostraSync && (
            <button
              onClick={onSync}
              disabled={syncing}
              className="h-[38px] w-[38px] flex items-center justify-center rounded-[5px] border border-[#404656] bg-[#283046] text-zinc-100 hover:text-[#005AE3] hover:border-[#005AE3] transition-colors cursor-pointer disabled:opacity-50"
              aria-label="Sincronizar dados"
              title="Sincronizar dados"
            >
              <RefreshCw className={cn('w-4 h-4', syncing && 'animate-spin')} />
            </button>
          )}

          {actions}
        </div>
      </div>
    )}

          {/* Search overlay */}
          {searchOpen && (
            <>
              <div
                className="fixed inset-0 bg-black/50 z-40 backdrop-blur-sm"
                onClick={() => setSearchOpen(false)}
              />
              <div className="fixed top-24 left-1/2 -translate-x-1/2 w-full max-w-lg z-50 px-4">
                <div className="bg-[#283046] border border-white/10 rounded-2xl shadow-2xl overflow-hidden">
                  <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/8">
                    <Search className="w-4 h-4 text-zinc-500 flex-shrink-0" />
                    <input
                      ref={inputRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="Buscar campanhas, páginas..."
                      className="flex-1 bg-transparent text-sm text-zinc-200 placeholder:text-zinc-500 focus:outline-none"
                    />
                    {query && (
                      <button onClick={() => setQuery('')} className="text-zinc-500 hover:text-zinc-300 cursor-pointer">
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  {results.length > 0 ? (
                    <ul className="py-2 max-h-72 overflow-y-auto">
                      {results.map((item) => (
                        <li key={item.href + item.label}>
                          <Link
                            href={item.href}
                            onClick={() => setSearchOpen(false)}
                            className="flex items-center justify-between px-4 py-2.5 hover:bg-white/5 transition-colors"
                          >
                            <span className="text-sm text-zinc-200">{item.label}</span>
                            <span className="text-xs text-zinc-600 capitalize bg-white/5 px-2 py-0.5 rounded-full">{item.type}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : query.trim().length > 0 ? (
                    <div className="px-4 py-6 text-center text-sm text-zinc-500">
                      Nenhum resultado para "{query}"
                    </div>
                  ) : (
                    <div className="px-4 py-4">
                      <p className="text-xs text-zinc-600 mb-2 font-medium uppercase tracking-wider">Acesso rápido</p>
                      <div className="grid grid-cols-2 gap-1">
                        {SEARCH_INDEX.filter((i) => i.type === 'página').slice(0, 4).map((item) => (
                          <Link
                            key={item.href}
                            href={item.href}
                            onClick={() => setSearchOpen(false)}
                            className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-white/5 text-sm text-zinc-400 hover:text-zinc-200 transition-colors"
                          >
                            {item.label}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
    </div>
  );
}
