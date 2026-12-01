import { supabase } from './supabase';
import { MeetingLedgerEntry, AttendanceRecord } from '../types';

export class LedgerService {
  static async fetchLedger(teamId: number): Promise<MeetingLedgerEntry[]> {
    const { data: rows, error } = await supabase
      .from('meeting_ledger')
      .select('*, meeting_attendance(student_id, is_present, profiles(full_name, usn))')
      .eq('team_id', teamId)
      .order('meeting_number', { ascending: false });

    if (error) throw error;

    // Fetch current team members to guarantee newly joined students are included
    const currentMembersMap = new Map<string, { id: string; name: string; usn: string }>();
    try {
      const { data: tmRows } = await supabase
        .from('team_members')
        .select('user_id, profiles(id, full_name, usn)')
        .eq('team_id', teamId);

      for (const r of tmRows || []) {
        const p = (r.profiles as any) || {};
        const uid = (r.user_id || p.id || '').toString();
        if (uid) {
          currentMembersMap.set(uid, {
            id: uid,
            name: p.full_name?.trim() || 'Team Member',
            usn: p.usn?.trim() || '',
          });
        }
      }
    } catch (_) {}

    return (rows || []).map((r: any) => {
      const existingByStudent = new Map<string, AttendanceRecord>();

      for (const a of r.meeting_attendance || []) {
        const studentId = (a.student_id || '').toString();
        if (!studentId || existingByStudent.has(studentId)) continue;

        const p = a.profiles || {};
        const memberInfo = currentMembersMap.get(studentId);

        existingByStudent.set(studentId, {
          studentId,
          studentName: p.full_name?.trim() || memberInfo?.name || 'Student',
          usn: p.usn?.trim() || memberInfo?.usn || '',
          isPresent: a.is_present === true,
        });
      }

      // Merge current team members so newly joined members appear defaulted to present
      const mergedAttendance: AttendanceRecord[] = [];
      for (const cm of currentMembersMap.values()) {
        const existing = existingByStudent.get(cm.id);
        if (existing) {
          mergedAttendance.push(existing);
          existingByStudent.delete(cm.id);
        } else {
          mergedAttendance.push({
            studentId: cm.id,
            studentName: cm.name,
            usn: cm.usn,
            isPresent: true,
          });
        }
      }
      // Include any departed/past members who had explicit attendance records
      for (const leftover of existingByStudent.values()) {
        mergedAttendance.push(leftover);
      }

      return {
        id: r.id.toString(),
        teamId: r.team_id.toString(),
        meetingNumber: Number(r.meeting_number),
        meetingDate: r.meeting_date,
        summaryNotes: r.summary_notes || '',
        attendance: mergedAttendance,
      };
    });
  }

  static async logMeeting(params: {
    teamId: number;
    appointmentId?: number | null;
    meetingDate?: string;
    attendance: Record<string, boolean>; // studentId -> isPresent
    summaryNotes?: string;
  }): Promise<void> {
    const meetingDateIso = params.meetingDate || new Date().toISOString();
    const cleanNotes = params.summaryNotes?.trim() || '';

    const { error: rpcError } = await supabase.rpc('log_mentor_meeting', {
      p_team_id: params.teamId,
      p_appointment_id: params.appointmentId || null,
      p_meeting_date: meetingDateIso,
      p_summary_notes: cleanNotes,
      p_attendance: params.attendance || {},
    });

    if (!rpcError) return;

    const isRpcMissing =
      rpcError.code === 'PGRST202' ||
      rpcError.code === '42883' ||
      rpcError.message?.includes('does not exist');
    if (!isRpcMissing) {
      throw rpcError;
    }

    const { data: last } = await supabase
      .from('meeting_ledger')
      .select('meeting_number')
      .eq('team_id', params.teamId)
      .order('meeting_number', { ascending: false })
      .limit(1)
      .maybeSingle();

    const nextNumber = ((last?.meeting_number as number) || 0) + 1;

    const { data: ledger, error: ledgerError } = await supabase
      .from('meeting_ledger')
      .insert({
        team_id: params.teamId,
        appointment_id: params.appointmentId || null,
        meeting_number: nextNumber,
        meeting_date: meetingDateIso,
        summary_notes: cleanNotes,
      })
      .select('id')
      .single();

    if (ledgerError) throw ledgerError;

    // Guarantee current team members are in the payload
    const attendanceMap = { ...params.attendance };
    try {
      const { data: tmRows } = await supabase
        .from('team_members')
        .select('user_id')
        .eq('team_id', params.teamId);
      for (const r of tmRows || []) {
        if (r.user_id && attendanceMap[r.user_id] === undefined) {
          attendanceMap[r.user_id] = true;
        }
      }
    } catch (_) {}

    const attendanceRows = Object.entries(attendanceMap).map(([studentId, isPresent]) => ({
      meeting_ledger_id: ledger.id,
      student_id: studentId,
      is_present: isPresent,
    }));

    try {
      const { error: attError } = await supabase.from('meeting_attendance').insert(attendanceRows);
      if (attError) throw attError;
    } catch (e) {
      await supabase.from('meeting_ledger').delete().eq('id', ledger.id);
      throw e;
    }
  }

  static async setAttendance(params: {
    ledgerId: string;
    studentId: string;
    isPresent: boolean;
  }): Promise<void> {
    const { error } = await supabase.from('meeting_attendance').upsert(
      {
        meeting_ledger_id: parseInt(params.ledgerId, 10),
        student_id: params.studentId,
        is_present: params.isPresent,
      },
      { onConflict: 'meeting_ledger_id,student_id' }
    );
    if (error) throw error;
  }

  static async toggleAttendance(
    meetingId: string,
    studentId: string,
    isPresent: boolean
  ): Promise<void> {
    return this.setAttendance({ ledgerId: meetingId, studentId, isPresent });
  }

  static async updateSummaryNotes(ledgerId: string, notes: string): Promise<void> {
    const { error } = await supabase
      .from('meeting_ledger')
      .update({ summary_notes: notes })
      .eq('id', parseInt(ledgerId, 10));
    if (error) throw error;
  }

  static async fetchRedFlaggedIds(teamId: number): Promise<Set<string>> {
    try {
      const { data, error } = await supabase
        .from('student_absence_redflags')
        .select('student_id')
        .eq('team_id', teamId)
        .eq('is_marked_red', true);
      if (error) return new Set();
      return new Set((data || []).map((r: any) => String(r.student_id)));
    } catch {
      return new Set();
    }
  }
}
