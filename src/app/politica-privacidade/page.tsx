import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';

// Política de privacidade do painel. Tem que dizer o MESMO que a página pública do Worker (track.seudominio.com/privacidade) e o que o app faz de verdade:
// ferramenta interna da Sua Empresa; lê e também age nas contas (pausar/ativar, orçamento, duplicar, conversões); usa IA e provedores de infraestrutura.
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

export default function PrivacyPolicyPage() {
  const lista = 'list-disc pl-6 mt-4 space-y-2 marker:text-[#E4E6EB]';
  return (
    <div className="min-h-screen bg-[#161D31] text-zinc-300 py-12 px-6">
      <div className="max-w-3xl mx-auto">
        <Link href="/auth/login" className="inline-flex items-center gap-2 text-[#E4E6EB] hover:text-[#004BC0] transition-colors mb-8 group">
          <ArrowLeft className="w-4 h-4 group-hover:-translate-x-1 transition-transform" />
          Voltar para o login
        </Link>

        <h1 className="text-4xl font-extrabold text-white mb-2">Política de Privacidade</h1>
        <p className="text-zinc-500 mb-12 text-sm">Última atualização: 2 de outubro de 2026</p>

        <div className="space-y-10 text-zinc-300 leading-relaxed">
          <section>
            <p className="text-lg">
              A <strong>TrueTrack</strong> é o painel de gestão de tráfego e conversões da Sua Empresa, operado pela nossa equipe para gerir contas de anúncios da própria empresa e de clientes e agências parceiras.
              Atuamos em nome do dono de cada conta, que autoriza o acesso ao conectar o seu login do Google. Esta política explica quais dados acessamos, para que usamos e com quem eles passam.
            </p>
          </section>

          <Secao n={1} titulo="Dados que acessamos">
            <p>Quando o dono de uma conta conecta o seu login do Google, pedimos acesso a:</p>
            <ul className={lista}>
              <li><strong>Google Ads (escopo <code>adwords</code>):</strong> status da conta, campanhas, anúncios, orçamentos, métricas de desempenho (custo, impressões, cliques, conversões, visualizações de vídeo) e ações de conversão;</li>
              <li><strong>Google Data Manager API (escopo <code>datamanager</code>):</strong> usado apenas para enviar conversões off-line (compras aprovadas dos produtos anunciados) às ações de conversão da conta conectada;</li>
              <li><strong>E-mail da conta Google:</strong> apenas para identificar qual login conectou cada conta de anúncios.</li>
            </ul>
            <p className="mt-4">O painel também pode conectar contas de anúncios do Meta da empresa, com a mesma finalidade, e recebe dados de vendas das plataformas de pagamento dos produtos anunciados (por webhook): pedido, valor, produto, e-mail e telefone do comprador e parâmetros de campanha.</p>
          </Secao>

          <Secao n={2} titulo="Como usamos esses dados">
            <ul className={lista}>
              <li>Exibir as métricas no painel e cruzá-las com as vendas dos produtos anunciados, para calcular lucro e retorno. Os dados de uma conta são usados só para prestar o serviço ao dono dessa conta e não são mostrados a outros clientes nem a terceiros;</li>
              <li>Enviar alertas internos à equipe (mudança de status de conta, anúncio reprovado, campanha parada), no painel e no grupo de WhatsApp da equipe;</li>
              <li>Executar ações pedidas por um membro da equipe: pausar ou ativar campanhas, ajustar orçamentos, duplicar campanhas existentes, criar a ação de conversão e enviar conversões off-line das vendas dos produtos anunciados;</li>
              <li>Gerar, a pedido da equipe, recomendações, revisões, ideias de anúncios e traduções com apoio de inteligência artificial.</li>
            </ul>
            <div className="mt-6 p-4 bg-blue-500/5 border border-blue-500/20 rounded-xl">
              <p className="text-sm">
                <strong>Importante:</strong> o painel não é só de leitura. As ações acima só acontecem por pedido de um membro da equipe autenticado, ou por regras que a própria equipe configura (por exemplo, uma agenda de orçamento por horário).
              </p>
            </div>
          </Secao>

          <Secao n={3} titulo="Com quem os dados passam">
            <p>
              Nós <strong>não vendemos nem alugamos</strong> os dados do Google e não os usamos para publicidade. Eles passam apenas por estes prestadores, para o painel funcionar:
            </p>
            <ul className={lista}>
              <li><strong>Serviço de IA (API da Anthropic):</strong> recebe o texto dos anúncios e as métricas necessárias, somente para gerar o resultado que a equipe pediu (recomendação, revisão, ideia ou tradução). Esses dados não são usados para treinar modelos;</li>
              <li><strong>Cloudflare:</strong> hospeda o serviço de rastreamento e o banco de dados;</li>
              <li><strong>Hostinger:</strong> servidor onde roda o painel.</li>
            </ul>
            <p className="mt-4">Fora isso, os dados são acessíveis apenas pela equipe autenticada na plataforma.</p>
          </Secao>

          <Secao n={4} titulo="Uso limitado de dados do Google">
            <p>
              O uso e a transferência, pela TrueTrack, de informações recebidas das APIs do Google seguem a{' '}
              <a href="https://developers.google.com/terms/api-services-user-data-policy" className="text-[#E4E6EB] underline">Política de Dados do Usuário dos Serviços de API do Google</a>, incluindo os requisitos de Uso Limitado.
            </p>
          </Secao>

          <Secao n={5} titulo="Armazenamento e proteção dos dados (segurança)">
            <p>Protegemos os dados do Google e os dados pessoais com as medidas abaixo:</p>
            <ul className={lista}>
              <li><strong>Criptografia em trânsito:</strong> toda comunicação entre o navegador, o painel, o nosso servidor e as APIs do Google usa HTTPS/TLS.</li>
              <li><strong>Criptografia em repouso:</strong> os dados ficam num banco de dados gerenciado (Cloudflare D1), que mantém os dados criptografados em repouso pelo provedor. O banco não é público: só é acessado pelo nosso servidor, com credenciais privadas.</li>
              <li><strong>Tokens de acesso do Google (refresh tokens):</strong> ficam apenas nesse banco privado, nunca em código, páginas públicas ou mensagens. As chaves e segredos do sistema ficam em variáveis de ambiente protegidas, fora do código.</li>
              <li><strong>Controle de acesso:</strong> o painel exige login individual com senha; só pessoas autorizadas da nossa equipe têm acesso, e cada uma vê apenas o necessário para o trabalho (princípio do menor privilégio). O acesso de quem sai da equipe é removido.</li>
              <li><strong>Dados pessoais de compradores</strong> (e-mail, telefone) são enviados ao Google apenas em formato de hash (SHA-256), nunca em texto puro.</li>
              <li><strong>Minimização:</strong> pedimos apenas os escopos necessários e não guardamos dados do Google além do necessário para o serviço.</li>
              <li><strong>Revogação e exclusão:</strong> o dono da conta pode revogar o acesso a qualquer momento (veja a seção 6); ao revogar, o sistema deixa de acessar a conta e os dados dela são excluídos em até 30 dias.</li>
              <li><strong>Incidentes:</strong> se houver acesso não autorizado a dados do Google, avisaremos os donos das contas afetadas e tomaremos as providências cabíveis, inclusive revogar tokens expostos.</li>
            </ul>
          </Secao>

          <Secao n={6} titulo="Retenção, revogação e exclusão">
            <p>
              Guardamos os dados enquanto a conta de anúncios estiver conectada. Você pode revogar o acesso a qualquer momento em{' '}
              <a href="https://myaccount.google.com/permissions" className="text-[#E4E6EB] underline">myaccount.google.com/permissions</a>; sem o acesso, o painel deixa de sincronizar aquela conta.
              Para apagar os dados de uma conta, escreva para o e-mail abaixo: excluímos em até 30 dias.
            </p>
          </Secao>

          <Secao n={7} titulo="Dados de compradores">
            <p>
              Dados de compras (nome, e-mail, telefone, valor) vêm das plataformas de pagamento dos nossos próprios produtos e são usados para atribuir vendas às campanhas e para contato sobre a compra.
              O titular pode pedir acesso, correção ou exclusão pelo e-mail abaixo, conforme a LGPD.
            </p>
          </Secao>

          <section className="pt-10 border-t border-white/5">
            <h2 className="text-xl font-bold text-white mb-4">Contato</h2>
            <p>Dúvidas sobre esta política:</p>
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
