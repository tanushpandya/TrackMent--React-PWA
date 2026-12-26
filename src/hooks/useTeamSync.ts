import { useEffect, useRef } from 'react';
import { watchMentorSyncState, watchTeamSyncState } from '../services/realtimeSync';
import { SyncSlice } from '../services/teamSyncBroadcaster';

export function useTeamSyncSubscription(
  teamId: number | null | undefined,
  slices: SyncSlice[] | 'all',
  onUpdate: () => void,
  intervalMs = 30_000
): void {
  const callbackRef = useRef(onUpdate);
  callbackRef.current = onUpdate;

  const sliceKey = Array.isArray(slices) ? slices.join(',') : slices;

  useEffect(() => {
    if (!teamId || teamId <= 0) return;
    const parsedSlices: SyncSlice[] | 'all' =
      sliceKey === 'all' ? 'all' : (sliceKey.split(',').filter(Boolean) as SyncSlice[]);

    return watchTeamSyncState({
      teamId,
      slices: parsedSlices,
      onStaleDetected: () => callbackRef.current(),
      intervalMs,
    });
  }, [teamId, sliceKey, intervalMs]);
}

export function useMentorSyncSubscription(
  mentorId: string | null | undefined,
  onUpdate: () => void,
  intervalMs = 35_000
): void {
  const callbackRef = useRef(onUpdate);
  callbackRef.current = onUpdate;

  useEffect(() => {
    if (!mentorId) return;
    return watchMentorSyncState({
      mentorId,
      onStaleDetected: () => callbackRef.current(),
      intervalMs,
    });
  }, [mentorId, intervalMs]);
}
