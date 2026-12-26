import { apiClient } from '../lib/apiClient';
import { AttendanceRecord, MeetingLedgerEntry } from '../types';
import { TeamSyncBroadcaster } from './teamSyncBroadcaster';

const teamIdByLedgerCache = new Map<string, number>();
const ledgerVersionCache = new Map<string, number>();
const attendanceVersionCache = new Map<string, number>();

export class LedgerService {
  static async fetchLedger(teamId: number): Promise<MeetingLedgerEntry[]> {
    const [meetingRows, teamDetail] = await Promise.all([
      apiClient.getJson<Record<string, unknown>[]>(`/api/v1/teams/${teamId}/meetings`),
      apiClient
        .getJson<{ roster?: Record<string, unknown>[] }>(`/api/v1/teams/${teamId}`)
        .catch(() => ({ roster: [] })),
    ]);

    const currentMembersMap = new Map<string, { id: string; name: string; usn: string }>();
    const roster = Array.isArray(teamDetail?.roster) ? teamDetail.roster : [];
    for (const r of roster) {
      if (String(r.role ?? '').toUpperCase() === 'MENTOR') continue;
      const uid = String(r.id ?? r.user_id ?? '');
      if (uid) {
        currentMembersMap.set(uid, {
          id: uid,
          name: String(r.full_name ?? 'Student'),
          usn: String(r.usn ?? ''),
        });
      }
    }

    const rows = Array.isArray(meetingRows) ? meetingRows : [];
    const sorted = [...rows].sort(
      (a, b) => Number(b.meeting_number ?? 0) - Number(a.meeting_number ?? 0)
    );

    return sorted.map((raw) => {
      const ledgerId = String(raw.id);
      teamIdByLedgerCache.set(ledgerId, teamId);
      if (raw.version != null) {
        ledgerVersionCache.set(ledgerId, Number(raw.version));
      }

      const rawAttList = Array.isArray(raw.attendance)
        ? (raw.attendance as Record<string, unknown>[])
        : [];
      const attendanceMap = new Map<string, AttendanceRecord>();

      for (const att of rawAttList) {
        const sid = String(att.student_id ?? '');
        if (!sid) continue;
        const memberMeta = currentMembersMap.get(sid);
        const nestedProf = att.profiles as { full_name?: string; usn?: string } | null | undefined;
        if (att.version != null) {
          attendanceVersionCache.set(`${ledgerId}:${sid}`, Number(att.version));
        }
        attendanceMap.set(sid, {
          studentId: sid,
          studentName: nestedProf?.full_name || memberMeta?.name || 'Student',
          usn: nestedProf?.usn || memberMeta?.usn || '',
          isPresent: Boolean(att.is_present),
        });
      }

      return {
        id: ledgerId,
        teamId: String(raw.team_id ?? teamId),
        meetingNumber: Number(raw.meeting_number ?? 1),
        meetingDate: String(raw.meeting_date ?? ''),
        summaryNotes: String(raw.summary_notes ?? ''),
        attendance: Array.from(attendanceMap.values()),
      };
    });
  }

  static async logMeeting(params: {
    teamId: number;
    appointmentId?: number | null;
    meetingDate?: string;
    attendance: Record<string, boolean>;
    summaryNotes?: string;
  }): Promise<void> {
    await apiClient.postJson(`/api/v1/teams/${params.teamId}/meetings`, {
      ...(params.appointmentId != null ? { appointment_id: params.appointmentId } : {}),
      meeting_date: params.meetingDate || new Date().toISOString(),
      summary_notes: params.summaryNotes?.trim() || null,
      attendance: Object.entries(params.attendance).map(([studentId, isPresent]) => ({
        student_id: studentId,
        is_present: Boolean(isPresent),
      })),
    });

    TeamSyncBroadcaster.emit(params.teamId, 'ledger');
  }

  static async setAttendance(params: {
    ledgerId: string;
    studentId: string;
    isPresent: boolean;
    teamId?: number;
  }): Promise<void> {
    const teamId = params.teamId ?? teamIdByLedgerCache.get(params.ledgerId);
    if (!teamId) {
      throw new Error('Team context missing for attendance update.');
    }

    const attKey = `${params.ledgerId}:${params.studentId}`;
    const expectedVersion = attendanceVersionCache.get(attKey);

    const res = await apiClient.postJson<{
      results?: Array<{ status?: string; server_version?: number; error?: string }>;
    }>('/api/v1/sync/push', {
      mutations: [
        {
          client_mutation_id: crypto.randomUUID(),
          op: 'record_attendance',
          ...(expectedVersion ? { expected_version: expectedVersion } : {}),
          payload: {
            team_id: teamId,
            meeting_ledger_id: Number.parseInt(params.ledgerId, 10),
            student_id: params.studentId,
            is_present: params.isPresent,
          },
        },
      ],
    });

    const first = res?.results?.[0];
    if (first && first.status && first.status !== 'applied') {
      throw new Error(first.error || `Attendance update ${first.status}`);
    }
    if (first?.server_version) {
      attendanceVersionCache.set(attKey, Number(first.server_version));
    }

    TeamSyncBroadcaster.emit(teamId, 'ledger');
  }

  static async toggleAttendance(
    meetingId: string,
    studentId: string,
    isPresent: boolean
  ): Promise<void> {
    return this.setAttendance({ ledgerId: meetingId, studentId, isPresent });
  }

  static async updateSummaryNotes(
    ledgerId: string,
    notes: string,
    teamIdOverride?: number
  ): Promise<void> {
    const cleanNotes = notes.trim();
    if (!cleanNotes) return;

    const teamId = teamIdOverride ?? teamIdByLedgerCache.get(ledgerId);
    if (!teamId) {
      throw new Error('Team context missing for meeting note update.');
    }

    let expectedVersion = ledgerVersionCache.get(ledgerId);
    if (!expectedVersion) {
      await this.fetchLedger(teamId);
      expectedVersion = ledgerVersionCache.get(ledgerId) ?? 1;
    }

    const res = await apiClient.postJson<{
      results?: Array<{ status?: string; server_version?: number; error?: string }>;
    }>('/api/v1/sync/push', {
      mutations: [
        {
          client_mutation_id: crypto.randomUUID(),
          op: 'add_meeting_note',
          expected_version: expectedVersion,
          payload: {
            team_id: teamId,
            meeting_ledger_id: Number.parseInt(ledgerId, 10),
            summary_notes: cleanNotes,
          },
        },
      ],
    });

    const first = res?.results?.[0];
    if (first?.server_version) {
      ledgerVersionCache.set(ledgerId, Number(first.server_version));
    }
    if (first && first.status && first.status !== 'applied') {
      throw new Error(first.error || `Meeting note update ${first.status}`);
    }

    TeamSyncBroadcaster.emit(teamId, 'ledger');
  }

  static async fetchRedFlaggedIds(teamId: number): Promise<Set<string>> {
    try {
      const entries = await this.fetchLedger(teamId);
      const absenceCounts = new Map<string, number>();
      for (const entry of entries) {
        for (const att of entry.attendance) {
          if (!att.isPresent) {
            absenceCounts.set(att.studentId, (absenceCounts.get(att.studentId) || 0) + 1);
          }
        }
      }
      const flagged = new Set<string>();
      for (const [sid, count] of absenceCounts.entries()) {
        if (count >= 2) flagged.add(sid);
      }
      return flagged;
    } catch {
      return new Set();
    }
  }
}
