'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, Circle } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';

// O fluxo de uma oferta nova, com o estado real de cada passo — pedido do dono: "deixa esse fluxo explicado no painel".
// Lê o mesmo que as abas leem: config (identificadores, GTM, webhooks), pixel (eventos) e o plano do Google Ads.
type Cfg = { identificadores: { id: number }[]; gtm: { gtm: string } | null; config: { webhooks: unknown[] }; urls: { avisos30d: number }[] };
type Pixel = { status: string; eventos: { evento: string; n7d: number }[] };
type Plano = { contas: { criarAcao: boolean; etiquetar: boolean; campanhas: unknown[]; erro?: string }[] };

export function PassoAPasso({ produto, base, atualizarEm }: { produto: string; base: string; atualizarEm?: number }) {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [pixel, setPixel] = useState<Pixel | null>(null);
  const [plano, setPlano] = useState<Plano | null>(null);
  useEffect(() => {
    const p = encodeURIComponent(produto);
    fetchAuthJson<Cfg>(`/api/products/config?product_id=${p}`).then(setCfg).catch(() => {});
    fetchAuthJson<Pixel>(`/api/products/pixel?product_id=${p}`).then(setPixel).catch(() => {});
    fetchAuthJson<Plano>(`/api/products/configurar-google?product_id=${p}`).then(setPlano).catch(() => {});
  }, [produto, atualizarEm]);

  const avisos = cfg ? cfg.urls.reduce((s, u) => s + u.avisos30d, 0) : 0;
  const pend = plano ? plano.contas.reduce((n, c) => n + (c.criarAcao ? 1 : 0) + c.campanhas.length + (c.etiquetar ? 1 : 0), 0) : null;
  const passos: { t: string; ok: boolean | null; d: string; href: string }[] = [
    { t: '1. Gerar script', ok: cfg ? !!cfg.gtm : null, d: cfg?.gtm ? cfg.gtm.gtm : 'GA4 + GTM do produto', href: `${base}/integracoes?aba=utms` },
    { t: '2. Script na página', ok: pixel ? pixel.status === 'ativo' : null, d: pixel ? (pixel.status === 'ativo' ? 'visitas chegando' : pixel.status === 'parado' ? 'sem visita há 24 h' : 'nenhuma visita ainda') : '…', href: `${base}/integracoes?aba=pixel` },
    { t: '3. Webhook na plataforma', ok: cfg ? avisos > 0 : null, d: cfg ? (avisos > 0 ? `${avisos} aviso(s) em 30 d` : cfg.config.webhooks.length ? 'criado, aguardando o 1º aviso' : 'não criado') : '…', href: `${base}/integracoes?aba=webhooks` },
    { t: '4. Google Ads da oferta', ok: plano ? (plano.contas.length > 0 && pend === 0) : null, d: plano ? (plano.contas.length === 0 ? 'nenhuma conta ligada' : pend === 0 ? 'configurado' : `${pend} pendência(s)`) : '…', href: `${base}/integracoes?aba=anuncios` },
  ];
  return (
    <div className="rounded-xl border border-white/8 bg-[#283046] px-4 py-3">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <p className="text-[11px] uppercase tracking-wide text-zinc-500">Fluxo da oferta</p>
        {passos.map((p) => (
          <Link key={p.t} href={p.href} className="flex items-center gap-2 text-xs hover:opacity-80">
            {p.ok === null ? <Circle className="w-3.5 h-3.5 text-zinc-600" /> : p.ok ? <span className="w-3.5 h-3.5 rounded-full bg-[#005AE3] text-white flex items-center justify-center"><Check className="w-2.5 h-2.5" /></span> : <Circle className="w-3.5 h-3.5 text-amber-400" />}
            <span className={p.ok ? 'text-zinc-200' : 'text-zinc-300'}>{p.t}</span>
            <span className="text-zinc-500">{p.d}</span>
          </Link>
        ))}
        <Link href="/dashboard/ajuda" className="ml-auto text-[11px] text-zinc-500 hover:text-[#E4E6EB]">guia completo →</Link>
      </div>
    </div>
  );
}
