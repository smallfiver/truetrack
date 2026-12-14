'use client';

import { useState, type ReactNode } from 'react';
import { Copy, List, X } from 'lucide-react';
import { MetaLogo, TikTokLogo } from './logos';
import { GoogleAdsLogo } from '@/components/ui/GoogleAdsLogo';
import { btnAzul } from './Abas';

// Aba UTMs das Integrações no desenho da UTMify (lido em 07/11/2026): à esquerda "Códigos" (um por plataforma de anúncio,
// botão "Ver opções") e "Scripts"; à direita "Gerar UTMs". Os códigos são os que o nosso rastreio entende:
// Google = modelo do produto; Meta aceita "nome|id" (ver lib/meta-ads-d1.ts); TikTok casa por __CAMPAIGN_ID__ e __CID__.
const CODIGOS_FIXOS = {
  meta: 'utm_source=FB&utm_campaign={{campaign.name}}|{{campaign.id}}&utm_medium={{adset.name}}|{{adset.id}}&utm_content={{ad.name}}|{{ad.id}}&utm_term={{placement}}',
  tiktok: '?utm_source=tiktok&utm_campaign=__CAMPAIGN_ID__&utm_medium=__AID__&utm_content=__CID__&utm_term=__PLACEMENT__&utm_id=__CAMPAIGN_ID__',
  kwai: '?utm_source=kwai&utm_campaign=__CMPNID__&utm_medium=__ADSETID__&utm_content=__ADID__',
  taboola: 'tbclid={click_id}&utm_source=taboola&utm_campaign={campaign_name}|{campaign_id}&utm_content={creative_name}|{campaign_item_id}&utm_term={platform}',
};

// Kwai e Taboola não têm logo no projeto: quadrado na cor da marca, como o ícone deles na UTMify.
const letra = (txt: string, cor: string) => <span className={`w-10 h-10 rounded-[8px] ${cor} text-white font-bold text-sm flex items-center justify-center shrink-0`}>{txt}</span>;
const cartao = 'bg-[#283046] rounded-md shadow-[0_4px_24px_0_rgba(34,41,47,0.24)]';

function Cartao({ titulo, children }: { titulo: string; children: ReactNode }) {
  return (
    <div className={cartao}>
      <h3 className="px-5 py-4 text-lg font-medium text-[#d0d2d6] border-b border-[#3b4253]">{titulo}</h3>
      <div className="p-5 space-y-6">{children}</div>
    </div>
  );
}

function Item({ icone, titulo, texto, onVer }: { icone: ReactNode; titulo: string; texto: string; onVer: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-3">
      {icone}
      <div className="flex-1 min-w-[200px]">
        <p className="text-sm font-semibold text-[#d0d2d6]">{titulo}</p>
        <p className="text-sm text-[#b4b7bd]">{texto}</p>
      </div>
      <button onClick={onVer} className={`${btnAzul} w-full sm:w-[194px] h-10 !py-0`}><List className="w-4 h-4" /> Ver opções</button>
    </div>
  );
}

function Modal({ titulo, onFechar, children }: { titulo: string; onFechar: () => void; children: ReactNode }) {
  return (
    <>
      <div className="fixed inset-0 bg-black/60 z-40" onClick={onFechar} />
      <div role="dialog" aria-modal="true" aria-label={titulo} className={`${cartao} fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100%-32px)] max-w-2xl max-h-[85vh] flex flex-col`}>
        <div className="flex items-center px-5 py-4 border-b border-[#3b4253]">
          <h3 className="flex-1 text-lg font-medium text-[#d0d2d6]">{titulo}</h3>
          <button onClick={onFechar} aria-label="Fechar" className="text-[#b4b7bd] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 overflow-y-auto space-y-4 text-sm text-[#b4b7bd]">{children}</div>
      </div>
    </>
  );
}

