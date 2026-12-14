'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ChevronDown, ChevronRight, Layers, Box, LayoutPanelTop, Music, Image, TrendingUp, Clipboard, Link as IconeLink, Wrench, Percent, DollarSign,
  FileText, ShoppingBag, Video, Newspaper, Radio, Activity, Bell, Filter, BarChart3, Bot, WifiOff, Crosshair, Network, Eye, HeartPulse, Users, type LucideProps,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Product } from '@/contexts/ProductContext';

// Menu em árvore: "Dashboards" → DASH GERAL + um nó por produto.
//
// REGRA (uma tela existe uma vez só; o dashboard escolhe o que ela mostra):
//   - Telas que mudam por oferta (Criativos, Vendas Rastreadas, Lucro Real…) vêm da LISTA ÚNICA (telas.tsx)
//     e aparecem nos DOIS menus, nos mesmos grupos: no Geral mostram todos os produtos, no produto só ele.
//   - Telas da EMPRESA (contas, saúde, integrações, regras, logs…) só existem no DASH GERAL — não mudam por produto.
//   - Só faz sentido dentro de uma oferta (Checklist, LTV, IA) só aparece no menu do produto.
// Nada foi apagado: as páginas avulsas antigas continuam abrindo pelo endereço direto.

type Item = { rotulo: string; href: string };

// ── DASH GERAL ────────────────────────────────────────────────────────────────
// Padrão UTMify (07/11/2026, pedido do dono): menu reto, sem sub-menu. Escala fica logo abaixo de Criativos;
// as ferramentas que sobraram ficam soltas no fim. TAG TrueTrack e as outras telas saíram do menu,
// mas continuam abrindo pelo link direto. Funil da VSL e GA4 ainda não filtram por produto.
const ferramentas = (hrefTela: (chave: string) => string): Item[] => [
  // 07/11/2026 (dono): saíram Funil da VSL, Tráfego de robô, Conversões offline e Tracking (rotas seguem).
  { rotulo: 'Analytics por Produto (GA4)', href: '/dashboard/ga4' },
  { rotulo: 'Inteligência de Canais', href: hrefTela('canais') },
  { rotulo: 'Entrega & Insights', href: '/dashboard/insights' },
];
const geralTopo: Item[] = [
  // Ordem da UTMify (09/11/2026): Resumo, Meta, Google, Kwai, TikTok, Taboola… Criativos/Escala/Ao vivo são extras do TrueTrack.
  // Eventos fica só no menu do produto: a tela lê os eventos de UM produto (a rota exige product_id).
  { rotulo: 'Resumo', href: '/dashboard/geral' },
  { rotulo: 'Meta', href: '/dashboard/meta-ads' },
  { rotulo: 'Google', href: '/dashboard/geral/google' },
  { rotulo: 'Kwai', href: '/dashboard/geral/kwai' },
  { rotulo: 'TikTok', href: '/dashboard/geral/tiktok' },
  { rotulo: 'Taboola', href: '/dashboard/geral/taboola' },
  { rotulo: 'Criativos', href: '/dashboard/geral/criativos' },
  { rotulo: 'Escala', href: '/dashboard/geral/escala' },
  { rotulo: 'UTMs', href: '/dashboard/geral/utms' },
  { rotulo: 'Integrações', href: '/dashboard/geral/integracoes' },
  { rotulo: 'Saúde das Contas', href: '/dashboard/geral/saude' },
  { rotulo: 'Saúde do Rastreio', href: '/dashboard/geral/rastreio' },
  { rotulo: 'Vendas por Cliente', href: '/dashboard/geral/clientes' },
  { rotulo: 'Regras', href: '/dashboard/rules' },
  { rotulo: 'Taxas', href: '/dashboard/geral/taxas' },
  { rotulo: 'Despesas', href: '/dashboard/geral/despesas' },
  { rotulo: 'Relatórios', href: '/dashboard/geral/relatorios' },
  { rotulo: 'Pedidos', href: '/dashboard/geral/rastreadas' },
  { rotulo: 'Ao vivo', href: '/dashboard/geral/aovivo' },
  { rotulo: 'Notificações', href: '/dashboard/notifications' },
  ...ferramentas((chave) => `/dashboard/geral/${chave}`),
];

