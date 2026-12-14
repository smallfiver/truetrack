'use client';

import { useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ChevronDown, Copy, Plus, Search, Settings, Trash2, Webhook, X } from 'lucide-react';
import { PassoAPasso } from './PassoAPasso';
import { fetchAuthJson } from '@/lib/auth';
import { inp, post } from '@/lib/ui';
import type { ConfigProduto, WebhookProduto } from '@/lib/produto-config';
import { PlataformasDeAnuncio } from './integracoes/PlataformasDeAnuncio';
import { GerandoScript } from './GerandoScript';
import { AbasIntegracoes, Painel, itemLista, btnAzul, copiarTexto, campoUtmify, Gaveta, MenuPontos } from './integracoes/Abas';
import { th as thUtmify, theadCls } from './PecasUtmify';
import { CAMPOS_UTM, montarUrlOrganica, type CampoUtm, type ParamExtra } from '@/lib/utm-organica';
import { PixelGoogle } from './integracoes/PixelGoogle';
import { AbaUtms } from './integracoes/AbaUtms';
import { ScriptTrueTrack } from './integracoes/ScriptTrueTrack';

// Integrações do dash do produto, no padrão da UTMify: 6 abas. Webhooks = lista dos criados + "Adicionar
// Webhook" (drawer com grade de plataformas → Nome → Criar → URL). Não há token: a URL do Worker já é única
// por plataforma e o produto é reconhecido pelos identificadores cadastrados.

type Resp = {
  produto: string; config: ConfigProduto; salvo: boolean;
  urls: { plataforma: string; url: string; avisos30d: number; ultimo: string | null }[];
  tokenPendente?: boolean;
  identificadores: { id: number; token: string; type: string }[];
  gtm: { gtm: string; ga4: string } | null;
  utmGoogle: string;
  dominios: string[];
};

export const snippetHead = (id: string) => `<!-- Google Tag Manager -->
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','${id}');</script>
<!-- End Google Tag Manager -->`;
export const snippetBody = (id: string) => `<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=${id}"
height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->`;

// Um bloco só, pronto para colar no Lovable/dev: instrução + os dois trechos do GTM + o que tirar da página.
// O noscript é reserva (navegador sem JavaScript); com o primeiro trecho a marcação já funciona.
export const promptInstalacao = (gtm: string, ga4: string, rotulo: string) => `Instale o rastreamento do produto "${rotulo}" em TODA a estrutura (todas as páginas, inclusive upsell/obrigado):

1) No <head>, o mais alto possível:
${snippetHead(gtm)}

2) Logo depois de abrir o <body> (reserva para navegador sem JavaScript):
${snippetBody(gtm)}

3) Remova qualquer outro gtag do Google Analytics solto (script com "G-..." diferente de ${ga4}) e qualquer tag do Google Ads "AW-..." que não seja da conta desta oferta. O GTM ${gtm} já carrega o GA4 ${ga4}; tag duplicada manda dado para o lugar errado.

4) Não altere os links de checkout: o script carimba a origem neles sozinho.

Depois publique o site.`;

function Codigo({ titulo, ajuda, codigo, onCopiar, copiado }: { titulo: string; ajuda?: string; codigo: string; onCopiar: (t: string) => void; copiado: boolean }) {
  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2">
        <p className="text-[13px] font-medium text-[#d0d2d6] flex-1">{titulo}</p>
        <button onClick={() => onCopiar(codigo)} className="text-[13px] text-[#b4b7bd] hover:text-[#005AE3] flex items-center gap-1 cursor-pointer"><Copy className="w-3.5 h-3.5" /> {copiado ? 'Copiado' : 'Copiar'}</button>
      </div>
      {ajuda && <p className="text-[12px] text-[#676d7d]">{ajuda}</p>}
      <pre className="text-[12px] text-[#d0d2d6] bg-[#161d31] border border-[#404656] rounded-[5px] p-3 overflow-x-auto whitespace-pre-wrap break-all">{codigo}</pre>
    </div>
  );
}

