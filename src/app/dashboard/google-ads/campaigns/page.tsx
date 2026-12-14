import { redirect } from 'next/navigation';

// Versão antiga e duplicada da tela de campanhas (usava as conversões do Google
// no lugar das vendas reais). A tela de verdade é /dashboard/google-ads.
export default function CampanhasAntigas() {
  redirect('/dashboard/google-ads');
}
