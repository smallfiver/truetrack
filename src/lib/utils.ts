import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatCurrency(value: number, currency = 'BRL'): string {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(value);
}

export function formatNumber(value: number): string {
  return new Intl.NumberFormat('pt-BR').format(value);
}

export function formatPercent(value: number, decimals = 2): string {
  return `${value.toFixed(decimals)}%`;
}

export function formatROAS(value: number): string {
  return `${value.toFixed(2)}x`;
}

export function formatDate(date: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(date));
}

export function formatDateShort(date: string | Date): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
  }).format(new Date(date));
}

export function calcROAS(revenue: number, spend: number): number {
  if (spend === 0) return 0;
  return revenue / spend;
}

export function calcROI(netRevenue: number, totalCost: number): number {
  if (totalCost === 0) return 0;
  return (netRevenue - totalCost) / totalCost;
}

export function calcCPA(spend: number, conversions: number): number {
  if (conversions === 0) return 0;
  return spend / conversions;
}

export function calcCTR(clicks: number, impressions: number): number {
  if (impressions === 0) return 0;
  return (clicks / impressions) * 100;
}

export function calcCPC(spend: number, clicks: number): number {
  if (clicks === 0) return 0;
  return spend / clicks;
}

export function calcConversionRate(conversions: number, clicks: number): number {
  if (clicks === 0) return 0;
  return (conversions / clicks) * 100;
}

export function getPercentChange(current: number, previous: number): number {
  if (previous === 0) return 0;
  return ((current - previous) / previous) * 100;
}

export function truncate(str: string, length = 30): string {
  if (str.length <= length) return str;
  return str.slice(0, length) + '...';
}

export function getStatusColor(status: string): string {
  const map: Record<string, string> = {
    ENABLED: 'text-green-400',
    active: 'text-green-400',
    healthy: 'text-green-400',
    PAUSED: 'text-yellow-400',
    warning: 'text-yellow-400',
    REMOVED: 'text-red-400',
    suspended: 'text-red-400',
    blocked: 'text-red-400',
    inactive: 'text-zinc-400',
  };
  return map[status] || 'text-zinc-400';
}

export function getStatusBg(status: string): string {
  const map: Record<string, string> = {
    ENABLED: 'badge-green',
    active: 'badge-green',
    healthy: 'badge-green',
    PAUSED: 'badge-yellow',
    warning: 'badge-yellow',
    REMOVED: 'badge-red',
    suspended: 'badge-red',
    blocked: 'badge-red',
  };
  return map[status] || 'badge-blue';
}
