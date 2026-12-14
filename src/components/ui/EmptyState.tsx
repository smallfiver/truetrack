import { cn } from '@/lib/utils';

interface EmptyStateProps {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}

export function EmptyState({ icon, title, description, action, className }: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center py-12 px-6 rounded-[6px] border border-dashed border-[#3B4253]',
        className
      )}
    >
      {icon && (
        <div className="w-12 h-12 rounded-[6px] bg-[#343D55] flex items-center justify-center text-zinc-300 mb-4">
          {icon}
        </div>
      )}
      <p className="text-sm font-medium text-zinc-100 mb-1">{title}</p>
      {description && (
        <p className="text-xs text-zinc-300 max-w-xs leading-relaxed mb-4">{description}</p>
      )}
      {action}
    </div>
  );
}
