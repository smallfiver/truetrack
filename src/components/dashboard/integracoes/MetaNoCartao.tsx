'use client';

import { Zap } from 'lucide-react';
import { fetchAuth } from '@/lib/auth';
import { BotoesPerfil, LinhaPerfil, linkOAuth, ListaPerfis, ModalLink, Secao } from './CartaoPlataforma';
import { SecaoContas, type GrupoContas } from './SecaoContas';
import { ModalTokenMeta } from './ModalTokenMeta';
import type { Integracoes } from './GoogleNoCartao';

// Meta Ads no cartão de plataforma (só no geral: o Meta ainda não tem ligação conta → produto).
// O Meta não guarda o login de cada conta: cada conta conectada é uma linha de perfil.
export function MetaNoCartao({ ig }: { ig: Integracoes }) {
  const remover = async (id: string, nome: string) => {
    if (!window.confirm(`Desconectar a conta "${nome}" do Meta? O token dela será apagado.`)) return;
    const r = await fetchAuth('/api/meta-ads/accounts', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId: id }) }).catch(() => null);
    if (r?.ok) ig.setMetaAccounts((cs) => cs.filter((c) => c.id !== id));
  };
  const viaToken = () => { ig.setTokenError(null); ig.setTokenInput(''); ig.setShowTokenModal(true); };
  const alternarVarias = async (ids: string[], ligar: boolean) => {
    for (const id of ids) {
      const c = ig.metaAccounts.find((x) => x.id === id);
      if (c && c.enabled !== ligar) await ig.toggleMetaAccount(id);
    }
  };

  const grupos: GrupoContas[] = ig.metaAccounts.length ? [{
    chave: 'meta', titulo: 'Contas conectadas',
    contas: ig.metaAccounts.map((c) => ({
      id: c.id, nome: c.name, busca: `${c.name} · ${c.id}`, ligada: c.enabled,
      status: c.erro || `ID ${c.id} · ${c.status}`, ruim: !!c.erro || c.status === 'Suspensa',
    })),
  }] : [];

  return (
    <>
      <Secao titulo="Conecte seus perfis por aqui">
        <ListaPerfis vazio="Nenhuma conta do Meta Ads conectada ainda.">
          {ig.metaAccounts.map((c) => (
            <LinhaPerfil key={c.id} titulo={c.name} detalhe={`ID ${c.id}`} quebrado={!!c.erro} motivo={c.erro || ''}
              acoes={[{ rotulo: 'Reconectar', onClick: () => void ig.handleConnectMeta() }, { rotulo: 'Reconectar via token', onClick: viaToken }, { rotulo: 'Desconectar', onClick: () => void remover(c.id, c.name), perigo: true }]} />
          ))}
        </ListaPerfis>
        <BotoesPerfil onAdicionar={() => void ig.handleConnectMeta()} plataforma="Meta Ads" gerarLink={() => linkOAuth('meta')}
          extra={<button type="button" onClick={viaToken} className="inline-flex items-center gap-1.5 text-xs px-3 py-2 rounded-lg border border-white/15 text-zinc-200 hover:text-white hover:border-white/30 cursor-pointer"><Zap className="w-3.5 h-3.5" /> Via token</button>} />
      </Secao>
      {ig.metaOauthLink && <ModalLink titulo="Link de conexão — Meta Ads" url={ig.metaOauthLink} onFechar={() => ig.setMetaOauthLink(null)} aviso="Faça login com a conta do Meta e autorize: você volta para o painel." />}
      <ModalTokenMeta aberto={ig.showTokenModal} onFechar={() => ig.setShowTokenModal(false)} token={ig.tokenInput} setToken={ig.setTokenInput} carregando={ig.tokenLoading} erro={ig.tokenError} onConectar={ig.handleConnectToken} />
      <SecaoContas grupos={grupos}
        onAlternar={(c, v) => void alternarVarias([c.id], v)}
        onAlternarGrupo={(g, v) => void alternarVarias(g.contas.map((c) => c.id), v)}
        onAtualizarTudo={() => void ig.handleSyncMeta()} atualizandoTudo={ig.syncingMeta}
        vazio="Nenhuma conta do Meta Ads conectada ainda." />
    </>
  );
}
