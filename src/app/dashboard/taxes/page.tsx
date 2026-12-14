import { redirect } from 'next/navigation';

// "Taxas & Despesas" antiga: Taxas agora é aba do DASH GERAL (padrão UTMify). A tela Lucro Real saiu do menu (09/11/2026).
// Mantido como redirecionamento para não quebrar link salvo nos favoritos.
export default function TaxasRedirect() {
  redirect('/dashboard/geral/taxas');
}
