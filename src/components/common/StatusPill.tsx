import React from 'react';

interface StatusPillProps {
  status: string;
  size?: 'sm' | 'md';
}

const STATUS_STYLES: Record<
  string,
  { bg: string; text: string; label: string; dotColor?: string }
> = {
  CONFIRMED: {
    bg: 'var(--status-confirmed-bg)',
    text: 'var(--status-confirmed-text)',
    label: 'Confirmed',
    dotColor: 'var(--status-confirmed-text)',
  },
  COMPLETED: {
    bg: 'var(--status-confirmed-bg)',
    text: 'var(--status-confirmed-text)',
    label: 'Completed',
    dotColor: 'var(--status-confirmed-text)',
  },
  ACCEPTED: {
    bg: 'var(--status-confirmed-bg)',
    text: 'var(--status-confirmed-text)',
    label: 'Accepted',
    dotColor: 'var(--status-confirmed-text)',
  },
  APPROVED: {
    bg: 'var(--status-confirmed-bg)',
    text: 'var(--status-confirmed-text)',
    label: 'Approved',
    dotColor: 'var(--status-confirmed-text)',
  },
  VERIFIED: {
    bg: 'var(--status-confirmed-bg)',
    text: 'var(--status-confirmed-text)',
    label: 'Verified',
    dotColor: 'var(--status-confirmed-text)',
  },
  PENDING: {
    bg: 'var(--status-pending-bg)',
    text: 'var(--status-pending-text)',
    label: 'Pending',
    dotColor: 'var(--status-pending-text)',
  },
  REQUESTED: {
    bg: 'var(--status-pending-bg)',
    text: 'var(--status-pending-text)',
    label: 'Requested',
    dotColor: 'var(--status-pending-text)',
  },
  RESCHEDULED: {
    bg: 'var(--status-pending-bg)',
    text: 'var(--status-pending-text)',
    label: 'Rescheduled',
    dotColor: 'var(--status-pending-text)',
  },
  TEAM_LEAD: {
    bg: 'var(--status-pending-bg)',
    text: 'var(--status-pending-text)',
    label: 'Team Lead',
    dotColor: 'var(--status-pending-text)',
  },
  IN_MEETING: {
    bg: 'var(--accent-soft)',
    text: 'var(--accent)',
    label: 'In meeting',
    dotColor: 'var(--accent)',
  },
  MENTOR: {
    bg: 'var(--accent-soft)',
    text: 'var(--accent)',
    label: 'Mentor',
    dotColor: 'var(--accent)',
  },
  ADMIN: {
    bg: 'var(--accent-soft)',
    text: 'var(--accent)',
    label: 'Admin',
    dotColor: 'var(--accent)',
  },
  STUDENT: {
    bg: 'var(--surface-subtle)',
    text: 'var(--text-secondary)',
    label: 'Student',
    dotColor: 'var(--text-muted)',
  },
  REJECTED: {
    bg: 'var(--status-danger-bg)',
    text: 'var(--status-danger-text)',
    label: 'Rejected',
    dotColor: 'var(--status-danger-text)',
  },
  CANCELLED: {
    bg: 'var(--surface-subtle)',
    text: 'var(--text-muted)',
    label: 'Cancelled',
  },
  EXPIRED: {
    bg: 'var(--surface-subtle)',
    text: 'var(--text-muted)',
    label: 'Expired',
  },
  SOFT_DELETED: {
    bg: 'var(--status-danger-bg)',
    text: 'var(--status-danger-text)',
    label: 'Removed',
  },
};

export const StatusPill: React.FC<StatusPillProps> = ({ status, size = 'sm' }) => {
  const key = String(status || '').trim().toUpperCase();
  const cfg = STATUS_STYLES[key] || {
    bg: 'var(--surface-subtle)',
    text: 'var(--text-secondary)',
    label: status || 'Unknown',
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[6px] border border-[var(--border-subtle)] font-medium leading-none whitespace-nowrap ${
        size === 'md' ? 'px-2.5 py-1 text-[12px]' : 'px-2 py-0.5 text-[11.5px]'
      }`}
      style={{ backgroundColor: cfg.bg, color: cfg.text }}
    >
      {cfg.dotColor && (
        <span
          aria-hidden="true"
          className="w-1.5 h-1.5 rounded-full shrink-0"
          style={{ backgroundColor: cfg.dotColor }}
        />
      )}
      <span>{cfg.label}</span>
    </span>
  );
};
