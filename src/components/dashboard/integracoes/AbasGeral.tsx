'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Copy, ExternalLink } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { montarLinkDeTeste } from '@/lib/utm-organica';
import { Painel, itemLista, btnAzul, copiarTexto, MenuPontos, campoUtmify } from './Abas';
import { AbaUtms } from './AbaUtms';
import { ScriptTrueTrack } from './ScriptTrueTrack';
import { GerandoScript } from '../GerandoScript';
import { UtmsOrganicas, snippetHead } from '../IntegracoesDoProduto';
import { useConfigsGeral } from './useConfigsGeral';

// Abas UTMs, Pixel, WhatsApp e Testes do DASH GERAL no desenho da UTMify (raio-X REA 09/11/2026).
// No TrueTrack script e pixel são por produto: onde a UTMify tem um item da conta, aqui ele vale para o produto escolhido.

/** UTMs: Códigos (o do Google é o padrão da empresa, UTM_PADRAO) · Scripts (Script TrueTrack do produto escolhido) · Gerar UTMs orgânicas. */
export function UtmsGeral() {
  const { linhas, recarregar } = useConfigsGeral();
  const comCfg = linhas.filter((l) => l.cfg);
  const [prod, setProd] = useState('');
  const [gerando, setGerando] = useState(false);
  const sel = comCfg.find((l) => l.id === prod) ?? comCfg[0];
  const copiar = (t: string) => { void copiarTexto(t); };
  if (!sel?.cfg) return <p className="text-xs text-[#676d7d]">{linhas.length && linhas.every((l) => l.erro) ? 'Não consegui ler os produtos.' : 'Carregando…'}</p>;
  return (
    <AbaUtms utmGoogle={sel.cfg.utmGoogle} onCopiar={copiar}
      organicas={<UtmsOrganicas dominio="" onCopiar={copiar} />}
      scripts={
        <div className="space-y-3">
          <label className="block space-y-1">
            <span className="text-[13px] text-[#d0d2d6]">Produto</span>
            <select value={sel.id} onChange={(e) => setProd(e.target.value)} className={campoUtmify}>
              {comCfg.map((l) => <option key={l.id} value={l.id}>{l.nome}</option>)}
            </select>
          </label>
          <ScriptTrueTrack key={sel.id} produto={sel.id} temGtm={!!sel.cfg.gtm} onGerarGtm={() => setGerando(true)} onCopiar={copiar} />
          {gerando && <GerandoScript produto={sel.id} onFechar={() => { setGerando(false); recarregar(); }} />}
        </div>
      } />
  );
}

type StatusPixel = 'ativo' | 'parado' | 'sem_dados' | 'sem_dominio';
const STATUS_PIXEL: Record<StatusPixel, [string, string]> = {
  ativo: ['Ativado', 'text-[#b4b7bd]'], parado: ['Parado (nada nas últimas 24 h)', 'text-[#FF9F43]'],
  sem_dados: ['Sem eventos em 7 dias', 'text-[#EA5455]'], sem_dominio: ['Sem domínio cadastrado', 'text-[#FF9F43]'],
};

/** Pixel: um cartão por produto com TAG TrueTrack (GTM + GA4). "Adicionar Pixel" = Criar TAG TrueTrack. */
export function PixelGeral({ onAdicionar }: { onAdicionar: () => void }) {
  const router = useRouter();
  const { linhas, carregando } = useConfigsGeral();
  const comPixel = useMemo(() => linhas.filter((l) => l.cfg?.gtm), [linhas]);
  const sem = linhas.filter((l) => l.cfg && !l.cfg.gtm);
  const [status, setStatus] = useState<Record<string, StatusPixel | 'erro'>>({});
  const ids = comPixel.map((l) => l.id).join('|');
  useEffect(() => {
    let vivo = true;
    for (const id of ids ? ids.split('|') : []) {
      fetchAuthJson<{ status: StatusPixel }>(`/api/products/pixel?product_id=${encodeURIComponent(id)}`)
        .then((p) => vivo && setStatus((s) => ({ ...s, [id]: p.status })))
        .catch(() => vivo && setStatus((s) => ({ ...s, [id]: 'erro' })));
    }
    return () => { vivo = false; };
  }, [ids]);
  const [copiado, setCopiado] = useState(false);
  const copiar = async (t: string) => { setCopiado(await copiarTexto(t)); setTimeout(() => setCopiado(false), 1500); };

  return (
    <div className="xl:w-1/2">
      <Painel titulo="Pixels">
        <p className="text-sm text-[#b4b7bd]">Utilize Pixels para aumentar a inteligência das campanhas:</p>
        {carregando && comPixel.length === 0 && <p className="text-xs text-[#676d7d]">Carregando…</p>}
        <div className="space-y-5">
          {comPixel.map((l) => {
            const st = status[l.id];
            const [rot, cor] = st && st !== 'erro' ? STATUS_PIXEL[st] : [st === 'erro' ? 'não consegui ler' : 'lendo…', 'text-[#676d7d]'];
            return (
              <div key={l.id} className={`${itemLista} relative !px-5 !py-4 text-sm text-[#b4b7bd] space-y-0.5`}>
                <p className="font-semibold text-[#d0d2d6] pr-8">TrueTrack Pixel</p>
                <p>ID: {l.cfg!.gtm!.gtm} · {l.cfg!.gtm!.ga4}</p>
                <p>Tipo: Google (GTM + GA4)</p>
                <p>Produto: {l.nome}</p>
                <p>Status: <span className={cor}>{rot}</span></p>
                <div className="absolute right-3 top-3">
                  <MenuPontos itens={[
                    { rotulo: 'Ver passo a passo', onClick: () => router.push(`/dashboard/geral/integracoes?aba=pixel&produto=${encodeURIComponent(l.id)}`) },
                    { rotulo: 'Ver eventos', onClick: () => router.push(`/dashboard/products/${encodeURIComponent(l.id)}/integracoes?aba=pixel`) },
                    { rotulo: 'Copiar código', onClick: () => void copiar(snippetHead(l.cfg!.gtm!.gtm)) },
                  ]} />
                </div>
              </div>
            );
          })}
        </div>
        {copiado && <p className="text-[11px] text-[#28C76F]">Código copiado.</p>}
        {sem.length > 0 && <p className="text-xs text-[#676d7d]">Sem pixel ainda: {sem.map((l) => l.nome).join(', ')}.</p>}
        <button onClick={onAdicionar} className={btnAzul}>Adicionar Pixel</button>
      </Painel>
    </div>
  );
}

