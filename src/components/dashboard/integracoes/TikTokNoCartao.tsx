'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchAuth, fetchAuthJson } from '@/lib/auth';
import { post } from '@/lib/ui';
import { pedirLinkTikTok } from '@/components/dashboard/ContasTikTokDoProduto';
import { Modal } from '@/components/ui/Modal';
import { BotoesPerfil, LinhaPerfil, ListaPerfis, ModalLink, Secao } from './CartaoPlataforma';
import { SecaoContas, type ContaItem, type GrupoContas } from './SecaoContas';

// TikTok no cartão de plataforma. O TikTok não guarda "perfil" (login) por conta: cada conta conectada
// é uma linha de perfil. No geral o interruptor liga/desliga a conta; no produto, liga a conta a ele
// (etiqueta em upfiy_tiktok_accounts.products) e a conta conectada por aqui já nasce ligada.

type ContaTikTok = { id: string; account_name: string; currency: string | null; enabled: boolean; last_error: string | null };
type ContaDoProduto = { id: string; nome: string; moeda: string | null; erro: string | null; outrasEtiquetas: string[] };
type DoProduto = { ligadas: ContaDoProduto[]; outras: ContaDoProduto[] };

export function TikTokNoCartao({ produto }: { produto?: string }) {
  const [contas, setContas] = useState<ContaTikTok[] | null>(null);
  const [configurado, setConfigurado] = useState(true);
  const [doProduto, setDoProduto] = useState<DoProduto | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [escolher, setEscolher] = useState(false);

  const carregar = useCallback(() => {
    fetchAuth('/api/tiktok-ads/accounts').then((r) => r.json())
      .then((d) => { setContas(d.accounts ?? []); setConfigurado(d.configured !== false); })
      .catch(() => setContas([]));
    if (produto) {
      fetchAuthJson<{ tiktok?: DoProduto }>(`/api/products/contas?product_id=${encodeURIComponent(produto)}`)
        .then((d) => setDoProduto(d.tiktok ?? { ligadas: [], outras: [] }))
        .catch((e) => setMsg(String(e?.message || e)));
    }
  }, [produto]);
  useEffect(() => { carregar(); }, [carregar]);

  const conectar = async () => {
    const d = await pedirLinkTikTok(produto);
    if (d.url) window.location.href = d.url; else setMsg(d.error!);
  };
  const desconectar = async (c: ContaTikTok) => {
    if (!window.confirm(`Desconectar a conta "${c.account_name}" do TikTok? O token dela será apagado.`)) return;
    await fetchAuth('/api/tiktok-ads/accounts', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: c.id }) });
    carregar();
  };

  // Geral: liga/desliga a conta. Produto: liga/desliga a conta deste produto.
  const alternarVarias = async (ids: string[], ligar: boolean) => {
    if (!ids.length) return;
    setOcupado(ids.length === 1 ? ids[0] : 'varias'); setMsg(null);
    if (!produto) setContas((cs) => cs && cs.map((c) => (ids.includes(c.id) ? { ...c, enabled: ligar } : c)));
    const oks = await Promise.all(ids.map((id) => (produto
      ? post('/api/products/contas', { product: produto, plataforma: 'tiktok', advertiser_id: id, ligar })
      : fetchAuth('/api/tiktok-ads/accounts', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: id, enabled: ligar }) })
    ).then((r) => r.ok).catch(() => false)));
    setOcupado(null);
    if (oks.some((ok) => !ok)) setMsg('Não consegui salvar todas as contas.');
    if (produto || oks.some((ok) => !ok)) carregar();
  };

  const linhaGeral = (c: ContaTikTok): ContaItem => ({
    id: c.id, nome: c.account_name, busca: `${c.account_name} · ${c.id}`, ligada: c.enabled,
    status: c.last_error || `ID ${c.id}${c.currency ? ` · ${c.currency}` : ''} · ${c.enabled ? 'Ativa' : 'Desativada'}`, ruim: !!c.last_error,
  });
  const linhaProduto = (c: ContaDoProduto, ligada: boolean): ContaItem => ({
    id: c.id, nome: c.nome, busca: `${c.nome} · ${c.id}`, ligada, ruim: !!c.erro,
    status: c.erro || [`ID ${c.id}`, c.moeda || '', c.outrasEtiquetas.length ? `também em ${c.outrasEtiquetas.join(', ')}` : ''].filter(Boolean).join(' · '),
  });
  // Produto (padrão UTMify, 11/11): a lista mostra só as contas ligadas; as outras ficam na janela "Ligar conta".
  const itens = produto
    ? doProduto ? doProduto.ligadas.map((c) => linhaProduto(c, true)) : []
    : (contas || []).map(linhaGeral);
  const livres = produto && doProduto ? doProduto.outras.map((c) => linhaProduto(c, false)) : [];
  const grupos: GrupoContas[] = itens.length ? [{ chave: 'tiktok', titulo: produto ? 'Contas ligadas' : 'Contas conectadas', contas: itens }] : [];
  const gruposLivres: GrupoContas[] = livres.length ? [{ chave: 'tiktok-livres', titulo: 'Contas disponíveis', contas: livres }] : [];
  const carregando = produto ? !doProduto : !contas;

  return (
    <>
      {!configurado && (
        <p className="text-xs text-amber-300 bg-amber-500/8 border border-amber-500/20 rounded-lg px-3 py-2">
          Faltam as chaves do app TikTok no ambiente (TIKTOK_APP_ID, TIKTOK_APP_SECRET e TIKTOK_REDIRECT_URI).
        </p>
      )}
      <Secao titulo="Conecte seus perfis por aqui">
        {!contas ? <p className="text-xs text-zinc-500">Lendo as contas…</p> : (
          <ListaPerfis vazio="Nenhuma conta do TikTok conectada ainda.">
            {contas.filter((c) => !produto || doProduto?.ligadas.some((l) => l.id === c.id)).map((c) => (
              <LinhaPerfil key={c.id} titulo={c.account_name} detalhe={`ID ${c.id}${c.currency ? ` · ${c.currency}` : ''}`} quebrado={!!c.last_error} motivo={c.last_error || ''}
                acoes={[{ rotulo: 'Reconectar', onClick: () => void conectar() }, { rotulo: 'Desconectar', onClick: () => void desconectar(c), perigo: true }]} />
            ))}
          </ListaPerfis>
        )}
        <BotoesPerfil onAdicionar={() => void conectar()} plataforma="TikTok Ads" gerarLink={async () => (await pedirLinkTikTok(produto)).url || null} validade="30 minutos" />
        {msg && <p className="text-[11px] text-red-300 break-all">{msg}</p>}
        {link && <ModalLink titulo="Link de conexão — TikTok Ads" url={link} onFechar={() => { setLink(null); carregar(); }} aviso={`O link vale 30 minutos.${produto ? ' A conta conectada por ele já entra ligada a este produto.' : ''}`} />}
      </Secao>
      {produto && (
        <Modal open={escolher} onClose={() => setEscolher(false)} title="Ligar conta do TikTok" description="Contas do TikTok conectadas que ainda não estão neste produto." size="xl">
          <SecaoContas grupos={gruposLivres} verbo={{ ligar: 'Ligar', desligar: 'Desligar' }} ocupado={ocupado}
            onAlternar={(c, v) => void alternarVarias([c.id], v)}
            onAlternarGrupo={(g, v) => void alternarVarias(g.contas.filter((c) => c.ligada !== v).map((c) => c.id), v)}
            onAtualizarTudo={carregar}
            vazio={carregando ? 'Lendo as contas…' : 'Nenhuma conta livre. Conecte um perfil novo acima.'} />
        </Modal>
      )}
      <SecaoContas titulo="Contas de Anúncio (TikTok)" grupos={grupos} verbo={produto ? { ligar: 'Ligar', desligar: 'Desligar' } : undefined} ocupado={ocupado}
        onAlternar={(c, v) => void alternarVarias([c.id], v)}
        onAlternarGrupo={(g, v) => void alternarVarias(g.contas.filter((c) => c.ligada !== v).map((c) => c.id), v)}
        onAtualizarTudo={carregar}
        acoesTopo={produto ? <button type="button" onClick={() => setEscolher(true)} className="h-[34px] px-4 rounded-[5px] bg-[#005AE3] text-white text-[13px] font-semibold cursor-pointer">+ Ligar conta{livres.length ? ` (${livres.length} livres)` : ''}</button> : undefined}
        vazio={carregando ? 'Lendo as contas…' : produto ? 'Nenhuma conta TikTok ligada a este produto. Clique em "Ligar conta" ou conecte um perfil novo (já entra ligado).' : 'Nenhuma conta TikTok conectada ainda.'}
        rodape={<p className="text-[11px] text-zinc-500">{produto ? 'Ligada = o painel do produto soma o gasto dela e mostra as campanhas no filtro TikTok Ads.' : 'Campanhas, gasto, pausar e orçamento ficam no painel do produto (filtro TikTok Ads).'}</p>} />
    </>
  );
}
