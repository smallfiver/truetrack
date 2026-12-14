'use client';

import { Suspense, type ReactNode } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { GoogleAdsLogo } from '@/components/ui/GoogleAdsLogo';
import { useIntegrations } from '@/app/dashboard/integrations/_hooks/useIntegrations';
import { CartaoPlataforma } from './CartaoPlataforma';
import { GoogleDoProduto, GoogleGeral } from './GoogleNoCartao';
import { TikTokNoCartao } from './TikTokNoCartao';
import { MetaNoCartao } from './MetaNoCartao';
import { MetaLogo, TikTokLogo } from './logos';

// Integrações → Anúncios, no jeito da UTMify: um cartão por plataforma (Google, TikTok, Meta).
// Tudo de uma plataforma mora dentro do cartão dela. Um aberto por vez; o aberto fica na URL
// (?plataforma=google|tiktok|meta) para o link levar direto a ele.
// Sem `produto`: DASH GERAL (o interruptor ativa a conta). Com `produto`: o interruptor liga a conta ao produto.

export type Plataforma = 'google' | 'tiktok' | 'meta';
const PLATAFORMAS: { id: Plataforma; nome: string; logo: ReactNode; resumo: (produto?: string) => string }[] = [
  { id: 'google', nome: 'Google Ads', logo: <GoogleAdsLogo className="w-5 h-5" />, resumo: (p) => (p ? 'Contas do Google ligadas a este produto' : 'Perfis, contas, ações de conversão e produtos') },
  { id: 'tiktok', nome: 'TikTok Ads', logo: <TikTokLogo />, resumo: (p) => (p ? 'Contas do TikTok ligadas a este produto' : 'Perfis e contas do TikTok') },
  { id: 'meta', nome: 'Meta Ads', logo: <MetaLogo />, resumo: (p) => (p ? 'Em breve neste produto' : 'Facebook e Instagram Ads') },
];
const ehPlataforma = (v: string | null): v is Plataforma => v === 'google' || v === 'tiktok' || v === 'meta';

export function PlataformasDeAnuncio(props: { produto?: string; rotulo?: string; plataformaInicial?: Plataforma | null }) {
  return <Suspense fallback={null}><Lista {...props} /></Suspense>;
}

function Lista({ produto, rotulo, plataformaInicial }: { produto?: string; rotulo?: string; plataformaInicial?: Plataforma | null }) {
  const sp = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const daUrl = sp.get('plataforma');
  // Sem o parâmetro vale a inicial; "nenhuma" (cartão fechado à mão) não reabre nada.
  const aberta = daUrl ? (ehPlataforma(daUrl) ? daUrl : null) : plataformaInicial ?? null;
  const alternar = (id: Plataforma) => {
    const q = new URLSearchParams(sp.toString());
    if (aberta === id) q.set('plataforma', 'nenhuma'); else q.set('plataforma', id);
    router.replace(`${pathname}?${q.toString()}`, { scroll: false });
  };
  const corpo = (id: Plataforma) => (produto ? <DoProduto id={id} produto={produto} rotulo={rotulo || produto} /> : id === 'tiktok' ? <TikTokNoCartao /> : <Geral id={id} />);
  return (
    <div className="space-y-3">
      {PLATAFORMAS.map((p) => (
        <CartaoPlataforma key={p.id} id={p.id} nome={p.nome} logo={p.logo} resumo={p.resumo(produto)} aberto={aberta === p.id} onAlternar={() => alternar(p.id)}>
          {aberta === p.id && corpo(p.id)}
        </CartaoPlataforma>
      ))}
    </div>
  );
}

// O hook de Integrações só roda no cartão aberto do Google ou do Meta no geral (contas e links de conexão).
function Geral({ id }: { id: 'google' | 'meta' }) {
  const ig = useIntegrations();
  return id === 'google' ? <GoogleGeral ig={ig} /> : <MetaNoCartao ig={ig} />;
}

function DoProduto({ id, produto, rotulo }: { id: Plataforma; produto: string; rotulo: string }) {
  if (id === 'google') return <GoogleDoProduto produto={produto} rotulo={rotulo} />;
  if (id === 'tiktok') return <TikTokNoCartao produto={produto} />;
  return <p className="text-xs text-zinc-400">Em breve: o Meta Ads ainda não liga conta a produto. Conecte as contas do Meta em Geral → Integrações → Anúncios.</p>;
}
