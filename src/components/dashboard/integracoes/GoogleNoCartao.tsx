'use client';

import { useState } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { post, brl0 as brl } from '@/lib/ui';
import { erroDeLogin, numeroDaConta } from '@/lib/contas-controle';
import { NomeDaConta } from '@/components/dashboard/NomeDaConta';
import { atualizarContasGoogle } from '@/components/dashboard/GoogleAdsSync';
import { GradeProdutoConta } from '@/components/dashboard/GradeProdutoConta';
import { ContasRecentesGoogle } from '@/components/dashboard/ContasGoogleDoProduto';
import { disponivel, useContasGoogleDoProduto, type ContaGoogleProduto } from '@/components/dashboard/useContasGoogleDoProduto';
import type { useIntegrations } from '@/app/dashboard/integrations/_hooks/useIntegrations';
import { Modal } from '@/components/ui/Modal';
import { ModalLink, Recolhivel } from './CartaoPlataforma';
import { SecaoContas, type GrupoContas } from './SecaoContas';
import { AcoesDeConversao, ID_LIGAR_A_PRODUTOS } from './AcoesDeConversao';
import { PerfisGoogle, SEM_EMAIL, loginDe, useContasPermissao, type ContaPermissao } from './GooglePerfis';

export type Integracoes = ReturnType<typeof useIntegrations>;
const MORTA = ['SUSPENDED', 'CANCELED', 'CLOSED'];

/** Agrupa por login (google_email) mantendo a principal primeiro e a de maior gasto em seguida. */
function porLogin<T extends { email: string | null; gasto30d: number; papel?: { principal: boolean; grupoNome: string | null } }>(lista: T[]) {
  const m = new Map<string, T[]>();
  for (const c of lista) m.set(loginDe(c.email), [...(m.get(loginDe(c.email)) || []), c]);
  return [...m.entries()]
    .map(([email, contas]) => ({ email, contas: contas.sort((a, b) => Number(!!b.papel?.principal) - Number(!!a.papel?.principal) || b.gasto30d - a.gasto30d) }))
    .sort((a, b) => Number(a.email === SEM_EMAIL) - Number(b.email === SEM_EMAIL) || a.email.localeCompare(b.email));
}
const subtituloDoGrupo = (contas: { papel?: { grupoNome: string | null } }[]) => {
  const p = contas.find((c) => c.papel?.grupoNome)?.papel?.grupoNome;
  return p ? `conta principal ${p}` : undefined;
};

