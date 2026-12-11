import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Award,
  CheckCircle2,
  XCircle,
  Clock,
  ExternalLink,
  Mail,
  Send,
  Plus,
  Loader2,
  Paperclip,
  AlertTriangle,
  Pencil,
  Check,
  X,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { useEffectiveEvaluationConfig } from '../../hooks/useEvaluationConfigs';
import { TeamService } from '../../services/team.service';
import { ContributionService } from '../../services/contribution.service';
import { FeedbackService } from '../../services/feedback.service';
import { LedgerService } from '../../services/ledger.service';
import { supabase } from '../../services/supabase';
import {
  TeamModel,
  ProfileModel,
  ContributionModel,
  FeedbackModel,
  TeamEvaluation,
  MeetingLedgerEntry,
  AttendanceRecord,
} from '../../types';
import { CohortMarksDialog } from './CohortMarksDialog';
import { IndividualMemberMarksDialog } from './IndividualMemberMarksDialog';
import { MentorGanttChart } from './MentorGanttChart';
import { TeamReportSubmissionCard } from '../../components/common/TeamReportSubmissionCard';
import { StudentAcademicMarksCard } from '../../components/common/StudentAcademicMarksCard';
import { ContributionDetailSheet } from '../../components/common/ContributionDetailSheet';
import { MentorAiFloatingMascot } from '../../components/mentor/MentorAiFloatingMascot';
import { ProfileViewSheet } from '../../components/common/ProfileViewSheet';
import { sanitizeExternalUrl } from '../../utils/url';
import { formatUserError } from '../../utils/errorSanitizer';
import { matchEvaluationToPhase, resolveMemberEvaluationScore } from '../../utils/phaseMatcher';

