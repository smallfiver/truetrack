import { FunilRecuperacao } from '@/components/dashboard/FunilRecuperacao';

// O canal é a primeira decisão do funil (e-mail e WhatsApp têm regra, custo e
// aprovação diferentes), então cada um tem a sua tela.
export default function FunilEmailPage() {
  return <FunilRecuperacao canal="email" />;
}
