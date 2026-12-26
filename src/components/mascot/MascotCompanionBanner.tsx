import React from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';

export interface MascotCompanionBannerProps {
  defaultMessage?: string;
  defaultMood?: string;
  isLead?: boolean;
  subtitle?: string;
  actionText?: string;
  onAction?: () => void;
  mentorName?: string;
}

export const MascotCompanionBanner: React.FC<MascotCompanionBannerProps> = ({
  defaultMessage,
  defaultMood,
  isLead = false,
  subtitle,
  actionText,
  onAction,
  mentorName,
}) => {
  const mentorLabel = mentorName ? `${mentorName}'s` : "your mentor's";

  const copyByMood: Record<string, { headline: string; sub: string }> = {
    cheered: {
      headline: `Your team is on schedule for ${mentorLabel} next review`,
      sub: 'Deliverables and consultations are up to date.',
    },
    proud: {
      headline: 'Current milestone proof log is active',
      sub: 'Keeping architecture notes and test links attached streamlines evaluation.',
    },
    ready: {
      headline: isLead
        ? 'Review pending member proofs before your next consultation'
        : 'Keep your proof-of-work deliverables updated for upcoming checks',
      sub: 'Confirmed contributions count toward phase rubric evaluations.',
    },
  };

  const preset = copyByMood[defaultMood || 'ready'] || copyByMood.ready;
  const headline = defaultMessage || preset.headline;
  const detail = subtitle || preset.sub;

  return (
    <div className="surface-card px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 mb-4">
      <div className="flex items-start gap-3 min-w-0">
        <span className="w-8 h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center shrink-0 mt-0.5">
          <CheckCircle2 className="w-4 h-4" strokeWidth={1.6} />
        </span>
        <div className="min-w-0">
          <div className="text-[13.5px] font-medium text-[var(--text-primary)] leading-snug">
            {headline}
          </div>
          <div className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">{detail}</div>
        </div>
      </div>
      {actionText && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="btn btn-sm shrink-0 group inline-flex items-center gap-1.5"
        >
          <span>{actionText}</span>
          <ArrowRight
            className="w-3.5 h-3.5 transition-transform duration-150 group-hover:translate-x-0.5"
            strokeWidth={1.6}
          />
        </button>
      )}
    </div>
  );
};
