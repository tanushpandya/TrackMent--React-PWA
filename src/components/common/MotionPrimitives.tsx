import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Loader2, Search, X } from 'lucide-react';

/* ── 1. Gliding Tab Pill (Web / Responsive) ─────────────────────────────── */
export interface TabItem<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

export function SegmentedTabPill<T extends string>({
  items,
  activeId,
  onChange,
  ariaLabel = 'View selector',
  className = '',
}: {
  items: TabItem<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel?: string;
  className?: string;
}) {
  const isFullWidth = className.includes('w-full');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pillStyle, setPillStyle] = useState<{ left: number; width: number } | null>(null);

  useLayoutEffect(() => {
    const activeBtn = btnRefs.current[activeId];
    const container = containerRef.current;
    if (!activeBtn || !container) return;
    setPillStyle({
      left: activeBtn.offsetLeft,
      width: activeBtn.offsetWidth,
    });
  }, [activeId, items]);

  useEffect(() => {
    const onResize = () => {
      const activeBtn = btnRefs.current[activeId];
      if (!activeBtn) return;
      setPillStyle({ left: activeBtn.offsetLeft, width: activeBtn.offsetWidth });
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [activeId]);

  return (
    <div
      ref={containerRef}
      role="tablist"
      aria-label={ariaLabel}
      className={`relative ${
        isFullWidth ? 'flex w-full' : 'inline-flex'
      } items-center p-1 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] ${className}`}
    >
      {pillStyle && (
        <span
          aria-hidden="true"
          className="absolute top-1 bottom-1 rounded-[7px] bg-[var(--surface-elevated)] border border-[var(--border-subtle)] pointer-events-none"
          style={{
            left: 0,
            width: `${pillStyle.width}px`,
            transform: `translate3d(${pillStyle.left}px, 0, 0)`,
            transition:
              'transform 240ms cubic-bezier(0.65, 0, 0.35, 1), width 240ms cubic-bezier(0.65, 0, 0.35, 1)',
          }}
        />
      )}
      {items.map((item) => {
        const active = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[item.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`relative z-10 inline-flex items-center justify-center gap-1.5 h-8 px-3 rounded-[7px] text-[13px] font-medium transition-colors duration-150 ${
              isFullWidth ? 'flex-1' : ''
            } ${
              active
                ? 'text-[var(--text-primary)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-[5px] bg-[var(--surface-subtle)] text-[var(--text-secondary)]">
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/* ── 2. Magnetic Hero CTA (Pointer-only) ────────────────────────────────── */
export const MagneticButton: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    children: React.ReactNode;
  }
> = ({ children, className = '', onMouseMove, onMouseLeave, style, ...rest }) => {
  const [offset, setOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const supportsHover =
    typeof window !== 'undefined' &&
    window.matchMedia?.('(hover: hover) and (pointer: fine)').matches &&
    !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  const handleMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    onMouseMove?.(e);
    if (!supportsHover) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dx = ((e.clientX - rect.left) / rect.width - 0.5) * 8;
    const dy = ((e.clientY - rect.top) / rect.height - 0.5) * 6;
    setOffset({ x: dx, y: dy });
  };

  const handleLeave = (e: React.MouseEvent<HTMLButtonElement>) => {
    onMouseLeave?.(e);
    if (offset.x !== 0 || offset.y !== 0) {
      setOffset({ x: 0, y: 0 });
    }
  };

  return (
    <button
      {...rest}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={className}
      style={{
        ...style,
        transform:
          offset.x !== 0 || offset.y !== 0
            ? `translate3d(${offset.x.toFixed(1)}px, ${offset.y.toFixed(1)}px, 0)`
            : undefined,
        transition: 'transform 160ms var(--ease-out), background-color 140ms var(--ease-out)',
      }}
    >
      {children}
    </button>
  );
};

/* ── 3. Hold-to-Confirm Destructive Button (~1.2s hold) ─────────────────── */
export const HoldToConfirmButton: React.FC<{
  label: string;
  holdingLabel?: string;
  confirmDurationMs?: number;
  disabled?: boolean;
  onConfirm: () => Promise<void> | void;
  className?: string;
}> = ({
  label,
  holdingLabel = 'Keep holding to confirm...',
  confirmDurationMs = 1200,
  disabled = false,
  onConfirm,
  className = '',
}) => {
  const [holding, setHolding] = useState(false);
  const [progress, setProgress] = useState(0);
  const [running, setRunning] = useState(false);
  const rafRef = useRef<number | null>(null);
  const startRef = useRef<number>(0);

  const cancelHold = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    setHolding(false);
    setProgress(0);
  };

  const completeHold = async () => {
    cancelHold();
    setRunning(true);
    try {
      await onConfirm();
    } finally {
      setRunning(false);
    }
  };

  const startHold = () => {
    if (disabled || running) return;
    setHolding(true);
    startRef.current = performance.now();

    const step = (now: number) => {
      const elapsed = now - startRef.current;
      const pct = Math.min(100, (elapsed / confirmDurationMs) * 100);
      setProgress(pct);
      if (pct >= 100) {
        void completeHold();
        return;
      }
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);
  };

  useEffect(() => cancelHold, []);

  return (
    <button
      type="button"
      disabled={disabled || running}
      onPointerDown={startHold}
      onPointerUp={cancelHold}
      onPointerLeave={cancelHold}
      onPointerCancel={cancelHold}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) startHold();
      }}
      onKeyUp={cancelHold}
      aria-label={`${label} (press and hold)`}
      className={`relative overflow-hidden select-none inline-flex items-center justify-center gap-2 min-h-[40px] px-4 rounded-[8px] border border-red-500/30 bg-[var(--status-danger-bg)] text-[var(--status-danger-text)] text-[13px] font-medium active:scale-[0.97] transition-transform disabled:opacity-50 ${className}`}
    >
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-0 bg-red-600/20 pointer-events-none"
        style={{ width: `${progress}%` }}
      />
      <span className="relative z-10 inline-flex items-center gap-2">
        {running && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        <span>{running ? 'Processing...' : holding ? holdingLabel : label}</span>
      </span>
    </button>
  );
};

/* ── 4. Button-to-Progress In-Place Slot (zero layout shift) ────────────── */
export const ProgressButton: React.FC<{
  busy: boolean;
  progressLabel?: string;
  idleContent: React.ReactNode;
  className?: string;
} & React.ButtonHTMLAttributes<HTMLButtonElement>> = ({
  busy,
  progressLabel = 'Saving...',
  idleContent,
  className = '',
  disabled,
  ...rest
}) => {
  return (
    <button
      {...rest}
      disabled={disabled || busy}
      className={`relative inline-grid place-items-center ${className}`}
    >
      <span
        className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 transition-opacity duration-150 ${
          busy ? 'opacity-0 pointer-events-none' : 'opacity-100'
        }`}
      >
        {idleContent}
      </span>
      <span
        className={`col-start-1 row-start-1 inline-flex items-center justify-center gap-2 transition-opacity duration-150 ${
          busy ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      >
        <Loader2 className="w-3.5 h-3.5 animate-spin" />
        <span>{progressLabel}</span>
      </span>
    </button>
  );
};

/* ── 5. Squash & Stretch Toggle Switch ──────────────────────────────────── */
export const TactileSwitch: React.FC<{
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  ariaLabel: string;
}> = ({ checked, onChange, disabled = false, ariaLabel }) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`group relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline focus-visible:outline-2 ${
        checked
          ? 'bg-[var(--accent)] border-[var(--accent)]'
          : 'bg-[var(--surface-subtle)] border-[var(--border-strong)]'
      } disabled:opacity-50`}
    >
      <span
        className={`inline-block h-4 rounded-full bg-white shadow-sm transition-all duration-180 ease-out group-active:w-5 ${
          checked ? 'w-4 translate-x-[22px] group-active:translate-x-[18px]' : 'w-4 translate-x-1'
        }`}
      />
    </button>
  );
};

/* ── 6. Expanding Inline Search Input (Cystron #19) ─────────────────────── */
export const SearchExpandBar: React.FC<{
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
}> = ({ value, onChange, placeholder = 'Search...' }) => {
  const [expanded, setExpanded] = useState(Boolean(value));
  const inputRef = useRef<HTMLInputElement | null>(null);

  const openSearch = () => {
    setExpanded(true);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  return (
    <div
      className={`relative flex items-center rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] transition-all duration-200 ease-out overflow-hidden ${
        expanded || value ? 'w-56 sm:w-64 px-2.5' : 'w-9 px-0 justify-center'
      } h-9`}
    >
      <button
        type="button"
        onClick={openSearch}
        aria-label={placeholder}
        className="inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] shrink-0"
      >
        <Search className="w-4 h-4" strokeWidth={1.6} />
      </button>
      {(expanded || value) && (
        <input
          ref={inputRef}
          type="text"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => {
            if (!value.trim()) setExpanded(false);
          }}
          placeholder={placeholder}
          className="ml-2 flex-1 min-w-0 bg-transparent text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none"
        />
      )}
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange('')}
          className="ml-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
};

/* ── 7. Odometer Counter Roll (Animation Tip #19) ───────────────────────── */
export const RollNumber: React.FC<{ value: number | string; className?: string }> = ({
  value,
  className = '',
}) => {
  const display = String(value);
  return (
    <span
      key={display}
      className={`inline-block font-mono tabular-nums ${className}`}
      style={{ animation: 'pageIn 220ms var(--ease-out) both' }}
    >
      {display}
    </span>
  );
};