// ── DASH GERAL: perfis, contas (ativa = o painel e o monitor leem a conta) e os extras do Google ─────────
export function GoogleGeral({ ig }: { ig: Integracoes }) {
  const { contas, setContas, erro, carregar } = useContasPermissao();
  const [atualizandoLogin, setAtualizandoLogin] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const conectadas = (contas || []).filter((c) => c.conectada);
  const porId = new Map(conectadas.map((c) => [String(c.id), c]));

  const ativar = async (lista: ContaPermissao[], ativa: boolean) => {
    if (!lista.length) return;
    const ids = new Set(lista.map((c) => c.id));
    setContas((cs) => cs && cs.map((c) => (ids.has(c.id) ? { ...c, ativa } : c)));
    const oks = await Promise.all(lista.map((c) => post('/api/contas', { action: 'ativar', id: c.id, ativa }).then((r) => r.ok).catch(() => false)));
    if (oks.some((ok) => !ok)) { setMsg('Não consegui salvar todas: relendo do banco.'); carregar(); } else setMsg(null);
  };
  const atualizarLogin = async (email: string, customerId: string) => {
    setAtualizandoLogin(email);
    const r = await atualizarContasGoogle([], customerId);
    setAtualizandoLogin(null);
    setMsg(r.ok ? (r.novas > 0 ? `${r.novas} conta(s) nova(s) em ${email}.` : `Nenhuma conta nova em ${email}.`) : r.erro || 'Não consegui atualizar.');
    carregar();
  };

  const grupos: GrupoContas[] = porLogin(conectadas).map(({ email, contas: lista }) => ({
    chave: email, titulo: email, subtitulo: subtituloDoGrupo(lista),
    onAtualizar: () => void atualizarLogin(email, lista[0].customerId), atualizando: atualizandoLogin === email,
    contas: lista.map((c) => {
      const morta = MORTA.includes(String(c.statusConta));
      return {
        id: String(c.id), ligada: c.ativa, busca: `${c.label} · ${c.customerId} · ${c.email || ''}`,
        nome: <NomeDaConta nome={c.label} papel={c.papel} semPrincipal />,
        status: `${numeroDaConta(c.customerId)} · ${morta ? 'suspensa no Google' : c.ativa ? 'Ativa' : 'Desativada'}${c.erro && !morta ? ' · erro: ' + c.erro : ''}`,
        ruim: morta || erroDeLogin(c.erro),
      };
    }),
  }));
  const inativas = conectadas.filter((c) => !c.ativa);

  return (
    <>
      <PerfisGoogle contas={contas} carregar={carregar} onAdicionar={() => void ig.handleConnectGoogle()} />
      {ig.oauthLink && <ModalLink titulo="Link de conexão — Google Ads" url={ig.oauthLink} onFechar={() => ig.setOauthLink(null)} />}
      {(erro || msg) && <p className={erro ? 'text-xs text-red-400' : 'text-[11px] text-zinc-400'}>{erro || msg}</p>}
      <SecaoContas titulo="Contas de Anúncio (Google)" grupos={grupos}
        onAlternar={(c, v) => { const x = porId.get(c.id); if (x) void ativar([x], v); }}
        onAlternarGrupo={(g, v) => void ativar(g.contas.filter((c) => c.ligada !== v).map((c) => porId.get(c.id)!).filter(Boolean), v)}
        onAtualizarTudo={async () => { await ig.handleSync(); carregar(); }} atualizandoTudo={ig.syncing}
        acoesTopo={inativas.length > 0 && <button type="button" onClick={() => void ativar(inativas, true)} className="text-[11px] px-2 py-1 rounded-md text-[#E4E6EB] hover:underline cursor-pointer">Ativar todas</button>}
        vazio={contas ? 'Nenhuma conta do Google conectada ainda. Adicione um perfil acima.' : 'Lendo as contas…'}
        rodape={<p className="text-[11px] text-zinc-500">Desativada = o painel e o monitor param de ler a conta. O cadastro e o acesso ficam guardados.</p>} />
      <div className="space-y-2">
        <Recolhivel titulo="Ações de conversão (TAG TrueTrack)" descricao="Os 4 passos de cada conta e a criação da ação de conversão">
          <AcoesDeConversao />
        </Recolhivel>
        <Recolhivel id={ID_LIGAR_A_PRODUTOS} titulo="Ligar contas a produtos" descricao="Grade conta × produto, para ligar várias de uma vez">
          <GradeProdutoConta />
        </Recolhivel>
      </div>
    </>
  );
}

// ── PRODUTO: o interruptor quer dizer "ligada a este produto" ─────────────────────────────────────────────
function statusDoProduto(c: ContaGoogleProduto, ligada: boolean) {
  return [
    c.conta,
    c.gasto30d > 0 ? `${brl(c.gasto30d)} em 30 dias` : 'sem gasto em 30 dias',
    c.suspensa ? 'suspensa' : '',
    !c.conectada ? 'desconectada' : '',
    ligada && !c.temAcaoDeConversao ? 'sem TAG' : '',
    c.erro && !c.suspensa ? 'erro: ' + c.erro : '',
    c.outrasEtiquetas.length ? 'também em ' + c.outrasEtiquetas.join(', ') : '',
  ].filter(Boolean).join(' · ');
}

