'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Check, ChevronRight, ExternalLink, RefreshCw, ArrowLeft, ArrowRight, CircleDashed } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { card } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { useProduct } from '@/contexts/ProductContext';
import { ContasGoogleDoProduto } from '@/components/dashboard/ContasGoogleDoProduto';
import { ChecklistDoProduto } from '@/components/dashboard/ChecklistDoProduto';
import { PlataformasDeAnuncio, type Plataforma } from '@/components/dashboard/integracoes/PlataformasDeAnuncio';
import { WebhooksGeral } from '@/components/dashboard/integracoes/WebhooksGeral';
import { useRouter, useSearchParams } from 'next/navigation';
import { AbasIntegracoes } from '@/components/dashboard/integracoes/Abas';
import { CriarTagWizard } from '@/components/dashboard/CriarTag';
import { UtmsGeral, PixelGeral, WhatsAppGeral, TestesGeral } from '@/components/dashboard/integracoes/AbasGeral';

// TAG TrueTrack — o lugar ÚNICO pra configurar o rastreamento de um produto, em ordem.
// Antes isso vivia espalhado (Gerar script, Anúncios, UTM, Webhooks, Checklist). Aqui é um fluxo só,
// com o estado REAL de cada passo (lido ao vivo do banco, sem cache) e o que falta em destaque.
// Nesta primeira etapa cada passo mostra o estado e leva ao lugar onde ele é feito hoje; os formulários
// vão entrando dentro do fluxo aos poucos (o passo do Google Ads e a verificação já vêm embutidos).

type Cfg = { identificadores: { id: number }[]; gtm: { gtm: string; ga4?: string } | null; config: { webhooks: unknown[] }; urls: { avisos30d: number }[] };
type Pixel = { status: string; eventos: { evento: string; n7d: number }[] };
type Plano = { contas: { criarAcao: boolean; etiquetar: boolean; campanhas: unknown[]; erro?: string }[] };
type Check = { produto: string; passos: { chave: string; titulo: string; ok: boolean; detalhe: string }[]; prontos: number; total: number };

type Estado = 'ok' | 'falta' | 'carregando';
type Passo = { chave: string; titulo: string; oQue: string; estado: Estado; detalhe: string; href?: string; hrefRotulo?: string };

