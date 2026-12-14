'use client';

import Image from 'next/image';
import Link from 'next/link';

interface LogoProps {
  variant?: 'full' | 'icon';
  theme?: 'dark' | 'light';
  width?: number;
  height?: number;
  href?: string;
  className?: string;
}

export function Logo({
  variant = 'full',
  theme = 'dark',
  width,
  height,
  href = '/dashboard',
  className = '',
}: LogoProps) {
  const src =
    variant === 'icon'
      ? '/images/logo-icon.svg'
      : theme === 'dark'
      ? '/images/logo-full-dark.svg'
      : '/images/logo-full.svg';

  const defaultWidth  = variant === 'icon' ? 36 : 160;
  const defaultHeight = variant === 'icon' ? 36 : 44;

  const img = (
    <Image
      src={src}
      alt="TrueTrack"
      width={width ?? defaultWidth}
      height={height ?? defaultHeight}
      priority
      className="object-contain object-left select-none"
      draggable={false}
    />
  );

  if (!href) return img;

  return (
    <Link
      href={href}
      className={`inline-flex items-center transition-opacity hover:opacity-80 active:opacity-60 ${className}`}
    >
      {img}
    </Link>
  );
}

// ─── Inline SVG mark — mesmo desenho de /images/logo-icon.svg (marca TrueTrack, 01/10/2026) ──
// Duas peças vermelhas encaixadas (uma é a outra girada 180°) formando um octógono.

export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 512 512" fill="none" xmlns="http://www.w3.org/2000/svg" aria-label="TrueTrack">
      <rect width="512" height="512" rx="112" fill="#18181B" />
      <path d="M194 95 H320 V199 H232 L176 250 V379 L80 301 V199 Z" fill="#005AE3" />
      <path d="M318 417 H192 V313 H280 L336 262 V133 L432 211 V313 Z" fill="#005AE3" />
    </svg>
  );
}

// ─── Full logo: mark + wordmark + tagline ─────────────────────────────────────

export function LogoFull({ className = '', tone = 'dark' }: { className?: string; tone?: 'dark' | 'light' }) {
  return (
    <div className={`flex items-center gap-2.5 ${className}`}>
      <LogoMark size={34} />
      <div className="leading-none">
        <span className={`block text-[17px] font-extrabold tracking-tight ${tone === 'light' ? 'text-[#18181B]' : 'text-zinc-100'}`}>
          TrueTrack
        </span>
        <span className="block text-[9px] font-medium text-zinc-500 tracking-[0.15em] uppercase mt-0.5">
          Google Ads AI
        </span>
      </div>
    </div>
  );
}
