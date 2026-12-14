'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Eye, EyeOff, Loader2 } from 'lucide-react';
import { LogoMark } from '@/components/ui/Logo';
import { signIn } from '@/lib/auth';

// useSearchParams precisa de um Suspense por fora (regra do Next) — só serve pra ler "?expirou=1".
export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

// Medidas da referência (UTMify, 09/11/2026): campo branco de 50px (48 + borda) em pílula, borda #D8D6DE,
// foco azul #005AE3 com anel de 3,5px, erro #EE4542, botão azul de 44px, coluna de 460px.
const CAMPO =
  'h-[48px] w-full bg-white px-[14px] text-sm text-[#2D2D2D] placeholder:text-[#B9B9C3] outline-none';
const moldura = (comErro: boolean) =>
  `flex items-center rounded-full border bg-white transition-shadow focus-within:border-[#005AE3] focus-within:shadow-[0_0_0_3.5px_rgba(0,90,227,0.25)] ${
    comErro ? 'border-[#EE4542]' : 'border-[#D8D6DE]'
  }`;

const DURACAO_AVISO = 3500; // mesmo tempo do aviso da referência

// Aviso flutuante de erro no canto de cima à direita, no formato do da referência:
// 224px de largura, vermelho #EE4542, ✕ para fechar e barra de tempo #BA3634 que esvazia em 3,5s.
// Animação por CSS (não por requestAnimationFrame): roda mesmo com a aba em segundo plano.
const ANIMACAO_AVISO = `
@keyframes tt-aviso-entra { from { transform: translateX(256px); opacity: 0 } to { transform: none; opacity: 1 } }
@keyframes tt-aviso-barra { from { width: 100% } to { width: 0% } }
`;

