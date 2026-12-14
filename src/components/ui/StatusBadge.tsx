import { cn } from '@/lib/utils';

type Status =
  | 'ENABLED' | 'PAUSED' | 'REMOVED'
  | 'active' | 'inactive' | 'suspended' | 'blocked'
  | 'healthy' | 'warning' | 'critical'
  | 'approved' | 'refunded' | 'chargeback' | 'pending'
  | string;

const statusMap: Record<string, { label: string; className: string }> = {
  ENABLED:    { label: 'Ativo',       className: 'badge-green' },
  active:     { label: 'Ativo',       className: 'badge-green' },
  healthy:    { label: 'Saudável',    className: 'badge-green' },
  approved:   { label: 'Aprovado',    className: 'badge-green' },
  PAUSED:     { label: 'Pausado',     className: 'badge-yellow' },
  warning:    { label: 'Aviso',       className: 'badge-yellow' },
  pending:    { label: 'Pendente',    className: 'badge-yellow' },
  REMOVED:    { label: 'Removido',    className: 'badge-red' },
  suspended:  { label: 'Suspenso',    className: 'badge-red' },
  blocked:    { label: 'Bloqueado',   className: 'badge-red' },
  refunded:   { label: 'Reembolsado', className: 'badge-red' },
  chargeback: { label: 'Chargeback',  className: 'badge-red' },
  critical:   { label: 'Crítico',     className: 'badge-red' },
  inactive:   { label: 'Inativo',     className: 'badge-blue' },
};

interface StatusBadgeProps {
  status: Status;
  className?: string;
}

export function StatusBadge({ status, className }: StatusBadgeProps) {
  const config = statusMap[status] ?? { label: status, className: 'badge-blue' };

  return (
    <span
      className={cn(
        // UTMify .badge.rounded-pill.badge-light-*: .3rem .5rem, 85% (≈12px), peso 600
        'inline-flex items-center px-[7px] py-[4px] rounded-full text-[12px] font-semibold leading-none',
        config.className,
        className
      )}
    >
      {config.label}
    </span>
  );
}
