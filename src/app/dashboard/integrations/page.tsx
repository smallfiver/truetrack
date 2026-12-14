import { redirect } from 'next/navigation';

// Integrações antigas (5 abas) eram uma cópia da tela nova do DASH GERAL (6 abas, padrão UTMify).
// O endereço continua valendo (retorno do login da Meta/TikTok, favoritos): cai na tela nova, com o que veio no endereço.
// Os pedaços que outras telas usam (_hooks, _components) continuam aqui.
export default async function IntegrationsRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(await searchParams)) for (const x of [v ?? ''].flat()) q.append(k, x);
  const qs = q.toString();
  redirect(`/dashboard/geral/integracoes${qs ? `?${qs}` : ''}`);
}
