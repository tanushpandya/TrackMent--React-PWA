import React, { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { useIsMobile } from '../../hooks/useBreakpoint';

export interface ResponsiveSheetProps {
  isOpen: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  desktopWidth?: number;
}

/**
 * Dual-layout sheet primitive:
 * - Mobile (<768px): Bottom sheet with drag handle, 90dvh cap, safe-area inset.
 * - Desktop (>=768px): Right-hand split-pane drawer.
 */
export const ResponsiveSheet: React.FC<ResponsiveSheetProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  children,
  footer,
  desktopWidth = 520,
}) => {
  const isMobile = useIsMobile();

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prev;
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sheet-heading"
      className={`fixed inset-0 z-[1000] flex ${
        isMobile ? 'items-end justify-center' : 'items-stretch justify-end'
      }`}
      style={{ backgroundColor: 'rgba(15, 23, 42, 0.44)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full bg-[var(--surface-elevated)] border-[var(--border-subtle)] flex flex-col overflow-hidden ${
          isMobile
            ? 'border-t rounded-t-[16px] max-h-[90dvh]'
            : 'border-l h-dvh'
        }`}
        style={{
          maxWidth: isMobile ? '100%' : desktopWidth,
          boxShadow: 'var(--shadow-modal)',
          animation: isMobile
            ? 'sheetSlideUp 240ms var(--ease-out) both'
            : 'drawerSlideLeft 240ms var(--ease-out) both',
        }}
      >
        {isMobile && (
          <div className="pt-2.5 pb-1 flex justify-center">
            <span className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
          </div>
        )}
        <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="sheet-heading"
              className="text-[16px] font-medium text-[var(--text-primary)] leading-snug"
            >
              {title}
            </h2>
            {subtitle && (
              <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5 truncate">
                {subtitle}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close panel"
            className="tap-target inline-flex items-center justify-center w-8 h-8 -m-1 rounded-[8px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-colors shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.6} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto flex-1">{children}</div>

        {footer && (
          <div className="px-5 py-3.5 border-t border-[var(--border-subtle)] bg-[var(--surface-subtle)] flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
