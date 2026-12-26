import { apiClient, ApiError } from '../lib/apiClient';
import { fastCache } from '../utils/cache';
import { SyncSlice, TeamSyncBroadcaster } from './teamSyncBroadcaster';

export interface TeamSyncSnapshot {
  team_updated_at?: string;
  progress_pct?: number;
  max_sync_seq: number;
}

export async function fetchTeamSyncState(teamId: number): Promise<TeamSyncSnapshot | null> {
  try {
    const detail = await apiClient.getJson<{ team?: Record<string, unknown> }>(
      `/api/v1/teams/${teamId}`
    );
    const t = detail?.team;
    if (!t) return null;
    return {
      team_updated_at: t.updated_at ? String(t.updated_at) : undefined,
      progress_pct: Number(t.current_progress_pct ?? 0),
      max_sync_seq: Number(t.sync_seq ?? 0),
    };
  } catch (err) {
    if (err instanceof ApiError && (err.isOffline || err.isForbidden)) {
      return null;
    }
    return null;
  }
}

export function watchTeamSyncState(options: {
  teamId: number;
  slices?: SyncSlice[] | 'all';
  onStaleDetected: (slice?: SyncSlice) => void;
  intervalMs?: number;
}): () => void {
  const { teamId, slices = 'all', onStaleDetected, intervalMs = 30_000 } = options;
  let cancelled = false;
  let lastFingerprint: string | null = null;

  const invalidateSlices = (slice: SyncSlice = 'all') => {
    fastCache.invalidate('sync_snapshot');
    fastCache.invalidate(`team_${teamId}`);
    fastCache.invalidate(`roster_${teamId}`);
    fastCache.invalidate('my_team_');
    if (slice === 'all' || slice === 'contributions') {
      fastCache.invalidate(`contribs_${teamId}`);
      fastCache.invalidate(`contribs_pending_${teamId}`);
    }
    if (slice === 'all' || slice === 'feedback') {
      fastCache.invalidate(`feedback_${teamId}`);
    }
    if (slice === 'all' || slice === 'appointments') {
      fastCache.invalidate('apt_');
    }
    if (slice === 'all' || slice === 'evaluations') {
      fastCache.invalidate(`eval_${teamId}`);
    }
  };

  const checkRemote = async () => {
    if (cancelled) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    try {
      const pull = await apiClient
        .getJson<{ next_seq?: number; records?: Array<{ sync_seq: number }> }>(
          '/api/v1/sync/pull',
          { queryParameters: { since_seq: 0, limit: 25 } }
        )
        .catch(() => null);

      const state = await fetchTeamSyncState(teamId);
      const fingerprint = `${pull?.next_seq ?? ''}|${state?.max_sync_seq ?? ''}|${state?.team_updated_at ?? ''}|${state?.progress_pct ?? ''}`;
      if (lastFingerprint === null) {
        lastFingerprint = fingerprint;
        return;
      }
      if (fingerprint !== lastFingerprint) {
        lastFingerprint = fingerprint;
        invalidateSlices('all');
        onStaleDetected('all');
      }
    } catch {
      // Non-fatal background sync poll failure
    }
  };

  const unsubBroadcaster = TeamSyncBroadcaster.subscribeTeam(teamId, slices, (evt) => {
    if (cancelled) return;
    invalidateSlices(evt.slice);
    onStaleDetected(evt.slice);
  });

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      void checkRemote();
    }
  };

  const onOnline = () => {
    invalidateSlices('all');
    onStaleDetected('all');
  };

  void checkRemote();
  const timer = setInterval(() => void checkRemote(), intervalMs);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
  }

  return () => {
    cancelled = true;
    clearInterval(timer);
    unsubBroadcaster();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onOnline);
    }
  };
}

export function watchMentorSyncState(options: {
  mentorId: string;
  onStaleDetected: () => void;
  intervalMs?: number;
}): () => void {
  const { mentorId, onStaleDetected, intervalMs = 35_000 } = options;
  let cancelled = false;
  let lastSeq: number | null = null;

  const invalidateMentorCaches = () => {
    fastCache.invalidate('sync_snapshot');
    fastCache.invalidate(`mentor_teams_${mentorId}`);
    fastCache.invalidate('apt_');
    fastCache.invalidate('team_directory');
  };

  const checkRemote = async () => {
    if (cancelled) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

    try {
      const pull = await apiClient
        .getJson<{ next_seq?: number }>('/api/v1/sync/pull', {
          queryParameters: { since_seq: 0, limit: 10 },
        })
        .catch(() => null);

      if (pull && typeof pull.next_seq === 'number') {
        if (lastSeq === null) {
          lastSeq = pull.next_seq;
          return;
        }
        if (pull.next_seq !== lastSeq) {
          lastSeq = pull.next_seq;
          invalidateMentorCaches();
          onStaleDetected();
        }
      }
    } catch {
      // Ignore background poll error
    }
  };

  const unsubBroadcaster = TeamSyncBroadcaster.subscribe(() => {
    if (cancelled) return;
    invalidateMentorCaches();
    onStaleDetected();
  });

  const onVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      void checkRemote();
    }
  };

  const onOnline = () => {
    invalidateMentorCaches();
    onStaleDetected();
  };

  void checkRemote();
  const timer = setInterval(() => void checkRemote(), intervalMs);

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange);
  }
  if (typeof window !== 'undefined') {
    window.addEventListener('online', onOnline);
  }

  return () => {
    cancelled = true;
    clearInterval(timer);
    unsubBroadcaster();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange);
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('online', onOnline);
    }
  };
}
