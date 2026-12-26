import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  Calendar,
  Megaphone,
  ArrowUpDown,
  Loader2,
  RefreshCw,
  Award,
  Filter,
  FolderArchive,
  Layers,
  X,
  CheckCircle2,
  XCircle,
  Clock,
  Inbox,
  Eye,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import { useIsMobile } from '../../hooks/useBreakpoint';
import { TeamService } from '../../services/team.service';
import { AppointmentService } from '../../services/appointment.service';
import { FeedbackService } from '../../services/feedback.service';
import { useMentorSyncSubscription } from '../../hooks/useTeamSync';
import {
  TeamModel,
  TeamDirectoryEntry,
  MentorRequestModel,
  AppointmentModel,
  ProfileModel,
  TeamEvaluation,
} from '../../types';
import { useEvaluationConfigs } from '../../hooks/useEvaluationConfigs';
import { pickBestMatch } from '../../types/evaluationConfig';
import { matchEvaluationToPhase } from '../../utils/phaseMatcher';
import { Modal } from '../../components/common/Modal';
import { ExtractMarksDialog } from './ExtractMarksDialog';
import { ExportSubmissionsDialog } from './ExportSubmissionsDialog';
import { IdeaClustersPanel } from '../../components/admin/IdeaClustersPanel';
import { MentorGanttChart } from './MentorGanttChart';
import {
  AssignedTeamsDialog,
  MentorTeamSortOption,
} from '../../components/mentor/AssignedTeamsDialog';
import { TeamInspectionSheet } from '../../components/mentor/TeamInspectionSheet';
import { MentorAiFloatingMascot } from '../../components/mentor/MentorAiFloatingMascot';
import {
  RollNumber,
  SearchExpandBar,
  SegmentedTabPill,
  TactileSwitch,
} from '../../components/common/MotionPrimitives';
import {
  EmptyStateView,
  NoSearchResultsView,
  SkeletonDashboard,
} from '../../components/common/StateViews';
import { formatUserError } from '../../utils/errorSanitizer';