type Pixel = { status: 'ativo' | 'parado' | 'sem_dados' | 'sem_dominio'; dominios: string[]; eventos: { evento: string; rotulo: string; n7d: number; n24h: number; ultimo: string | null }[] };
function PixelDoProduto({ produto, rotulo, gtm, onCopiar, copiado }: { produto: string; rotulo: string; gtm: { gtm: string; ga4: string } | null; onCopiar: (t: string) => void; copiado: boolean }) {
  const [p, setP] = useState<Pixel | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [gaveta, setGaveta] = useState(false);
  useEffect(() => { fetchAuthJson<Pixel>(`/api/products/pixel?product_id=${encodeURIComponent(produto)}`).then(setP).catch((e) => setErro(String(e?.message || e))); }, [produto]);
  if (erro) return <p className="text-sm text-[#EA5455]">{erro}</p>;
  if (!p) return <p className="text-sm text-[#676d7d]">Lendo os eventos…</p>;
  const STATUS = {
    ativo: ['text-[#b4b7bd]', 'Ativado — recebendo visitas nas últimas 24 h'],
    parado: ['text-[#FF9F43]', 'Parado — teve eventos na semana, mas nada nas últimas 24 h'],
    sem_dados: ['text-[#EA5455]', 'Sem nenhum evento em 7 dias — o script não está nas páginas?'],
    sem_dominio: ['text-[#FF9F43]', 'Sem domínio cadastrado — não dá pra saber quais visitas são deste produto'],
  }[p.status];
  return (
    <div className="grid gap-4 xl:grid-cols-[1fr_1.3fr]">
      <Painel titulo="Pixels">
        <p className="text-sm text-[#b4b7bd]">Utilize Pixels para aumentar a inteligência das campanhas:</p>
        {/* Caixa no formato da UTMify: Nome em negrito, ID, Tipo, Produto, Status e menu ⋮. */}
        <div className={`${itemLista} flex items-start gap-3`}>
          <div className="flex-1 min-w-0 text-sm text-[#b4b7bd] space-y-0.5">
            <p className="font-semibold text-[#d0d2d6]">TrueTrack Pixel</p>
            <p>ID: {gtm ? `${gtm.gtm} · ${gtm.ga4}` : 'sem script ainda (gere na aba UTMs)'}</p>
            <p>Tipo: Google (GTM + GA4)</p>
            <p>Produto: {rotulo}</p>
            <p className={STATUS[0]}>Status: {STATUS[1]}</p>
          </div>
          <MenuPontos itens={[{ rotulo: 'Ver Dados', onClick: () => setGaveta(true) }, ...(gtm ? [{ rotulo: 'Copiar código', onClick: () => onCopiar(snippetHead(gtm.gtm)) }] : [])]} />
        </div>
        <PixelGoogle produto={produto} rotulo={rotulo} />
        {copiado && <p className="text-[11px] text-[#28C76F]">Código copiado.</p>}
        <p className="text-[11px] text-[#676d7d]">Um pixel só, instalado pelo script da aba <b>UTMs</b>. Ele grava visita, clique no checkout e carimba o link com GCLID; a venda chega pelo webhook da plataforma.</p>
      </Painel>

      {/* Gaveta à direita, como "Editar Pixel" da UTMify — por enquanto só leitura (não há regra configurável). */}
      {gaveta && (
        <>
          <div className="fixed inset-0 bg-black/50 z-40" onClick={() => setGaveta(false)} />
          <aside className="fixed right-0 top-0 h-full w-full max-w-md z-50 bg-[#283046] shadow-2xl flex flex-col">
            <div className="flex items-center px-5 py-4 border-b border-[#3b4253]">
              <h3 className="text-lg font-medium text-[#d0d2d6] flex-1">Dados do Pixel</h3>
              <button onClick={() => setGaveta(false)} aria-label="Fechar" className="text-[#b4b7bd] hover:text-white cursor-pointer"><X className="w-4 h-4" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
              <div className="space-y-1"><p className="text-[13px] font-medium text-[#d0d2d6]">Nome</p><p className={`${inp} w-full`}>TrueTrack Pixel</p></div>
              <div className="space-y-1"><p className="text-[13px] font-medium text-[#d0d2d6]">Tipo de Pixel</p><p className={`${inp} w-full`}>Google (GTM + GA4)</p></div>
              {gtm && (
                <div className="space-y-1">
                  <p className="text-[13px] font-medium text-[#d0d2d6]">Código do Pixel</p>
                  <div className="flex items-center gap-2">
                    <code className={`${inp} flex-1 truncate font-mono text-xs`}>{snippetHead(gtm.gtm).replace(/\s+/g, ' ')}</code>
                    <button onClick={() => onCopiar(snippetHead(gtm.gtm))} aria-label="Copiar código" className="text-[#b4b7bd] hover:text-white cursor-pointer"><Copy className="w-5 h-5" /></button>
                  </div>
                </div>
              )}
              <div className="border-t border-[#3b4253] pt-4 space-y-1">
                <p className="text-lg font-medium text-[#d0d2d6]">Regra de Initiate Checkout</p>
                <p className="text-[#b4b7bd]">Clique no botão de compra: o script carimba o link do checkout com a origem (GCLID/TSID).</p>
              </div>
              <div className="border-t border-[#3b4253] pt-4 space-y-1">
                <p className="text-lg font-medium text-[#d0d2d6]">Regra de Purchase</p>
                <p className="text-[#b4b7bd]">A venda vem do webhook da plataforma de pagamento e vai para o Google Ads por trás (API), numa ação de conversão <b>secundária</b>: o Google registra, mas o lance ainda otimiza pela tag antiga.</p>
                <p className="text-[#b4b7bd]">Quando a nossa entrega igualar a plataforma, clique em <b>Virar</b> em <Link href="/dashboard/conversoes" className="text-[#005AE3] hover:underline">Conversões no Google</Link>.</p>
              </div>
              {p.dominios.length > 0 && (
                <div className="border-t border-[#3b4253] pt-4 space-y-1">
                  <p className="text-lg font-medium text-[#d0d2d6]">Páginas</p>
                  <p className="text-[#b4b7bd]">{p.dominios.join(', ')}</p>
                </div>
              )}
            </div>
          </aside>
        </>
      )}
      <Painel titulo="Eventos dos últimos 7 dias">
        {p.eventos.length === 0 && <p className="text-sm text-[#676d7d]">Nenhum evento.</p>}
        <div className="overflow-x-auto -mx-5">
        <table className="w-full text-sm text-[#b4b7bd]">
          <thead className={theadCls}><tr><th className={`${thUtmify} !px-5 text-left`}>Evento</th><th className={`${thUtmify} !px-5 text-right`}>7 dias</th><th className={`${thUtmify} !px-5 text-right`}>24 h</th><th className={`${thUtmify} !px-5 text-right`}>Último</th></tr></thead>
          <tbody>
            {p.eventos.map((e) => (
              <tr key={e.evento} className="border-t border-[#3b4253]">
                <td className="py-3 px-5 text-[#d0d2d6]">{e.rotulo} <span className="text-[#676d7d] font-mono text-[11px]">{e.evento}</span></td>
                <td className="py-3 px-5 text-right tabular-nums">{e.n7d.toLocaleString('pt-BR')}</td>
                <td className={`py-3 px-5 text-right tabular-nums ${e.n24h ? 'text-[#28C76F]' : 'text-[#676d7d]'}`}>{e.n24h.toLocaleString('pt-BR')}</td>
                <td className="py-3 px-5 text-right whitespace-nowrap text-[#676d7d]">{quando(e.ultimo).replace('último aviso ', '')}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </Painel>
    </div>
  );
}

// "Gerar UTMs orgânicas" no formato da UTMify (lido em 09/11/2026): Link da URL, utm_source obrigatório, demais UTMs,
// "Parâmetros personalizados (xcod, sck...)" recolhido, e "Gerar URL" com a URL pronta ao lado e o botão de copiar.
const ROTULO_UTM: Record<CampoUtm, [string, string]> = {
  utm_source: ['utm_source (Origem)', 'bio'], utm_medium: ['utm_medium (Meio)', 'instagram'], utm_campaign: ['utm_campaign (Campanha)', 'perfil'],
  utm_content: ['utm_content (Conteúdo)', 'link-bio'], utm_term: ['utm_term (Termo)', 'promo'],
};
export function UtmsOrganicas({ dominio, onCopiar }: { dominio: string; onCopiar: (t: string) => void }) {
  const [url, setUrl] = useState(dominio ? `https://${dominio}/` : '');
  const [utms, setUtms] = useState<Partial<Record<CampoUtm, string>>>({});
  const [extras, setExtras] = useState<ParamExtra[]>([{ nome: '', valor: '' }]);
  const [abrirExtras, setAbrirExtras] = useState(false);
  const [gerada, setGerada] = useState('');
  const [aviso, setAviso] = useState<string | null>(null);
  const gerar = () => {
    const u = montarUrlOrganica(url, utms, extras);
    setAviso(u ? null : !url.trim() ? 'Preencha o link da URL.' : 'Preencha o utm_source (Origem).');
    setGerada(u);
  };
  const trocaExtra = (i: number, campo: keyof ParamExtra, v: string) => setExtras(extras.map((e, j) => (j === i ? { ...e, [campo]: v } : e)));
  return (
    <div className="space-y-4">
      <p className="text-sm text-[#b4b7bd]">Configure UTMs para o seu tráfego orgânico:</p>
      <label className="block space-y-1"><span className="text-[13px] text-[#d0d2d6]">Link da URL</span><input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://seusite.com" className={campoUtmify} /></label>
      <div className="grid gap-x-7 gap-y-3 sm:grid-cols-2">
        {CAMPOS_UTM.map((k) => (
          <label key={k} className="block space-y-1">
            <span className="text-[13px] text-[#d0d2d6]">{ROTULO_UTM[k][0]}{k === 'utm_source' && <span className="text-[#EA5455]"> *</span>}</span>
            <input value={utms[k] || ''} onChange={(e) => setUtms({ ...utms, [k]: e.target.value })} placeholder={ROTULO_UTM[k][1]} className={campoUtmify} />
          </label>
        ))}
      </div>
      <button onClick={() => setAbrirExtras(!abrirExtras)} className="flex items-center gap-1.5 text-sm text-[#005AE3] hover:underline cursor-pointer">
        <Settings className="w-4 h-4" /> Parâmetros personalizados (xcod, sck...) <ChevronDown className={`w-4 h-4 transition-transform ${abrirExtras ? 'rotate-180' : ''}`} />
      </button>
      {abrirExtras && (
        <div className="space-y-2">
          {extras.map((e, i) => (
            <div key={i} className="flex items-center gap-3">
              <input value={e.nome} onChange={(ev) => trocaExtra(i, 'nome', ev.target.value)} placeholder="Parâmetro (ex.: xcod)" aria-label="Parâmetro" className={`${campoUtmify} min-w-0`} />
              <input value={e.valor} onChange={(ev) => trocaExtra(i, 'valor', ev.target.value)} placeholder="Valor (ex.: bio)" aria-label="Valor" className={`${campoUtmify} min-w-0`} />
              <button onClick={() => setExtras(extras.filter((_, j) => j !== i))} aria-label="Remover parâmetro" className="shrink-0 p-1.5 rounded border border-[#EA5455] text-[#EA5455] hover:bg-[#EA5455]/10 cursor-pointer"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
          <button onClick={() => setExtras([...extras, { nome: '', valor: '' }])} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-[5px] border border-[#d0d2d6] text-[13px] text-[#d0d2d6] hover:bg-white/5 cursor-pointer"><Plus className="w-3.5 h-3.5" /> Adicionar parâmetro</button>
        </div>
      )}
      <div className="flex items-center gap-3">
        <button onClick={gerar} className={`${btnAzul} shrink-0`}>Gerar URL</button>
        <input readOnly value={gerada} placeholder="A URL gerada aparecerá aqui" aria-label="URL gerada" className={`${campoUtmify} min-w-0`} />
        <button onClick={() => gerada && onCopiar(gerada)} disabled={!gerada} aria-label="Copiar URL gerada" className="shrink-0 text-[#d0d2d6] hover:text-white disabled:opacity-40 cursor-pointer"><Copy className="w-5 h-5" /></button>
      </div>
      {aviso && <p className="text-xs text-[#FF9F43]">{aviso}</p>}
    </div>
  );
}
type Aba = 'anuncios' | 'webhooks' | 'utms' | 'pixel' | 'whatsapp' | 'testes';
const ABAS: { id: Aba; rotulo: string }[] = [
  { id: 'anuncios', rotulo: 'Anúncios' }, { id: 'webhooks', rotulo: 'Webhooks' }, { id: 'utms', rotulo: 'UTMs' },
  { id: 'pixel', rotulo: 'Pixel' }, { id: 'whatsapp', rotulo: 'WhatsApp' }, { id: 'testes', rotulo: 'Testes' },
];
const NOME: Record<string, string> = {
  kirvano: 'Kirvano', kiwify: 'Kiwify', hotmart: 'Hotmart', monetizze: 'Monetizze', braip: 'Braip', eduzz: 'Eduzz', perfectpay: 'PerfectPay',
  centerpag: 'CenterPag', cartpanda: 'CartPanda', ticto: 'Ticto', greenn: 'Greenn', lastlink: 'Lastlink', pepper: 'Pepper', payt: 'Payt',
  appmax: 'Appmax', yampi: 'Yampi', doppus: 'Doppus', mercadopago: 'Mercado Pago', pagseguro: 'PagSeguro', stripe: 'Stripe', whop: 'Whop', pag3b: '3B Pagamentos',
};
export const nome = (p: string) => NOME[p] || p;
/** URL do webhook próprio de um produto: com a chave dele (autentica e identifica o produto); sem chave (antigo), a URL geral. */
export const urlWebhookProduto = (w: WebhookProduto, urlGeral: string) => (w.chave ? `${process.env.NEXT_PUBLIC_TRACKING_WORKER_URL || 'https://track.seudominio.com'}/webhook/${w.plataforma}/${w.chave}` : urlGeral);
const COR: Record<string, string> = { upfiy: 'bg-[#005AE3] !text-white', kirvano: 'bg-emerald-500', kiwify: 'bg-lime-500', hotmart: 'bg-orange-500', perfectpay: 'bg-sky-500', payt: 'bg-violet-500', eduzz: 'bg-amber-500', braip: 'bg-blue-500', monetizze: 'bg-indigo-500', cartpanda: 'bg-rose-500', stripe: 'bg-purple-500', whop: 'bg-fuchsia-500', pag3b: 'bg-teal-600' };
// Ícone oficial de cada plataforma (favicon/apple-touch-icon do site dela, baixado em 09/11/2026) em public/images/plataformas.
// Plataforma sem arquivo (ou imagem que não carrega) volta para as iniciais coloridas.
const ARQ_LOGO: Record<string, string> = {
  appmax: 'png', braip: 'png', cartpanda: 'png', centerpag: 'svg', doppus: 'png', eduzz: 'png', greenn: 'png', hotmart: 'png',
  kirvano: 'png', kiwify: 'svg', lastlink: 'png', mercadopago: 'svg', monetizze: 'svg', pagseguro: 'png', payt: 'png',
  pepper: 'svg', perfectpay: 'png', stripe: 'svg', ticto: 'png', whop: 'png',
};
export function Logo({ p, tam = 'w-8 h-8 text-xs' }: { p: string; tam?: string }) {
  const [falhou, setFalhou] = useState(false);
  const ext = ARQ_LOGO[p];
  if (ext && !falhou) {
    // eslint-disable-next-line @next/next/no-img-element -- ícone pequeno e fixo em /public: next/image não ajuda aqui
    return <img src={`/images/plataformas/${p}.${ext}`} alt={`${nome(p)} Logo`} onError={() => setFalhou(true)} className={`${tam} rounded-[4px] object-contain shrink-0`} />;
  }
  return <span className={`${tam} rounded-lg ${COR[p] || 'bg-zinc-600'} text-white font-bold flex items-center justify-center shrink-0`}>{nome(p).slice(0, 2).toUpperCase()}</span>;
}
/** Cartão de webhook da UTMify (Integrações → Webhooks): borda #6d6b7b, canto 5px, 15.4px × 17.5px; ícone 21px em cima. */
export const cartaoWebhook = 'relative border border-[#6d6b7b] rounded-[5px] px-[17.5px] py-[15.4px]';
export const nomeWebhook = 'text-[14px] leading-[21px] font-semibold text-[#b4b7bd] truncate';
export const statusWebhook = 'mt-[2.8px] text-[14px] leading-[20.3px] text-[#b4b7bd]';
export const tamLogoCartao = 'h-[21px] w-[21px] text-[9px]';
const quando = (iso: string | null) => {
  if (!iso) return 'nenhum aviso ainda';
  const h = (Date.now() - new Date(iso.replace(' ', 'T') + (iso.endsWith('Z') ? '' : 'Z')).getTime()) / 36e5;
  if (h < 1) return 'último aviso há minutos';
  if (h < 48) return `último aviso há ${Math.round(h)} h`;
  return `último aviso há ${Math.round(h / 24)} dias`;
};

// Uma linha por aba dizendo o que aquela parte faz no rastreamento — pedido do dono: "em cada seção, o que é feito".
const EXPLICA: Record<Aba, (r: string) => React.ReactNode> = {
  anuncios: (r) => <>Contas do Google Ads ligadas a <b>{r}</b>. É por elas que o painel lê o gasto das campanhas e devolve cada venda ao Google (conversão offline na ação &quot;TAG TrueTrack - Compra&quot;). Conta sem ligação = gasto fora do CPA deste produto.</>,
  webhooks: (r) => <>A plataforma de pagamento avisa o Worker a cada venda, Pix gerado, recusa e reembolso de <b>{r}</b>. É daqui que vêm faturamento, CPA real e ROAS real — o script da página sozinho não sabe o que virou dinheiro. A URL de webhook do produto já diz de quem é a venda.</>,
  utms: (r) => <>Duas coisas: o <b>script</b> (GTM + GA4 dedicados de {r}) que grava visita, clique no checkout e carimba o link com gclid/tsid; e o <b>modelo de UTM</b> das campanhas, que diz de qual campanha, grupo e anúncio veio cada venda. Sem script não há visita nem gclid; sem UTM a venda entra como &quot;direto&quot;.</>,
  pixel: (r) => <>O que o script de <b>{r}</b> gravou de verdade nos últimos 7 dias, evento por evento. É o termômetro: visita chegando = script instalado; clique no checkout = link carimbado; compra = webhook funcionando.</>,
  whatsapp: () => <>Mensagens de recuperação por WhatsApp (Pix não pago, cartão recusado, abandono) e o aviso de venda no grupo.</>,
  testes: (r) => <>Como conferir o rastreamento de <b>{r}</b> de ponta a ponta antes de subir verba.</>,
};
function Explica({ aba, rotulo }: { aba: Aba; rotulo: string }) {
  return <p className="text-xs text-[#676d7d] leading-relaxed">{EXPLICA[aba](rotulo)}</p>;
}

export function IntegracoesDoProduto({ produto, rotulo }: { produto: string; rotulo: string }) {
  // ?aba= vem dos links do "Fluxo da oferta"; o clique nas abas vale por cima.
  const abaUrl = useSearchParams().get('aba');
  const [aba, setAba] = useState<Aba>((ABAS.some((a) => a.id === abaUrl) ? abaUrl : 'webhooks') as Aba);
  const [mexeu, setMexeu] = useState(0);
  const [d, setD] = useState<Resp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [busca, setBusca] = useState('');
  const [plat, setPlat] = useState<string | null>(null);
  const [nomeWh, setNomeWh] = useState('');
  const [criado, setCriado] = useState<WebhookProduto | null>(null);
  const [copiado, setCopiado] = useState(false);
  // A geração em si (e o progresso ao vivo) mora no modal GerandoScript.
  const [gerando, setGerando] = useState(false);
  const fecharGeracao = async (gerou: boolean) => {
    setGerando(false);
    await carregar(); // mesmo com erro: o script pode ter sido criado antes da conexão cair
    if (gerou) setErro(null);
  };

  const carregar = () => fetchAuthJson<Resp>(`/api/products/config?product_id=${encodeURIComponent(produto)}`).then(setD).catch((e) => setErro(String(e?.message || e)));
  useEffect(() => { carregar(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [produto]);

  const salvarCfg = async (config: ConfigProduto) => {
    const r = await post('/api/products/config', { product: produto, config });
    if (!r.ok) {
      const j = await r.json().catch(() => ({}));
      throw new Error(`Não consegui salvar (${r.status}${j?.error ? `: ${j.error}` : ''}).`);
    }
    await carregar(); setMexeu((v) => v + 1);
  };
  const urlDe = (p: string) => d?.urls.find((u) => u.plataforma === p);
  // URL do webhook DESTE produto: com a chave dele (autentica e identifica o produto). Sem chave (webhook
  // antigo), cai na URL geral da plataforma.
  const urlDoWebhook = (w: WebhookProduto) => urlWebhookProduto(w, urlDe(w.plataforma)?.url || '');
  // Copiar com reserva: navigator.clipboard falha em alguns navegadores/perfis (Multilogin, permissão negada);
  // aí cai no execCommand via textarea escondida. Se nem isso der, a URL fica escrita na tela para selecionar.
  const copiar = async (t: string) => {
    const ok = await copiarTexto(t);
    setCopiado(ok); setTimeout(() => setCopiado(false), 1500);
    if (!ok) setErro('Não consegui copiar automaticamente: selecione a URL escrita abaixo do webhook e copie com Ctrl+C.');
  };

  const abrirDrawer = () => { setDrawer(true); setPlat(null); setBusca(''); setNomeWh(''); setCriado(null); };
  const criar = async () => {
    if (!plat) return;
    if (!d) { setErro('A configuração do dash não carregou: recarregue a página (F5) e tente de novo.'); return; }
    const w: WebhookProduto = { id: `${plat}-${Date.now().toString(36)}`, plataforma: plat, nome: nomeWh.trim() || `${nome(plat)} — ${rotulo}`, criadoEm: new Date().toISOString() };
    // Antes a falha sumia calada (o clique "não ia"): agora o motivo aparece na gaveta.
    setErro(null);
    try {
      await salvarCfg({ ...d.config, webhook: true, webhooks: [...d.config.webhooks, w] });
    } catch (e) {
      setErro(`Não criei o webhook: ${(e as Error).message}`);
      return;
    }
    // A chave é gerada no servidor: relê a config para mostrar a URL certa.
    const atual = await fetchAuthJson<Resp>(`/api/products/config?product_id=${encodeURIComponent(produto)}`).catch(() => null);
    setCriado(atual?.config.webhooks.find((x) => x.id === w.id) || w);
  };
  const remover = async (id: string) => {
    if (!d) return;
    await salvarCfg({ ...d.config, webhooks: d.config.webhooks.filter((w) => w.id !== id) });
  };

  const plataformas = (d?.urls || []).map((u) => u.plataforma).filter((p) => nome(p).toLowerCase().includes(busca.toLowerCase()));

  return (
    <div className="space-y-4">
      <AbasIntegracoes abas={ABAS} ativa={aba} onTrocar={setAba} />

      {erro && <p className="text-sm text-red-400">{erro}</p>}

      <Explica aba={aba} rotulo={rotulo} />
      {aba === 'anuncios' && <PlataformasDeAnuncio produto={produto} rotulo={rotulo} plataformaInicial="google" />}

      {aba === 'webhooks' && d?.tokenPendente && (
        <div className="text-[13px] text-[#FF9F43] bg-[#FF9F43]/10 border border-[#FF9F43]/20 rounded-[5px] px-4 py-2.5">
          <b>Segurança dos webhooks.</b> Cada webhook criado aqui tem URL com chave própria — cole essa URL na plataforma. Webhook antigo (sem chave) usa a URL geral com <code>?wtoken=</code>; quando todas as plataformas estiverem na URL nova, o token global é ativado e a URL antiga sem chave para de valer.
        </div>
      )}
      {aba === 'webhooks' && d && (
        <div className="grid gap-4 xl:grid-cols-2 items-start">
          <Painel titulo="Webhooks" icone={<Webhook className="w-4 h-4" />}>
            <p className="text-sm text-[#b4b7bd]">Adicione webhooks para se conectar com as plataformas de venda:</p>
            {d.config.webhooks.length === 0 && (
              <p className="text-sm text-[#676d7d] py-6 text-center">Nenhum webhook criado neste dashboard. Clique em <b>Adicionar Webhook</b>, escolha a plataforma e cole a URL lá.</p>
            )}
            <div className="space-y-[17.5px]">
              {d.config.webhooks.map((w) => {
                const u = urlDe(w.plataforma);
                return (
                  <div key={w.id} className={cartaoWebhook}>
                    <div className="mb-[5.6px]"><Logo p={w.plataforma} tam={tamLogoCartao} /></div>
                    <p className={`${nomeWebhook} pr-16`}>{w.nome}</p>
                    <p className={statusWebhook}>Status: {u?.avisos30d ? 'Ativado' : 'aguardando o primeiro aviso'} <span className="text-[#676d7d]">· {quando(u?.ultimo ?? null)}</span></p>
                    <code className="block text-[11px] text-[#676d7d] break-all select-all mt-0.5" title="Selecione e copie (Ctrl+C)">{urlDoWebhook(w)}</code>
                    <div className="absolute right-3 top-3 flex items-center gap-1">
                      <button onClick={() => copiar(urlDoWebhook(w))} title="Copiar URL" aria-label="Copiar URL" className="text-[#b4b7bd] hover:text-white cursor-pointer p-1"><Copy className="w-4 h-4" /></button>
                      <MenuPontos itens={[{ rotulo: 'Copiar URL', onClick: () => copiar(urlDoWebhook(w)) }, { rotulo: 'Deletar', onClick: () => remover(w.id), perigo: true }]} />
                    </div>
                  </div>
                );
              })}
            </div>
            {copiado && <p className="text-[11px] text-[#28C76F]">URL copiada.</p>}
            <button onClick={abrirDrawer} className={btnAzul}><Plus className="w-4 h-4" /> Adicionar Webhook</button>
            <p className="text-[11px] text-[#676d7d]">Deletar aqui só tira da lista — a plataforma continua mandando até você apagar o webhook lá.</p>
          </Painel>

          <div className="space-y-4">
            <Painel titulo={`Identificadores (${d.identificadores.length})`}>
              <p className="text-sm text-[#b4b7bd]">Reserva: quando a venda chega pela URL com chave, o produto já é {rotulo}; os identificadores separam bump/upsell e cobrem a URL antiga.</p>
              <div className="flex flex-wrap gap-1.5">
                {d.identificadores.length === 0 && <span className="text-[13px] text-[#676d7d]">Nenhum (não precisa se você usa a URL de webhook do produto).</span>}
                {d.identificadores.map((t) => <code key={t.id} className="text-[11px] px-2 py-0.5 rounded-[4px] bg-[#161d31] border border-[#404656] text-[#b4b7bd] max-w-[240px] truncate">{t.token}</code>)}
              </div>
            </Painel>
          </div>
        </div>
      )}

      {aba === 'utms' && d && (
        <AbaUtms utmGoogle={d.utmGoogle} onCopiar={copiar}
          organicas={<UtmsOrganicas dominio={d.dominios[0] || ''} onCopiar={copiar} />}
          scripts={<div className="space-y-3">
            <ScriptTrueTrack produto={produto} temGtm={!!d.gtm} onGerarGtm={() => setGerando(true)} onCopiar={copiar} />
            {gerando && <GerandoScript produto={produto} onFechar={fecharGeracao} />}
            {d.gtm && (
              <details className="space-y-3 border-t border-[#3b4253] pt-3">
                <summary className="text-[13px] text-[#b4b7bd] hover:text-[#005AE3] cursor-pointer select-none">Instalação antiga: colar o GTM direto (quem já tem continua funcionando)</summary>
                <p className="text-[13px] text-[#b4b7bd]">Container <b className="text-[#d0d2d6]">{d.gtm.gtm}</b> · GA4 <b className="text-[#d0d2d6]">{d.gtm.ga4}</b>. É este script que grava visita, clique no checkout e carimba o link com a origem. Cole em <b>todas</b> as páginas do produto{d.dominios.length ? ` (${d.dominios.join(', ')})` : ''}.</p>
                <div className={`${itemLista} flex flex-wrap items-center gap-3`}>
                  <div className="flex-1 min-w-[220px]">
                    <p className="text-sm font-semibold text-[#d0d2d6]">Prompt pronto (Lovable / dev)</p>
                    <p className="text-[13px] text-[#b4b7bd]">Um bloco só: os 2 trechos, onde colocar, o que remover da página e publicar. Cole no chat do Lovable.</p>
                  </div>
                  <button onClick={() => copiar(promptInstalacao(d.gtm!.gtm, d.gtm!.ga4, rotulo))} className={btnAzul}><Copy className="w-4 h-4" /> {copiado ? 'Copiado' : 'Copiar prompt completo'}</button>
                </div>
                <details className="space-y-3">
                  <summary className="text-[13px] text-[#b4b7bd] hover:text-[#005AE3] cursor-pointer select-none">ver os trechos separados</summary>
                  <div className="space-y-3 mt-2">
                    <Codigo titulo="1 — no <head>, o mais alto possível (este basta)" codigo={snippetHead(d.gtm.gtm)} onCopiar={copiar} copiado={copiado} />
                    <Codigo titulo="2 — logo depois de abrir o <body> (reserva, sem JavaScript)" codigo={snippetBody(d.gtm.gtm)} onCopiar={copiar} copiado={copiado} />
                  </div>
                </details>
              </details>
            )}
          </div>} />
      )}
      {aba === 'pixel' && <PixelDoProduto produto={produto} rotulo={rotulo} gtm={d?.gtm ?? null} onCopiar={copiar} copiado={copiado} />}
      {aba === 'whatsapp' && <Painel titulo="WhatsApp"><p className="text-sm text-[#b4b7bd]">Ainda não é por produto: o número do WhatsApp e as sequências ficam em <a href="/dashboard/recuperacao" className="text-[#005AE3] hover:underline">Recuperação WhatsApp</a> e no Funil de WhatsApp deste dash.</p></Painel>}
      {aba === 'testes' && <Painel titulo="Teste a integração"><p className="text-sm text-[#b4b7bd] leading-relaxed">Teste manual, sem compra real: abra a página do produto com <code>?utm_source=teste</code>, clique no botão de compra e confira na aba <b>Pixel</b> se apareceram a visita e o clique no checkout. Pra testar a venda, use o evento de teste da plataforma de pagamento e veja em <b>Eventos</b>.</p></Painel>}

      {/* Gaveta: Adicionar Webhook (offcanvas da UTMify) */}
      {drawer && (
        <Gaveta titulo={criado ? 'Webhook criado' : plat ? `Adicionar Webhook — ${nome(plat)}` : 'Adicionar Webhook'} onFechar={() => setDrawer(false)}>
          {!plat && (
            <>
              <label className="flex items-center gap-2 h-[38px] px-3 rounded-[5px] bg-[#283046] border border-[#404656] focus-within:border-[#005AE3]">
                <Search className="w-4 h-4 text-[#676d7d]" />
                <input autoFocus value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar plataforma" className="flex-1 bg-transparent text-sm text-[#d0d2d6] placeholder:text-[#676d7d] outline-none" />
              </label>
              <div className="grid grid-cols-3 gap-3">
                {plataformas.map((p) => (
                  <button key={p} onClick={() => { setPlat(p); setNomeWh(`${nome(p)} — ${rotulo}`); }} className="flex flex-col items-center gap-2 p-3 rounded-[5px] border border-[#404656] hover:border-[#005AE3] cursor-pointer">
                    <Logo p={p} tam="w-10 h-10 text-sm" />
                    <span className="text-[13px] text-[#d0d2d6]">{nome(p)}</span>
                  </button>
                ))}
                {plataformas.length === 0 && <p className="col-span-3 text-[13px] text-[#676d7d]">Nenhuma plataforma com esse nome. A lista é a que o Worker reconhece.</p>}
              </div>
            </>
          )}
          {plat && !criado && (
            <>
              <div className="flex items-center gap-3"><Logo p={plat} tam="w-10 h-10 text-sm" /><div><p className="text-sm font-medium text-[#d0d2d6]">{nome(plat)}</p><button onClick={() => setPlat(null)} className="text-[13px] text-[#005AE3] hover:underline cursor-pointer">trocar plataforma</button></div></div>
              <label className="block space-y-1">
                <span className="text-[13px] text-[#d0d2d6]">Nome</span>
                <input value={nomeWh} onChange={(e) => setNomeWh(e.target.value)} className={campoUtmify} />
              </label>
              <p className="text-[13px]">A URL vem com uma chave só deste webhook: ela autentica e já diz que a venda é de {rotulo}. Depois de criar, cole a URL na {nome(plat)}, marque este produto e <b>todos os eventos</b>.</p>
              {erro && <p className="text-sm text-red-400">{erro}</p>}
              <button onClick={criar} className={`${btnAzul} w-full`}>Criar Webhook</button>
            </>
          )}
          {criado && (
            <>
              <div className="flex items-center gap-3"><Logo p={criado.plataforma} tam="w-10 h-10 text-sm" /><p className="text-sm font-medium text-[#d0d2d6]">{criado.nome}</p></div>
              <label className="block space-y-1">
                <span className="text-[13px] text-[#d0d2d6]">URL do webhook — cole na {nome(criado.plataforma)}</span>
                <div className="flex items-center gap-2">
                  <code className="flex-1 text-[12px] text-[#d0d2d6] bg-[#161d31] border border-[#404656] rounded-[5px] px-3 py-2 break-all">{urlDoWebhook(criado)}</code>
                  <button onClick={() => copiar(urlDoWebhook(criado))} className={`${btnAzul} shrink-0`}>{copiado ? 'Copiado' : 'Copiar'}</button>
                </div>
              </label>
              <ol className="text-[13px] list-decimal pl-4 space-y-1">
                <li>Na {nome(criado.plataforma)}: Integrações → Webhooks → adicionar.</li>
                <li>Escolha o produto <b>{rotulo}</b> e marque <b>todos os eventos</b>.</li>
                <li>Volte aqui: o status vira <b>Ativado</b> no primeiro aviso.</li>
              </ol>
              <button onClick={() => setDrawer(false)} className="w-full h-[38px] rounded-[5px] border border-[#d0d2d6]/70 text-sm font-medium text-[#d0d2d6] hover:bg-white/5 cursor-pointer">Fechar</button>
            </>
          )}
        </Gaveta>
      )}
    </div>
  );
}
