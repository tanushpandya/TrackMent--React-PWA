export type SyncSlice =
  | 'contributions'
  | 'feedback'
  | 'appointments'
  | 'team'
  | 'members'
  | 'evaluations'
  | 'ledger'
  | 'all';

export interface TeamSyncEvent {
  teamId: number;
  slice: SyncSlice;
  source: 'local' | 'push' | 'poll';
  timestamp: number;
}

type SyncListener = (event: TeamSyncEvent) => void;

class TeamSyncBroadcasterImpl {
  private listeners = new Set<SyncListener>();

  subscribe(listener: SyncListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  subscribeTeam(
    teamId: number | null | undefined,
    slices: SyncSlice[] | 'all',
    onInvalidate: (event: TeamSyncEvent) => void
  ): () => void {
    if (!teamId) return () => {};
    return this.subscribe((event) => {
      if (event.teamId !== 0 && event.teamId !== teamId) return;
      if (slices === 'all' || event.slice === 'all' || slices.includes(event.slice)) {
        onInvalidate(event);
      }
    });
  }

  emit(teamId: number, slice: SyncSlice = 'all', source: TeamSyncEvent['source'] = 'local'): void {
    const evt: TeamSyncEvent = {
      teamId,
      slice,
      source,
      timestamp: Date.now(),
    };
    for (const listener of Array.from(this.listeners)) {
      try {
        listener(evt);
      } catch {
        // Isolate subscriber failures so other listeners still refresh
      }
    }
  }
}

export const TeamSyncBroadcaster = new TeamSyncBroadcasterImpl();