/** Lê os 4 endpoints de estado de um produto e devolve os 6 passos já resolvidos. */
function usePassos(produto: string, base: string, tick: number): { passos: Passo[]; cfg: Cfg | null; pixel: Pixel | null; plano: Plano | null; check: Check | null; carregando: boolean } {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [pixel, setPixel] = useState<Pixel | null>(null);
  const [plano, setPlano] = useState<Plano | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  useEffect(() => {
    const p = encodeURIComponent(produto);
    fetchAuthJson<Cfg>(`/api/products/config?product_id=${p}`).then(setCfg).catch(() => {});
    fetchAuthJson<Pixel>(`/api/products/pixel?product_id=${p}`).then(setPixel).catch(() => {});
    fetchAuthJson<Plano>(`/api/products/configurar-google?product_id=${p}`).then(setPlano).catch(() => {});
    fetchAuthJson<Check>(`/api/products/checklist?product=${p}`).then(setCheck).catch(() => {});
  }, [produto, tick]);

  const passos = useMemo<Passo[]>(() => {
    const est = (v: boolean | null): Estado => (v === null ? 'carregando' : v ? 'ok' : 'falta');
    const avisos = cfg ? cfg.urls.reduce((s, u) => s + u.avisos30d, 0) : 0;
    const pend = plano ? plano.contas.reduce((n, c) => n + (c.criarAcao ? 1 : 0) + (c.etiquetar ? 1 : 0), 0) : null;
    const semUtm = plano ? plano.contas.reduce((n, c) => n + c.campanhas.length, 0) : null;
    // Igual UTMify: a URL de webhook do produto já diz de quem é a venda; identificador não é mais exigido.
    return [
      {
        chave: 'produto', titulo: 'Webhook da venda', oQue: 'Cole a URL de webhook deste produto na plataforma de pagamento (Kirvano, PerfectPay…). Toda venda que chegar por ela já cai neste produto, igual à UTMify.',
        estado: est(cfg ? avisos > 0 || cfg.config.webhooks.length > 0 : null),
        detalhe: cfg ? (avisos > 0 ? `${avisos} aviso(s) de venda em 30 dias.` : cfg.config.webhooks.length ? 'Webhook criado, aguardando o 1º aviso.' : 'Falta colar o webhook na plataforma de pagamento.') : 'Lendo…',
        href: '/dashboard/geral/integracoes?aba=webhooks', hrefRotulo: 'Abrir Webhooks',
      },
      {
        chave: 'google', titulo: 'Google Ads', oQue: 'Liga as contas do Google Ads ao produto e cria a ação de conversão que devolve cada venda ao Google.',
        estado: est(plano ? plano.contas.length > 0 && pend === 0 : null),
        detalhe: plano ? (plano.contas.length === 0 ? 'Nenhuma conta ligada a este produto.' : pend === 0 ? `${plano.contas.length} conta(s) configurada(s).` : `${pend} pendência(s) nas contas.`) : 'Lendo…',
      },
      {
        chave: 'script', titulo: 'Gerar script', oQue: 'Cria o GA4 e o GTM só deste produto, com as tags de visita, clique no checkout e compra.',
        estado: est(cfg ? !!cfg.gtm : null),
        detalhe: cfg ? (cfg.gtm ? `GTM ${cfg.gtm.gtm} criado.` : 'Ainda não gerado.') : 'Lendo…',
        href: `${base}/integracoes?aba=utms`, hrefRotulo: 'Abrir Gerar script',
      },
      {
        chave: 'instalar', titulo: 'Instalar na página', oQue: 'Coloca o script na página de vendas. O sinal de que deu certo é a visita chegar ao painel.',
        estado: est(pixel ? pixel.status === 'ativo' : null),
        detalhe: pixel ? (pixel.status === 'ativo' ? 'Visitas chegando.' : pixel.status === 'parado' ? 'Sem visita há 24 horas.' : 'Nenhuma visita ainda.') : 'Lendo…',
        href: `${base}/integracoes?aba=pixel`, hrefRotulo: 'Ver o que chegou',
      },
      {
        chave: 'verificar', titulo: 'Verificar', oQue: 'Confere de ponta a ponta: venda rastreada, conta ativa, conversão criada e termos aceitos.',
        estado: est(check ? check.prontos === check.total : null),
        detalhe: check ? `${check.prontos} de ${check.total} verificações ok.` : 'Lendo…',
      },
      {
        chave: 'utm', titulo: 'UTM e pronto', oQue: 'O modelo de UTM diz de qual campanha, grupo e anúncio veio cada venda. Sem ele a venda entra como direto.',
        estado: est(plano ? plano.contas.length > 0 && semUtm === 0 : null),
        detalhe: plano ? (plano.contas.length === 0 ? 'Sem conta ligada ainda.' : semUtm === 0 ? 'Todas as campanhas têm o modelo de UTM.' : `${semUtm} campanha(s) sem o modelo de UTM.`) : 'Lendo…',
        href: `${base}/integracoes?aba=utms`, hrefRotulo: 'Ver modelo de UTM',
      },
    ];
  }, [cfg, pixel, plano, check, base]);

  const carregando = !cfg || !pixel || !plano || !check;
  return { passos, cfg, pixel, plano, check, carregando };
}

const bolinha = (e: Estado, ativo: boolean) =>
  cn('w-8 h-8 rounded-full border flex items-center justify-center text-xs font-semibold shrink-0 transition-colors',
    e === 'ok' ? 'bg-[#005AE3] border-[#005AE3] text-white' : ativo ? 'border-[#28C76F] text-[#28C76F] bg-[#28C76F]/10' : e === 'falta' ? 'border-amber-400/60 text-amber-300' : 'border-white/15 text-zinc-500');

