import { supabase } from './supabase';

export interface TeamSyncSnapshot {
  team_updated_at: string | null;
  leader_id: string | null;
  mentor_id: string | null;
  latest_contribution_at: string | null;
  latest_feedback_at: string | null;
  latest_appointment_at: string | null;
  member_count: number;
}

export async function fetchTeamSyncState(teamId: number): Promise<TeamSyncSnapshot | null> {
  const { data, error } = await supabase.rpc('get_team_sync_state', {
    p_team_id: teamId,
  });
  if (error || !data) return null;

  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') return null;
  const rec = row as Record<string, unknown>;

  return {
    team_updated_at: rec.team_updated_at ? String(rec.team_updated_at) : null,
    leader_id: rec.leader_id ? String(rec.leader_id) : null,
    mentor_id: rec.mentor_id ? String(rec.mentor_id) : null,
    latest_contribution_at: rec.latest_contribution_at ? String(rec.latest_contribution_at) : null,
    latest_feedback_at: rec.latest_feedback_at ? String(rec.latest_feedback_at) : null,
    latest_appointment_at: rec.latest_appointment_at ? String(rec.latest_appointment_at) : null,
    member_count: Number(rec.member_count ?? 0),
  };
}

function fingerprintSyncSnapshot(snap: TeamSyncSnapshot): string {
  return [
    snap.team_updated_at ?? '',
    snap.leader_id ?? '',
    snap.mentor_id ?? '',
    snap.latest_contribution_at ?? '',
    snap.latest_feedback_at ?? '',
    snap.latest_appointment_at ?? '',
    String(snap.member_count),
  ].join('|');
}

export function watchTeamSyncState(options: {
  teamId: number;
  onStaleDetected: (snapshot: TeamSyncSnapshot) => void;
  intervalMs?: number;
}): () => void {
  const { teamId, onStaleDetected, intervalMs = 45_000 } = options;
  let lastFingerprint: string | null = null;
  let timerId: number | null = null;
  let disposed = false;

  const checkOnce = async () => {
    if (disposed) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      const snap = await fetchTeamSyncState(teamId);
      if (!snap || disposed) return;
      const fp = fingerprintSyncSnapshot(snap);
      if (lastFingerprint !== null && fp !== lastFingerprint) {
        lastFingerprint = fp;
        onStaleDetected(snap);
      } else {
        lastFingerprint = fp;
      }
    } catch {
      // Non-fatal sync probe
    }
  };

  const startTimer = () => {
    if (timerId !== null) return;
    timerId = window.setInterval(() => {
      void checkOnce();
    }, intervalMs);
  };

  const stopTimer = () => {
    if (timerId !== null) {
      window.clearInterval(timerId);
      timerId = null;
    }
  };

  const handleVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'hidden') {
      stopTimer();
    } else {
      startTimer();
      void checkOnce();
    }
  };

  void checkOnce();
  startTimer();
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  return () => {
    disposed = true;
    stopTimer();
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  };
}
