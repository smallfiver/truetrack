'use client';

import { post } from '@/lib/ui';

// Logo do Google Ads (barra azul, barra amarela e a bolinha verde), redesenhado em SVG: fundo transparente e nítido
// em qualquer tamanho. Usado no botão de conectar, nos cabeçalhos de login e nas linhas de conta, pra ficar claro que
// a conexão é com o Google Ads. (GoogleIcon continua com o mesmo nome pra não mexer em quem já importa.)
export function GoogleIcon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-label="Google Ads" role="img">
      <rect x="10.5" y="7" width="11" height="31" rx="5.5" transform="rotate(30 16 22.5)" fill="#FBBC04" />
      <rect x="24.5" y="3" width="11" height="40" rx="5.5" transform="rotate(-30 30 23)" fill="#4285F4" />
      <circle cx="11" cy="38" r="6.5" fill="#34A853" />
    </svg>
  );
}

/**
 * Junta as contas por login (google_email) e pede ao Worker para redescobrir cada login uma vez — pega
 * conta/sub-conta nova criada no Google Ads sem precisar autorizar de novo. `contas` só precisa de
 * customerId + email.
 */
export async function atualizarContasGoogle(_contas: { customerId: string; email?: string | null }[], soLoginDaConta?: string): Promise<{ ok: boolean; novas: number; subContas: number; erro?: string; avisos?: string[] }> {
  // Descoberta pelo próprio painel (conta nova + sub-conta de MCC), todos os logins de uma vez.
  const res = await post('/api/google-ads/descobrir-contas', soLoginDaConta ? { customer_id: soLoginDaConta } : {});
  const j = await res.json().catch(() => ({}));
  if (!res.ok) return { ok: false, novas: 0, subContas: 0, erro: j.error || 'Não consegui atualizar.' };
  return { ok: true, novas: j.novas?.length || 0, subContas: j.subContas?.length || 0, avisos: j.erros || [] };
}
