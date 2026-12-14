'use client';

import { useCallback, useEffect, useState } from 'react';
import { fetchAuthJson, getUser } from '@/lib/auth';
import { post } from '@/lib/ui';
import { atualizarContasGoogle } from './GoogleAdsSync';
import type { PapelDaConta } from '@/lib/hierarquia-contas';

// Contas do Google de UM produto: ler, ligar/desligar, conectar e oferecer as contas recém-conectadas.
// Usado por ContasGoogleDoProduto (fluxo da TAG) e pelo cartão Google de Integrações → Anúncios do produto.

export type ContaGoogleProduto = {
  id: number; customerId: string; conta: string; nome: string; ativa: boolean; status: string | null; suspensa: boolean;
  temAcaoDeConversao: boolean; /** Tag nativa de compra + META COMPRA (null = ainda não conferida). */ temTagNativa?: boolean | null; email: string | null; erro: string | null; marcada: boolean; campanhasDoProduto: number; conectada: boolean;
  outrasEtiquetas: string[]; gasto30d: number; campanhasRodando: number; mcc: string | null; criadaEm: string | null;
  /** Conta principal e subcontas (regra em lib/hierarquia-contas.ts). */
  papel?: PapelDaConta;
};
// Disponível para ligar = ativa no painel, não suspensa e sem campanha ativa ou pausada (de nenhum produto).
// Ligada a outro dash sempre aparece, mesmo com campanha: a conta pode trabalhar para mais de um produto (pedido do dono, 02/11).
export const disponivel = (c: ContaGoogleProduto) =>
  c.ativa && !c.suspensa && (!c.campanhasRodando || c.outrasEtiquetas.length > 0);
type Resp = { produto: string; ligadas: ContaGoogleProduto[]; outras: ContaGoogleProduto[] };

// Marca "estou conectando para este produto": ao voltar do Google, as contas que apareceram depois
// disso são oferecidas para ligar ao produto num clique (o Worker não volta pro painel nem etiqueta).
export const CHAVE_CONECTANDO = 'upfiy_conectando_para';
const NL = String.fromCharCode(10);
const AVISO_SEM_TAG = 'Esta conta ainda não tem (ou não foi conferida) a tag nativa de compra + META COMPRA.' + NL + NL + 'Sem ela, a campanha não otimiza pelas compras.' + NL + NL + 'OK = ligar mesmo assim (a tag nativa e a META COMPRA são criadas ao duplicar/configurar a conta).' + NL + 'Cancelar = não ligar agora.';