export const MentorDashboard: React.FC = () => {
  const { user } = useAuth();
  const { isFeatureEnabled } = useBootstrap();
  const { showToast } = useToast();
  const isMobile = useIsMobile();
  const navigate = useNavigate();

  const [teams, setTeams] = useState<TeamModel[]>([]);
  const [rostersByTeam, setRostersByTeam] = useState<Record<number, ProfileModel[]>>({});
  const [evalsByTeam, setEvalsByTeam] = useState<Record<number, TeamEvaluation[]>>({});
  const [incomingRequests, setIncomingRequests] = useState<MentorRequestModel[]>([]);
  const [pendingAppointments, setPendingAppointments] = useState<AppointmentModel[]>([]);
  const [confirmedAppointments, setConfirmedAppointments] = useState<AppointmentModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [actingRequestId, setActingRequestId] = useState<number | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTrack, setSelectedTrack] = useState('ALL');
  const [sortBy, setSortBy] = useState<MentorTeamSortOption>('nameAsc');
  const [viewMode, setViewMode] = useState<'table' | 'card' | 'gantt'>(() =>
    typeof window !== 'undefined' && window.innerWidth < 768 ? 'card' : 'table'
  );
  const [selectedGanttTeamId, setSelectedGanttTeamId] = useState<number | undefined>(undefined);
  const [inspectEntry, setInspectEntry] = useState<TeamDirectoryEntry | null>(null);

  useEffect(() => {
    if (isMobile && viewMode === 'table') {
      setViewMode('card');
    }
  }, [isMobile, viewMode]);

  // Scoped evaluation configurations
  const { data: allEvalConfigs = [] } = useEvaluationConfigs();

  // Marks visibility
  const [isMarksVisible, setIsMarksVisible] = useState(false);
  const [updatingMarksVis, setUpdatingMarksVis] = useState(false);

  // Modals
  const [isAssignedTeamsOpen, setIsAssignedTeamsOpen] = useState(false);
  const [isBroadcastOpen, setIsBroadcastOpen] = useState(false);
  const [broadcastCategory, setBroadcastCategory] = useState('General Notice');
  const [broadcastSubject, setBroadcastSubject] = useState('');
  const [broadcastMessage, setBroadcastMessage] = useState('');
  const [recipientCount, setRecipientCount] = useState<number | null>(null);
  const [isBroadcasting, setIsBroadcasting] = useState(false);
  const [isExtractMarksOpen, setIsExtractMarksOpen] = useState(false);
  const [isExportZipOpen, setIsExportZipOpen] = useState(false);
  const [isSimilarIdeasOpen, setIsSimilarIdeasOpen] = useState(false);

  const loadDashboardData = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      const [mentorTeams, requests, pendingApts, confirmedApts] = await Promise.all([
        TeamService.fetchMentorTeams(user.id),
        TeamService.fetchIncomingMentorRequests(user.id),
        AppointmentService.fetchPendingForMentor(user.id),
        AppointmentService.fetchConfirmedForMentor(user.id),
      ]);

      setTeams(mentorTeams);
      setIncomingRequests(requests);
      setPendingAppointments(pendingApts);
      setConfirmedAppointments(confirmedApts);

      const teamIds = mentorTeams.map((t) => t.id);
      if (teamIds.length > 0) {
        const [rosters, evals, vis] = await Promise.all([
          TeamService.fetchBatchRosters(teamIds),
          TeamService.fetchBatchTeamEvaluations(teamIds),
          TeamService.fetchMarksVisibility(teamIds[0]),
        ]);
        setRostersByTeam(rosters);
        setEvalsByTeam(evals);
        setIsMarksVisible(vis);
      } else {
        setRostersByTeam({});
        setEvalsByTeam({});
        setIsMarksVisible(false);
      }
    } catch (e) {
      console.error('Failed to load mentor dashboard data:', e);
      showToast('Could not load dashboard data', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  useMentorSyncSubscription(user?.id, loadDashboardData);

  // Resolve real student email recipient count when broadcast modal opens
  useEffect(() => {
    if (!isBroadcastOpen || teams.length === 0) {
      if (!isBroadcastOpen) setRecipientCount(null);
      return;
    }
    let active = true;
    FeedbackService.fetchAllMenteesEmailsForTeams(teams.map((t) => t.id))
      .then((emails) => {
        if (active) setRecipientCount(emails.length);
      })
      .catch(() => {
        if (active) setRecipientCount(null);
      });
    return () => {
      active = false;
    };
  }, [isBroadcastOpen, teams]);

  const handleRespondToMentorRequest = async (requestId: number, accept: boolean) => {
    setActingRequestId(requestId);
    try {
      await TeamService.respondToMentorRequest(requestId, accept);
      showToast(
        accept ? 'Mentorship request accepted!' : 'Mentorship request declined.',
        accept ? 'success' : 'info'
      );
      await loadDashboardData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not process mentorship request.'), 'error');
    } finally {
      setActingRequestId(null);
    }
  };

  const handleToggleMarksVisibility = async () => {
    if (teams.length === 0) return;
    setUpdatingMarksVis(true);
    const nextState = !isMarksVisible;
    try {
      await TeamService.setMarksVisibilityForTeams(
        teams.map((t) => t.id),
        nextState
      );
      setIsMarksVisible(nextState);
      showToast(
        nextState
          ? 'Marks are now VISIBLE to students for all your assigned teams!'
          : 'Marks are now HIDDEN from students.',
        'success'
      );
    } catch (e: any) {
      showToast(formatUserError(e, 'Failed to update marks visibility.'), 'error');
    } finally {
      setUpdatingMarksVis(false);
    }
  };

  const handleSendBroadcast = async () => {
    if (!broadcastSubject.trim()) {
      showToast('Please enter an announcement subject.', 'error');
      return;
    }
    if (!broadcastMessage.trim()) {
      showToast('Please enter a message for the broadcast.', 'error');
      return;
    }
    if (!user) return;

    setIsBroadcasting(true);
    try {
      await FeedbackService.sendBroadcastNotice({
        teamIds: teams.map((t) => t.id),
        mentorId: user.id,
        subject: broadcastSubject.trim(),
        message: broadcastMessage.trim(),
        category: broadcastCategory,
      });

      showToast(`Broadcast notice sent across ${teams.length} assigned teams.`, 'success');
      setBroadcastSubject('');
      setBroadcastMessage('');
      setIsBroadcastOpen(false);
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not send broadcast.'), 'error');
    } finally {
      setIsBroadcasting(false);
    }
  };

  const getLeaderForTeam = useCallback(
    (team: TeamModel): ProfileModel | undefined => {
      const roster = rostersByTeam[team.id] || [];
      return roster.find((m) => m.id === team.leaderId || m.role === 'TEAM_LEAD') || roster[0];
    },
    [rostersByTeam]
  );

  const uniqueTracks = useMemo(
    () => Array.from(new Set(teams.map((t) => t.theme || '').filter(Boolean))),
    [teams]
  );

  const sortedTeams = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    const filtered = teams.filter((t) => {
      const roster = rostersByTeam[t.id] || [];
      const matchesRoster = roster.some(
        (m) =>
          m.fullName.toLowerCase().includes(q) ||
          (m.usn || '').toLowerCase().includes(q)
      );
      const matchesSearch =
        !q ||
        t.teamName.toLowerCase().includes(q) ||
        t.teamCode.toLowerCase().includes(q) ||
        t.projectTitle.toLowerCase().includes(q) ||
        (t.theme && t.theme.toLowerCase().includes(q)) ||
        (t.branch && t.branch.toLowerCase().includes(q)) ||
        matchesRoster;

      const matchesTrack = selectedTrack === 'ALL' || t.theme === selectedTrack;
      return matchesSearch && matchesTrack;
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'nameAsc':
          return a.teamName.localeCompare(b.teamName);
        case 'nameDesc':
          return b.teamName.localeCompare(a.teamName);
        case 'leaderAsc': {
          const leadA = getLeaderForTeam(a)?.fullName || a.teamName;
          const leadB = getLeaderForTeam(b)?.fullName || b.teamName;
          return leadA.localeCompare(leadB);
        }
        case 'progressDesc':
          return (b.currentProgressPct || 0) - (a.currentProgressPct || 0);
        case 'progressAsc':
          return (a.currentProgressPct || 0) - (b.currentProgressPct || 0);
        case 'mostRecent':
        default:
          return b.id - a.id;
      }
    });
  }, [teams, rostersByTeam, searchQuery, selectedTrack, sortBy, getLeaderForTeam]);

  const avgCohortProgress =
    teams.length > 0
      ? Math.round(
          teams.reduce((acc, t) => acc + (t.currentProgressPct || 0), 0) / teams.length
        )
      : 0;

  const nextConfirmedMeeting = useMemo(() => {
    const upcoming = [...confirmedAppointments]
      .filter((a) => new Date(a.confirmedSlot || a.requestedSlot).getTime() >= Date.now() - 30 * 60 * 1000)
      .sort(
        (a, b) =>
          new Date(a.confirmedSlot || a.requestedSlot).getTime() -
          new Date(b.confirmedSlot || b.requestedSlot).getTime()
      );
    return upcoming[0] || null;
  }, [confirmedAppointments]);

  const nextMeetingTeam = nextConfirmedMeeting
    ? teams.find((t) => t.id === nextConfirmedMeeting.teamId)
    : undefined;

  if (loading && teams.length === 0) {
    return <SkeletonDashboard />;
  }

  const searchCandidates = teams.flatMap((t) =>
    [t.teamName, t.teamCode, t.projectTitle].filter(Boolean)
  );

  return (
    <div className="space-y-5 pb-16">
      {/* 2-col Mobile / 4-col Desktop KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="surface-card rounded-[14px] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Assigned teams
              </div>
              <div className="mt-1.5 flex items-baseline gap-2.5 flex-wrap">
                <RollNumber
                  value={teams.length}
                  className="text-2xl sm:text-[28px] font-medium font-mono text-[var(--text-primary)] tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => setIsAssignedTeamsOpen(true)}
                  className="text-xs font-medium text-[var(--accent)] hover:underline"
                >
                  Directory
                </button>
              </div>
            </div>
            <div className="w-8 h-8 rounded-[8px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] hidden sm:flex items-center justify-center shrink-0">
              <Users className="w-4 h-4" strokeWidth={1.6} />
            </div>
          </div>
          <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs gap-2">
            <span className="text-[var(--text-muted)]">Active cohort</span>
            <button
              type="button"
              onClick={() => navigate('/mentor/add-team')}
              className="font-medium text-[var(--accent)] hover:underline"
            >
              Add team
            </button>
          </div>
        </div>

        <div className="surface-card rounded-[14px] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Pending meetings
              </div>
              <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                <RollNumber
                  value={pendingAppointments.length}
                  className="text-2xl sm:text-[28px] font-medium font-mono text-[var(--text-primary)] tabular-nums"
                />
                <span className="px-2 py-0.5 rounded-[6px] bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] border border-[var(--border-subtle)] text-[11px] font-medium font-mono">
                  {pendingAppointments.length} req
                </span>
              </div>
            </div>
            <div className="w-8 h-8 rounded-[8px] bg-[var(--status-confirmed-bg)] border border-[var(--border-subtle)] text-[var(--status-confirmed-text)] hidden sm:flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" strokeWidth={1.6} />
            </div>
          </div>
          <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs gap-2">
            <span className="text-[var(--text-muted)] truncate">Consultation queue</span>
            <button
              type="button"
              onClick={() => navigate('/mentor/queue-monitor')}
              className="font-medium text-[var(--accent)] hover:underline"
            >
              Scheduler
            </button>
          </div>
        </div>

        <div className="surface-card rounded-[14px] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Cohort progress
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                <RollNumber
                  value={`${avgCohortProgress}%`}
                  className="text-2xl sm:text-[28px] font-medium font-mono text-[var(--text-primary)] tabular-nums"
                />
                <span className="text-xs text-[var(--text-muted)]">
                  {teams.length} {teams.length === 1 ? 'team' : 'teams'}
                </span>
              </div>
            </div>
            <div className="w-8 h-8 rounded-[8px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] hidden sm:flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" strokeWidth={1.6} />
            </div>
          </div>
          <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs gap-2">
            <span className="text-[var(--text-muted)]">Rubric scores</span>
            <button
              type="button"
              onClick={() => setIsExtractMarksOpen(true)}
              className="font-medium text-[var(--accent)] hover:underline"
            >
              Export marks
            </button>
          </div>
        </div>

        <div className="surface-card rounded-[14px] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Marks visibility
              </div>
              <div className="mt-1 text-xs text-[var(--text-secondary)]">
                Student view:{' '}
                <strong
                  className={`font-medium ${
                    isMarksVisible
                      ? 'text-[var(--status-confirmed-text)]'
                      : 'text-[var(--status-pending-text)]'
                  }`}
                >
                  {isMarksVisible ? 'Released' : 'Hidden'}
                </strong>
              </div>
            </div>
            <TactileSwitch
              checked={isMarksVisible}
              onChange={() => {
                void handleToggleMarksVisibility();
              }}
              disabled={updatingMarksVis || teams.length === 0}
              ariaLabel="Toggle student marks visibility"
            />
          </div>
          <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs gap-2">
            <span className="text-[var(--text-muted)]">All teams</span>
            <button
              type="button"
              disabled={teams.length === 0}
              onClick={() => setIsBroadcastOpen(true)}
              className="font-medium text-[var(--accent)] hover:underline inline-flex items-center gap-1 disabled:opacity-50"
            >
              <Megaphone className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>Broadcast notice</span>
            </button>
          </div>
        </div>
      </div>

      {/* Next Scheduled Meeting Banner (if confirmed meeting exists) */}
      {nextConfirmedMeeting && (
        <div className="surface-card p-4 border-l-4 border-l-[#15803D] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-[#15803D] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wide text-[#15803D]">
                Next Scheduled Consultation
              </div>
              <div className="text-xs font-bold text-[#0A2540] truncate">
                {nextMeetingTeam?.teamName || nextConfirmedMeeting.teamName || `Team #${nextConfirmedMeeting.teamId}`} ·{' '}
                {new Date(nextConfirmedMeeting.confirmedSlot || nextConfirmedMeeting.requestedSlot).toLocaleString([], {
                  weekday: 'short',
                  month: 'short',
                  day: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </div>
              {nextConfirmedMeeting.agenda && (
                <div className="text-[11px] text-slate-500 truncate">{nextConfirmedMeeting.agenda}</div>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() =>
                navigate(
                  `/mentor/ledger?teamId=${nextConfirmedMeeting.teamId}&appointmentId=${nextConfirmedMeeting.id}`
                )
              }
              className="h-8 px-3 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-semibold"
            >
              Log Attendance &amp; Notes
            </button>
            <button
              type="button"
              onClick={() => navigate('/mentor/queue-monitor')}
              className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700"
            >
              Queue
            </button>
          </div>
        </div>
      )}

      {/* Incoming Mentorship Requests */}
      {incomingRequests.length > 0 && (
        <div className="surface-card p-5 border border-[#BFDBFE] bg-[#F8FBFF] space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Inbox className="w-4 h-4 text-[#1D63ED]" />
              <h2 className="text-[14px] font-bold text-[#0A2540]">
                Incoming Mentorship Requests ({incomingRequests.length})
              </h2>
            </div>
            <span className="text-[11px] font-semibold text-[#1D63ED]">Action Required</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {incomingRequests.map((req) => {
              const acting = actingRequestId === req.id;
              return (
                <div
                  key={req.id}
                  className="p-4 rounded-xl bg-white border border-[#D6E4EE] flex flex-col justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="font-bold text-xs text-[#0A2540]">
                        {req.teamName || `Team #${req.teamId}`}
                      </span>
                      {req.teamCode && (
                        <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10px] font-bold font-mono">
                          {req.teamCode}
                        </span>
                      )}
                    </div>
                    {req.projectTitle && (
                      <div className="text-xs font-semibold text-slate-700">{req.projectTitle}</div>
                    )}
                    <div className="text-[11px] text-slate-500">
                      {req.leaderName ? `Lead: ${req.leaderName}` : ''}
                      {req.leaderUsn ? ` (${req.leaderUsn})` : ''}
                      {req.branch ? ` · ${req.branch}` : ''}
                      {req.theme ? ` · ${req.theme}` : ''}
                    </div>
                    {req.message && (
                      <p className="text-xs text-slate-600 bg-slate-50 p-2 rounded-lg border border-slate-100 mt-1">
                        "{req.message}"
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => handleRespondToMentorRequest(req.id, false)}
                      className="h-8 px-3 rounded-lg border border-[#FECDD3] bg-white hover:bg-[#FFF1F2] text-[#BE123C] text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" /> Decline
                    </button>
                    <button
                      type="button"
                      disabled={acting}
                      onClick={() => handleRespondToMentorRequest(req.id, true)}
                      className="h-8 px-3.5 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                    >
                      {acting ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      Accept Team
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Global Search + Track & Sort Filter Bar */}
      <div className="surface-card rounded-[14px] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <SearchExpandBar
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Filter teams, code, leader name, USN, project or branch..."
        />

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <Filter className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
            <select
              value={selectedTrack}
              onChange={(e) => setSelectedTrack(e.target.value)}
              className="h-9 px-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-xs font-medium text-[var(--text-primary)] outline-none"
            >
              <option value="ALL">All tracks</option>
              {uniqueTracks.map((tr) => (
                <option key={tr} value={tr}>
                  {tr}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <ArrowUpDown className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as MentorTeamSortOption)}
              className="h-9 px-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-xs font-medium text-[var(--text-primary)] outline-none"
            >
              <option value="nameAsc">Team name (A–Z)</option>
              <option value="nameDesc">Team name (Z–A)</option>
              <option value="leaderAsc">Leader name (A–Z)</option>
              <option value="progressDesc">Progress (High–Low)</option>
              <option value="progressAsc">Progress (Low–High)</option>
              <option value="mostRecent">Most recent</option>
            </select>
          </div>

          <SegmentedTabPill
            ariaLabel="Team view mode"
            activeId={viewMode}
            onChange={(id) => setViewMode(id as 'card' | 'table' | 'gantt')}
            items={[
              { id: 'card', label: 'Cards' },
              { id: 'table', label: 'Listing' },
              { id: 'gantt', label: 'Gantt' },
            ]}
          />

          {isFeatureEnabled('idea_clustering', true) && (
            <button
              type="button"
              onClick={() => setIsSimilarIdeasOpen(true)}
              className="btn btn-sm"
            >
              <Layers className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
              <span>Similar ideas</span>
            </button>
          )}

          {isFeatureEnabled('bulk_export', true) && (
            <button
              type="button"
              disabled={teams.length === 0}
              onClick={() => setIsExportZipOpen(true)}
              className="btn btn-sm"
            >
              <FolderArchive className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={1.6} />
              <span>Export</span>
            </button>
          )}

          <button
            type="button"
            onClick={loadDashboardData}
            title="Refresh teams"
            className="btn btn-sm"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.6} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Gantt Chart OR Card View OR Assigned Teams Table */}
      {viewMode === 'gantt' ? (
        <div className="surface-card p-5">
          <MentorGanttChart
            teams={sortedTeams}
            selectedTeamId={selectedGanttTeamId}
            onSelectTeam={(id) => setSelectedGanttTeamId(id)}
          />
        </div>
      ) : viewMode === 'card' ? (
        <div className="surface-card p-5 space-y-4">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-[14.5px] font-bold text-[#0A2540]">
                Assigned Teams ({sortedTeams.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Scoped phase evaluations, milestone progress, and team roster status.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsAssignedTeamsOpen(true)}
              className="px-2.5 py-1 rounded-md bg-[#EFF6FF] hover:bg-blue-100 text-[#0B4D88] border border-[#BFDBFE] text-xs font-bold font-mono"
            >
              Quick Team Switcher ({teams.length})
            </button>
          </div>

          {sortedTeams.length === 0 ? (
            teams.length === 0 ? (
              <EmptyStateView
                title="No teams assigned yet"
                reason="Accept incoming mentorship requests or claim available teams from the pool."
                ctaLabel="Browse team pool"
                onCtaClick={() => navigate('/mentor/add-team')}
              />
            ) : (
              <NoSearchResultsView
                query={searchQuery || selectedTrack}
                candidates={searchCandidates}
                onApplySuggestion={(s) => setSearchQuery(s)}
                onReset={() => {
                  setSearchQuery('');
                  setSelectedTrack('ALL');
                }}
              />
            )
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {sortedTeams.map((team) => {
                const roster = rostersByTeam[team.id] || [];
                const leader = getLeaderForTeam(team);
                const evals = (evalsByTeam[team.id] || []).filter(
                  (e) => e.phaseName !== '__MARKS_VISIBILITY__'
                );
                const cfg = pickBestMatch(allEvalConfigs, {
                  branch: team.branch,
                  semester: team.semester,
                  projectCategory: team.projectCategory,
                });
                const phases = [...cfg.phases].sort((a, b) => a.phaseNumber - b.phaseNumber);
                const maxSum = phases.reduce((acc, p) => acc + p.maxMarks, 0);
                let earnedSum = 0;
                let anyGraded = false;
                const phaseSummary = phases.map((ph, idx) => {
                  const matched = matchEvaluationToPhase(evals, ph);
                  const val = matched ? matched.totalMarks : null;
                  if (val !== null) {
                    anyGraded = true;
                    earnedSum += val;
                  }
                  return {
                    id: ph.id,
                    shortLabel: `P${idx + 1}`,
                    val,
                    max: ph.maxMarks,
                  };
                });
                return (
                  <div
                    key={team.id}
                    onClick={() => navigate(`/mentor/team-info?teamId=${team.id}`)}
                    className="rounded-xl border border-[#D6E4EE] bg-white hover:border-[#93C5FD] p-4 flex flex-col justify-between gap-3 cursor-pointer transition-colors"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-[14px] text-[#0A2540] truncate">
                            {team.teamName}
                          </div>
                          <div className="text-xs text-slate-500 line-clamp-2 mt-0.5">
                            {team.projectTitle}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded bg-[#EAF4F7] text-[#0B4D88] text-[10px] font-mono font-bold shrink-0">
                          {team.teamCode}
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {team.theme && (
                          <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#0B4D88] border border-[#BFDBFE] text-[10.5px] font-semibold">
                            {team.theme}
                          </span>
                        )}
                        {team.branch && (
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 text-[10.5px] font-semibold">
                            {team.branch}
                            {team.semester ? ` · Sem ${team.semester}` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2 pt-2 border-t border-slate-100 text-xs">
                      <div className="flex items-center justify-between text-slate-600">
                        <span className="truncate">
                          Lead: <strong className="text-[#0A2540]">{leader?.fullName || 'Unresolved'}</strong>
                        </span>
                        <span className="font-mono font-semibold text-[#0B4D88] shrink-0">
                          {team.currentProgressPct || 0}%
                        </span>
                      </div>

                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-[#328F81] rounded-full transition-all"
                          style={{ width: `${Math.min(100, Math.max(0, team.currentProgressPct || 0))}%` }}
                        />
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap pt-1">
                        <div className="flex items-center gap-2 flex-wrap text-[11px] font-mono text-slate-600">
                          {phaseSummary.map((p) => (
                            <span key={p.id}>
                              {p.shortLabel}:{' '}
                              <strong className="text-[#0A2540]">
                                {p.val !== null ? `${p.val}/${p.max}` : '—'}
                              </strong>
                            </span>
                          ))}
                        </div>
                        <span
                          className={`px-2 py-0.5 rounded text-[10.5px] font-bold font-mono border ${
                            anyGraded
                              ? 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]'
                              : 'bg-slate-50 text-slate-500 border-slate-200'
                          }`}
                        >
                          {anyGraded ? `${earnedSum}/${maxSum}` : `${roster.length} mem`}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="surface-card overflow-hidden">
          <div className="px-5 py-4 border-b border-[#D6E4EE] flex items-center justify-between flex-wrap gap-2">
            <div>
              <h2 className="text-[14.5px] font-bold text-[#0A2540]">
                Assigned Teams ({sortedTeams.length})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Review scoped evaluations, milestone progress and official attendance.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setIsAssignedTeamsOpen(true)}
              className="px-2.5 py-1 rounded-md bg-[#EFF6FF] hover:bg-blue-100 text-[#0B4D88] border border-[#BFDBFE] text-xs font-bold font-mono"
            >
              Quick Team Switcher ({teams.length})
            </button>
          </div>

          {sortedTeams.length === 0 ? (
            teams.length === 0 ? (
              <EmptyStateView
                title="No teams assigned yet"
                reason="Accept incoming mentorship requests or claim available teams from the pool."
                ctaLabel="Browse team pool"
                onCtaClick={() => navigate('/mentor/add-team')}
              />
            ) : (
              <NoSearchResultsView
                query={searchQuery || selectedTrack}
                candidates={searchCandidates}
                onApplySuggestion={(s) => setSearchQuery(s)}
                onReset={() => {
                  setSearchQuery('');
                  setSelectedTrack('ALL');
                }}
              />
            )
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/90 border-b border-[#D6E4EE] text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    <th className="py-3 px-5">Team &amp; Project</th>
                    <th className="py-3 px-4">Team Leader &amp; Cohort</th>
                    <th className="py-3 px-4">Track &amp; Branch</th>
                    <th className="py-3 px-4">Academic Marks</th>
                    <th className="py-3 px-4">Progress</th>
                    <th className="py-3 px-5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E6EEF5] text-[13px]">
                  {sortedTeams.map((team) => {
                    const roster = rostersByTeam[team.id] || [];
                    const leader = getLeaderForTeam(team);
                    const evals = (evalsByTeam[team.id] || []).filter(
                      (e) => e.phaseName !== '__MARKS_VISIBILITY__'
                    );
                    const cfg = pickBestMatch(allEvalConfigs, {
                      branch: team.branch,
                      semester: team.semester,
                      projectCategory: team.projectCategory,
                    });
                    const phases = [...cfg.phases].sort((a, b) => a.phaseNumber - b.phaseNumber);
                    const maxSum = phases.reduce((acc, p) => acc + p.maxMarks, 0);
                    let earnedSum = 0;
                    let hasAnyMarks = false;
                    const phaseCells = phases.map((ph, idx) => {
                      const matched = matchEvaluationToPhase(evals, ph);
                      const score = matched ? matched.totalMarks : null;
                      if (score !== null) {
                        hasAnyMarks = true;
                        earnedSum += score;
                      }
                      return {
                        id: ph.id,
                        shortLabel: `P${idx + 1}`,
                        score,
                        max: ph.maxMarks,
                      };
                    });

                    return (
                      <tr
                        key={team.id}
                        onClick={() => navigate(`/mentor/team-info?teamId=${team.id}`)}
                        className="hover:bg-slate-50/80 cursor-pointer transition-colors group"
                      >
                        <td className="py-3.5 px-5">
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-[#0A2540] group-hover:text-[#1D63ED] transition-colors text-[13.5px]">
                              {team.teamName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-mono font-bold">
                              {team.teamCode}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 line-clamp-1 mt-0.5">
                            {team.projectTitle}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="font-semibold text-slate-800">
                            {leader?.fullName || 'Not resolved'}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {roster.length} member{roster.length === 1 ? '' : 's'}
                            {leader?.semester ? ` • Sem ${leader.semester}` : ''}
                            {leader?.usn ? ` • ${leader.usn}` : ''}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {team.theme && (
                              <span className="px-2.5 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D63ED] border border-[#BFDBFE] text-[11px] font-semibold">
                                {team.theme}
                              </span>
                            )}
                            {team.branch && (
                              <span className="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-[11px] font-semibold">
                                {team.branch}
                              </span>
                            )}
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <div className="flex items-center gap-2 text-xs font-mono tabular-nums flex-wrap">
                            {phaseCells.map((p, idx) => (
                              <React.Fragment key={p.id}>
                                {idx > 0 && <span className="text-slate-300">/</span>}
                                <span className="text-slate-600">
                                  {p.shortLabel}:{' '}
                                  <strong className="text-slate-800">
                                    {p.score !== null ? `${p.score}/${p.max}` : '—'}
                                  </strong>
                                </span>
                              </React.Fragment>
                            ))}
                          </div>
                          <div className="mt-1">
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded text-[11px] font-bold font-mono tabular-nums border ${
                                hasAnyMarks
                                  ? 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]'
                                  : 'bg-slate-100 text-slate-500 border-slate-200'
                              }`}
                            >
                              {hasAnyMarks ? `Total: ${earnedSum}/${maxSum}` : 'Not graded yet'}
                            </span>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 whitespace-nowrap">
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D63ED] border border-[#BFDBFE] text-xs font-semibold font-mono tabular-nums">
                            {team.currentProgressPct || 0}%
                          </span>
                        </td>

                        <td className="py-3.5 px-5 whitespace-nowrap text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setInspectEntry({
                                  team,
                                  leaderName: leader?.fullName,
                                  leaderUsn: leader?.usn,
                                  leaderEmail: leader?.email,
                                })
                              }
                              title="Quick inspect team drawer"
                              className="btn btn-sm"
                            >
                              <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
                              <span>Inspect</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => navigate(`/mentor/team-info?teamId=${team.id}`)}
                              className="btn btn-primary btn-sm"
                            >
                              Workspace
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Broadcast Modal */}
      {isBroadcastOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A2540]/40 backdrop-blur-[2px]">
          <div className="surface-card rounded-xl max-w-lg w-full overflow-hidden shadow-modal">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-[#0A2540]">Broadcast Announcement to All Teams</h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Sending to {teams.length} assigned team{teams.length === 1 ? '' : 's'}
                  {recipientCount !== null ? ` (${recipientCount} students)` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setIsBroadcastOpen(false)} aria-label="Close" className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Notice Category</label>
                <select
                  value={broadcastCategory}
                  onChange={(e) => setBroadcastCategory(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540] outline-none"
                >
                  <option value="General Notice">General Notice</option>
                  <option value="CIE Evaluation Directive">CIE Evaluation Directive</option>
                  <option value="Milestone Deadline Extension">Milestone Deadline Extension</option>
                  <option value="Mandatory Review Call">Mandatory Review Call</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Subject *</label>
                <input
                  type="text"
                  value={broadcastSubject}
                  onChange={(e) => setBroadcastSubject(e.target.value)}
                  placeholder="e.g. Phase 2 CIE Rubrics & Demo Requirement"
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Message Content *</label>
                <textarea
                  rows={4}
                  value={broadcastMessage}
                  onChange={(e) => setBroadcastMessage(e.target.value)}
                  placeholder="Enter notice details for student team leads and members..."
                  className="w-full p-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
                />
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsBroadcastOpen(false)}
                className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isBroadcasting}
                onClick={handleSendBroadcast}
                className="h-9 px-4 rounded-lg bg-[#1D63ED] hover:bg-[#1752C9] text-white text-xs font-semibold transition-colors disabled:opacity-50 inline-flex items-center gap-1.5"
              >
                {isBroadcasting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Send Broadcast</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Extract Marks Modal */}
      {isExtractMarksOpen && (
        <ExtractMarksDialog
          isOpen={isExtractMarksOpen}
          teams={teams}
          onClose={() => setIsExtractMarksOpen(false)}
        />
      )}

      {/* Select & Export Team Submissions ZIP */}
      {isExportZipOpen && (
        <ExportSubmissionsDialog
          isOpen={isExportZipOpen}
          teams={teams}
          onClose={() => setIsExportZipOpen(false)}
        />
      )}

      {/* Similar Ideas Modal */}
      {isSimilarIdeasOpen && (
        <Modal
          isOpen={isSimilarIdeasOpen}
          onClose={() => setIsSimilarIdeasOpen(false)}
          title="Similar Project Ideas across Cohort"
          subtitle="Read-only cluster overview to spot overlapping problem statements and domains."
          maxWidth={920}
        >
          <IdeaClustersPanel
            readOnly
            defaultSemester={teams.find((t) => t.semester)?.semester || 6}
            defaultBranch={teams.find((t) => t.branch)?.branch || null}
            onTeamClick={(tid) => {
              const assigned = teams.some((t) => t.id === tid);
              if (assigned) {
                setIsSimilarIdeasOpen(false);
                navigate(`/mentor/team-info?teamId=${tid}`);
              } else {
                showToast('You can open detailed workspaces for teams assigned to you.', 'info');
              }
            }}
          />
        </Modal>
      )}

      {/* Quick Team Inspection Sheet (Desktop Split Drawer / Mobile Bottom Sheet) */}
      <TeamInspectionSheet
        isOpen={Boolean(inspectEntry)}
        onClose={() => setInspectEntry(null)}
        entry={inspectEntry}
        currentMentorId={user?.id}
        onClaim={() => {}}
        onOpenWorkspace={(tid) => navigate(`/mentor/team-info?teamId=${tid}`)}
      />

      {/* Assigned Teams Quick Search & Switch Dialog */}
      <AssignedTeamsDialog
        isOpen={isAssignedTeamsOpen}
        onClose={() => setIsAssignedTeamsOpen(false)}
        teams={teams}
        rostersByTeam={rostersByTeam}
        onSelectTeam={(tid) => navigate(`/mentor/team-info?teamId=${tid}`)}
      />

      {/* Floating Mentor AI Assistant Mascot Launcher */}
      <MentorAiFloatingMascot />
    </div>
  );
};
