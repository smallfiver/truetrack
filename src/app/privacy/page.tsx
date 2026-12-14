import { redirect } from 'next/navigation';

// Versão antiga em inglês (citava Supabase e Vercel e um serviço aberto a anunciantes). Uma só fonte, verdadeira: /politica-privacidade.
export default function PrivacyPage() {
  redirect('/politica-privacidade');
}