export function useContasGoogleDoProduto(produto: string, rotulo: string) {
  const [d, setD] = useState<Resp | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [msgAtt, setMsgAtt] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [atualizando, setAtualizando] = useState(false);
  const [atualizandoLogin, setAtualizandoLogin] = useState<string | null>(null);
  const [link, setLink] = useState<{ url: string; copiado: boolean } | null>(null);
  const [gerando, setGerando] = useState(false);
  const [recentes, setRecentes] = useState<ContaGoogleProduto[]>([]);
  const [selecionadas, setSelecionadas] = useState<Set<string>>(new Set());

  const load = useCallback(() => {
    fetchAuthJson<Resp>(`/api/products/contas?product_id=${encodeURIComponent(produto)}`).then((r) => {
      setD(r);
      // Voltou do Google? Contas criadas depois do clique em "Conectar" ainda não ligadas a este produto.
      try {
        const m = localStorage.getItem(CHAVE_CONECTANDO);
        if (m) {
          const [p, ts] = m.split('|');
          const desde = Number(ts) - 60_000;
          if (p === produto && Date.now() - Number(ts) < 6 * 3600_000) {
            const novas = r.outras.filter((c) => c.criadaEm && new Date(c.criadaEm.replace(' ', 'T') + 'Z').getTime() >= desde);
            setRecentes(novas);
            // Pré-marca só as ativas e não suspensas — o login pode trazer várias contas de uma vez
            // (é comum ter 4-5 no mesmo e-mail), e nem todas são pra este produto.
            setSelecionadas(new Set(novas.filter((c) => !c.suspensa && c.ativa).map((c) => c.customerId)));
          } else localStorage.removeItem(CHAVE_CONECTANDO);
        }
      } catch { /* sem localStorage */ }
    }).catch((e) => setErro(String(e?.message || e)));
  }, [produto]);
  useEffect(() => { load(); }, [load]);

  // Ao voltar do Google, já procura conta nova/sub-conta do login antes de mostrar a lista.
  useEffect(() => {
    try {
      const m = localStorage.getItem(CHAVE_CONECTANDO);
      if (m && m.startsWith(`${produto}|`) && !sessionStorage.getItem('upfiy_descobriu')) {
        sessionStorage.setItem('upfiy_descobriu', '1');
        atualizarContasGoogle([]).then(() => load()).catch(() => {});
      }
    } catch { /* sem storage */ }
  }, [produto, load]);

  const descartarRecentes = () => { setRecentes([]); setSelecionadas(new Set()); try { localStorage.removeItem(CHAVE_CONECTANDO); } catch { /* ok */ } };
  const ligarRecentes = async () => {
    const alvo = recentes.filter((c) => selecionadas.has(c.customerId));
    if (!alvo.length) return;
    setOcupado('recentes'); setErro(null);
    for (const c of alvo) await post('/api/products/contas', { product: produto, customer_id: c.customerId, ligar: true });
    descartarRecentes(); setOcupado(null);
    setMsgAtt(`${alvo.length} conta(s) ligada(s) a ${rotulo}.`);
    load();
  };
  const alternarSelecao = (cid: string) => setSelecionadas((s) => { const n = new Set(s); if (n.has(cid)) n.delete(cid); else n.add(cid); return n; });

  const alternar = async (c: ContaGoogleProduto, ligar: boolean) => {
    // Ligar uma conta que ainda não tem a nossa TAG faz o painel ler o gasto, mas as vendas dela NÃO vão ao Google (e a campanha não otimiza).
    if (ligar && c.temTagNativa !== true && !window.confirm(AVISO_SEM_TAG)) return;
    setOcupado(c.customerId); setErro(null);
    const res = await post('/api/products/contas', { product: produto, customer_id: c.customerId, ligar });
    setOcupado(null);
    if (!res.ok) { const j = await res.json().catch(() => ({})); setErro(j.error || 'Não consegui salvar.'); return; }
    setMsgAtt(ligar ? `"${c.nome}" ligada a ${rotulo}.` : `"${c.nome}" desligada de ${rotulo}.`);
    load();
  };

  /** Ligar/desligar várias de uma vez (um aviso só para as que não têm a TAG). */
  const alternarVarias = async (contas: ContaGoogleProduto[], ligar: boolean) => {
    if (!contas.length) return;
    const semTag = contas.filter((c) => c.temTagNativa !== true).length;
    if (ligar && semTag > 0 && !window.confirm(`${semTag} destas contas ainda não têm (ou não foram conferidas) a tag nativa + META COMPRA.` + NL + NL + 'Sem ela, a campanha não otimiza pelas compras. OK = ligar mesmo assim.')) return;
    setOcupado('varias'); setErro(null);
    let falhas = 0;
    for (const c of contas) {
      const res = await post('/api/products/contas', { product: produto, customer_id: c.customerId, ligar });
      if (!res.ok) falhas++;
    }
    setOcupado(null);
    if (falhas) setErro(`Não consegui salvar ${falhas} conta(s).`);
    setMsgAtt(`${contas.length - falhas} conta(s) ${ligar ? 'ligada(s) a' : 'desligada(s) de'} ${rotulo}.`);
    load();
  };

  const atualizar = async () => {
    const todas = [...(d?.ligadas || []), ...(d?.outras || [])];
    if (!todas.length) return;
    setAtualizando(true); setMsgAtt(null); setErro(null);
    const r = await atualizarContasGoogle(todas);
    setAtualizando(false);
    if (!r.ok) { setErro(r.erro || 'Não consegui atualizar.'); return; }
    const partes = [r.novas > 0 ? `${r.novas} conta(s) nova(s)` : '', r.subContas > 0 ? `${r.subContas} sub-conta(s) de MCC` : ''].filter(Boolean);
    setMsgAtt(partes.length ? `${partes.join(' e ')} encontrada(s) — veja em "Outras contas".` : 'Nenhuma conta nova — já está tudo aqui.');
    if (r.avisos?.length) setErro(`Alguns logins falharam: ${r.avisos.join(' · ')}`);
    load();
  };

  const atualizarLogin = async (email: string, customerId: string) => {
    setAtualizandoLogin(email); setMsgAtt(null); setErro(null);
    const r = await atualizarContasGoogle([], customerId);
    setAtualizandoLogin(null);
    if (!r.ok) { setErro(r.erro || 'Não consegui atualizar.'); return; }
    setMsgAtt(r.novas > 0 ? `${r.novas} conta(s) nova(s) em ${email}.` : `Nenhuma conta nova em ${email}.`);
    load();
  };

  // O consentimento do Google é feito por VOCÊ, na tela do Google. Aqui só abrimos o caminho.
  // O Google abre em OUTRA aba: esta fica aberta e, quando você voltar, oferece ligar a conta nova.
  const marcarConectando = () => { try { localStorage.setItem(CHAVE_CONECTANDO, `${produto}|${Date.now()}`); sessionStorage.removeItem('upfiy_descobriu'); } catch { /* ok */ } };
  const conectar = async () => {
    const u = await getUser().catch(() => null);
    if (!u?.id) { window.location.href = '/auth/login?error=session_missing'; return; }
    marcarConectando();
    const r = await fetch(`/api/auth/google?mode=link&state=${u.id}`).then((x) => x.json()).catch(() => null);
    if (!r?.url) { setErro('Não consegui abrir a conexão com o Google. Confira TRACKING_WORKER_URL no servidor.'); return; }
    window.open(r.url, '_blank', 'noopener');
    setMsgAtt('Autorize na aba do Google e volte aqui: clique em "Atualizar contas" e a conta aparece para ligar a este produto.');
  };

  // Para quem entra na conta do Google dentro de outro navegador/perfil (Multilogin, AdsPower…): gera o
  // MESMO link de permissão, para copiar e abrir lá. Quem autoriza é a pessoa, na tela do Google.
  const copiarLink = async () => {
    setGerando(true); setErro(null);
    try {
      const u = await getUser().catch(() => null);
      if (!u?.id) { setErro('Sessão não encontrada. Entre de novo no painel.'); return; }
      marcarConectando();
      const r = await fetch(`/api/auth/google?mode=link&state=${u.id}`);
      const j = await r.json();
      if (!j?.url) { setErro('Não consegui gerar o link. Tente de novo.'); return; }
      let copiado = false;
      try { await navigator.clipboard.writeText(j.url); copiado = true; } catch { /* mostra o link para copiar à mão */ }
      setLink({ url: j.url, copiado });
    } catch { setErro('Não consegui gerar o link. Tente de novo.'); }
    finally { setGerando(false); }
  };

  // Para o modal "Conectar Google Ads": só devolve o link (o modal copia e mostra o aviso).
  const gerarLink = async (): Promise<string | null> => {
    const u = await getUser().catch(() => null);
    if (!u?.id) return null;
    marcarConectando();
    const j = await fetch(`/api/auth/google?mode=link&state=${u.id}`).then((r) => r.json()).catch(() => null);
    return j?.url || null;
  };

  return {
    gerarLink,
    d, erro, msgAtt, ocupado, atualizando, atualizandoLogin, link, setLink, gerando, recentes, selecionadas,
    load, ligarRecentes, descartarRecentes, alternarSelecao, alternar, alternarVarias, atualizar, atualizarLogin, conectar, copiarLink,
  };
}