function CodigoCopiavel({ codigo, onCopiar }: { codigo: string; onCopiar: (t: string) => void }) {
  const [ok, setOk] = useState(false);
  return (
    <div className="space-y-2">
      <pre className="text-[12px] text-[#d0d2d6] bg-[#161d31] border border-[#404656] rounded-[5px] p-3 whitespace-pre-wrap break-all">{codigo}</pre>
      <button onClick={() => { onCopiar(codigo); setOk(true); setTimeout(() => setOk(false), 1500); }} className={`${btnAzul} !py-2`}><Copy className="w-4 h-4" /> {ok ? 'Copiado' : 'Copiar'}</button>
    </div>
  );
}

type Plataforma = 'meta' | 'google' | 'kwai' | 'tiktok' | 'taboola';
const NOME: Record<Plataforma, string> = { meta: 'Facebook', google: 'Google', kwai: 'Kwai', tiktok: 'TikTok', taboola: 'Taboola' };

export function AbaUtms({ utmGoogle, scripts, organicas, onCopiar }: { utmGoogle: string; scripts: ReactNode; organicas: ReactNode; onCopiar: (t: string) => void }) {
  const [aberto, setAberto] = useState<Plataforma | 'script' | null>(null);
  const codigo = (p: Plataforma) => (p === 'google' ? utmGoogle : CODIGOS_FIXOS[p]);
  const itens: [Plataforma, ReactNode][] = [
    ['meta', <MetaLogo key="m" className="w-10 h-10 shrink-0" />],
    ['google', <GoogleAdsLogo key="g" className="w-10 h-10 shrink-0" />],
    ['kwai', letra('K', 'bg-[#FF7A00]')],
    ['tiktok', <span key="t" className="w-10 h-10 rounded-[8px] bg-black flex items-center justify-center shrink-0"><TikTokLogo className="w-6 h-6" /></span>],
    ['taboola', letra('T', 'bg-[#1d4fd7]')],
  ];
  return (
    <div className="grid gap-4 xl:grid-cols-[1.4fr_1fr] items-start">
      <div className="space-y-4">
        <Cartao titulo="Códigos">
          {itens.map(([p, ic]) => (
            <Item key={p} icone={ic} titulo={`Código de UTMs do ${NOME[p]}`} texto={`Copie o código para colocar nos anúncios do ${NOME[p]}`} onVer={() => setAberto(p)} />
          ))}
        </Cartao>
        <Cartao titulo="Scripts">
          <Item icone={letra('</>', 'bg-[#005AE3]')} titulo="Script TrueTrack" texto="Uma tag só em todas as páginas do produto: carrega GTM + GA4, captura UTMs, cliques e checkout, e cadastra o domínio sozinha" onVer={() => setAberto('script')} />
        </Cartao>
      </div>
      <Cartao titulo="Gerar UTMs orgânicas">{organicas}</Cartao>

      {aberto && aberto !== 'script' && (
        <Modal titulo={`Código de UTMs do ${NOME[aberto]}`} onFechar={() => setAberto(null)}>
          <p>Copie o código de UTMs do {NOME[aberto]} e cole {aberto === 'google' ? 'no modelo de rastreamento das campanhas (nível da conta ou da campanha)' : 'nos parâmetros de URL dos anúncios'}:</p>
          <CodigoCopiavel codigo={codigo(aberto)} onCopiar={onCopiar} />
          {aberto === 'google'
            ? <p className="text-[12px]">Este é o modelo deste produto. Para ver quais campanhas já estão com ele e aplicar nas outras, abra <a href="/dashboard/padrao-utm" className="text-[#005AE3] hover:underline">Padrão de UTM</a>.</p>
            : <p className="text-[12px]">A venda casa com a campanha pelo ID que vai no utm_campaign. Não troque a ordem nem apague os campos.</p>}
        </Modal>
      )}
      {aberto === 'script' && <Modal titulo="Script TrueTrack" onFechar={() => setAberto(null)}>{scripts}</Modal>}
    </div>
  );
}