export const TeamInformationView: React.FC = () => {
  const [searchParams] = useSearchParams();
  const teamIdParam = searchParams.get('teamId');
  const teamId = teamIdParam ? parseInt(teamIdParam, 10) : null;

  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [team, setTeam] = useState<TeamModel | null>(null);
  const [members, setMembers] = useState<ProfileModel[]>([]);
  const [contributions, setContributions] = useState<ContributionModel[]>([]);
  const [feedback, setFeedback] = useState<FeedbackModel[]>([]);
  const [evaluations, setEvaluations] = useState<TeamEvaluation[]>([]);
  const [ledgerEntries, setLedgerEntries] = useState<MeetingLedgerEntry[]>([]);
  const [redFlaggedIds, setRedFlaggedIds] = useState<Set<string>>(new Set());
  const [isMarksVisible, setIsMarksVisible] = useState(false);
  const [updatingMarksVis, setUpdatingMarksVis] = useState(false);
  const [loading, setLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<'overview' | 'submissions' | 'ledger' | 'gantt'>('overview');
  const [abstractExpanded, setAbstractExpanded] = useState(false);

  // Tab 2: Submissions & Directives state
  const [submissionFilter, setSubmissionFilter] = useState<'all' | 'confirmed' | 'pending' | 'rejected'>('all');
  const [submissionSort, setSubmissionSort] = useState<'date' | 'usn'>('date');
  const [newDirectiveType, setNewDirectiveType] = useState<'COMMENT' | 'THUMBS_UP' | 'MEET_ME'>('COMMENT');
  const [newDirectiveText, setNewDirectiveText] = useState('');
  const [sendEmailFlag, setSendEmailFlag] = useState(true);
  const [isSendingDirective, setIsSendingDirective] = useState(false);

  // Tab 3: Ledger state
  const [isLogMeetingModalOpen, setIsLogMeetingModalOpen] = useState(false);
  const [newMeetingDate, setNewMeetingDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [newMeetingRemarks, setNewMeetingRemarks] = useState('');
  const [newMeetingAttendance, setNewMeetingAttendance] = useState<Record<string, boolean>>({});
  const [isSavingMeeting, setIsSavingMeeting] = useState(false);
  const [togglingAttendanceKey, setTogglingAttendanceKey] = useState<string | null>(null);
  const [editingNoteLedgerId, setEditingNoteLedgerId] = useState<string | null>(null);
  const [draftLedgerNote, setDraftLedgerNote] = useState('');

  // Sheets & Modals
  const [isCohortMarksOpen, setIsCohortMarksOpen] = useState(false);
  const [selectedMemberForMarks, setSelectedMemberForMarks] = useState<ProfileModel | null>(null);
  const [inspectContrib, setInspectContrib] = useState<ContributionModel | null>(null);
  const [inspectProfile, setInspectProfile] = useState<ProfileModel | null>(null);

  const loadAllData = useCallback(async () => {
    if (!teamId) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [teamData, rosterData, contribData, feedbackData, evalData, visData, ledgerData, flags] =
        await Promise.all([
          TeamService.fetchTeamById(teamId),
          TeamService.fetchTeamMembers(teamId),
          ContributionService.fetchForTeam(teamId),
          FeedbackService.fetchTeamFeedback(teamId),
          TeamService.fetchTeamEvaluations(teamId),
          TeamService.fetchMarksVisibility(teamId),
          LedgerService.fetchLedger(teamId),
          LedgerService.fetchRedFlaggedIds(teamId),
        ]);

      setTeam(teamData);
      setMembers(rosterData);
      setContributions(contribData);
      setFeedback(feedbackData);
      setEvaluations(evalData);
      setIsMarksVisible(visData);
      setLedgerEntries(ledgerData);
      setRedFlaggedIds(flags);

      const defaultAtt: Record<string, boolean> = {};
      rosterData.forEach((m: ProfileModel) => {
        defaultAtt[m.id] = true;
      });
      setNewMeetingAttendance(defaultAtt);
    } catch (e) {
      console.error('Error loading team workspace:', e);
      showToast('Failed to load team details', 'error');
    } finally {
      setLoading(false);
    }
  }, [teamId, showToast]);

  useEffect(() => {
    loadAllData();
    if (!teamId) return;

    const channel = supabase
      .channel(`realtime:mentor_team_view_${teamId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'team_evaluations', filter: `team_id=eq.${teamId}` },
        () => loadAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'contributions', filter: `team_id=eq.${teamId}` },
        () => loadAllData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'meeting_ledger', filter: `team_id=eq.${teamId}` },
        () => loadAllData()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [teamId, loadAllData]);

  const handleToggleMarksVisibility = async () => {
    if (!team) return;
    setUpdatingMarksVis(true);
    const nextState = !isMarksVisible;
    try {
      await TeamService.setMarksVisibilityForTeams([team.id], nextState);
      setIsMarksVisible(nextState);
      showToast(
        nextState ? 'Marks are now VISIBLE to this team.' : 'Marks are now HIDDEN from this team.',
        'success'
      );
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not update marks visibility.'), 'error');
    } finally {
      setUpdatingMarksVis(false);
    }
  };

  const handleSendDirective = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!team || !user) return;
    const text = newDirectiveText.trim();
    if (newDirectiveType === 'COMMENT' && !text) {
      showToast('Please enter directive feedback text.', 'error');
      return;
    }

    setIsSendingDirective(true);
    try {
      await FeedbackService.submit({
        teamId: team.id,
        mentorId: user.id,
        feedbackType: newDirectiveType,
        content:
          text ||
          (newDirectiveType === 'MEET_ME'
            ? 'Please schedule a review meeting at the department office.'
            : 'Great work on your latest milestone!'),
        sendEmailNotification: sendEmailFlag,
      });
      setNewDirectiveText('');
      showToast('Directive published to team!', 'success');
      await loadAllData();
    } catch (err: any) {
      showToast(formatUserError(err, 'Failed to publish directive.'), 'error');
    } finally {
      setIsSendingDirective(false);
    }
  };

  const handleOpenMailto = async () => {
    if (!team) return;
    try {
      const emails = await FeedbackService.fetchTeamMenteeEmails(team.id);
      if (emails.length === 0) {
        showToast('No verified student email addresses found for this team.', 'info');
        return;
      }
      const subject = encodeURIComponent(`TrackMent Update — ${team.teamName}`);
      window.location.href = `mailto:?bcc=${encodeURIComponent(emails.join(','))}&subject=${subject}`;
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not fetch team email addresses.'), 'error');
    }
  };

  const handleCreateMeetingLog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!team) return;
    if (!newMeetingRemarks.trim()) {
      showToast('Please enter meeting summary notes.', 'error');
      return;
    }
    setIsSavingMeeting(true);
    try {
      await LedgerService.logMeeting({
        teamId: team.id,
        meetingDate: new Date(newMeetingDate).toISOString(),
        summaryNotes: newMeetingRemarks.trim(),
        attendance: newMeetingAttendance,
      });
      setNewMeetingRemarks('');
      setIsLogMeetingModalOpen(false);
      showToast('Consultation session saved to official ledger!', 'success');
      await loadAllData();
    } catch (err: any) {
      showToast(formatUserError(err, 'Could not log meeting session.'), 'error');
    } finally {
      setIsSavingMeeting(false);
    }
  };

  const handleToggleAttendance = async (ledgerId: string, studentId: string, curr: boolean) => {
    const key = `${ledgerId}_${studentId}`;
    setTogglingAttendanceKey(key);
    try {
      await LedgerService.setAttendance({
        ledgerId,
        studentId,
        isPresent: !curr,
      });
      await loadAllData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not update attendance.'), 'error');
    } finally {
      setTogglingAttendanceKey(null);
    }
  };

  const handleSaveSummaryNote = async (ledgerId: string) => {
    if (!draftLedgerNote.trim()) {
      showToast('Summary notes cannot be empty.', 'error');
      return;
    }
    try {
      await LedgerService.updateSummaryNotes(ledgerId, draftLedgerNote.trim());
      setEditingNoteLedgerId(null);
      showToast('Meeting summary notes saved.', 'success');
      await loadAllData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Failed to save notes.'), 'error');
    }
  };

  const [studentView, setStudentView] = useState(false);

  const { config: evalConfig } = useEffectiveEvaluationConfig({
    branch: team?.branch,
    semester: team?.semester,
    projectCategory: team?.projectCategory,
  });

  const validEvals = useMemo(
    () => evaluations.filter((e) => e.phaseName !== '__MARKS_VISIBILITY__'),
    [evaluations]
  );

  const dynamicPhases = useMemo(
    () =>
      evalConfig.phases.map((phase) => {
        const evalRow = matchEvaluationToPhase(validEvals, phase);
        const max = Number(evalRow?.maxMarks || phase.maxMarks || 0);
        const score = evalRow ? Number(evalRow.totalMarks ?? 0) : null;
        return { phase, evalRow, max, score };
      }),
    [evalConfig.phases, validEvals]
  );

  const totalEarned = dynamicPhases.reduce((s, p) => s + (p.score ?? 0), 0);
  const maxTotal = dynamicPhases.reduce((s, p) => s + p.max, 0);

  const usnByAuthorId = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) map.set(m.id, m.usn || '');
    return map;
  }, [members]);

  const filteredAndSortedContributions = useMemo(() => {
    const list = contributions.filter((c) => {
      if (submissionFilter === 'confirmed') return c.status === 'CONFIRMED';
      if (submissionFilter === 'pending') return c.status === 'PENDING';
      if (submissionFilter === 'rejected') return c.status === 'REJECTED';
      return true;
    });
    return [...list].sort((a, b) => {
      if (submissionSort === 'usn') {
        const uA = usnByAuthorId.get(a.authorId) || a.authorName || '';
        const uB = usnByAuthorId.get(b.authorId) || b.authorName || '';
        return uA.localeCompare(uB);
      }
      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
    });
  }, [contributions, submissionFilter, submissionSort, usnByAuthorId]);

  const verifiedCount = contributions.filter((c) => c.status === 'CONFIRMED').length;

  if (loading && !team) {
    return (
      <div className="py-20 text-center text-slate-500">
        <Loader2 className="w-7 h-7 animate-spin mx-auto text-[#1D63ED] mb-2" />
        <p className="text-xs font-semibold">Loading team workspace...</p>
      </div>
    );
  }

  if (!team) {
    return (
      <div className="max-w-xl mx-auto py-16 text-center space-y-3">
        <p className="text-sm font-bold text-[#0A2540]">Team not found or access restricted.</p>
        <button type="button" onClick={() => navigate('/mentor/dashboard')} className="btn btn-primary btn-sm">
          Back to Mentor Dashboard
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Top Breadcrumb + Hero Header */}
      <div className="surface-card rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => navigate('/mentor/dashboard')}
              className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0A2540] inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Assigned Teams
            </button>
            <span className="px-2 py-0.5 rounded bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D63ED] text-[11px] font-bold font-mono">
              {team.teamCode}
            </span>
            {team.theme && (
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                {team.theme}
              </span>
            )}
            {team.branch && (
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                {team.branch}
              </span>
            )}
          </div>
          <h1 className="text-xl font-bold text-[#0A2540]">{team.teamName}</h1>
          <p className="text-xs text-slate-600">{team.projectTitle}</p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          {/* Student View Toggle Pill */}
          <button
            type="button"
            onClick={() => setStudentView((v) => !v)}
            className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              studentView
                ? 'bg-[#EAF3FA] border-[#0B4D88] text-[#0B4D88]'
                : 'bg-white border-[#D1E2EC] text-[#48647D] hover:border-[#0B4D88]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            <span>Student View: {studentView ? 'ON' : 'OFF'}</span>
          </button>

          {/* Per-Team Marks Visibility Toggle */}
          <button
            type="button"
            disabled={updatingMarksVis}
            onClick={handleToggleMarksVisibility}
            className={`h-9 px-3.5 rounded-lg border text-xs font-semibold inline-flex items-center gap-1.5 transition-colors ${
              isMarksVisible
                ? 'bg-[#E3F3F0] border-[#A9DAD2] text-[#226B60]'
                : 'bg-[#F6EFE2] border-[#E5CE9F] text-[#A67827]'
            }`}
          >
            {isMarksVisible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{isMarksVisible ? 'Marks Visible to Team' : 'Marks Hidden'}</span>
          </button>

          {!studentView && (
            <button
              type="button"
              onClick={() => setIsCohortMarksOpen(true)}
              className="h-9 px-4 rounded-lg bg-[#0B4D88] hover:bg-[#083B68] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Award className="w-3.5 h-3.5" />
              <span>Grade Cohort Marks</span>
            </button>
          )}
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-[#D6E4EE] flex items-center gap-6 overflow-x-auto px-1">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`py-3 text-[13px] whitespace-nowrap border-b-2 transition-colors ${
            activeTab === 'overview'
              ? 'border-[#1D63ED] text-[#1D63ED] font-bold'
              : 'border-transparent text-slate-500 hover:text-[#0A2540] font-medium'
          }`}
        >
          1. Overview &amp; Evaluation
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('submissions')}
          className={`py-3 text-[13px] whitespace-nowrap border-b-2 transition-colors ${
            activeTab === 'submissions'
              ? 'border-[#1D63ED] text-[#1D63ED] font-bold'
              : 'border-transparent text-slate-500 hover:text-[#0A2540] font-medium'
          }`}
        >
          2. Submissions &amp; Directives ({contributions.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ledger')}
          className={`py-3 text-[13px] whitespace-nowrap border-b-2 transition-colors ${
            activeTab === 'ledger'
              ? 'border-[#1D63ED] text-[#1D63ED] font-bold'
              : 'border-transparent text-slate-500 hover:text-[#0A2540] font-medium'
          }`}
        >
          3. Entry Ledger ({ledgerEntries.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('gantt')}
          className={`py-3 text-[13px] whitespace-nowrap border-b-2 transition-colors ${
            activeTab === 'gantt'
              ? 'border-[#1D63ED] text-[#1D63ED] font-bold'
              : 'border-transparent text-slate-500 hover:text-[#0A2540] font-medium'
          }`}
        >
          4. Phase Gantt Timeline
        </button>
      </div>

      {/* ── TAB 1: OVERVIEW & EVALUATION ── */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 7 Cols */}
          <div className="lg:col-span-7 space-y-5">
            <div className="surface-card rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  Project Abstract &amp; Progress ({team.currentProgressPct || 0}%)
                </div>
                <button
                  type="button"
                  onClick={() => setAbstractExpanded(!abstractExpanded)}
                  className="text-xs font-semibold text-[#1D63ED] hover:underline"
                >
                  {abstractExpanded ? 'Show Less' : 'Expand'}
                </button>
              </div>
              <p className={`text-xs text-slate-700 leading-relaxed ${abstractExpanded ? '' : 'line-clamp-3'}`}>
                {team.projectGist || 'No project abstract recorded yet.'}
              </p>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full bg-[#1D63ED] transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, team.currentProgressPct || 0))}%` }}
                />
              </div>
            </div>

            {/* Real Institutional Team Reports (with Signed PDF Viewer) */}
            <TeamReportSubmissionCard team={team} isLeader={false} />
          </div>

          {/* Right 5 Cols: Academic Evaluation & Student Roster */}
          <div className="lg:col-span-5 space-y-5">
            {studentView ? (
              <StudentAcademicMarksCard
                evaluations={evaluations}
                team={team}
                config={evalConfig}
                isMarksVisible={isMarksVisible}
              />
            ) : (
              /* Academic Phase Evaluation Summary */
              <div className="surface-card rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-bold text-[#102F48]">{evalConfig.title}</h3>
                    <p className="text-xs text-[#48647D]">
                      {evalConfig.phases.map((p) => p.shortName || p.name).join(' · ')} CIE scores
                    </p>
                  </div>
                  <span className="px-2.5 py-1 rounded-lg bg-[#EAF3FA] border border-[#B9D4EA] font-mono text-xs font-extrabold text-[#0B4D88]">
                    {totalEarned} / {maxTotal}
                  </span>
                </div>

                <div className="space-y-2">
                  {dynamicPhases.map(({ phase, score, max }) => (
                    <div
                      key={phase.id}
                      className={`p-3 rounded-lg border flex items-center justify-between gap-2 ${
                        score !== null
                          ? 'border-[#A9DAD2] bg-[#E3F3F0]/60'
                          : 'border-slate-200 bg-slate-50/70'
                      }`}
                    >
                      <span className="text-xs font-bold text-[#102F48]">{phase.name}</span>
                      <span
                        className={`font-mono font-bold text-xs shrink-0 ${
                          score !== null ? 'text-[#226B60]' : 'text-slate-400'
                        }`}
                      >
                        {score !== null ? `${score}/${max}` : `Pending (/${max})`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Student Roster & Individual Grading */}
            <div className="surface-card rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[#102F48]">
                  Student Roster ({members.length})
                </h3>
                {!studentView && (
                  <span className="text-[11px] font-semibold text-[#48647D]">Click Grade for per-student rubric</span>
                )}
              </div>

              <div className="divide-y divide-slate-100 border border-[#D1E2EC] rounded-xl overflow-hidden">
                {members.map((m) => {
                  const isLead = m.id === team.leaderId || m.role === 'TEAM_LEAD';
                  let mTotal = 0;
                  let hasScore = false;
                  for (const { evalRow } of dynamicPhases) {
                    const res = resolveMemberEvaluationScore(evalRow, m.id, m.usn);
                    if (res !== null) {
                      mTotal += res.score;
                      hasScore = true;
                    }
                  }
                  const isFlagged = redFlaggedIds.has(m.id);

                  return (
                    <div
                      key={m.id}
                      className="p-3.5 bg-white flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setInspectProfile(m)}
                            className="text-xs font-bold text-[#102F48] hover:text-[#0B4D88] truncate"
                          >
                            {m.fullName}
                          </button>
                          {isLead && (
                            <span className="px-1.5 py-0.2 rounded bg-[#EAF3FA] text-[#0B4D88] text-[9.5px] font-extrabold">
                              LEAD
                            </span>
                          )}
                          {isFlagged && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded bg-[#B34F5C] text-white text-[9.5px] font-bold">
                              <AlertTriangle className="w-2.5 h-2.5" /> 2+ Absences
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[#6E859A] mt-0.5">
                          {m.usn || 'No USN'} {m.branch ? `• ${m.branch}` : ''}{' '}
                          {hasScore ? `• ${mTotal}/${maxTotal}` : ''}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => setInspectProfile(m)}
                          title="Inspect profile & scores"
                          className="h-7 px-2 rounded-md border border-[#D1E2EC] bg-white hover:bg-slate-50 text-slate-600"
                        >
                          <User className="w-3.5 h-3.5" />
                        </button>
                        {!studentView && (
                          <button
                            type="button"
                            onClick={() => setSelectedMemberForMarks(m)}
                            className="h-7 px-2.5 rounded-md bg-[#EAF3FA] hover:bg-blue-100 border border-[#B9D4EA] text-[#0B4D88] text-[11px] font-bold"
                          >
                            Grade
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 2: SUBMISSIONS & DIRECTIVES ── */}
      {activeTab === 'submissions' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left 7 Cols: Team Submissions */}
          <div className="lg:col-span-7 surface-card rounded-xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-[14.5px] font-bold text-[#0A2540]">
                  Team Deliverables &amp; Proof Ledger ({verifiedCount} Verified)
                </h2>
                <p className="text-xs text-slate-500">Click any submission or attachment to inspect proofs</p>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <select
                  value={submissionFilter}
                  onChange={(e) => setSubmissionFilter(e.target.value as any)}
                  className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold"
                >
                  <option value="all">All ({contributions.length})</option>
                  <option value="confirmed">Verified ({verifiedCount})</option>
                  <option value="pending">Pending Review</option>
                  <option value="rejected">Rejected</option>
                </select>
                <select
                  value={submissionSort}
                  onChange={(e) => setSubmissionSort(e.target.value as any)}
                  className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold"
                >
                  <option value="date">Sort: Newest</option>
                  <option value="usn">Sort: Author USN</option>
                </select>
              </div>
            </div>

            {filteredAndSortedContributions.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">No matching deliverables found.</p>
            ) : (
              <div className="space-y-3">
                {filteredAndSortedContributions.map((c) => {
                  const linksList = c.links || c.proof_links || [];
                  const filesList = c.files || [];
                  const authorUsn = usnByAuthorId.get(c.authorId);

                  return (
                    <div
                      key={c.id}
                      className="p-4 rounded-xl border border-[#D6E4EE] bg-white space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <button
                            type="button"
                            onClick={() => setInspectContrib(c)}
                            className="text-xs font-bold text-[#0A2540] hover:text-[#1D63ED] text-left"
                          >
                            {c.title}
                          </button>
                          <div className="text-[11px] text-slate-500 font-mono">
                            By {c.authorName || 'Student'}
                            {authorUsn ? ` (${authorUsn})` : ''} •{' '}
                            {new Date(c.createdAt || Date.now()).toLocaleDateString()}
                          </div>
                        </div>

                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10.5px] font-bold font-mono ${
                            c.status === 'CONFIRMED'
                              ? 'bg-[#ECFDF5] text-[#15803D] border border-[#A7F3D0]'
                              : c.status === 'REJECTED'
                              ? 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]'
                              : 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                          }`}
                        >
                          {c.status === 'CONFIRMED' ? (
                            <CheckCircle2 className="w-3 h-3" />
                          ) : c.status === 'REJECTED' ? (
                            <XCircle className="w-3 h-3" />
                          ) : (
                            <Clock className="w-3 h-3" />
                          )}
                          {c.status}
                        </span>
                      </div>

                      {c.description && <p className="text-xs text-slate-600">{c.description}</p>}

                      {linksList.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {linksList
                            .map((l) => sanitizeExternalUrl(l))
                            .filter((h): h is string => Boolean(h))
                            .map((href, i) => (
                              <a
                                key={i}
                                href={href}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 border border-[#D6E4EE] text-[11px] font-mono text-[#1D63ED]"
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span className="truncate max-w-[180px]">{href}</span>
                              </a>
                            ))}
                        </div>
                      )}

                      {filesList.length > 0 && (
                        <div className="flex flex-wrap gap-1.5">
                          {filesList.map((f) => (
                            <button
                              key={f.id}
                              type="button"
                              onClick={() => setInspectContrib(c)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EFF6FF] border border-[#BFDBFE] text-[11px] font-semibold text-[#1D63ED]"
                            >
                              <Paperclip className="w-3 h-3" />
                              {f.fileName}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Right 5 Cols: Mentor Directives & Email */}
          <div className="lg:col-span-5 surface-card rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h2 className="text-[14.5px] font-bold text-[#0A2540]">Mentor Directives &amp; Feedback</h2>
                <p className="text-xs text-slate-500">Dispatch official guidance and email alerts</p>
              </div>
              <button
                type="button"
                onClick={handleOpenMailto}
                className="h-8 px-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-blue-100 text-[#1D63ED] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Mail className="w-3.5 h-3.5" /> Email Team
              </button>
            </div>

            {!studentView && (
              <form onSubmit={handleSendDirective} className="space-y-3">
                <div className="grid grid-cols-3 gap-1.5">
                  {[
                    { id: 'COMMENT' as const, label: 'Directive' },
                    { id: 'THUMBS_UP' as const, label: 'Endorse' },
                    { id: 'MEET_ME' as const, label: 'Meet Me Call' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewDirectiveType(opt.id)}
                      className={`h-8 rounded-lg border text-xs font-bold ${
                        newDirectiveType === opt.id
                          ? 'bg-[#0B4D88] text-white border-[#0B4D88]'
                          : 'bg-white text-slate-600 border-[#D1E2EC]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <textarea
                  rows={3}
                  value={newDirectiveText}
                  onChange={(e) => setNewDirectiveText(e.target.value)}
                  placeholder="Write mentor feedback, action items, or meeting summons..."
                  className="w-full p-2.5 rounded-lg border border-[#D1E2EC] text-xs outline-none focus:border-[#0B4D88]"
                />

              <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendEmailFlag}
                  onChange={(e) => setSendEmailFlag(e.target.checked)}
                />
                <span>Also send email notification to all team members</span>
              </label>

              <button
                type="submit"
                disabled={isSendingDirective}
                className="w-full h-9 rounded-lg bg-[#1D63ED] hover:bg-[#1752C9] text-white text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isSendingDirective ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                <span>Publish Directive</span>
              </button>
            </form>
            )}

            {/* Feedback History */}
            <div className="space-y-2 pt-2 border-t border-slate-100 max-h-[320px] overflow-y-auto">
              {feedback.length === 0 ? (
                <p className="text-xs text-slate-400 text-center py-4">No directives published yet.</p>
              ) : (
                feedback.map((f) => (
                  <div key={f.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
                    <div className="flex items-center justify-between text-[10.5px]">
                      <span className="font-bold font-mono text-[#1D63ED]">{f.feedbackType}</span>
                      <span className="text-slate-400">
                        {f.createdAt ? new Date(f.createdAt).toLocaleDateString() : ''}
                      </span>
                    </div>
                    <p className="text-xs text-slate-700">{f.content}</p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ── TAB 3: PERSISTENT ENTRY LEDGER ── */}
      {activeTab === 'ledger' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-[15px] font-bold text-[#0A2540]">Official Attendance &amp; Meeting Ledger</h2>
              <p className="text-xs text-slate-500">
                Real-time persisted consultations synced with Supabase Entry Ledger.
              </p>
            </div>
            {!studentView && (
              <button
                type="button"
                onClick={() => setIsLogMeetingModalOpen(true)}
                className="h-9 px-3.5 rounded-lg bg-[#1D63ED] hover:bg-[#1752C9] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" /> Log New Meeting
              </button>
            )}
          </div>

          {ledgerEntries.length === 0 ? (
            <div className="surface-card rounded-xl p-10 text-center text-xs text-slate-500">
              No consultation entries logged for this team yet.
            </div>
          ) : (
            <div className="space-y-4">
              {ledgerEntries.map((entry) => {
                const attendanceList: AttendanceRecord[] = entry.attendance || [];
                const presentCount = attendanceList.filter((a: AttendanceRecord) => a.isPresent).length;
                const totalCount = attendanceList.length;
                const isEditing = editingNoteLedgerId === entry.id;

                return (
                  <div key={entry.id} className="surface-card rounded-xl overflow-hidden">
                    <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2.5">
                        <span className="px-2.5 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-xs font-bold font-mono">
                          Meeting #{entry.meetingNumber}
                        </span>
                        <span className="text-xs font-bold text-[#0A2540]">
                          {new Date(entry.meetingDate).toLocaleDateString()}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded bg-slate-100 text-xs font-semibold text-slate-700">
                        {presentCount}/{totalCount} present
                      </span>
                    </div>

                    <div className="p-5 grid grid-cols-1 lg:grid-cols-12 gap-5">
                      <div className="lg:col-span-6 space-y-2">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold uppercase text-[#1D63ED]">
                            Summary Notes &amp; Directives
                          </span>
                          {!studentView && !isEditing && (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingNoteLedgerId(entry.id);
                                setDraftLedgerNote(entry.summaryNotes || '');
                              }}
                              className="text-xs font-semibold text-[#1D63ED] hover:underline inline-flex items-center gap-1"
                            >
                              <Pencil className="w-3 h-3" /> Edit
                            </button>
                          )}
                        </div>
                        {isEditing ? (
                          <div className="space-y-2">
                            <textarea
                              rows={3}
                              value={draftLedgerNote}
                              onChange={(e) => setDraftLedgerNote(e.target.value)}
                              className="w-full p-2.5 rounded-lg border border-[#1D63ED] text-xs"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingNoteLedgerId(null)}
                                className="h-7 px-2.5 rounded border text-xs font-semibold"
                              >
                                <X className="w-3 h-3 inline" /> Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSaveSummaryNote(entry.id)}
                                className="h-7 px-3 rounded bg-[#1D63ED] text-white text-xs font-semibold"
                              >
                                <Check className="w-3 h-3 inline" /> Save
                              </button>
                            </div>
                          </div>
                        ) : (
                          <p className="text-xs text-slate-700 bg-[#EFF6FF]/40 border border-[#D6E4EE] rounded-xl p-3">
                            {entry.summaryNotes?.trim() || 'No summary notes recorded.'}
                          </p>
                        )}
                      </div>

                      <div className="lg:col-span-6 divide-y divide-slate-100 border border-[#D6E4EE] rounded-xl overflow-hidden">
                        {attendanceList.map((att: AttendanceRecord) => {
                          const key = `${entry.id}_${att.studentId}`;
                          const isFlagged = redFlaggedIds.has(att.studentId);
                          return (
                            <div
                              key={att.studentId}
                              className="px-3.5 py-2 bg-white flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-[#0A2540] truncate flex items-center gap-1.5">
                                  <span>{att.studentName}</span>
                                  {isFlagged && (
                                    <span className="px-1.5 py-0.2 rounded bg-[#BE123C] text-white text-[9px] font-bold">
                                      2+ Absences
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] font-mono text-slate-400">{att.usn}</div>
                              </div>
                              <button
                                type="button"
                                disabled={studentView || togglingAttendanceKey === key}
                                onClick={() => !studentView && handleToggleAttendance(entry.id, att.studentId, att.isPresent)}
                                className={`h-6 px-2.5 rounded text-[11px] font-bold border ${
                                  att.isPresent
                                    ? 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]'
                                    : 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
                                }`}
                              >
                                {att.isPresent ? 'Present' : 'Absent'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── TAB 4: PHASE GANTT TIMELINE ── */}
      {activeTab === 'gantt' && (
        <div className="surface-card rounded-xl p-5">
          <MentorGanttChart
            singleTeam={team}
            singleTeamMembers={members}
            singleTeamContributions={contributions}
          />
        </div>
      )}

      {/* Log Meeting Modal */}
      {isLogMeetingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A2540]/40 backdrop-blur-[2px]">
          <div className="surface-card rounded-xl max-w-lg w-full overflow-hidden shadow-modal">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#102F48]">Log Consultation Meeting</h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setIsLogMeetingModalOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateMeetingLog} className="p-5 space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Meeting Date</label>
                <input
                  type="date"
                  value={newMeetingDate}
                  onChange={(e) => setNewMeetingDate(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Summary Notes *</label>
                <textarea
                  rows={3}
                  required
                  value={newMeetingRemarks}
                  onChange={(e) => setNewMeetingRemarks(e.target.value)}
                  placeholder="Record discussed items, feedback, and next actions..."
                  className="w-full p-2.5 rounded-lg border border-[#D6E4EE] text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Attendance</label>
                <div className="divide-y divide-slate-100 border border-[#D6E4EE] rounded-lg max-h-44 overflow-y-auto">
                  {members.map((m) => {
                    const present = newMeetingAttendance[m.id] ?? true;
                    return (
                      <div key={m.id} className="px-3 py-2 flex items-center justify-between text-xs">
                        <span>{m.fullName}</span>
                        <button
                          type="button"
                          onClick={() =>
                            setNewMeetingAttendance((prev) => ({ ...prev, [m.id]: !present }))
                          }
                          className={`px-2 py-0.5 rounded font-semibold ${
                            present ? 'bg-[#ECFDF5] text-[#15803D]' : 'bg-[#FFF1F2] text-[#BE123C]'
                          }`}
                        >
                          {present ? 'Present' : 'Absent'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsLogMeetingModalOpen(false)}
                  className="h-8 px-3 rounded-lg border text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingMeeting}
                  className="h-8 px-4 rounded-lg bg-[#1D63ED] text-white text-xs font-semibold disabled:opacity-50"
                >
                  {isSavingMeeting ? 'Saving...' : 'Save Session'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Cohort Evaluation Dialog */}
      <CohortMarksDialog
        isOpen={isCohortMarksOpen}
        onClose={() => setIsCohortMarksOpen(false)}
        teamId={team.id}
        teamName={team.teamName}
        team={team}
        members={members}
        evaluations={evaluations}
        onSaved={loadAllData}
      />

      {/* Individual Member Marks Dialog */}
      {selectedMemberForMarks && (
        <IndividualMemberMarksDialog
          isOpen={Boolean(selectedMemberForMarks)}
          onClose={() => setSelectedMemberForMarks(null)}
          teamId={team.id}
          team={team}
          member={selectedMemberForMarks}
          evaluations={evaluations}
          onSaved={loadAllData}
        />
      )}

      {/* Contribution Detail Sheet */}
      <ContributionDetailSheet
        isOpen={Boolean(inspectContrib)}
        onClose={() => setInspectContrib(null)}
        contribution={inspectContrib}
        teamName={team.teamName}
        onDeleted={loadAllData}
      />

      {/* Student Profile Sheet */}
      <ProfileViewSheet
        isOpen={Boolean(inspectProfile)}
        onClose={() => setInspectProfile(null)}
        profile={inspectProfile}
        evaluations={evaluations}
        validatedContributionCount={
          inspectProfile
            ? contributions.filter(
                (c) => c.authorId === inspectProfile.id && c.status === 'CONFIRMED'
              ).length
            : 0
        }
      />

      <MentorAiFloatingMascot />
    </div>
  );
};
