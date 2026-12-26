import React from 'react';
import { LucideIcon, Monitor, Moon, Sun } from 'lucide-react';
import { ThemeMode, useTheme } from '../../theme/ThemeProvider';

interface ThemeToggleProps {
  className?: string;
  compact?: boolean;
}

const MODES: Array<{ id: ThemeMode; label: string; icon: LucideIcon }> = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'Auto', icon: Monitor },
];

export const ThemeToggle: React.FC<ThemeToggleProps> = ({ className = '', compact = false }) => {
  const { theme, resolvedTheme, setTheme, toggleTheme } = useTheme();

  if (compact) {
    return (
      <button
        type="button"
        onClick={toggleTheme}
        aria-label={`Switch theme (current: ${theme})`}
        title={`Theme: ${theme}`}
        className={`relative tap-target inline-flex items-center justify-center w-9 h-9 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] active:scale-[0.97] transition-all overflow-hidden ${className}`}
      >
        <span
          key={resolvedTheme}
          className="inline-flex items-center justify-center transition-all duration-150"
          style={{ animation: 'popoverIn 180ms var(--ease-out) both' }}
        >
          {resolvedTheme === 'dark' ? (
            <Sun className="w-4 h-4" strokeWidth={1.6} />
          ) : (
            <Moon className="w-4 h-4" strokeWidth={1.6} />
          )}
        </span>
      </button>
    );
  }

  return (
    <div
      role="radiogroup"
      aria-label="Theme preference"
      className={`inline-flex items-center gap-0.5 p-0.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] ${className}`}
    >
      {MODES.map((m) => {
        const Icon = m.icon;
        const active = theme === m.id;
        return (
          <button
            key={m.id}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => setTheme(m.id)}
            className={`inline-flex items-center gap-1 h-7 px-2 rounded-[6px] text-[12px] font-medium transition-all duration-150 active:scale-[0.97] ${
              active
                ? 'bg-[var(--surface-elevated)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-transparent'
            }`}
          >
            <Icon className="w-3.5 h-3.5 transition-transform duration-150" strokeWidth={1.6} />
            <span className="hidden sm:inline">{m.label}</span>
          </button>
        );
      })}
    </div>
  );
};
