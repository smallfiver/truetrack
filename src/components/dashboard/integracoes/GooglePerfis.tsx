'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { fetchAuthJson } from '@/lib/auth';
import { post } from '@/lib/ui';
import { erroDeLogin } from '@/lib/contas-controle';
import type { PapelDaConta } from '@/lib/hierarquia-contas';
import { BotoesPerfil, LinhaPerfil, linkOAuth, ListaPerfis, ModalLink, Secao } from './CartaoPlataforma';

// Perfis do Google = logins (google_email). Lê /api/contas, a mesma lista de Contas & Permissões:
// lá estão o token (conectada), a permissão conferida e o último erro de cada conta.

export type ContaPermissao = {
  id: number; label: string; customerId: string; conectada: boolean; ativa: boolean; temAcaoDeConversao: boolean;
  email: string | null; erro: string | null; permissao: { scope: 'ok' | 'falta' | 'quebrado' } | null;
  statusConta: string | null; gasto30d: number; papel?: PapelDaConta;
};

const MORTA = ['SUSPENDED', 'CANCELED', 'CLOSED'];
export const SEM_EMAIL = '(sem e-mail identificado)';
export const loginDe = (email: string | null) => (email || '').trim().toLowerCase() || SEM_EMAIL;

/** Login quebrado: nenhuma conta com token, ou todas as vivas com token inválido/erro de login. */
function situacao(contas: ContaPermissao[]): { quebrado: boolean; motivo: string } {
  const conectadas = contas.filter((c) => c.conectada);
  if (!conectadas.length) return { quebrado: true, motivo: 'Login desconectado: reconecte para voltar a ler as contas.' };
  const vivas = conectadas.filter((c) => !MORTA.includes(String(c.statusConta)));
  if (vivas.length && vivas.every((c) => c.permissao?.scope === 'quebrado')) return { quebrado: true, motivo: 'Token inválido: reconecte este login.' };
  if (vivas.length && vivas.every((c) => erroDeLogin(c.erro))) return { quebrado: true, motivo: `Login recusado pelo Google: ${vivas[0].erro}` };
  return { quebrado: false, motivo: '' };
}

/** Carrega /api/contas uma vez para o cartão (perfis + contas do geral). */
export function useContasPermissao() {
  const [contas, setContas] = useState<ContaPermissao[] | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const carregar = useCallback(() => {
    fetchAuthJson<{ contas: ContaPermissao[] }>('/api/contas').then((d) => { setContas(d.contas); setErro(null); }).catch((e) => setErro(String(e?.message || e)));
  }, []);
  useEffect(() => { carregar(); }, [carregar]);
  return { contas, setContas, erro, carregar };
}

export function PerfisGoogle({ contas, carregar, onAdicionar, gerarLink, recolhido = false }: {
  contas: ContaPermissao[] | null; carregar: () => void; onAdicionar: () => void; gerarLink?: () => Promise<string | null>; recolhido?: boolean;
}) {
  const [aberto, setAberto] = useState(!recolhido);
  const [link, setLink] = useState<{ url: string; email: string } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const logins = new Map<string, ContaPermissao[]>();
  for (const c of contas || []) logins.set(loginDe(c.email), [...(logins.get(loginDe(c.email)) || []), c]);

  // Reconectar = o mesmo link de Contas & Permissões (não gasta cota); quem autoriza é a pessoa, na tela do Google.
  const reconectar = async (email: string, lista: ContaPermissao[]) => {
    setMsg('Gerando o link…');
    const alvo = lista.find((c) => c.conectada) || lista[0];
    const res = await post('/api/contas', { action: 'link', id: alvo.id });
    const b = await res.json().catch(() => ({}));
    if (!res.ok || !b.url) { setMsg(b.error || 'Não consegui gerar o link de reconexão.'); return; }
    setMsg(null); setLink({ url: b.url, email });
  };
  const desconectar = async (email: string, lista: ContaPermissao[]) => {
    const alvo = lista.filter((c) => c.conectada);
    if (!window.confirm(`Desconectar o login ${email} (${alvo.length} conta(s))?\n\nO painel para de puxar campanhas, gastos e métricas dessas contas até você reconectar. Para trocar a permissão não precisa desconectar: basta reconectar por cima.`)) return;
    for (const c of alvo) await post('/api/contas', { action: 'desconectar', id: c.id });
    carregar();
  };

  // Login quebrado primeiro (é o que pede ação); "sem e-mail" por último.
  const linhas = [...logins.entries()]
    .map(([email, lista]) => ({ email, lista, s: situacao(lista) }))
    .sort((a, b) => Number(b.s.quebrado) - Number(a.s.quebrado) || Number(a.email === SEM_EMAIL) - Number(b.email === SEM_EMAIL) || a.email.localeCompare(b.email))
    .map(({ email, lista, s }) => {
      const conectadas = lista.filter((c) => c.conectada).length;
      return (
        <LinhaPerfil key={email} titulo={email} quebrado={s.quebrado} motivo={s.motivo}
          detalhe={`${lista.length} conta(s) · ${conectadas} com acesso`}
          acoes={[
            { rotulo: 'Reconectar este login', onClick: () => void reconectar(email, lista) },
            ...(conectadas ? [{ rotulo: 'Desconectar este login', onClick: () => void desconectar(email, lista), perigo: true }] : []),
          ]} />
      );
    });

  // Seta para recolher a lista de e-mails (dono, 11/11): recolhido, sobra na tela só o que importa (contas ligadas).
  const quebrados = linhas.filter((l) => l.props.quebrado).length;
  const seta = (
    <button type="button" onClick={() => setAberto((v) => !v)} aria-expanded={aberto} aria-label={aberto ? 'Recolher os perfis' : 'Mostrar os perfis'}
      className="flex items-center gap-2 text-[12px] text-zinc-400 hover:text-zinc-200 cursor-pointer">
      {!aberto && contas && <span>{linhas.length} perfil(is){quebrados ? <span className="text-[#EA5455]"> · {quebrados} com problema</span> : ''}</span>}
      <span className="w-9 h-9 rounded-full bg-[#161D31] flex items-center justify-center">{aberto ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}</span>
    </button>
  );

  return (
    <Secao titulo="Conecte seus perfis por aqui" acoes={seta}>
      {aberto && (!contas ? <p className="text-xs text-zinc-500">Lendo os logins…</p> : <ListaPerfis vazio="Nenhum login do Google conectado ainda.">{linhas}</ListaPerfis>)}
      {msg && <p className="text-[11px] text-zinc-400">{msg}</p>}
      <BotoesPerfil onAdicionar={onAdicionar} avisoGoogle plataforma="Google Ads" gerarLink={gerarLink || (() => linkOAuth('google'))} />
      {link && <ModalLink titulo={`Reconectar ${link.email}`} url={link.url} onFechar={() => { setLink(null); carregar(); }} aviso="Entre com este mesmo login do Google. Reconectar não gasta cota da API." />}
    </Secao>
  );
}