/** WhatsApp: no TrueTrack o número e as mensagens ficam em Configurações (não há cadastro por aqui). */
export function WhatsAppGeral() {
  return (
    <div className="xl:w-1/2">
      <Painel titulo="Números de WhatsApp">
        <p className="text-sm text-[#b4b7bd]">O número do WhatsApp e as mensagens de recuperação (Pix não pago, cartão recusado, aviso de venda) ficam em Configurações.</p>
        <Link href="/dashboard/settings" className={btnAzul}>Abrir Configurações <ExternalLink className="w-4 h-4" /></Link>
      </Painel>
    </div>
  );
}

const FONTES = [['google', 'Google'], ['tiktok', 'TikTok'], ['FB', 'Meta']] as const;

/** Testes: monta o link com UTMs de teste (Copiar / Testar abre a página). À direita, a verificação de cada produto. */
export function TestesGeral({ direita }: { direita: ReactNode }) {
  const [fonte, setFonte] = useState('');
  const [link, setLink] = useState('');
  const [copiado, setCopiado] = useState(false);
  const pronto = montarLinkDeTeste(link, fonte);
  return (
    <div className="grid gap-5 xl:grid-cols-2 items-start">
      <Painel titulo="Teste a integração">
        <p className="text-sm text-[#b4b7bd]">Use o mesmo link que vai na campanha (se tiver cloaker, o link do cloaker): assim o teste mostra o caminho real.</p>
        <p className="text-sm text-[#b4b7bd]"><b className="text-[#d0d2d6]">Como testar:</b> abra o link, siga do início do funil até o checkout e gere um pagamento. A visita e o clique aparecem no Pixel do produto; a venda, em Eventos.</p>
        <label className="block space-y-1">
          <span className="text-[13px] text-[#d0d2d6]">Fonte de Tráfego</span>
          <select value={fonte} onChange={(e) => setFonte(e.target.value)} className={campoUtmify}>
            <option value="">Selecione uma opção</option>
            {FONTES.map(([v, r]) => <option key={v} value={v}>{r}</option>)}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="text-[13px] text-[#d0d2d6]">Link</span>
          <input type="url" value={link} onChange={(e) => setLink(e.target.value)} placeholder="Cole o link aqui..." className={campoUtmify} />
        </label>
        {link && !pronto && <p className="text-xs text-[#FF9F43]">O link precisa começar com http:// ou https://.</p>}
        <div className="flex gap-3">
          <button disabled={!pronto} onClick={async () => { setCopiado(await copiarTexto(pronto)); setTimeout(() => setCopiado(false), 1500); }}
            className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-[5px] border border-[#005AE3] text-[#005AE3] text-sm font-semibold hover:bg-[#005AE3]/10 cursor-pointer disabled:opacity-50"><Copy className="w-4 h-4" /> {copiado ? 'Copiado' : 'Copiar'}</button>
          <button disabled={!pronto} onClick={() => window.open(pronto, '_blank', 'noopener,noreferrer')} className={btnAzul}><ExternalLink className="w-4 h-4" /> Testar</button>
        </div>
      </Painel>
      <div>{direita}</div>
    </div>
  );
}
