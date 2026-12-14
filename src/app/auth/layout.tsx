import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'TrueTrack – Entrar',
  description: 'Rastreamento e atribuição de vendas para Google Ads',
};

// Desenho medido na tela de login da UTMify (09/11/2026): metade esquerda com degradê azul e uma
// prévia do painel, metade direita azul-noite com o formulário. Marca, textos e ilustração são do TrueTrack.

// Cartão "de vidro" da prévia. Sem números: nada de dado inventado na tela de login.
function Cartao({ titulo, destaque = false }: { titulo: string; destaque?: boolean }) {
  return (
    <div className={`rounded-lg border p-3.5 ${destaque ? 'border-[#4D8DFF]/70 bg-[#0A3FB0]/60' : 'border-white/15 bg-white/[0.04]'}`}>
      <p className="text-[10px] text-white/80">{titulo}</p>
      <div className="mt-3 h-3 w-3/5 rounded-full bg-white/20" />
    </div>
  );
}

const FATIAS = [
  { cor: '#005AE3', nome: 'Kirvano', tam: 150, ini: 0 },
  { cor: '#3FB6E8', nome: 'PerfectPay', tam: 74, ini: 150 },
  { cor: '#F2C14E', nome: 'Outras', tam: 40, ini: 224 },
];

// Prévia do painel TrueTrack, encostada na borda direita e sumindo embaixo (como a referência).
function PreviaDoPainel() {
  return (
    <div
      aria-hidden="true"
      className="w-[690px] max-w-none shrink-0 select-none md:w-[75%] md:max-w-[560px] [mask-image:linear-gradient(to_bottom,black_62%,transparent_100%)]"
    >
      <div className="grid grid-cols-[1.35fr_1fr] gap-3.5">
        <Cartao titulo="Lucro do período" destaque />
        <Cartao titulo="Gasto com anúncios" destaque />

        {/* Rosca: vendas por plataforma de pagamento (proporções só ilustrativas) */}
        <div className="row-span-3 rounded-lg border border-white/15 bg-white/[0.04] p-3.5">
          <p className="text-[11px] text-white/85">Vendas por plataforma</p>
          <svg viewBox="0 0 120 120" className="mx-auto mt-5 w-[46%]">
            {/* circunferência do raio 42 ≈ 264 */}
            {FATIAS.map((f) => (
              <circle
                key={f.nome}
                cx="60" cy="60" r="42" fill="none" stroke={f.cor} strokeWidth="18"
                strokeDasharray={`${f.tam} 264`} strokeDashoffset={-f.ini} transform="rotate(-90 60 60)"
              />
            ))}
          </svg>
          <div className="mt-5 flex flex-wrap justify-center gap-x-3 gap-y-1 text-[9px] text-white/70">
            {FATIAS.map((f) => (
              <span key={f.nome} className="flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: f.cor }} />
                {f.nome}
              </span>
            ))}
          </div>
        </div>
        <Cartao titulo="Vendas pendentes" />
        <Cartao titulo="Conversões enviadas ao Google" />
        <Cartao titulo="Reembolsos" />

        <div className="h-24 rounded-lg border border-white/10 bg-white/[0.03] p-3.5">
          <p className="text-[11px] text-white/50">Vendas por campanha</p>
        </div>
        <div className="h-24 rounded-l-lg border border-r-0 border-white/10 bg-white/[0.03] p-3.5">
          <p className="text-[11px] text-white/50">Vendas por conta</p>
        </div>
      </div>
    </div>
  );
}

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative flex min-h-screen flex-col bg-[#040537] text-white md:flex-row">
      {/* Fundo: degradê azul + brilho no canto de cima à direita */}
      <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-br from-[#000243] to-[#005AE3]">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(0,90,227,0.4)_0%,transparent_60%)]" />
      </div>

      {/* Metade esquerda: prévia do painel (no celular fica em cima do formulário) */}
      {/* Celular: faixa de 605px com a prévia larga (690px) cortada à esquerda, medido na referência */}
      <section className="relative flex h-[605px] w-full items-center justify-end overflow-hidden pt-[70px] md:h-auto md:w-1/2">
        <PreviaDoPainel />
      </section>

      {/* Metade direita: formulário */}
      <section className="relative z-10 flex w-full bg-[#040537] md:w-1/2 lg:rounded-s-2xl">
        <div className="flex w-full justify-center py-[49px]">
          <div className="mx-[21px] flex flex-1 items-center justify-center lg:mx-[126px]">{children}</div>
        </div>
      </section>
    </div>
  );
}
