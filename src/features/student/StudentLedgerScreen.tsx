import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  ClipboardCheck,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  Loader2,
  FileText,
  UserCheck,
} from 'lucide-react';
import { useTeam } from '../../context/TeamContext';
import { LedgerService } from '../../services/ledger.service';
import { supabase } from '../../services/supabase';
import { AttendanceRecord, MeetingLedgerEntry } from '../../types';

export const StudentLedgerScreen: React.FC = () => {
  const { team, mentor } = useTeam();

  const [ledgers, setLedgers] = useState<MeetingLedgerEntry[]>([]);
  const [redFlaggedIds, setRedFlaggedIds] = useState<Set<string>>(new Set());
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);

  const loadLedger = useCallback(async () => {
    if (!team) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [data, redFlags] = await Promise.all([
        LedgerService.fetchLedger(team.id),
        LedgerService.fetchRedFlaggedIds(team.id),
      ]);
      setLedgers(data);
      setRedFlaggedIds(redFlags);
      if (data.length > 0) {
        setExpandedIds((prev) => (prev.size === 0 ? new Set([data[0].id]) : prev));
      }
    } catch (e) {
      console.error('Error loading student ledger:', e);
    } finally {
      setLoading(false);
    }
  }, [team]);

  useEffect(() => {
    loadLedger();

    if (!team) return;
    const ch1 = supabase
      .channel(`realtime:student_ledger_${team.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'meeting_ledger', filter: `team_id=eq.${team.id}` },
        () => loadLedger()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(ch1);
    };
  }, [team, loadLedger]);

  const toggleExpanded = (id: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const overallAttendancePct = useMemo(() => {
    let totalRecords = 0;
    let presentRecords = 0;
    for (const l of ledgers) {
      for (const a of l.attendance || []) {
        totalRecords += 1;
        if (a.isPresent) presentRecords += 1;
      }
    }
    if (totalRecords === 0) return null;
    return Math.round((presentRecords / totalRecords) * 100);
  }, [ledgers]);

  const mentorDisplay = mentor
    ? mentor.fullName.toLowerCase().startsWith('prof')
      ? mentor.fullName
      : `Prof. ${mentor.fullName}`
    : 'Assigned Faculty Mentor';

  return (
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      <div
        className="rounded-2xl p-5 border border-white/90 shadow-sm space-y-4"
        style={{
          background: 'linear-gradient(135deg, rgba(216, 238, 252, 0.92), rgba(232, 245, 254, 0.96))',
        }}
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#2563EB] flex items-center justify-center text-white shadow-xs shrink-0">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-lg font-extrabold text-[#0F172A]">Official Entry Ledger</h1>
                {team?.teamCode && (
                  <span className="px-2 py-0.5 rounded bg-white/90 border border-[#BFDBFE] text-[10.5px] font-bold font-mono text-[#2563EB]">
                    {team.teamCode}
                  </span>
                )}
                <span className="px-2 py-0.5 rounded-full bg-white/80 border border-slate-200 text-[10px] font-bold text-slate-600 uppercase">
                  Read-Only
                </span>
              </div>
              <p className="text-xs text-[#334155] mt-0.5">
                {team?.teamName || 'Team'} · {mentorDisplay}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl bg-white/85 border border-white p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Meetings Logged
            </div>
            <div className="text-2xl font-extrabold text-[#0F172A] mt-0.5">
              {ledgers.length}
            </div>
          </div>

          <div className="rounded-xl bg-white/85 border border-white p-3.5">
            <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1">
              <UserCheck className="w-3.5 h-3.5 text-[#2563EB]" /> Overall Attendance
            </div>
            <div
              className={`text-2xl font-extrabold mt-0.5 ${
                overallAttendancePct === null
                  ? 'text-slate-500'
                  : overallAttendancePct >= 80
                  ? 'text-[#15803D]'
                  : overallAttendancePct >= 60
                  ? 'text-[#B45309]'
                  : 'text-[#BE123C]'
              }`}
            >
              {overallAttendancePct === null ? '—' : `${overallAttendancePct}%`}
            </div>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="surface-card p-12 text-center text-slate-500">
          <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#2563EB] mb-2" />
          <p className="text-xs font-semibold">Loading entry ledger...</p>
        </div>
      ) : ledgers.length === 0 ? (
        <div className="surface-card p-12 text-center space-y-2">
          <FileText className="w-9 h-9 mx-auto text-slate-300" />
          <p className="text-sm font-bold text-[#0A2540]">No meetings logged yet</p>
          <p className="text-xs text-slate-500">
            Your faculty mentor will record session summaries and attendance here after consultations.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {ledgers.map((entry) => {
            const isExpanded = expandedIds.has(entry.id);
            const attendanceList: AttendanceRecord[] = entry.attendance || [];
            const presentCount = attendanceList.filter((a) => a.isPresent).length;
            const totalCount = attendanceList.length;

            return (
              <div
                key={entry.id}
                className="surface-card overflow-hidden border border-[#D6E4EE] transition-all"
              >
                <button
                  type="button"
                  onClick={() => toggleExpanded(entry.id)}
                  className="w-full p-4 flex items-center justify-between gap-3 text-left hover:bg-[#F8FAFC] transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="px-2.5 py-1 rounded-lg bg-[#EFF6FF] text-[#1D63ED] border border-[#BFDBFE] text-xs font-extrabold font-mono shrink-0">
                      Meeting #{entry.meetingNumber}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0A2540]">
                        {new Date(entry.meetingDate).toLocaleDateString([], {
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        })}
                      </div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {entry.summaryNotes?.trim()
                          ? entry.summaryNotes
                          : 'No summary notes recorded for this session.'}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-[#0A2540] text-[11px] font-bold">
                      {presentCount}/{totalCount} present
                    </span>
                    {isExpanded ? (
                      <ChevronUp className="w-4 h-4 text-slate-400" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-slate-400" />
                    )}
                  </div>
                </button>

                {isExpanded && (
                  <div className="px-4 pb-4 pt-2 border-t border-slate-100 space-y-3 bg-[#FBFDFF]">
                    <div className="p-3 rounded-xl bg-[#EFF6FF]/60 border border-[#DBEAFE]">
                      <div className="text-[10.5px] font-bold uppercase tracking-wide text-[#1D63ED] mb-1">
                        Mentor Remarks &amp; Agenda Summary
                      </div>
                      <p className="text-xs text-[#0F172A] leading-relaxed">
                        {entry.summaryNotes?.trim()
                          ? entry.summaryNotes
                          : 'No summary notes recorded for this session.'}
                      </p>
                    </div>

                    <div>
                      <div className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500 mb-2">
                        Recorded Attendance
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {attendanceList.map((a) => {
                          const isLeadMember = a.studentId === team?.leaderId;
                          const isRedFlagged = redFlaggedIds.has(a.studentId);

                          return (
                            <div
                              key={a.studentId}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-semibold ${
                                a.isPresent
                                  ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#15803D]'
                                  : 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
                              }`}
                            >
                              {a.isPresent ? (
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                              ) : (
                                <XCircle className="w-3.5 h-3.5 shrink-0" />
                              )}
                              <span>{a.studentName}</span>
                              {isLeadMember && (
                                <span className="px-1 py-0.2 rounded bg-white/80 text-[9.5px] font-extrabold text-[#1D63ED]">
                                  LEAD
                                </span>
                              )}
                              <span className="text-[10px] font-mono uppercase">
                                ({a.isPresent ? 'Present' : 'Absent'})
                              </span>
                              {isRedFlagged && (
                                <span
                                  title="2 or more absences across meetings"
                                  className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-[#BE123C] text-white text-[9.5px] font-bold"
                                >
                                  <AlertTriangle className="w-2.5 h-2.5" /> 2+ Absences
                                </span>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
