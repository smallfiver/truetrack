import { cn } from '@/lib/utils';
import { Loader2 } from 'lucide-react';
import { btnPrimario, btnContorno } from '@/lib/ui';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
}

// Padrão UTMify (Vuexy escuro). Medidas em ui.ts: 38px, 14px peso 500, raio 5px.
const variants = {
  primary:   btnPrimario,
  outline:   btnContorno,
  // .dark-theme-btn: #343d55, hover #37405a, desabilitado #2c3449
  secondary: `${btnContorno} bg-[#343D55] border-transparent text-zinc-300 hover:bg-[#37405A] hover:border-transparent hover:text-zinc-100 disabled:bg-[#2C3449]`,
  // .dark-theme-field: sem fundo, hover #37405a
  ghost:     `${btnContorno} bg-transparent border-transparent text-zinc-300 hover:bg-[#37405A] hover:border-transparent hover:text-zinc-100`,
  // .btn-outline-danger: borda e texto #ea5455, hover fundo 4%
  danger:    `${btnContorno} border-[#EA5455] text-[#EA5455] hover:border-[#EA5455] hover:text-[#EA5455] hover:bg-[#EA5455]/[0.04]`,
};

const sizes = {
  sm:  'h-[31px] px-3.5 text-[12.6px] gap-1.5', // .btn-sm: .486rem 1rem, .9rem
  md:  '',
  lg:  'h-[42px] px-7 text-base',               // .btn-lg: .8rem 2rem
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  icon,
  iconPosition = 'left',
  children,
  disabled,
  className,
  ...props
}: ButtonProps) {
  return (
    <button
      className={cn(
        variants[variant],
        sizes[size],
        className
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading && <Loader2 className="w-4 h-4 animate-spin" />}
      {!loading && icon && iconPosition === 'left' && icon}
      {children}
      {!loading && icon && iconPosition === 'right' && icon}
    </button>
  );
}
