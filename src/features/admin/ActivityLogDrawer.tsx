import React, { useCallback, useEffect, useState } from 'react';
import { History, Loader2, RefreshCw, X } from 'lucide-react';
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

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0A2540]/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label="Admin Activity Log"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white h-full shadow-2xl border-l border-[#D6E4EE] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#D6E4EE] flex items-center justify-between bg-[#F8FAFC]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#F3F2FA] border border-[#DDD9F2] text-[#6D65A5] flex items-center justify-center">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#0A2540]">Admin Audit Log</h2>
              <p className="text-[11px] text-slate-500">
                Recent mentor reassignments, rule updates, imports, and reminders
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={loadLogs}
              disabled={loading}
              aria-label="Refresh logs"
              className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-600 inline-flex items-center gap-1"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close drawer"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {loading && logs.length === 0 ? (
            <div className="py-12 text-center text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin mx-auto mb-2 text-[#6D65A5]" />
              <p className="text-xs font-semibold">Loading audit history...</p>
            </div>
          ) : logs.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">
              No administrative actions recorded yet.
            </div>
          ) : (
            logs.map((entry) => {
              const diffEntries = Object.entries(entry.diffJson || {});
              return (
                <div
                  key={entry.id}
                  className="p-3.5 rounded-xl border border-[#D6E4EE] bg-white space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-[#F3F2FA] border border-[#DDD9F2] text-[#6D65A5] text-[10.5px] font-bold uppercase font-mono">
                      {entry.action}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : '—'}
                    </span>
                  </div>

                  <div className="text-xs text-[#0A2540]">
                    <span className="font-semibold text-slate-500">Target:</span>{' '}
                    <span className="font-mono font-bold">
                      {entry.targetType} #{entry.targetId}
                    </span>
                  </div>

                  {diffEntries.length > 0 && (
                    <div className="rounded-lg bg-slate-50 border border-slate-100 p-2 text-[11px] font-mono text-slate-600 space-y-0.5 overflow-x-auto">
                      {diffEntries.map(([k, v]) => (
                        <div key={k}>
                          <span className="text-slate-400">{k}:</span>{' '}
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
      </div>
    </div>
  );
};
