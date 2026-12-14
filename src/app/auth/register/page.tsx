'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Mail, Lock, User, Eye, EyeOff, TrendingUp, Building2 } from 'lucide-react';
import { Input } from '@/components/ui/Input';
import { Button } from '@/components/ui/Button';
import { signUp } from '@/lib/auth';

export default function RegisterPage() {
  const router = useRouter();
  const [form, setForm] = useState({
    name: '',
    email: '',
    company_name: '',
    password: '',
    confirm_password: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!form.name.trim()) newErrors.name = 'Nome é obrigatório.';
    if (!form.email.trim()) newErrors.email = 'E-mail é obrigatório.';
    else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) newErrors.email = 'E-mail inválido.';
    if (!form.password) newErrors.password = 'Senha é obrigatória.';
    else if (form.password.length < 8) newErrors.password = 'Senha deve ter pelo menos 8 caracteres.';
    if (form.password !== form.confirm_password) newErrors.confirm_password = 'As senhas não coincidem.';
    return newErrors;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const newErrors = validate();
    if (Object.keys(newErrors).length > 0) {
      setErrors(newErrors);
      // Focus first invalid field
      const firstErrorKey = Object.keys(newErrors)[0];
      document.getElementById(firstErrorKey)?.focus();
      return;
    }

    setErrors({});
    setLoading(true);
    try {
      await signUp(form.name.trim(), form.email, form.password, form.company_name.trim() || undefined);
      router.push('/dashboard');
    } catch (err: any) {
      setErrors({ _general: err?.message || 'Erro de conexão. Tente novamente.' });
    } finally {
      setLoading(false);
    }
  };

  const field = (key: string, value: string) =>
    setForm((f) => ({ ...f, [key]: value }));

  return (
    <div className="w-full max-w-md">
      {/* Mobile logo */}
      <div className="flex items-center gap-2.5 mb-8 lg:hidden">
        <div className="w-8 h-8 rounded-lg bg-[#005AE3] flex items-center justify-center">
          <TrendingUp className="w-4 h-4 text-[#161D31]" strokeWidth={2.5} />
        </div>
        <span className="text-lg font-bold text-zinc-100">TrueTrack</span>
      </div>

      <div className="mb-8">
        <h1 className="text-2xl font-bold text-zinc-100">Criar conta grátis</h1>
        <p className="text-zinc-500 mt-1.5 text-sm">Comece a otimizar seus Google Ads hoje</p>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        <Input
          id="name"
          label="Nome completo"
          type="text"
          placeholder="Seu nome"
          autoComplete="name"
          value={form.name}
          onChange={(e) => field('name', e.target.value)}
          icon={<User className="w-4 h-4" />}
          error={errors.name}
          required
        />

        <Input
          id="email"
          label="E-mail"
          type="email"
          placeholder="seu@email.com"
          autoComplete="email"
          value={form.email}
          onChange={(e) => field('email', e.target.value)}
          icon={<Mail className="w-4 h-4" />}
          error={errors.email}
          required
        />

        <Input
          id="company_name"
          label="Empresa (opcional)"
          type="text"
          placeholder="Nome da empresa"
          autoComplete="organization"
          value={form.company_name}
          onChange={(e) => field('company_name', e.target.value)}
          icon={<Building2 className="w-4 h-4" />}
        />

        <Input
          id="password"
          label="Senha"
          type={showPassword ? 'text' : 'password'}
          placeholder="Mínimo 8 caracteres"
          autoComplete="new-password"
          value={form.password}
          onChange={(e) => field('password', e.target.value)}
          icon={<Lock className="w-4 h-4" />}
          error={errors.password}
          helper="Mínimo 8 caracteres"
          required
        />

        <Input
          id="confirm_password"
          label="Confirmar senha"
          type={showPassword ? 'text' : 'password'}
          placeholder="Repita sua senha"
          autoComplete="new-password"
          value={form.confirm_password}
          onChange={(e) => field('confirm_password', e.target.value)}
          icon={
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="cursor-pointer text-zinc-500 hover:text-zinc-300 transition-colors"
              aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          }
          iconPosition="right"
          error={errors.confirm_password}
          required
        />

        {errors._general && (
          <div className="flex items-center gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl" role="alert">
            <p className="text-sm text-red-400">{errors._general}</p>
          </div>
        )}

        <p className="text-xs text-zinc-500">
          Ao criar conta, você concorda com nossos{' '}
          <a href="#" className="text-[#E4E6EB] hover:underline">Termos de Uso</a>{' '}
          e{' '}
          <a href="#" className="text-[#E4E6EB] hover:underline">Política de Privacidade</a>.
        </p>

        <Button
          type="submit"
          loading={loading}
          className="w-full h-12 text-base"
        >
          Criar conta grátis
        </Button>
      </form>

      <p className="mt-6 text-center text-sm text-zinc-500">
        Já tem conta?{' '}
        <Link href="/auth/login" className="text-[#E4E6EB] hover:text-[#004BC0] font-medium transition-colors">
          Entrar
        </Link>
      </p>
    </div>
  );
}
