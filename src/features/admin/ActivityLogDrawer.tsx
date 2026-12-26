import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { ResponsiveSheet } from '../../components/common/ResponsiveSheet';
import { EmptyStateView, SkeletonBlock } from '../../components/common/StateViews';
import { AdminService } from '../../services/admin.service';
import { AdminAuditLogEntry } from '../../types/admin';

export interface ActivityLogDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ActivityLogDrawer: React.FC<ActivityLogDrawerProps> = ({ isOpen, onClose }) => {
  const [logs, setLogs] = useState<AdminAuditLogEntry[]>([]);
  const [loading, setLoading] = useState(false);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const entries = await AdminService.fetchAuditLogs(100);
      setLogs(entries);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    loadLogs();
  }, [isOpen, loadLogs]);

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onClose}
      title="Admin audit log"
      subtitle="Recent mentor reassignments, rule updates, imports, and reminders"
      desktopWidth={520}
      footer={
        <div className="flex items-center justify-end gap-2 w-full">
          <button
            type="button"
            onClick={loadLogs}
            disabled={loading}
            className="btn btn-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.6} />
            <span>Refresh log</span>
          </button>
          <button type="button" onClick={onClose} className="btn btn-primary btn-sm">
            Done
          </button>
        </div>
      }
    >
      <div className="space-y-2.5">
        {loading && logs.length === 0 ? (
          <div className="space-y-2.5">
            <SkeletonBlock className="h-20 w-full" />
            <SkeletonBlock className="h-20 w-full" />
            <SkeletonBlock className="h-20 w-full" />
          </div>
        ) : logs.length === 0 ? (
          <EmptyStateView
            title="No audit events yet"
            reason="Administrative actions such as mentor reassignments and policy updates will appear here."
            ctaLabel="Refresh"
            onCtaClick={loadLogs}
          />
        ) : (
          logs.map((entry) => {
            const diffEntries = Object.entries(entry.diffJson || {});
            return (
              <div
                key={entry.id}
                className="p-3.5 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] space-y-2"
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] text-[11px] font-medium font-mono">
                    {entry.action}
                  </span>
                  <span className="text-[11px] text-[var(--text-muted)]">
                    {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : '—'}
                  </span>
                </div>

                <div className="text-xs text-[var(--text-primary)]">
                  <span className="text-[var(--text-secondary)]">Target:</span>{' '}
                  <span className="font-mono font-medium">
                    {entry.targetType} #{entry.targetId}
                  </span>
                </div>

                {diffEntries.length > 0 && (
                  <div className="rounded-[8px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] p-2.5 text-[11px] font-mono text-[var(--text-secondary)] space-y-0.5 overflow-x-auto">
                    {diffEntries.map(([k, v]) => (
                      <div key={k}>
                        <span className="text-[var(--text-muted)]">{k}:</span>{' '}
                        <span>{typeof v === 'string' ? v : JSON.stringify(v)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </ResponsiveSheet>
  );
};