// ── DASHBOARD DE UM PRODUTO ───────────────────────────────────────────────────
// Mesmo menu do Geral (o que existe por produto), na mesma ordem.
const produtoTopo = (base: string): Item[] => [
  { rotulo: 'Resumo', href: base },
  { rotulo: 'Google', href: `${base}/google` },
  { rotulo: 'TikTok', href: `${base}/tiktok` },
  { rotulo: 'Criativos', href: `${base}/funcoes?aba=criativos` },
  { rotulo: 'Escala', href: `${base}/funcoes?aba=escala` },
  { rotulo: 'UTMs', href: `${base}/funcoes?aba=utms` },
  { rotulo: 'Integrações', href: `${base}/integracoes` },
  { rotulo: 'Saúde das Contas', href: `${base}/saude` },
  { rotulo: 'Saúde do Rastreio', href: `${base}/rastreio` },
  { rotulo: 'Vendas por Cliente', href: `${base}/clientes` },
  { rotulo: 'Taxas', href: `${base}/funcoes?aba=taxas` },
  { rotulo: 'Despesas', href: `${base}/funcoes?aba=despesas` },
  { rotulo: 'Relatórios', href: `${base}/funcoes?aba=relatorios` },
  { rotulo: 'Pedidos', href: `${base}/funcoes?aba=rastreadas` },
  { rotulo: 'Ao vivo', href: `${base}/funcoes?aba=aovivo` },
  { rotulo: 'Eventos', href: `${base}/eventos` },
  { rotulo: 'Notificações', href: `${base}/notificacoes` },
  ...ferramentas((chave) => `${base}/funcoes?aba=${chave}`),
];

// Ícones do menu no desenho da UTMify (07/11/2026). O lucide 1.x não tem marcas: Meta e Google desenhados aqui, no mesmo traço.
const traco = { fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, viewBox: '0 0 24 24' };
const IconeMeta = (p: LucideProps) => <svg {...traco} {...(p as object)}><path d="M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z" /></svg>;
const IconeGoogle = (p: LucideProps) => <svg {...traco} {...(p as object)}><rect x="2" y="5" width="20" height="14" rx="4" /><path d="m10 9 5 3-5 3z" /></svg>;
const ICONE: Record<string, (p: LucideProps) => React.ReactNode> = {
  'Resumo': LayoutPanelTop, 'Google': IconeGoogle, 'TikTok': Music, 'Meta': IconeMeta, 'Kwai': Video, 'Taboola': Newspaper, 'Criativos': Image, 'Escala': TrendingUp,
  'UTMs': Clipboard, 'Integrações': IconeLink, 'Regras': Wrench, 'Taxas': Percent, 'Despesas': DollarSign, 'Relatórios': FileText, 'Pedidos': ShoppingBag,
  'Ao vivo': Radio, 'Eventos': Activity, 'Notificações': Bell, 'Funil da VSL': Filter, 'Analytics por Produto (GA4)': BarChart3,
  'Tráfego de robô': Bot, 'Conversões offline': WifiOff, 'Tracking': Crosshair, 'Inteligência de Canais': Network, 'Entrega & Insights': Eye, 'Saúde das Contas': HeartPulse, 'Saúde do Rastreio': Crosshair, 'Vendas por Cliente': Users,
};

function Folha({ item, ativo, nivel = 1 }: { item: Item; ativo: boolean; nivel?: number }) {
  return (
    <Link href={item.href} aria-current={ativo ? 'page' : undefined}
      className={cn('flex items-center gap-[1.1rem] py-2.5 rounded-[4px] text-[15px] transition-colors', nivel === 2 ? 'pl-12 pr-3' : 'pl-8 pr-3', ativo ? 'nav-active text-white' : 'text-[#d0d2d6] hover:bg-white/5')}>
      {(() => { const Ic = ICONE[item.rotulo]; return Ic ? <Ic className="w-5 h-5 shrink-0" /> : null; })()}
      <span className="flex-1 truncate">{item.rotulo}</span>
    </Link>
  );
}

