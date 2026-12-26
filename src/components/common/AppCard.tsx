import React from 'react';

interface AppCardProps {
  title?: string;
  subtitle?: string;
  actionText?: string;
  onAction?: () => void;
  accent?: boolean;
  children: React.ReactNode;
  style?: React.CSSProperties;
  className?: string;
}

export const AppCard: React.FC<AppCardProps> = ({
  title,
  subtitle,
  actionText,
  onAction,
  accent = false,
  children,
  style,
  className = '',
}) => {
  return (
    <section
      className={`card ${className}`}
      style={{
        ...(accent ? { borderColor: 'var(--border-strong)' } : {}),
        ...style,
      }}
    >
      {(title || subtitle || actionText) && (
        <div className="card-head">
          <div className="min-w-0">
            {title && <h2 className="card-title">{title}</h2>}
            {subtitle && <p className="card-desc">{subtitle}</p>}
          </div>
          {actionText && onAction && (
            <button type="button" onClick={onAction} className="btn btn-sm shrink-0">
              {actionText}
            </button>
          )}
        </div>
      )}
      {children}
    </section>
  );
};
