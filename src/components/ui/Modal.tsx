'use client';

import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  description?: string;
  children: React.ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  footer?: React.ReactNode;
}

const sizes = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
  xl: 'max-w-4xl',
};

export function Modal({ open, onClose, title, description, children, size = 'md', footer }: ModalProps) {
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    if (open) {
      document.addEventListener('keydown', handleKey);
      document.body.style.overflow = 'hidden';
    }
    return () => {
      document.removeEventListener('keydown', handleKey);
      document.body.style.overflow = '';
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      ref={overlayRef}
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={(e) => e.target === overlayRef.current && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Scrim */}
      {/* UTMify .modal-backdrop: #22292f a 50%, sem desfoque */}
      <div className="absolute inset-0 bg-[#22292F]/50" aria-hidden="true" />

      {/* Panel */}
      <div
        className={cn(
          'relative w-full bg-[#283046] rounded-[5px] shadow-[0_5px_20px_0_rgba(34,41,47,0.1)]',
          'animate-fade-in',
          sizes[size]
        )}
      >
        {/* Header */}
        {(title || description) && (
          // UTMify .modal-header no escuro: fundo #161d31, .8rem 1.4rem
          <div className="flex items-center justify-between px-5 py-[11px] bg-[#161D31] rounded-t-[5px]">
            <div>
              {title && <h2 className="text-[15px] font-medium leading-[1.45] text-zinc-100">{title}</h2>}
              {description && <p className="text-xs text-zinc-300 mt-0.5">{description}</p>}
            </div>
            <button
              onClick={onClose}
              className="w-8 h-8 flex items-center justify-center rounded-[5px] bg-[#283046] text-zinc-300 shadow-[0_3px_8px_0_rgba(11,10,25,0.49)] translate-x-[18px] -translate-y-[10px] hover:text-zinc-100 transition-colors cursor-pointer ml-4 flex-shrink-0"
              aria-label="Fechar modal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Body */}
        <div className="px-5 py-4">{children}</div>

        {/* Footer */}
        {footer && (
          <div className="px-4 py-[11px] flex items-center justify-end gap-3 border-t border-[#3B4253]">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
