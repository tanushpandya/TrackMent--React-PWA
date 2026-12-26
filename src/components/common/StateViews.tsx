import React from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Lock,
  RefreshCw,
  SearchX,
  UploadCloud,
  WifiOff,
} from 'lucide-react';
import { UploadPhase } from '../../services/storage.service';

/* ── 1. Skeleton Loading Shapes & Handoff (Cystron #2 & #16) ────────────── */
export const SkeletonBlock: React.FC<{ className?: string }> = ({ className = '' }) => (
  <div className={`skeleton-shimmer rounded-[8px] ${className}`} aria-hidden="true" />
);

export const SkeletonDashboard: React.FC = () => (
  <div className="space-y-6" aria-busy="true" aria-label="Loading workspace">
    <div className="surface-card p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-2 flex-1 min-w-[200px]">
          <SkeletonBlock className="h-6 w-48" />
          <SkeletonBlock className="h-4 w-72 max-w-full" />
        </div>
        <SkeletonBlock className="h-9 w-28" />
      </div>
      <SkeletonBlock className="h-2 w-full" />
    </div>
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
      {[1, 2, 3, 4].map((i) => (
        <div key={i} className="surface-card p-4 space-y-2.5">
          <SkeletonBlock className="h-3.5 w-24" />
          <SkeletonBlock className="h-7 w-16" />
        </div>
      ))}
    </div>
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      <div className="lg:col-span-8 surface-card p-5 space-y-3">
        <SkeletonBlock className="h-5 w-44" />
        <SkeletonBlock className="h-14 w-full" />
        <SkeletonBlock className="h-14 w-full" />
      </div>
      <div className="lg:col-span-4 surface-card p-5 space-y-3">
        <SkeletonBlock className="h-5 w-36" />
        <SkeletonBlock className="h-24 w-full" />
      </div>
    </div>
  </div>
);

/* ── 2. Empty State (Reason + 1 Next Step CTA, Cystron #1) ──────────────── */
export const EmptyStateView: React.FC<{
  title: string;
  reason: string;
  ctaLabel?: string;
  onCtaClick?: () => void;
  icon?: React.ReactNode;
}> = ({ title, reason, ctaLabel, onCtaClick, icon }) => (
  <div className="surface-card p-8 text-center space-y-3 max-w-md mx-auto my-4">
    {icon && (
      <div className="w-10 h-10 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-secondary)] flex items-center justify-center mx-auto">
        {icon}
      </div>
    )}
    <h3 className="text-[15px] font-medium text-[var(--text-primary)]">{title}</h3>
    <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">{reason}</p>
    {ctaLabel && onCtaClick && (
      <div className="pt-1">
        <button type="button" onClick={onCtaClick} className="btn btn-primary">
          {ctaLabel}
        </button>
      </div>
    )}
  </div>
);

/* ── 3. Error State (Cause Attribution + Retry, Cystron #3) ─────────────── */
export const ErrorStateView: React.FC<{
  title?: string;
  message: string;
  cause?: 'user' | 'network' | 'server';
  onRetry?: () => void;
}> = ({ title = 'Unable to load this section', message, cause = 'server', onRetry }) => (
  <div
    role="alert"
    className="surface-card p-6 border-red-500/25 bg-[var(--status-danger-bg)]/50 space-y-2.5"
  >
    <div className="flex items-start gap-3">
      <AlertCircle className="w-5 h-5 text-[var(--status-danger-text)] shrink-0 mt-0.5" strokeWidth={1.6} />
      <div className="space-y-1 flex-1">
        <div className="text-[14px] font-medium text-[var(--text-primary)]">{title}</div>
        <div className="text-[13px] text-[var(--text-secondary)]">{message}</div>
        <div className="text-[11.5px] text-[var(--text-muted)]">
          {cause === 'user'
            ? 'Verify the entered details and try again.'
            : cause === 'network'
              ? 'Check your internet connection and retry.'
              : 'Temporary service error. Your saved work has not been lost.'}
        </div>
      </div>
    </div>
    {onRetry && (
      <div className="pl-8">
        <button type="button" onClick={onRetry} className="btn btn-sm">
          <RefreshCw className="w-3.5 h-3.5" /> Try again
        </button>
      </div>
    )}
  </div>
);

/* ── 4. Offline Non-Blocking Banner (Cystron #4) ────────────────────────── */
export const OfflineBanner: React.FC<{ online: boolean }> = ({ online }) => {
  if (online) return null;
  return (
    <div
      role="status"
      className="px-4 py-2 border-b border-[var(--border-subtle)] bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] text-[12.5px] flex items-center justify-center gap-2"
    >
      <WifiOff className="w-4 h-4 shrink-0" strokeWidth={1.6} />
      <span>
        You are offline. Cached project data stays visible here, and changes will sync once you reconnect.
      </span>
    </div>
  );
};

/* ── 5. Slow-Network Upload Progress + Fallback (Cystron #5) ────────────── */
const UPLOAD_PHASES: Array<{ key: UploadPhase; label: string; pct: number }> = [
  { key: 'securingSlot', label: 'Securing upload slot', pct: 25 },
  { key: 'uploading', label: 'Uploading file bytes', pct: 65 },
  { key: 'verifying', label: 'Verifying file header', pct: 90 },
  { key: 'completed', label: 'Saved cleanly', pct: 100 },
];

