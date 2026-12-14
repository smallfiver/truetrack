import { cn } from '@/lib/utils';
import { ChevronDown } from 'lucide-react';

interface SelectProps extends React.SelectHTMLAttributes<HTMLSelectElement> {
  label?: string;
  error?: string;
  options: { value: string; label: string }[];
}

export function Select({ label, error, options, className, id, ...props }: SelectProps) {
  const selectId = id ?? label?.toLowerCase().replace(/\s+/g, '-');

  return (
    <div className="flex flex-col gap-1">
      {label && (
        <label htmlFor={selectId} className="text-[12px] font-medium text-zinc-100">
          {label}
          {props.required && <span className="text-[#EA5455] ml-1" aria-hidden="true">*</span>}
        </label>
      )}
      <div className="relative">
        <select
          id={selectId}
          className={cn(
            // UTMify .form-select: mesmas medidas do campo de texto
            'w-full bg-[#283046] border rounded-[5px] text-zinc-300 h-[38px] px-3.5 pr-10 text-sm',
            'transition-[border-color,box-shadow] duration-150 appearance-none cursor-pointer',
            'focus:outline-none focus:border-[#005AE3] focus:shadow-[0_3px_10px_0_rgba(34,41,47,0.1)]',
            'disabled:opacity-50 disabled:cursor-not-allowed',
            error
              ? 'border-[#EA5455]'
              : 'border-[#404656]',
            className
          )}
          {...props}
        >
          {options.map((opt) => (
            <option key={opt.value} value={opt.value} className="bg-[#283046]">
              {opt.label}
            </option>
          ))}
        </select>
        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400 pointer-events-none" />
      </div>
      {error && <p className="text-xs text-[#EA5455] mt-0.5" role="alert">{error}</p>}
    </div>
  );
}
