// CONTA PRINCIPAL E SUBCONTAS — a regra única, usada por todas as telas que listam contas do Google Ads.
// Arquivo sem dependência de servidor nem de navegador (pode ser importado dos dois lados) e sem consulta ao banco:
// recebe as linhas de `google_ads_accounts` que quem chama já leu (customer_id, label, login_customer_id, google_email).
//
// A REGRA (conferida nos dados reais em 09/10/2026; o monitor da VPS tem que usar a mesma):
//   1. GRUPO = contas com o mesmo `google_email` (minúsculas, sem espaços nas pontas). É o mesmo login do Google,
//      o "perfil" (PF100): as contas criadas dentro dele. E-mail vazio ou login com uma conta só = conta AVULSA.
//   2. PRINCIPAL do grupo = a conta com MASTER (ou MAESTRE) no rótulo; as outras são SUBCONTAS. Sem conta MASTER,
//      o grupo existe do mesmo jeito, só não tem conta principal: todas são subcontas do login.
//   3. NOME do grupo = "PF" + o número PF do rótulo da principal; sem principal, o número PF que mais aparece nos
//      rótulos do grupo (empate: o maior). Sem PF em nenhum rótulo: o começo do e-mail.
//   Exceção, para quando existir administradora (MCC) de verdade: `login_customer_id` preenchido (e diferente da
//   própria conta) manda mais que o e-mail. A principal é a administradora; se ela não está na tabela, o grupo
//   existe mesmo assim e leva o número dela no nome. Em 09/10/2026 nenhuma das 138 contas tinha esse campo, e o
//   Google confirmou que as "MASTER" são contas comuns (não administradoras), sem vínculo de administradora nas outras.

export type LinhaDeConta = { customer_id?: unknown; label?: unknown; login_customer_id?: unknown; google_email?: unknown };

/** O papel de UMA conta. Objeto simples: pode ir direto na resposta de uma rota. */
export type PapelDaConta = {
  /** Chave do grupo, ou null se a conta é avulsa. */
  grupo: string | null;
  /** Nome do grupo, o que vai antes do "›" (ex.: "PF100"). Null na avulsa. */
  grupoNome: string | null;
  /** É a conta principal do grupo (a MASTER do login, ou a administradora). */
  principal: boolean;
  /** Está dentro de um grupo e não é a principal. */
  subconta: boolean;
  /** Rótulo e número (só dígitos) da conta principal do grupo, quando há. O número também vem quando a administradora está fora da tabela. */
  principalRotulo: string | null;
  principalNumero: string | null;
};

export type GrupoDeContas = {
  chave: string;
  nome: string;
  /** 'login' = mesmo e-mail do Google; 'administradora' = mesma conta administradora (login_customer_id). */
  tipo: 'login' | 'administradora';
  email: string | null;
  /** customer_id da conta principal, quando ela está na tabela. */
  principalId: string | null;
  /** Número da principal (ou da administradora fora da tabela). */
  principalNumero: string | null;
  /** Todas as contas do grupo que estão na tabela, a principal primeiro. */
  contas: string[];
  /** As mesmas, sem a principal. */
  subcontas: string[];
};

export type Hierarquia = {
  grupos: GrupoDeContas[];
  /** customer_id (só dígitos) → papel. Toda conta recebida tem entrada. */
  papel: Map<string, PapelDaConta>;
  avulsas: string[];
};

export const AVULSA: PapelDaConta = { grupo: null, grupoNome: null, principal: false, subconta: false, principalRotulo: null, principalNumero: null };

const digitos = (v: unknown) => String(v ?? '').replace(/\D/g, '');
const texto = (v: unknown) => String(v ?? '').trim();
const numeroComTracos = (d: string) => (d.length === 10 ? `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}` : d);

/** "C1-PF100", "PF-14 MASTER", "PRF-17", "PF03WORKSPACE" → 432, 437, 75, 3. Sem PF no rótulo → null. */
export function numeroPF(rotulo: unknown): number | null {
  const m = texto(rotulo).match(/PR?F[\s-]?0*(\d{1,4})/i);
  return m ? Number(m[1]) : null;
}

/** Rótulo de conta principal de login: tem a palavra MASTER (ou MAESTRE). */
export const ehRotuloDePrincipal = (rotulo: unknown) => /\b(MASTER|MAESTRE)\b/i.test(texto(rotulo));