export const SlowNetworkProgress: React.FC<{
  phase: UploadPhase | null;
  fileName?: string;
  onUseLightweightMode?: () => void;
}> = ({ phase, fileName, onUseLightweightMode }) => {
  if (!phase) return null;
  const active = UPLOAD_PHASES.find((p) => p.key === phase) || UPLOAD_PHASES[0];
  return (
    <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5 space-y-2">
      <div className="flex items-center justify-between gap-2 text-[12.5px]">
        <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
          <UploadCloud className="w-4 h-4 text-[var(--accent)]" strokeWidth={1.6} />
          <span>{fileName ? `${active.label}: ${fileName}` : active.label}</span>
        </span>
        <span className="font-mono text-[12px] text-[var(--text-secondary)]">{active.pct}%</span>
      </div>
      <div className="h-1.5 w-full rounded-full bg-[var(--surface-elevated)] overflow-hidden">
        <div
          className="h-full bg-[var(--accent)] transition-all duration-300"
          style={{ width: `${active.pct}%` }}
        />
      </div>
      {onUseLightweightMode && phase === 'uploading' && (
        <button
          type="button"
          onClick={onUseLightweightMode}
          className="text-[11.5px] font-medium text-[var(--accent)] hover:underline"
        >
          Slow connection? Save link-only deliverable instead
        </button>
      )}
    </div>
  );
};

/* ── 6. Typo Recovery Helper & No-Search-Results View (Cystron #6) ──────── */
function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      dp[j] = a[i - 1] === b[j - 1] ? prev : Math.min(prev, dp[j], dp[j - 1]) + 1;
      prev = temp;
    }
  }
  return dp[n];
}

export function findClosestSearchSuggestion(query: string, candidates: string[]): string | null {
  const q = query.trim().toLowerCase();
  if (q.length < 3 || candidates.length === 0) return null;
  let best: { text: string; dist: number } | null = null;
  for (const cand of candidates) {
    const clean = cand.trim();
    if (!clean) continue;
    const dist = levenshtein(q, clean.toLowerCase());
    const threshold = Math.max(2, Math.floor(clean.length * 0.4));
    if (dist > 0 && dist <= threshold && (!best || dist < best.dist)) {
      best = { text: clean, dist };
    }
  }
  return best?.text ?? null;
}

export const NoSearchResultsView: React.FC<{
  query: string;
  candidates?: string[];
  onApplySuggestion?: (suggestion: string) => void;
  onReset: () => void;
}> = ({ query, candidates = [], onApplySuggestion, onReset }) => {
  const suggestion = findClosestSearchSuggestion(query, candidates);
  return (
    <div className="surface-card p-6 text-center space-y-2.5">
      <SearchX className="w-6 h-6 text-[var(--text-muted)] mx-auto" strokeWidth={1.6} />
      <div className="text-[14px] font-medium text-[var(--text-primary)]">
        No results for "{query}"
      </div>
      {suggestion && onApplySuggestion ? (
        <div className="text-[13px] text-[var(--text-secondary)]">
          Did you mean{' '}
          <button
            type="button"
            onClick={() => onApplySuggestion(suggestion)}
            className="font-medium text-[var(--accent)] hover:underline"
          >
            {suggestion}
          </button>
          ?
        </div>
      ) : (
        <div className="text-[12.5px] text-[var(--text-secondary)]">
          Try a broader keyword or clear the active search filter.
        </div>
      )}
      <div className="pt-1">
        <button type="button" onClick={onReset} className="btn btn-sm">
          Clear search
        </button>
      </div>
    </div>
  );
};

/* ── 7. Permission Denied Recovery Banner (Cystron #7) ──────────────────── */
export const PermissionDeniedNotice: React.FC<{
  capability: string;
  reason: string;
  settingsHint?: string;
  onRetry?: () => void;
}> = ({
  capability,
  reason,
  settingsHint = 'Open your browser site permissions (lock icon next to the URL) and allow notifications, then reload.',
  onRetry,
}) => (
  <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 space-y-2">
    <div className="flex items-start gap-2.5">
      <Lock className="w-4 h-4 text-[var(--text-secondary)] shrink-0 mt-0.5" strokeWidth={1.6} />
      <div className="space-y-1">
        <div className="text-[13px] font-medium text-[var(--text-primary)]">
          {capability} permission needed
        </div>
        <p className="text-[12.5px] text-[var(--text-secondary)]">{reason}</p>
        <p className="text-[12px] text-[var(--text-muted)]">{settingsHint}</p>
      </div>
    </div>
    {onRetry && (
      <div className="pl-6">
        <button type="button" onClick={onRetry} className="btn btn-sm">
          Re-check permission
        </button>
      </div>
    )}
  </div>
);

/* ── 8. Success + Next Step Prompt (Cystron #10) ────────────────────────── */
export const SuccessNextStepBanner: React.FC<{
  message: string;
  nextLabel?: string;
  onNext?: () => void;
}> = ({ message, nextLabel, onNext }) => (
  <div className="rounded-[10px] border border-emerald-600/25 bg-[var(--status-confirmed-bg)] p-3.5 flex flex-wrap items-center justify-between gap-3">
    <div className="flex items-center gap-2 text-[13px] font-medium text-[var(--status-confirmed-text)]">
      <CheckCircle2 className="w-4 h-4 shrink-0" strokeWidth={1.7} />
      <span>{message}</span>
    </div>
    {nextLabel && onNext && (
      <button type="button" onClick={onNext} className="btn btn-sm">
        {nextLabel}
      </button>
    )}
  </div>
);
