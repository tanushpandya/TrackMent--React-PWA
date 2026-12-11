import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  Calendar,
  Plus,
  AlertTriangle,
  Loader2,
  UserCheck,
  Pencil,
  Check,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { LedgerService } from '../../services/ledger.service';
import { TeamService } from '../../services/team.service';
import { AppointmentService } from '../../services/appointment.service';
import { AttendanceRecord, MeetingLedgerEntry, ProfileModel, TeamModel } from '../../types';
import { formatUserError } from '../../utils/errorSanitizer';

export const EntryLedgerScreen: React.FC = () => {
  const [searchParams] = useSearchParams();
  const teamIdParam = searchParams.get('teamId');
  const appointmentIdParam = searchParams.get('appointmentId');

  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [mentorTeams, setMentorTeams] = useState<TeamModel[]>([]);
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(
    teamIdParam ? parseInt(teamIdParam, 10) : null
  );

  const [ledgerEntries, setLedgerEntries] = useState<MeetingLedgerEntry[]>([]);
  const [redFlaggedIds, setRedFlaggedIds] = useState<Set<string>>(new Set());
  const [members, setMembers] = useState<ProfileModel[]>([]);
  const [loading, setLoading] = useState(true);

  // Edit summary notes inline
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [draftNoteText, setDraftNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Log meeting modal state
  const [isLogModalOpen, setIsLogModalOpen] = useState(false);
  const [meetingDate, setMeetingDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [summaryNotes, setSummaryNotes] = useState<string>('');
  const [attendanceMap, setAttendanceMap] = useState<Record<string, boolean>>({});
  const [isSubmittingLog, setIsSubmittingLog] = useState(false);
  const [togglingMap, setTogglingMap] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!user) return;
    TeamService.fetchMentorTeams(user.id).then((teams) => {
      setMentorTeams(teams);
      if (!selectedTeamId && teams.length > 0) {
        setSelectedTeamId(teams[0].id);
      }
    });
  }, [user, selectedTeamId]);

  const loadData = useCallback(async () => {
    if (!selectedTeamId) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [entries, roster, flags] = await Promise.all([
        LedgerService.fetchLedger(selectedTeamId),
        TeamService.fetchTeamMembers(selectedTeamId),
        LedgerService.fetchRedFlaggedIds(selectedTeamId),
      ]);
      setLedgerEntries(entries);
      setMembers(roster);
      setRedFlaggedIds(flags);

      const initAtt: Record<string, boolean> = {};
      roster.forEach((m: ProfileModel) => {
        initAtt[m.id] = true;
      });
      setAttendanceMap(initAtt);
    } catch (e) {
      console.error('Error loading ledger:', e);
    } finally {
      setLoading(false);
    }
  }, [selectedTeamId]);

  useEffect(() => {
    loadData();
    if (appointmentIdParam) {
      setIsLogModalOpen(true);
    }
  }, [loadData, appointmentIdParam]);

  const handleToggleAttendance = async (
    ledgerId: string,
    studentId: string,
    currentPresent: boolean
  ) => {
    const key = `${ledgerId}_${studentId}`;
    setTogglingMap((prev) => ({ ...prev, [key]: true }));
    try {
      await LedgerService.setAttendance({
        ledgerId,
        studentId,
        isPresent: !currentPresent,
      });
      await loadData();
      showToast('Attendance updated', 'success');
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not update attendance.'), 'error');
    } finally {
      setTogglingMap((prev) => ({ ...prev, [key]: false }));
    }
  };

  const handleSaveSummaryNote = async (ledgerId: string) => {
    if (!draftNoteText.trim()) {
      showToast('Summary notes cannot be empty.', 'error');
      return;
    }
    setSavingNote(true);
    try {
      await LedgerService.updateSummaryNotes(ledgerId, draftNoteText.trim());
      setEditingNoteId(null);
      showToast('Meeting summary notes updated.', 'success');
      await loadData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not update notes.'), 'error');
    } finally {
      setSavingNote(false);
    }
  };

  const handleLogMeetingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTeamId) return;
    if (!summaryNotes.trim()) {
      showToast('Please enter summary notes / mentor directives.', 'error');
      return;
    }

    setIsSubmittingLog(true);
    try {
      const aptId = appointmentIdParam ? parseInt(appointmentIdParam, 10) : undefined;
      await LedgerService.logMeeting({
        teamId: selectedTeamId,
        appointmentId: aptId,
        meetingDate: new Date(meetingDate).toISOString(),
        summaryNotes: summaryNotes.trim(),
        attendance: attendanceMap,
      });

      if (aptId) {
        await AppointmentService.complete(aptId).catch(() => {});
      }

      showToast('Consultation and attendance successfully logged to ledger!', 'success');
      setIsLogModalOpen(false);
      setSummaryNotes('');
      await loadData();
    } catch (err: any) {
      showToast(formatUserError(err, 'Failed to log consultation.'), 'error');
    } finally {
      setIsSubmittingLog(false);
    }
  };

  const overallAttendancePct = useMemo(() => {
    let total = 0;
    let present = 0;
    for (const l of ledgerEntries) {
      for (const a of l.attendance || []) {
        total += 1;
        if (a.isPresent) present += 1;
      }
    }
    if (total === 0) return null;
    return Math.round((present / total) * 100);
  }, [ledgerEntries]);

  const currentTeam = mentorTeams.find((t) => t.id === selectedTeamId);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Top Header Card */}
      <div className="surface-card rounded-xl p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => navigate('/mentor/dashboard')}
              className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-[#0A2540] text-xs font-semibold inline-flex items-center gap-1 transition-colors"
            >
              <span>← Assigned Teams</span>
            </button>
            <span className="px-2.5 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D63ED] border border-[#BFDBFE] text-xs font-semibold font-mono">
              OFFICIAL LEDGER
            </span>
          </div>
          <h1 className="text-xl font-bold text-[#0A2540] tracking-tight pt-1">
            Official Entry Ledger — {currentTeam?.teamName || 'Team Consultation Records'}
          </h1>
          <p className="text-xs text-slate-500">
            Cryptographically sealed records of student meeting attendance, 2+ absence alerts, and milestone directives.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {mentorTeams.length > 0 && (
            <select
              value={selectedTeamId || ''}
              onChange={(e) => setSelectedTeamId(parseInt(e.target.value, 10))}
              className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540] outline-none focus:border-[#1D63ED]"
            >
              {mentorTeams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.teamName}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={() => setIsLogModalOpen(true)}
            className="h-9 px-3.5 rounded-lg bg-[#1D63ED] hover:bg-[#1752C9] text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Log New Meeting</span>
          </button>
        </div>
      </div>

      {/* Hero Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="surface-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Meetings Logged</div>
          <div className="text-2xl font-extrabold font-mono text-[#0A2540] mt-1">
            {ledgerEntries.length}
          </div>
        </div>
        <div className="surface-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <UserCheck className="w-3.5 h-3.5 text-[#1D63ED]" /> Cohort Attendance
          </div>
          <div
            className={`text-2xl font-extrabold font-mono mt-1 ${
              overallAttendancePct === null
                ? 'text-slate-400'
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
        <div className="surface-card p-4">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5 text-[#BE123C]" /> Absence Red Flags (2+)
          </div>
          <div className="text-2xl font-extrabold font-mono text-[#BE123C] mt-1">
            {redFlaggedIds.size}
          </div>
        </div>
      </div>

      {loading ? (
        <div className="py-20 text-center space-y-2 text-slate-500">
          <Loader2 className="w-8 h-8 animate-spin mx-auto text-[#1D63ED]" />
          <div className="text-sm">Loading ledger records...</div>
        </div>
      ) : ledgerEntries.length === 0 ? (
        <div className="surface-card rounded-xl p-14 text-center space-y-2">
          <Calendar className="w-10 h-10 text-slate-400 mx-auto" />
          <h3 className="text-base font-bold text-[#0A2540]">No Consultations Logged in Ledger Yet</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto">
            Log your first consultation and record attendance for institutional verification.
          </p>
          <button
            type="button"
            onClick={() => setIsLogModalOpen(true)}
            className="h-9 px-4 rounded-lg bg-[#1D63ED] text-white text-xs font-semibold inline-flex items-center gap-1.5 mt-2"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Log Meeting Entry</span>
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {ledgerEntries.map((entry) => {
            const attendanceList: AttendanceRecord[] = entry.attendance || [];
            const presentCount = attendanceList.filter((a: AttendanceRecord) => a.isPresent).length;
            const totalCount = attendanceList.length;
            const allPresent = totalCount > 0 && presentCount === totalCount;
            const isEditingNote = editingNoteId === entry.id;

            return (
              <div key={entry.id} className="surface-card rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-3">
                    <span className="px-2.5 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D63ED] border border-[#BFDBFE] text-xs font-bold font-mono">
                      Meeting #{entry.meetingNumber}
                    </span>
                    <span className="text-[13.5px] font-bold text-[#0A2540]">
                      {new Date(entry.meetingDate).toLocaleDateString(undefined, {
                        weekday: 'short',
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-md text-xs font-semibold border ${
                        allPresent
                          ? 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]'
                          : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                      }`}
                    >
                      {allPresent ? 'All present' : `${presentCount}/${totalCount} present`}
                    </span>
                  </div>
                </div>

                <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
                  {/* Editable Summary & Remarks */}
                  <div className="lg:col-span-7 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#1D63ED]">
                        Mentor Remarks &amp; Action Directives
                      </span>
                      {!isEditingNote && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingNoteId(entry.id);
                            setDraftNoteText(entry.summaryNotes || '');
                          }}
                          className="text-xs font-semibold text-[#1D63ED] hover:underline inline-flex items-center gap-1"
                        >
                          <Pencil className="w-3 h-3" /> Edit Notes
                        </button>
                      )}
                    </div>

                    {isEditingNote ? (
                      <div className="space-y-2">
                        <textarea
                          rows={3}
                          value={draftNoteText}
                          onChange={(e) => setDraftNoteText(e.target.value)}
                          className="w-full p-3 rounded-xl border border-[#1D63ED] bg-white text-[13px] text-[#0A2540] outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            disabled={savingNote}
                            onClick={() => setEditingNoteId(null)}
                            className="h-7 px-3 rounded-md border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-600 inline-flex items-center gap-1"
                          >
                            <X className="w-3 h-3" /> Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingNote}
                            onClick={() => handleSaveSummaryNote(entry.id)}
                            className="h-7 px-3 rounded-md bg-[#1D63ED] text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                          >
                            {savingNote ? (
                              <Loader2 className="w-3 h-3 animate-spin" />
                            ) : (
                              <Check className="w-3 h-3" />
                            )}
                            Save Notes
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p className="text-[13px] text-slate-700 leading-relaxed bg-[#EFF6FF]/40 border border-[#D6E4EE] rounded-xl p-3.5">
                        {entry.summaryNotes?.trim() || 'No summary notes recorded for this session.'}
                      </p>
                    )}
                  </div>

                  {/* Attendance List */}
                  <div className="lg:col-span-5 space-y-2">
                    <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Recorded Attendance ({presentCount}/{totalCount})
                    </div>
                    <div className="divide-y divide-slate-100 border border-[#D6E4EE] rounded-xl overflow-hidden">
                      {attendanceList.map((att: AttendanceRecord) => {
                        const isToggling = togglingMap[`${entry.id}_${att.studentId}`];
                        const isRedFlagged = redFlaggedIds.has(att.studentId);
                        return (
                          <div
                            key={att.studentId}
                            className="px-4 py-2.5 bg-white flex items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="text-[13px] font-semibold text-[#0A2540] truncate flex items-center gap-1.5">
                                <span>{att.studentName}</span>
                                {isRedFlagged && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-[#BE123C] text-white text-[9.5px] font-bold">
                                    <AlertTriangle className="w-2.5 h-2.5" /> 2+ Absences
                                  </span>
                                )}
                              </div>
                              <div className="text-xs text-slate-500 font-mono">{att.usn}</div>
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span
                                className={`text-xs font-semibold ${
                                  att.isPresent ? 'text-[#15803D]' : 'text-[#BE123C]'
                                }`}
                              >
                                {att.isPresent ? 'Present' : 'Absent'}
                              </span>
                              <button
                                type="button"
                                disabled={isToggling}
                                onClick={() => handleToggleAttendance(entry.id, att.studentId, att.isPresent)}
                                className={`w-10 h-5 rounded-full p-0.5 flex items-center cursor-pointer transition-colors ${
                                  att.isPresent ? 'bg-[#15803D]' : 'bg-slate-300'
                                }`}
                              >
                                <span
                                  className={`w-4 h-4 rounded-full bg-white shadow-xs transition-transform duration-200 ${
                                    att.isPresent ? 'translate-x-5' : 'translate-x-0'
                                  }`}
                                />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Log Meeting Modal */}
      {isLogModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A2540]/40 backdrop-blur-[2px]">
          <div className="surface-card rounded-xl max-w-lg w-full overflow-hidden shadow-modal">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#0A2540]">Log Consultation Meeting</h3>
              <button type="button" onClick={() => setIsLogModalOpen(false)} aria-label="Close modal" className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleLogMeetingSubmit} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Meeting Date</label>
                <input
                  type="date"
                  value={meetingDate}
                  onChange={(e) => setMeetingDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Summary Notes &amp; Directives *
                </label>
                <textarea
                  rows={4}
                  value={summaryNotes}
                  onChange={(e) => setSummaryNotes(e.target.value)}
                  placeholder="Record discussed topics, milestone feedback, and next deliverables..."
                  className="w-full p-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Student Member Attendance
                </label>
                <div className="divide-y divide-slate-100 border border-[#D6E4EE] rounded-xl overflow-hidden max-h-48 overflow-y-auto">
                  {members.map((m) => {
                    const isPresent = attendanceMap[m.id] ?? true;
                    return (
                      <div key={m.id} className="px-3.5 py-2 bg-white flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[#0A2540] truncate">{m.fullName}</div>
                          <div className="text-[11px] text-slate-400 font-mono">{m.usn}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setAttendanceMap((prev) => ({ ...prev, [m.id]: !isPresent }))}
                          className={`h-6 px-2.5 rounded text-[11px] font-semibold border transition-colors inline-flex items-center gap-1 ${
                            isPresent
                              ? 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]'
                              : 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
                          }`}
                        >
                          {isPresent ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span>Present</span>
                            </>
                          ) : (
                            <>
                              <X className="w-3 h-3" />
                              <span>Absent</span>
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsLogModalOpen(false)}
                  className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingLog}
                  className="h-8 px-4 rounded-lg bg-[#1D63ED] text-white text-xs font-semibold hover:bg-[#1752C9] disabled:opacity-50"
                >
                  {isSubmittingLog ? 'Saving...' : 'Save to Ledger'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