export function GoogleDoProduto({ produto, rotulo }: { produto: string; rotulo: string }) {
  const g = useContasGoogleDoProduto(produto, rotulo);
  const perm = useContasPermissao();
  const ligadas = g.d?.ligadas || [];
  const outras = (g.d?.outras || []).filter(disponivel); // só contas livres: ativas, não suspensas e sem campanha rodando
  const ligadasSet = new Set(ligadas.map((c) => c.customerId));
  const porId = new Map([...ligadas, ...outras].map((c) => [c.customerId, c]));

  // Padrão UTMify (11/11, dono): a lista do produto mostra só as contas LIGADAS a ele; as livres ficam na janela "Ligar conta".
  const [escolher, setEscolher] = useState(false);
  const nLigadas = (contas: ContaGoogleProduto[]) => contas.filter((c) => ligadasSet.has(c.customerId)).length;
  const montarGrupos = (lista: ContaGoogleProduto[], abertos: boolean): GrupoContas[] => porLogin(lista).map(({ email, contas }) => ({
    chave: email, titulo: email, abertoInicial: abertos,
    subtitulo: [subtituloDoGrupo(contas), `${nLigadas(contas)} ligada(s) a ${rotulo}`].filter(Boolean).join(' · '),
    onAtualizar: email === SEM_EMAIL ? undefined : () => void g.atualizarLogin(email, contas[0].customerId), atualizando: g.atualizandoLogin === email,
    contas: contas.map((c) => {
      const ligada = ligadasSet.has(c.customerId);
      return {
        id: c.customerId, ligada, busca: `${c.nome} · ${c.customerId} · ${c.email || ''}`,
        nome: <NomeDaConta nome={c.nome} papel={c.papel} semPrincipal />,
        status: statusDoProduto(c, ligada), ruim: c.suspensa || !c.conectada || (!!c.erro && !c.suspensa),
      };
    }),
  }));
  const grupos = montarGrupos(ligadas, true);
  const gruposLivres = montarGrupos(outras, false);
  const outrasSuspensas = (g.d?.outras || []).length - outras.length;

  return (
    <>
      <PerfisGoogle contas={perm.contas} carregar={perm.carregar} onAdicionar={() => void g.conectar()} gerarLink={g.gerarLink} recolhido />
      {g.link && <ModalLink titulo="Link de conexão — Google Ads" url={g.link.url} onFechar={() => g.setLink(null)} aviso="Depois de autorizar, volte aqui e clique no ícone de atualizar das contas: a conta nova aparece para ligar a este produto." />}
      {g.msgAtt && <p className="text-xs text-[#E4E6EB]">{g.msgAtt}</p>}
      {g.erro && <p className="text-xs text-red-400">{g.erro}</p>}
      <ContasRecentesGoogle g={g} rotulo={rotulo} />
      {g.d && ligadas.length === 0 && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 p-3">
          <p className="text-xs text-amber-200 flex items-center gap-1.5"><AlertTriangle className="w-3.5 h-3.5" /> Nenhuma conta ligada a {rotulo}</p>
          <p className="text-xs text-zinc-300 mt-1">Sem conta ligada, o gasto aparece zerado e o lucro fica maior do que é. Clique em <b>Ligar conta</b> ou adicione um perfil.</p>
        </div>
      )}
      <Modal open={escolher} onClose={() => setEscolher(false)} title={`Ligar conta a ${rotulo}`} description="Só contas livres: ativas, não suspensas e sem campanha rodando." size="xl">
        <SecaoContas grupos={gruposLivres} verbo={{ ligar: 'Ligar', desligar: 'Desligar' }} ocupado={g.ocupado}
          onAlternar={(c, v) => { const x = porId.get(c.id); if (x) void g.alternar(x, v); }}
          onAlternarGrupo={(gr, v) => void g.alternarVarias(gr.contas.filter((c) => c.ligada !== v).map((c) => porId.get(c.id)!).filter(Boolean), v)}
          onAtualizarTudo={() => void g.atualizar()} atualizandoTudo={g.atualizando}
          vazio={g.d ? 'Nenhuma conta livre. Adicione um perfil novo para trazer contas.' : 'Lendo as contas…'} />
      </Modal>
      <SecaoContas titulo="Contas de Anúncio (Google)" grupos={grupos} verbo={{ ligar: 'Ligar', desligar: 'Desligar' }} ocupado={g.ocupado}
        onAlternar={(c, v) => { const x = porId.get(c.id); if (x) void g.alternar(x, v); }}
        onAlternarGrupo={(gr, v) => void g.alternarVarias(gr.contas.filter((c) => c.ligada !== v).map((c) => porId.get(c.id)!).filter(Boolean), v)}
        onAtualizarTudo={() => void g.atualizar()} atualizandoTudo={g.atualizando}
        acoesTopo={<button type="button" onClick={() => setEscolher(true)} className="h-[34px] px-4 rounded-[5px] bg-[#005AE3] text-white text-[13px] font-semibold cursor-pointer">+ Ligar conta{outras.length ? ` (${outras.length} livres)` : ''}</button>}
        vazio={g.d ? `Nenhuma conta ligada a ${rotulo}. Clique em "Ligar conta".` : 'Lendo as contas…'}
        rodape={<p className="text-[11px] text-zinc-500">Ligada = entra no gasto, nas campanhas e no envio de conversão de {rotulo}.{outrasSuspensas > 0 ? ` ${outrasSuspensas} conta(s) não aparecem: suspensas, desativadas ou já com campanha ativa ou pausada.` : ''} Para ligar várias contas a vários produtos, use <Link href="/dashboard/geral/integracoes?aba=anuncios&plataforma=google" className="underline hover:text-zinc-300">Geral → Integrações → Anúncios</Link>.</p>} />
    </>
  );
}
