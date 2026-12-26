import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Layers,
  Loader2,
  RefreshCw,
  Sparkles,
  Users,
} from 'lucide-react';
import { AdminService } from '../../services/admin.service';
import { IdeaClusterRunModel } from '../../types/admin';
import { useToast } from '../../context/ToastContext';
import { formatUserError } from '../../utils/errorSanitizer';

export interface IdeaClustersPanelProps {
  readOnly?: boolean;
  defaultSemester?: number;
  defaultBranch?: string | null;
  defaultBatch?: number | null;
  availableSemesters?: number[];
  availableBranches?: string[];
  availableBatches?: number[];
  onTeamClick?: (teamId: number) => void;
}

export const IdeaClustersPanel: React.FC<IdeaClustersPanelProps> = ({
  readOnly = false,
  defaultSemester = 6,
  defaultBranch = null,
  defaultBatch = null,
  availableSemesters = [1, 2, 3, 4, 5, 6, 7, 8],
  availableBranches = [],
  availableBatches = [],
  onTeamClick,
}) => {
  const { showToast } = useToast();
  const [semester, setSemester] = useState<number>(defaultSemester);
  const [branch, setBranch] = useState<string>(defaultBranch || '');
  const [batch, setBatch] = useState<string>(defaultBatch != null ? String(defaultBatch) : '');

  const [run, setRun] = useState<IdeaClusterRunModel>({ clusters: [] });
  const [loading, setLoading] = useState(true);
  const [runningCluster, setRunningCluster] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadClusters = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const parsedBatch = batch.trim() ? Number(batch.trim()) : null;
      const result = await AdminService.fetchIdeaClusters({
        semester,
        branch: branch.trim() || null,
        batch: parsedBatch != null && Number.isFinite(parsedBatch) ? parsedBatch : null,
      });
      setRun(result);
    } catch (err: unknown) {
      setErrorMsg(formatUserError(err, 'Failed to load idea similarity clusters.'));
    } finally {
      setLoading(false);
    }
  }, [semester, branch, batch]);

  useEffect(() => {
    loadClusters();
  }, [loadClusters]);

  const handleRunClustering = async () => {
    if (readOnly) return;
    setRunningCluster(true);
    setErrorMsg(null);
    try {
      const parsedBatch = batch.trim() ? Number(batch.trim()) : null;
      const result = await AdminService.triggerIdeaClustering({
        semester,
        branch: branch.trim() || null,
        batch: parsedBatch != null && Number.isFinite(parsedBatch) ? parsedBatch : null,
      });
      setRun(result);
      showToast(
        `AI clustering completed (${result.clusters.length} group${result.clusters.length === 1 ? '' : 's'} found).`,
        'success'
      );
    } catch (err: unknown) {
      const msg = formatUserError(err, 'AI clustering failed.');
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setRunningCluster(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Scope Filters & Run Trigger */}
      <div className="surface-card p-4 flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Semester
            </label>
            <select
              value={semester}
              onChange={(e) => setSemester(Number(e.target.value))}
              className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540] outline-none focus:border-[#0B4D88]"
            >
              {availableSemesters.map((s) => (
                <option key={s} value={s}>
                  Semester {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Department / Branch
            </label>
            {availableBranches.length > 0 ? (
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540] outline-none focus:border-[#0B4D88]"
              >
                <option value="">All Branches</option>
                {availableBranches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                value={branch}
                onChange={(e) => setBranch(e.target.value.toUpperCase())}
                placeholder="All branches (e.g. CSE)"
                className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#0B4D88] w-40"
              />
            )}
          </div>

          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-1">
              Batch
            </label>
            {availableBatches.length > 0 ? (
              <select
                value={batch}
                onChange={(e) => setBatch(e.target.value)}
                className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540] outline-none focus:border-[#0B4D88]"
              >
                <option value="">All Batches</option>
                {availableBatches.map((b) => (
                  <option key={b} value={String(b)}>
                    Batch {b}
                  </option>
                ))}
              </select>
            ) : (
              <input
                type="text"
                inputMode="numeric"
                value={batch}
                onChange={(e) => setBatch(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="All batches"
                className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#0B4D88] w-28"
              />
            )}
          </div>

          <button
            type="button"
            onClick={loadClusters}
            disabled={loading}
            className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>

        {!readOnly && (
          <button
            type="button"
            onClick={handleRunClustering}
            disabled={runningCluster}
            className="btn btn-primary btn-sm disabled:opacity-50"
          >
            {runningCluster ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Clustering cohort...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" strokeWidth={1.6} />
                <span>Run AI clustering</span>
              </>
            )}
          </button>
        )}
      </div>

      {errorMsg && (
        <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--status-danger-bg)] px-4 py-3 text-xs text-[var(--status-danger-text)] flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.6} />
          <span>{errorMsg}</span>
        </div>
      )}

      {loading ? (
        <div className="surface-card rounded-[14px] p-6 space-y-3 text-center">
          <div className="h-5 w-48 mx-auto skeleton-shimmer rounded-[6px]" />
          <div className="h-24 w-full skeleton-shimmer rounded-[10px]" />
        </div>
      ) : run.clusters.length === 0 ? (
        <div className="surface-card rounded-[14px] p-10 text-center space-y-2">
          <Layers className="w-8 h-8 text-[var(--text-muted)] mx-auto" strokeWidth={1.6} />
          <p className="text-sm font-medium text-[var(--text-primary)]">No idea clusters found</p>
          <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto">
            {readOnly
              ? 'No cached clustering run exists yet for this filter.'
              : 'Click Run AI clustering to group teams working on overlapping problem domains.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] px-1">
            <span>
              Showing <strong className="text-[var(--text-primary)]">{run.clusters.length}</strong> similarity
              cluster{run.clusters.length === 1 ? '' : 's'}
              {run.semester ? `, Term ${run.semester}` : ''}
              {run.branch ? `, ${run.branch}` : ''}
            </span>
            {run.createdAt && (
              <span>Last run: {new Date(run.createdAt).toLocaleString()}</span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {run.clusters.map((cluster, idx) => (
              <div
                key={`${cluster.clusterTitle}-${idx}`}
                className="surface-card rounded-[14px] p-4 border-l-4 border-l-[var(--accent)] space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <h4 className="text-[14px] font-medium text-[var(--text-primary)]">
                      {cluster.clusterTitle}
                    </h4>
                    {cluster.sharedTheme && (
                      <div className="text-[11px] font-medium text-[var(--accent)] mt-0.5">
                        Theme: {cluster.sharedTheme}
                      </div>
                    )}
                  </div>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] text-[11px] font-medium inline-flex items-center gap-1 shrink-0">
                    <Users className="w-3 h-3" strokeWidth={1.6} />
                    {cluster.members.length} team{cluster.members.length === 1 ? '' : 's'}
                  </span>
                </div>

                {cluster.similarityNotes && (
                  <p className="text-xs text-slate-600 leading-relaxed bg-slate-50 rounded-lg p-2.5 border border-slate-100">
                    {cluster.similarityNotes}
                  </p>
                )}

                <div className="flex flex-wrap gap-1.5 pt-1">
                  {cluster.members.map((member) => (
                    <button
                      key={`${member.teamId}-${member.teamName}`}
                      type="button"
                      onClick={() => onTeamClick?.(member.teamId)}
                      disabled={!onTeamClick}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
                        onTeamClick
                          ? 'bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#0B4D88] border-[#BFDBFE] cursor-pointer'
                          : 'bg-slate-50 text-[#0A2540] border-slate-200 cursor-default'
                      }`}
                    >
                      <span>{member.teamName || `Team #${member.teamId}`}</span>
                      {member.branch && (
                        <span className="px-1.5 py-0.2 rounded bg-white/80 text-[10px] font-mono text-slate-600">
                          {member.branch}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