/** Monta os grupos a partir das linhas de `google_ads_accounts`. Não consulta nada. */
export function hierarquiaDeContas(linhas: LinhaDeConta[]): Hierarquia {
  const contas = new Map<string, { cid: string; rotulo: string; adm: string; email: string }>();
  for (const l of linhas) {
    const cid = digitos(l.customer_id);
    if (!cid || contas.has(cid)) continue;
    const adm = digitos(l.login_customer_id);
    contas.set(cid, { cid, rotulo: texto(l.label) || `Conta ${cid}`, adm: adm && adm !== cid ? adm : '', email: texto(l.google_email).toLowerCase() });
  }
  const administradoras = new Set([...contas.values()].map((c) => c.adm).filter(Boolean));

  // Cada conta vai para uma chave: a administradora (dela, ou ela mesma se administra alguém) ou o e-mail do login.
  const porChave = new Map<string, string[]>();
  for (const c of contas.values()) {
    const chave = c.adm ? `adm:${c.adm}` : administradoras.has(c.cid) ? `adm:${c.cid}` : c.email ? `login:${c.email}` : '';
    if (chave) porChave.set(chave, [...(porChave.get(chave) || []), c.cid]);
  }

  const grupos: GrupoDeContas[] = [];
  const papel = new Map<string, PapelDaConta>();
  const porNumero = (a: string, b: string) => Number(a) - Number(b);
  for (const [chave, ids] of porChave) {
    const tipo = chave.startsWith('adm:') ? 'administradora' as const : 'login' as const;
    if (tipo === 'login' && ids.length < 2) continue; // login com uma conta só: avulsa
    ids.sort(porNumero);
    let principalId: string | null, principalNumero: string | null, nome: string;
    if (tipo === 'administradora') {
      principalNumero = chave.slice(4);
      principalId = contas.has(principalNumero) ? principalNumero : null;
      nome = principalId ? contas.get(principalId)!.rotulo : `Administradora ${numeroComTracos(principalNumero)}`;
    } else {
      principalId = ids.find((id) => ehRotuloDePrincipal(contas.get(id)!.rotulo)) || null;
      principalNumero = principalId;
      let pf = principalId ? numeroPF(contas.get(principalId)!.rotulo) : null;
      if (pf == null) {
        const vezes = new Map<number, number>();
        for (const id of ids) { const n = numeroPF(contas.get(id)!.rotulo); if (n != null) vezes.set(n, (vezes.get(n) || 0) + 1); }
        for (const [n, v] of vezes) if (pf == null || v > vezes.get(pf)! || (v === vezes.get(pf)! && n > pf)) pf = n;
      }
      nome = pf != null ? `PF${pf}` : chave.slice(6).split('@')[0];
    }
    const subcontas = ids.filter((id) => id !== principalId);
    grupos.push({
      chave, nome, tipo, email: tipo === 'login' ? chave.slice(6) : contas.get(principalId || subcontas[0])?.email || null,
      principalId, principalNumero, contas: principalId ? [principalId, ...subcontas] : subcontas, subcontas,
    });
    const principalRotulo = principalId ? contas.get(principalId)!.rotulo : null;
    for (const id of ids) papel.set(id, { grupo: chave, grupoNome: nome, principal: id === principalId, subconta: id !== principalId, principalRotulo, principalNumero });
  }

  const avulsas: string[] = [];
  for (const cid of contas.keys()) if (!papel.has(cid)) { papel.set(cid, AVULSA); avulsas.push(cid); }
  return { grupos, papel, avulsas };
}

/** O papel de uma conta pelo customer_id (com ou sem traços). Conta desconhecida = avulsa. */
export const papelDaConta = (h: Hierarquia, customerId: unknown): PapelDaConta => h.papel.get(digitos(customerId)) || AVULSA;

export const SEPARADOR_PRINCIPAL = ' › ';

const semPontuacao = (t: string) => t.replace(/[^a-z0-9]/gi, '').toUpperCase();

/** A principal que vai na frente do nome, ou null: só subconta leva, e não quando o nome dela já é o da principal ("PF200", "PF-15"). */
export function principalNaFrente(nome: string, papel?: Pick<PapelDaConta, 'subconta' | 'grupoNome'> | null): string | null {
  return papel?.subconta && papel.grupoNome && semPontuacao(nome) !== semPontuacao(papel.grupoNome) ? papel.grupoNome : null;
}

/** Texto único "principal › subconta" (ex.: "PF100 › C1-PF100"). Principal e avulsa ficam só com o próprio nome. */
export function nomeComPrincipal(nome: string, papel?: Pick<PapelDaConta, 'subconta' | 'grupoNome'> | null): string {
  const principal = principalNaFrente(nome, papel);
  return principal ? `${principal}${SEPARADOR_PRINCIPAL}${nome}` : nome;
}
