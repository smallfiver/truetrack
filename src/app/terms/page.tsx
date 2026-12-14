import { redirect } from 'next/navigation';

// Versão antiga em inglês, escrita para um serviço aberto a anunciantes (não é o caso). Uma só fonte, verdadeira: /termos-uso.
export default function TermsPage() {
  redirect('/termos-uso');
}