export function SidebarArvore({ pathname, products, onEntrarProduto }: { pathname: string; products: Product[]; onEntrarProduto: (id: string | null) => void }) {
  const emProduto = /^\/dashboard\/products\/([^/]+)/.exec(pathname);
  const produtoAtual = emProduto ? decodeURIComponent(emProduto[1]) : null;
  const caminho = pathname;
  const params = useSearchParams(); // só pra saber qual aba de "funcoes" está aberta (?aba=)
  const abaAtual = params.get('aba') || '';

  // Aberto/fechado = padrão da rota (o nó da página atual começa aberto) + o que a pessoa clicou.
  const [manual, setManual] = useState<{ rota: string; mapa: Record<string, boolean> }>({ rota: caminho, mapa: {} });
  const mapa = manual.rota === caminho ? manual.mapa : {};

  const ativoHref = (href: string) => {
    const [h, q] = href.split('?');
    if (h !== caminho) return false;
    if (!q) return true;
    return q === `aba=${abaAtual}`;
  };
  const padraoAberto = (chave: string) => {
    if (chave === 'geral') return !produtoAtual;
    return produtoAtual === chave; // nó de produto
  };
  const aberto = (chave: string) => mapa[chave] ?? padraoAberto(chave);
  const alternar = (chave: string) => setManual({ rota: caminho, mapa: { ...mapa, [chave]: !aberto(chave) } });
  const geralAberto = aberto('geral');
  const principais = products.filter((p) => !p.short_label && !p.hidden); // oculto = some do menu, segue rastreando

  return (
    <div className="space-y-0.5">
      {/* Cores e medidas do menu da UTMify (tema Vuexy escuro, lido no CSS deles em 09/11/2026): fundo #283046, grupo aberto #161D31
          com cantos de 6px, texto #d0d2d6 ~15px, ícone 20px, item ativo em gradiente azul (.nav-active). */}
      <p className="flex items-center gap-3 px-[15px] py-2.5 rounded-[6px] bg-[#161D31] text-[15px] text-[#d0d2d6]"><Layers className="w-5 h-5" /> Dashboards</p>

      {/* DASH GERAL */}
      <div>
        <div className={cn('flex items-center rounded-[6px] mt-1', geralAberto ? 'bg-[#161D31]' : '')}>
          <Link href="/dashboard/geral" onClick={() => onEntrarProduto(null)} className="flex-1 flex items-center gap-3 pl-[15px] py-2.5 text-[15px] text-[#d0d2d6]">
            <Box className="w-5 h-5" /> DASH GERAL
          </Link>
          <button onClick={() => alternar('geral')} aria-expanded={geralAberto} aria-label="Abrir menu do geral" className="px-3 py-2 text-zinc-500 hover:text-white cursor-pointer">
            {geralAberto ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
        </div>
        {geralAberto && (
          <div className="mt-0.5 space-y-0.5">
            {geralTopo.map((i) => <Folha key={i.href} item={i} ativo={!produtoAtual && ativoHref(i.href)} />)}
          </div>
        )}
      </div>

      {/* Um nó por produto — o MESMO menu, filtrado por ele */}
      {principais.map((p) => {
        const base = `/dashboard/products/${encodeURIComponent(p.id)}`;
        const nodeAb = aberto(p.id);
        const ehAtual = produtoAtual === p.id;
        return (
          <div key={p.id}>
            <div className={cn('flex items-center rounded-[6px]', ehAtual || nodeAb ? 'bg-[#161D31]' : '')}>
              <Link href={base} onClick={() => onEntrarProduto(p.id)} title={p.name}
                className="flex-1 flex items-center gap-3 pl-[15px] py-2.5 text-[15px] truncate text-[#d0d2d6]">
                <Box className="w-5 h-5 shrink-0" /> <span className="truncate">{p.name}</span>
              </Link>
              <button onClick={() => alternar(p.id)} aria-expanded={nodeAb} aria-label={`Abrir menu de ${p.name}`} className="px-3 py-2 text-zinc-500 hover:text-white cursor-pointer">
                {nodeAb ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
            {nodeAb && (
              <div className="mt-0.5 space-y-0.5">
                {produtoTopo(base).map((i) => <Folha key={i.href} item={i} ativo={ehAtual && ativoHref(i.href)} />)}
              </div>
            )}
          </div>
        );
      })}
      <Link href="/dashboard/avancado?novo=1" className="flex items-center gap-2 pl-3 py-2 text-xs text-zinc-500 hover:text-[#E4E6EB]">+ novo dashboard</Link>
    </div>
  );
}