export function TagUpfiyProduto({ produto, rotulo, passoInicial }: { produto: string; rotulo?: string; passoInicial?: string | null }) {
  const base = `/dashboard/products/${encodeURIComponent(produto)}`;
  const [tick, setTick] = useState(0);
  const { passos, carregando } = usePassos(produto, base, tick);
  const [escolhido, setEscolhido] = useState<string | null>(passoInicial || null);
  const primeiroQueFalta = passos.find((p) => p.estado === 'falta')?.chave ?? passos[0].chave;
  const atualChave = escolhido ?? primeiroQueFalta;
  const idx = Math.max(0, passos.findIndex((p) => p.chave === atualChave));
  const atual = passos[idx];
  const prontos = passos.filter((p) => p.estado === 'ok').length;
  const pct = Math.round((prontos / passos.length) * 100);
  const atualizar = useCallback(() => { setTick((t) => t + 1); }, []);

  return (
    <div className="space-y-4">
      {/* topo: quanto já está pronto */}
      <div className={cn(card, 'flex flex-wrap items-center gap-4')}>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-wide text-zinc-500">TAG TrueTrack</p>
          <h2 className="text-lg font-semibold text-zinc-50 truncate">{rotulo || produto}</h2>
          <p className="text-xs text-zinc-400 mt-0.5">
            {carregando ? 'Lendo o estado do rastreamento…' : prontos === passos.length ? 'Tudo pronto: este produto está rastreando e devolvendo vendas ao Google.' : `${prontos} de ${passos.length} passos prontos. Falta: ${passos.filter((p) => p.estado === 'falta').map((p) => p.titulo).join(', ')}.`}
          </p>
        </div>
        <div className="w-full sm:w-64">
          <div className="flex justify-between text-[11px] text-zinc-400 mb-1"><span>Progresso</span><span className="tabular-nums">{pct}%</span></div>
          <div className="h-2 rounded-full bg-white/8 overflow-hidden"><div className="h-full rounded-full bg-[#005AE3] transition-all" style={{ width: `${pct}%` }} /></div>
        </div>
        <button onClick={atualizar} title="Reler o estado" className="p-2 rounded-lg border border-white/10 text-zinc-400 hover:text-white hover:border-white/25 cursor-pointer"><RefreshCw className={cn('w-4 h-4', carregando && 'animate-spin')} /></button>
      </div>

      <div className="grid gap-4 lg:grid-cols-[280px_minmax(0,1fr)] items-start">
        {/* barra de passos (também é o resumo: cada passo mostra seu estado) */}
        <nav aria-label="Passos da TAG TrueTrack" className={cn(card, '!p-3 lg:sticky lg:top-20')}>
          <ol className="relative">
            {passos.map((p, i) => {
              const ativo = p.chave === atualChave;
              return (
                <li key={p.chave} className="relative">
                  {i < passos.length - 1 && <span className={cn('absolute left-[19px] top-10 bottom-0 w-px', p.estado === 'ok' ? 'bg-[#28C76F]/40' : 'bg-white/10')} aria-hidden />}
                  <button onClick={() => setEscolhido(p.chave)} aria-current={ativo ? 'step' : undefined}
                    className={cn('w-full flex items-start gap-3 text-left rounded-lg px-2 py-2.5 cursor-pointer transition-colors', ativo ? 'bg-white/[0.06]' : 'hover:bg-white/[0.03]')}>
                    <span className={bolinha(p.estado, ativo)}>{p.estado === 'ok' ? <Check className="w-4 h-4" /> : p.estado === 'carregando' ? <CircleDashed className="w-4 h-4 animate-spin" /> : i + 1}</span>
                    <span className="min-w-0 pt-0.5">
                      <span className={cn('block text-[13.5px] font-medium', ativo ? 'text-zinc-50' : 'text-zinc-300')}>{p.titulo}</span>
                      <span className={cn('block text-[11.5px] leading-snug mt-0.5', p.estado === 'falta' ? 'text-amber-300/90' : 'text-zinc-500')}>{p.detalhe}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* conteúdo do passo escolhido */}
        <section className="space-y-4 min-w-0">
          <div className={cn(card, 'space-y-3')}>
            <div className="flex items-start gap-3">
              <span className={bolinha(atual.estado, true)}>{atual.estado === 'ok' ? <Check className="w-4 h-4" /> : idx + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] uppercase tracking-wide text-zinc-500">Passo {idx + 1} de {passos.length}</p>
                <h3 className="text-base font-semibold text-zinc-50">{atual.titulo}</h3>
              </div>
              <span className={cn('text-[11px] px-2 py-1 rounded-md font-medium whitespace-nowrap', atual.estado === 'ok' ? 'bg-emerald-500/15 text-emerald-300' : atual.estado === 'falta' ? 'bg-amber-500/15 text-amber-300' : 'bg-white/5 text-zinc-400')}>
                {atual.estado === 'ok' ? 'Pronto' : atual.estado === 'falta' ? 'Falta fazer' : 'Lendo…'}
              </span>
            </div>
            <p className="text-sm text-zinc-300 leading-relaxed">{atual.oQue}</p>
            <p className={cn('text-sm', atual.estado === 'falta' ? 'text-amber-200' : 'text-zinc-400')}>{atual.detalhe}</p>
            {atual.href && (
              <Link href={atual.href} className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg bg-[#E4E6EB]/15 border border-[#E4E6EB]/40 text-[#E4E6EB] hover:bg-[#E4E6EB]/25">
                {atual.hrefRotulo} <ExternalLink className="w-3.5 h-3.5" />
              </Link>
            )}
          </div>

          {/* passos que já vêm embutidos no fluxo */}
          {atual.chave === 'google' && <Suspense fallback={null}><ContasGoogleDoProduto produto={produto} rotulo={rotulo || produto} /></Suspense>}
          {atual.chave === 'verificar' && <ChecklistDoProduto produtoFixo={produto} />}

          <div className="flex items-center justify-between">
            <button onClick={() => idx > 0 && setEscolhido(passos[idx - 1].chave)} disabled={idx === 0}
              className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg border border-white/10 text-zinc-300 hover:text-white hover:border-white/25 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"><ArrowLeft className="w-3.5 h-3.5" /> Voltar</button>
            <button onClick={() => idx < passos.length - 1 && setEscolhido(passos[idx + 1].chave)} disabled={idx === passos.length - 1}
              className="inline-flex items-center gap-1.5 text-xs px-4 py-2 rounded-lg bg-[#005AE3] text-white font-semibold hover:bg-[#FF2B2B] cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed">Avançar <ArrowRight className="w-3.5 h-3.5" /></button>
          </div>
        </section>
      </div>
    </div>
  );
}

// ── DASH GERAL: uma linha por produto, com o estado de cada verificação ─────────────────────────────
type LinhaCheck = { id: string; nome: string; check: Check | null; erro?: boolean };

export function TagUpfiyLista() {
  const { products } = useProduct();
  const principais = useMemo(() => products.filter((p) => !p.short_label), [products]);
  const [linhas, setLinhas] = useState<LinhaCheck[]>([]);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let vivo = true;
    setLinhas(principais.map((p) => ({ id: p.id, nome: p.name, check: null })));
    (async () => {
      for (let i = 0; i < principais.length; i += 4) {
        const lote = principais.slice(i, i + 4);
        const res = await Promise.all(lote.map((p) => fetchAuthJson<Check>(`/api/products/checklist?product=${encodeURIComponent(p.id)}`).then((c) => ({ id: p.id, check: c })).catch(() => ({ id: p.id, check: null, erro: true }))));
        if (!vivo) return;
        setLinhas((atual) => atual.map((l) => res.find((r) => r.id === l.id) ? { ...l, ...res.find((r) => r.id === l.id)! } : l));
      }
    })();
    return () => { vivo = false; };
  }, [principais, tick]);

  const prontos = linhas.filter((l) => l.check && l.check.prontos === l.check.total).length;
  const lidas = linhas.filter((l) => l.check || l.erro).length;

  return (
    <div className="space-y-4">
      <div className={cn(card, 'flex flex-wrap items-center gap-4')}>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-wide text-zinc-500">TAG TrueTrack</p>
          <h2 className="text-lg font-semibold text-zinc-50">Rastreamento de todos os produtos</h2>
          <p className="text-xs text-zinc-400 mt-0.5">{lidas < linhas.length ? `Lendo ${lidas} de ${linhas.length} produtos…` : `${prontos} de ${linhas.length} produtos com o rastreamento completo. Clique num produto para abrir o passo a passo dele.`}</p>
        </div>
        <button onClick={() => setTick((t) => t + 1)} title="Reler" className="p-2 rounded-lg border border-white/10 text-zinc-400 hover:text-white hover:border-white/25 cursor-pointer"><RefreshCw className={cn('w-4 h-4', lidas < linhas.length && 'animate-spin')} /></button>
      </div>

      <div className={cn(card, '!p-0 overflow-hidden')}>
        <ul>
          {linhas.map((l) => {
            const c = l.check;
            const ok = c && c.prontos === c.total;
            const primeiroQueFalta = c?.passos.find((p) => !p.ok);
            return (
              <li key={l.id} className="border-b border-white/[0.06] last:border-0">
                <Link href={`/dashboard/geral/integracoes?aba=pixel&produto=${encodeURIComponent(l.id)}`} className="flex items-center gap-4 px-5 py-3.5 hover:bg-white/[0.03] group">
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium text-zinc-100 truncate">{l.nome}</p>
                    <p className={cn('text-[12px] mt-0.5 truncate', ok ? 'text-emerald-300/80' : 'text-amber-300/90')}>
                      {l.erro ? 'Não consegui ler o estado.' : !c ? 'Lendo…' : ok ? 'Tudo pronto.' : `Falta: ${primeiroQueFalta?.titulo}`}
                    </p>
                  </div>
                  {/* uma bolinha por verificação: verde = ok, âmbar = falta */}
                  <div className="hidden sm:flex items-center gap-1.5" aria-hidden>
                    {(c?.passos ?? Array.from({ length: 4 })).map((p, i) => (
                      <span key={i} title={(p as { titulo?: string } | undefined)?.titulo} className={cn('w-2.5 h-2.5 rounded-full', !c ? 'bg-white/10' : (p as { ok: boolean }).ok ? 'bg-[#28C76F]' : 'bg-amber-400')} />
                    ))}
                  </div>
                  <span className="text-xs tabular-nums text-zinc-400 w-12 text-right">{c ? `${c.prontos}/${c.total}` : '—'}</span>
                  <ChevronRight className="w-4 h-4 text-zinc-600 group-hover:text-zinc-300" />
                </Link>
              </li>
            );
          })}
          {linhas.length === 0 && <li className="px-5 py-6 text-sm text-zinc-500">Nenhum produto cadastrado.</li>}
        </ul>
      </div>
    </div>
  );
}

// ── DASH GERAL: Integrações com as 6 abas da UTMify (raio-X REA 09/11/2026) ─────────────────────────
// Anúncios · Webhooks · UTMs · Pixel · WhatsApp · Testes. O que só o TrueTrack tem continua, reorganizado:
// TAG TrueTrack de cada produto = Pixel ("Adicionar Pixel" = Criar TAG; ⋮ "Ver passo a passo" abre o fluxo do produto);
// verificação de cada produto (checklist) = Testes; diagnóstico das conexões = embaixo de Webhooks.
// Links antigos: ?aba=produtos → Pixel, ?aba=pagamentos → Webhooks, ?aba=contas e ?aba=tiktok → Anúncios no cartão certo,
// ?produto= → Pixel já no passo a passo do produto.
const ABAS_GERAL = [
  { id: 'anuncios', rotulo: 'Anúncios' }, { id: 'webhooks', rotulo: 'Webhooks' }, { id: 'utms', rotulo: 'UTMs' },
  { id: 'pixel', rotulo: 'Pixel' }, { id: 'whatsapp', rotulo: 'WhatsApp' }, { id: 'testes', rotulo: 'Testes' },
] as const;
type AbaGeral = (typeof ABAS_GERAL)[number]['id'];
const ABA_ANTIGA: Record<string, Plataforma> = { contas: 'google', tiktok: 'tiktok' };
const ABA_RENOMEADA: Record<string, AbaGeral> = { produtos: 'pixel', pagamentos: 'webhooks' };
export function TagUpfiyGeral() {
  const sp = useSearchParams();
  const router = useRouter();
  const produto = sp.get('produto');
  const passo = sp.get('passo');
  const abaUrl = sp.get('aba') || '';
  const aba: AbaGeral = produto ? 'pixel' : ABA_ANTIGA[abaUrl] ? 'anuncios' : ABA_RENOMEADA[abaUrl] ?? (ABAS_GERAL.some((a) => a.id === abaUrl) ? (abaUrl as AbaGeral) : 'anuncios');
  const [criando, setCriando] = useState(false);
  return (
    <div className="space-y-5">
      <AbasIntegracoes abas={ABAS_GERAL} ativa={aba} onTrocar={(id) => router.replace('/dashboard/geral/integracoes?aba=' + id)} />
      <CriarTagWizard aberto={criando} onFechar={() => setCriando(false)} produtoInicial={produto} />

      {aba === 'anuncios' && <PlataformasDeAnuncio plataformaInicial={ABA_ANTIGA[abaUrl] ?? null} />}
      {aba === 'webhooks' && <WebhooksGeral />}
      {aba === 'utms' && <UtmsGeral />}
      {aba === 'pixel' && (produto
        ? (
          <div className="space-y-3">
            <Link href="/dashboard/geral/integracoes?aba=pixel" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> todos os pixels</Link>
            <TagUpfiyProduto key={produto} produto={produto} rotulo={produto} passoInicial={passo} />
          </div>
        )
        : <PixelGeral onAdicionar={() => setCriando(true)} />)}
      {aba === 'whatsapp' && <WhatsAppGeral />}
      {aba === 'testes' && <TestesGeral direita={<TagUpfiyLista />} />}
    </div>
  );
}

// ── DASHBOARD DO PRODUTO: só o checklist. Corrigir = abrir a TAG TrueTrack do Geral já naquele produto e passo ─────
export function TagUpfiyChecklist({ produto, rotulo }: { produto: string; rotulo?: string }) {
  const base = '/dashboard/products/' + encodeURIComponent(produto);
  const [tick, setTick] = useState(0);
  const { passos, carregando } = usePassos(produto, base, tick);
  const prontos = passos.filter((p) => p.estado === 'ok').length;
  const pct = Math.round((prontos / passos.length) * 100);
  const corrigir = (chave: string) => '/dashboard/geral/integracoes?produto=' + encodeURIComponent(produto) + '&passo=' + chave;
  return (
    <div className="space-y-4">
      <div className={cn(card, 'flex flex-wrap items-center gap-4')}>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-wide text-zinc-500">TAG TrueTrack · checklist</p>
          <h2 className="text-lg font-semibold text-zinc-50 truncate">{rotulo || produto}</h2>
          <p className="text-xs text-zinc-400 mt-0.5">{carregando ? 'Lendo o estado…' : prontos === passos.length ? 'Tudo pronto: este produto está rastreando e devolvendo vendas ao Google.' : prontos + ' de ' + passos.length + ' passos prontos.'}</p>
        </div>
        <div className="w-full sm:w-64">
          <div className="flex justify-between text-[11px] text-zinc-400 mb-1"><span>Progresso</span><span className="tabular-nums">{pct}%</span></div>
          <div className="h-2 rounded-full bg-white/8 overflow-hidden"><div className="h-full rounded-full bg-[#005AE3] transition-all" style={{ width: pct + '%' }} /></div>
        </div>
        <button onClick={() => setTick((t) => t + 1)} title="Reler" className="p-2 rounded-lg border border-white/10 text-zinc-400 hover:text-white hover:border-white/25 cursor-pointer"><RefreshCw className={cn('w-4 h-4', carregando && 'animate-spin')} /></button>
      </div>

      <div className={cn(card, '!p-0 overflow-hidden')}>
        <ul>
          {passos.map((p, i) => (
            <li key={p.chave} className="flex items-center gap-4 px-5 py-4 border-b border-white/[0.06] last:border-0">
              <span className={bolinha(p.estado, false)}>{p.estado === 'ok' ? <Check className="w-4 h-4" /> : p.estado === 'carregando' ? <CircleDashed className="w-4 h-4 animate-spin" /> : i + 1}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[14px] font-medium text-zinc-100">{p.titulo}</p>
                <p className={cn('text-[12px] mt-0.5', p.estado === 'falta' ? 'text-amber-300/90' : 'text-zinc-500')}>{p.detalhe}</p>
              </div>
              {p.estado === 'falta' && (
                <Link href={corrigir(p.chave)} className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg bg-[#E4E6EB]/15 border border-[#E4E6EB]/40 text-[#E4E6EB] hover:bg-[#E4E6EB]/25 whitespace-nowrap">
                  Corrigir <ExternalLink className="w-3.5 h-3.5" />
                </Link>
              )}
            </li>
          ))}
        </ul>
      </div>
      <p className="text-[11px] text-zinc-500">A configuração fica no DASH GERAL → TAG TrueTrack (as contas do Google servem vários produtos). Aqui você só confere o estado deste produto.</p>
    </div>
  );
}
