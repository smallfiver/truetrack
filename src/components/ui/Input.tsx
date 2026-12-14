import { cn } from '@/lib/utils';

interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
  helper?: string;
  icon?: React.ReactNode;
  iconPosition?: 'left' | 'right';
}

export function Input({
  label,
  error,
  helper,
  icon,
  iconPosition = 'left',
  className,
  id,
  ...props
}: InputProps) {
  const inputId = id ?? label?.toLowerCase().replace(/\s+/g, '-');

  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label htmlFor={inputId} className="text-[12px] font-medium text-zinc-100">
          {label}
          {props.required && <span className="text-[#EA5455] ml-1" aria-hidden="true">*</span>}
        </label>
      )}
      <div className="relative">
        {icon && iconPosition === 'left' && (
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none">
            {icon}
          </span>
        )}
        <input
          id={inputId}
          className={cn(
            // UTMify .form-control: 38px, .571rem 1rem, #283046, borda #404656, texto #b4b7bd
            'w-full bg-[#283046] border rounded-[5px] text-zinc-300 placeholder:text-[#676d7d]',
            'h-[38px] px-3.5 text-sm transition-[border-color,box-shadow] duration-150',
            'focus:outline-none focus:border-[#005AE3] focus:shadow-[0_3px_10px_0_rgba(34,41,47,0.1)]',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            icon && iconPosition === 'left' && 'pl-10',
            icon && iconPosition === 'right' && 'pr-10',
            error
              ? 'border-[#EA5455]'
              : 'border-[#404656]',
            className
          )}
          aria-describedby={error ? `${inputId}-error` : helper ? `${inputId}-helper` : undefined}
          aria-invalid={error ? 'true' : undefined}
          {...props}
        />
        {icon && iconPosition === 'right' && (
          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-400 pointer-events-none">
            {icon}
          </span>
        )}
      </div>
      {error && (
        <p id={`${inputId}-error`} className="text-xs text-[#EA5455] mt-0.5" role="alert">
          {error}
        </p>
      )}
      {helper && !error && (
        <p id={`${inputId}-helper`} className="text-xs text-zinc-500">
          {helper}
        </p>
      )}
    </div>
  );
}
