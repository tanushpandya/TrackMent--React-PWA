import React from 'react';
import { RollNumber } from './MotionPrimitives';

interface MetricCardProps {
  label: string;
  value: string | number;
  note?: string;
  subtitle?: string;
  subtext?: string;
  icon?: React.ReactNode;
  badge?: React.ReactNode;
  actionText?: string;
  onAction?: () => void;
  onClick?: () => void;
  iconBg?: string;
  iconColor?: string;
}

export const MetricCard: React.FC<MetricCardProps> = ({
  label,
  value,
  note,
  subtitle,
  subtext,
  icon,
  badge,
  actionText,
  onAction,
  onClick,
  iconBg,
  iconColor,
}) => {
  const helperText = note ?? subtitle ?? subtext;
  const interactive = Boolean(onClick);
  const Tag = interactive ? 'button' : 'div';

  return (
    <Tag
      type={interactive ? 'button' : undefined}
      onClick={onClick}
      className={`group surface-card p-4 sm:p-5 text-left w-full flex flex-col justify-between gap-2.5 transition-colors duration-150 ${
        interactive
          ? 'cursor-pointer hover:border-[var(--border-strong)] active:scale-[0.97]'
          : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">{label}</span>
        {icon && (
          <span
            className="w-7 h-7 rounded-[6px] border border-[var(--border-subtle)] flex items-center justify-center shrink-0 transition-transform duration-150 group-hover:translate-x-0.5"
            style={{
              backgroundColor: iconBg || 'var(--surface-subtle)',
              color: iconColor || 'var(--text-secondary)',
            }}
          >
            {icon}
          </span>
        )}
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <div className="text-[22px] sm:text-[26px] font-medium tracking-tight text-[var(--text-primary)] leading-none">
          <RollNumber value={value} />
        </div>
        {badge}
      </div>

      {(helperText || (actionText && onAction)) && (
        <div className="flex items-center justify-between gap-2 pt-0.5">
          {helperText && (
            <span className="text-[12px] text-[var(--text-muted)] truncate">{helperText}</span>
          )}
          {actionText && onAction && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onAction();
              }}
              className="text-[12px] font-medium text-[var(--accent)] hover:underline shrink-0"
            >
              {actionText}
            </button>
          )}
        </div>
      )}
    </Tag>
  );
};