function AvisoErro({ texto, aoFechar }: { texto: string; aoFechar: () => void }) {
  useEffect(() => {
    const tempo = setTimeout(aoFechar, DURACAO_AVISO);
    return () => clearTimeout(tempo);
  }, [aoFechar]);

  return (
    <div className="pointer-events-none fixed top-[21px] right-[28px] z-[9999]">
      <style>{ANIMACAO_AVISO}</style>
      <div
        role="alert"
        className="pointer-events-auto relative flex min-h-[49px] w-[224px] items-center overflow-hidden rounded-[2px] bg-[#EE4542] text-sm text-white shadow-[0_4px_6px_-1px_rgba(0,0,0,0.1),0_2px_4px_-1px_rgba(0,0,0,0.06)] motion-safe:[animation:tt-aviso-entra_300ms_ease-out]"
      >
        <p className="flex-1 px-[7px] py-[10.5px] leading-[20px]">{texto}</p>
        <button type="button" onClick={aoFechar} aria-label="Fechar aviso" className="flex w-[28px] shrink-0 cursor-pointer items-center justify-center self-stretch text-base leading-none">
          ✕
        </button>
        <span
          aria-hidden="true"
          className="absolute bottom-0 left-0 h-[6px] w-0 bg-[#BA3634]"
          style={{ animation: `tt-aviso-barra ${DURACAO_AVISO}ms linear forwards` }}
        />
      </div>
    </div>
  );
}

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [form, setForm] = useState({ email: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  // Campo vazio: aviso embaixo do campo (como a referência). Erro do servidor: aviso flutuante.
  const [faltando, setFaltando] = useState({ email: false, password: false });
  const [avisoId, setAvisoId] = useState(0);
  const fecharAviso = useCallback(() => setError(''), []);
  useEffect(() => { if (params.get('expirou') === '1') setError('Sua sessão expirou. Entre de novo para continuar.'); }, [params]);

  const mostrarErro = (texto: string) => { setError(texto); setAvisoId((n) => n + 1); };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const vazio = { email: !form.email, password: !form.password };
    setFaltando(vazio);
    if (vazio.email || vazio.password) return;

    setLoading(true);
    try {
      await signIn(form.email, form.password);
      router.push('/dashboard');
    } catch (err) {
      mostrarErro(err instanceof Error ? err.message : 'Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full text-white">
      {error && <AvisoErro key={avisoId} texto={error} aoFechar={fecharAviso} />}

      {/* Logo com 41px de altura, num bloco de 82px, como a referência */}
      <div className="mb-[34px] flex h-[82px] items-start md:mb-[42px]">
        <div className="flex items-center gap-3">
          <LogoMark size={41} />
          <div className="leading-none">
            <span className="block text-[21px] font-extrabold tracking-tight text-white">TrueTrack</span>
            <span className="mt-1 block text-[10px] font-medium uppercase tracking-[0.15em] text-zinc-400">Google Ads AI</span>
          </div>
        </div>
      </div>

      <h1 className="text-xl leading-[1.2] font-medium text-white md:text-2xl">Bem-vindo de volta!</h1>
      <p className="mt-3.5 text-sm leading-[21px] text-white">Entre com seu e-mail e senha para continuar.</p>

      <form onSubmit={handleSubmit} className="mt-3.5" noValidate>
        {/* Sem rótulo visível (como a referência); o rótulo fica para leitor de tela */}
        <div className="pt-6">
          <label htmlFor="email" className="sr-only">E-mail</label>
          <div className={moldura(faltando.email)}>
            <input
              id="email"
              type="email"
              placeholder="E-mail"
              autoComplete="email"
              value={form.email}
              onChange={(e) => { setForm((f) => ({ ...f, email: e.target.value })); setFaltando((v) => ({ ...v, email: false })); }}
              required
              aria-invalid={faltando.email}
              aria-describedby={faltando.email ? 'email-erro' : undefined}
              className={`${CAMPO} rounded-full`}
            />
          </div>
          {faltando.email && <p id="email-erro" className="mt-[14px] text-[10.5px] leading-[15px] text-[#EE4542]">O e-mail é obrigatório</p>}
        </div>

        <div className="pt-6">
          <label htmlFor="password" className="sr-only">Senha</label>
          <div className={moldura(faltando.password)}>
            <input
              id="password"
              type={showPassword ? 'text' : 'password'}
              placeholder="Senha"
              autoComplete="current-password"
              value={form.password}
              onChange={(e) => { setForm((f) => ({ ...f, password: e.target.value })); setFaltando((v) => ({ ...v, password: false })); }}
              required
              aria-invalid={faltando.password}
              aria-describedby={faltando.password ? 'senha-erro' : undefined}
              className={`${CAMPO} rounded-l-full`}
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="flex h-[48px] w-[50px] shrink-0 cursor-pointer items-center justify-center rounded-r-full text-[#6E6B7B] transition-colors hover:text-[#2D2D2D]"
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
              aria-pressed={showPassword}
            >
              {showPassword ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
            </button>
          </div>
          {faltando.password && <p id="senha-erro" className="mt-[14px] text-[10.5px] leading-[15px] text-[#EE4542]">A senha é obrigatória</p>}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="mt-5 flex h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-[#005AE3] bg-[#005AE3] text-sm font-medium text-white transition-shadow hover:enabled:shadow-[0_8px_25px_-8px_#005AE3] focus-visible:outline-none focus-visible:shadow-[0_0_0_3.5px_rgba(0,90,227,0.35)] disabled:cursor-not-allowed disabled:opacity-65"
        >
          {loading && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
          {loading ? 'Entrando…' : 'Entrar'}
        </button>
      </form>

      {/* O TrueTrack não tem cadastro aberto nem recuperação de senha: os dois passam pelo administrador */}
      <p className="mt-[21px] text-sm leading-[21px]">
        Não tem acesso? <span className="text-[#00F0FF]">Peça ao administrador</span>
      </p>
      <p className="mt-[7px] text-sm leading-[21px]">
        Esqueceu a senha? <span className="text-[#00F0FF]">Fale com o administrador</span>
      </p>

      {/* Links legais no rodapé do painel (no computador), para não deslocar o bloco do formulário */}
      <div className="mt-10 flex items-center gap-6 md:absolute md:bottom-6 md:mt-0">
        <Link href="/politica-privacidade" className="text-xs text-white/50 transition-colors hover:text-white/80">
          Política de Privacidade
        </Link>
        <Link href="/termos-uso" className="text-xs text-white/50 transition-colors hover:text-white/80">
          Termos de Uso
        </Link>
      </div>
    </div>
  );
}
