import type { AppointmentModel, FeedbackModel } from '../types';

export const MEET_ME_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

export interface LedgerDateEntry {
  meeting_date?: string | null;
  meetingDate?: string | null;
}

/**
 * Single source of truth for client-side team feedback filtering.
 * Preserves full Supabase audit history while hiding stale or resolved MEET_ME summons:
 * 1. Hidden if any meeting_ledger entry has meeting_date strictly after summons.created_at
 *    (strictly `>`, never same-day `>=`, so a morning meeting never hides an afternoon summons).
 * 2. Hidden if the summons is 7 or more days old.
 */
export function filterTeamFeedback(
  feedbackList: FeedbackModel[],
  ledgerEntries: LedgerDateEntry[],
  nowMs: number = Date.now()
): FeedbackModel[] {
  const ledgerTimestamps: number[] = [];
  for (const entry of ledgerEntries) {
    const raw = entry.meeting_date ?? entry.meetingDate;
    if (!raw) continue;
    const ts = new Date(raw).getTime();
    if (!Number.isNaN(ts)) {
      ledgerTimestamps.push(ts);
    }
  }

  return feedbackList.filter((item) => {
    if (item.feedbackType !== 'MEET_ME') return true;

    const summonsTs = new Date(item.createdAt).getTime();
    if (Number.isNaN(summonsTs)) return true;

    // 1. Hide if 7 or more days old
    if (nowMs - summonsTs >= MEET_ME_EXPIRY_MS) {
      return false;
    }

    // 2. Hide if any meeting_ledger entry is strictly after the summons timestamp
    for (const meetingTs of ledgerTimestamps) {
      if (meetingTs > summonsTs) {
        return false;
      }
    }

    return true;
  });
}

/**
 * Derives the active "Come Meet Me" banner directly from the already-filtered feedback list.
 * Returns null if the team already has an upcoming appointment with status REQUESTED or CONFIRMED.
 */
export function selectActiveMeetMeSummons(
  filteredFeedback: FeedbackModel[],
  upcomingAppointment?: Pick<AppointmentModel, 'status'> | null
): FeedbackModel | null {
  const status = upcomingAppointment?.status;
  if (status === 'REQUESTED' || status === 'CONFIRMED') {
    return null;
  }
  return filteredFeedback.find((f) => f.feedbackType === 'MEET_ME') ?? null;
}
