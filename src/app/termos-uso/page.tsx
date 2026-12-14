import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

// Termos de uso do painel: ferramenta interna da Sua Empresa. Mesma história da política de privacidade e da página pública do Worker.
const EMAIL = 'admintruetrack@seudominio.com';

function Secao({ n, titulo, children }: { n: number; titulo: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-2xl font-bold text-white mb-4 flex items-center gap-2">
        <span className="w-8 h-8 rounded-lg bg-[#E4E6EB]/10 text-[#E4E6EB] flex items-center justify-center text-sm">{n}</span>
        {titulo}
      </h2>
      {children}
    </section>
  );
}

export default function TermsOfUsePage() {
  const lista = 'list-disc pl-6 mt-4 space-y-2 marker:text-[#E4E6EB]';
  return (
    <div className="min-h-screen bg-[#161D31] text-zinc-300 py-12 px-6">
      <div className="max-w-3xl mx-auto">
        <Link href="/auth/login" className="inline-flex items-center gap-2 text-[#E4E6EB] hover:text-[#004BC0] transition-colors mb-8 group">
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
          Voltar para o login
        </Link>

        <h1 className="text-4xl font-extrabold text-white mb-2">Termos de Uso</h1>
        <p className="text-zinc-500 mb-12 text-sm">Última atualização: 2 de outubro de 2026</p>

        <div className="space-y-10 text-zinc-300 leading-relaxed">
          <section>
            <p className="text-lg">
              A <strong>TrueTrack</strong> é uma ferramenta interna da Sua Empresa. Ao acessar o painel, você concorda com estes termos.
            </p>
          </section>

          <Secao n={1} titulo="O que é o serviço e quem pode usar">
            <p>
              A TrueTrack é o painel de gestão de tráfego e análise de vendas operado pela equipe da Sua Empresa nas contas de anúncios da própria empresa e de clientes e agências parceiras.
              Ele consolida vendas e métricas de publicidade (incluindo Google Ads) para calcular lucratividade e desempenho. O acesso ao painel é restrito a pessoas autorizadas pela empresa, com login individual.
              Cada dono de conta conecta o seu login do Google e autoriza o acesso de forma expressa, podendo revogá-lo a qualquer momento. A ferramenta não é um produto de autoatendimento para o público.
            </p>
          </Secao>

          <Secao n={2} titulo="Uso da integração com Google Ads">
            <p>Ao conectar uma conta do Google à TrueTrack, o dono da conta e a equipe reconhecem que:</p>
            <ul className={lista}>
              <li>autoriza a TrueTrack a ler dados da conta de anúncios (campanhas, orçamentos, métricas e conversões) para exibir no painel interno;</li>
              <li>a TrueTrack também pode agir na conta, mas só a pedido de um membro da equipe ou por regra que a própria equipe configurou: pausar ou ativar campanhas, ajustar orçamentos, duplicar campanhas existentes, criar a ação de conversão e enviar conversões off-line;</li>
              <li>a precisão dos dados depende da disponibilidade da API do Google e da configuração correta da conta de anúncios.</li>
            </ul>
          </Secao>

          <Secao n={3} titulo="Responsabilidades de quem usa">
            <p>
              Cada pessoa é responsável pela segurança do próprio login e senha e pelas ações que fizer no painel. O uso deve ser lícito e seguir as políticas do Google Ads, do Meta e das demais plataformas integradas.
            </p>
          </Secao>

          <Secao n={4} titulo="Limitação de responsabilidade">
            <p>
              A TrueTrack apresenta informações baseadas em dados de terceiros. Decisões de negócio tomadas com base nas métricas, e eventuais indisponibilidades das APIs das plataformas de anúncios ou dos gateways de pagamento, são de responsabilidade de quem decide e opera.
            </p>
          </Secao>

          <Secao n={5} titulo="Suspensão e encerramento">
            <p>
              O acesso pode ser suspenso ou encerrado em caso de uso indevido ou violação destes termos ou das políticas de terceiros integrados (como o Google). O acesso de uma conta do Google pode ser revogado a qualquer momento em{' '}
              <a href="https://myaccount.google.com/permissions" className="text-[#E4E6EB] underline">myaccount.google.com/permissions</a>.
            </p>
          </Secao>

          <section className="pt-10 border-t border-white/5">
            <h2 className="text-xl font-bold text-white mb-4">Contato</h2>
            <p>Dúvidas sobre estes termos:</p>
            <p className="mt-2">
              <a href={`mailto:${EMAIL}`} className="text-[#E4E6EB] font-medium hover:underline">{EMAIL}</a>
            </p>
          </section>
        </div>

        <footer className="mt-20 pt-8 border-t border-white/5 text-center text-zinc-500 text-sm">
          <p>© 2026 TrueTrack · Sua Empresa</p>
          <p className="mt-1">https://painel.seudominio.com</p>
        </footer>
      </div>
    </div>
  );
}
