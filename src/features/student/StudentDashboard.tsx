import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  TrendingUp,
  Calendar,
  CheckCircle,
  Award,
  AlertTriangle,
  Check,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useToast } from '../../context/ToastContext';
import { ContributionService } from '../../services/contribution.service';
import { AppointmentService } from '../../services/appointment.service';
import { FeedbackService } from '../../services/feedback.service';
import { TeamService } from '../../services/team.service';
import { useTeamSyncSubscription } from '../../hooks/useTeamSync';
import {
  ContributionModel,
  AppointmentModel,
  FeedbackModel,
  TeamEvaluation,
  JoinRequestModel,
} from '../../types';
import { MascotCompanionBanner } from '../../components/mascot/MascotCompanionBanner';
import { StudentAcademicMarksCard } from '../../components/common/StudentAcademicMarksCard';
import { ObjectivesChecklistWidget } from '../../components/dashboard/ObjectivesChecklistWidget';
import { ContributionDetailSheet } from '../../components/common/ContributionDetailSheet';
import { RollNumber } from '../../components/common/MotionPrimitives';
import { EmptyStateView, SkeletonDashboard } from '../../components/common/StateViews';
import { selectActiveMeetMeSummons } from '../../utils/feedbackFilter';

export const StudentDashboard: React.FC = () => {
  const { profile, user, isLead } = useAuth();
  const { team, mentor } = useTeam();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const isLeader = Boolean(isLead || (team && user && team.leaderId === user.id));

  const [contributions, setContributions] = useState<ContributionModel[]>([]);
  const [upcomingMeeting, setUpcomingMeeting] = useState<AppointmentModel | null>(null);
  const [feedbackList, setFeedbackList] = useState<FeedbackModel[]>([]);
  const [evaluations, setEvaluations] = useState<TeamEvaluation[]>([]);
  const [joinRequests, setJoinRequests] = useState<JoinRequestModel[]>([]);
  const [isMarksVisible, setIsMarksVisible] = useState<boolean>(true);
  const [loading, setLoading] = useState(true);
  const [acknowledgingSummons, setAcknowledgingSummons] = useState(false);
  const [summonsAcked, setSummonsAcked] = useState(false);
  const [ackBanner, setAckBanner] = useState<{ by: string; text: string } | null>(null);
  const [selectedContribution, setSelectedContribution] = useState<ContributionModel | null>(null);

  const loadDashboardData = useCallback(async () => {
    if (!team) return;
    try {
      setLoading(true);
      const isLeaderRole = Boolean(isLead || (team && user && team.leaderId === user.id));
      const [contribs, meeting, feedback, evals, vis, requests] = await Promise.all([
        ContributionService.fetchForTeam(team.id),
        AppointmentService.fetchUpcomingForTeam(team.id),
        FeedbackService.fetchForTeam(team.id),
        TeamService.fetchTeamEvaluations(team.id),
        TeamService.fetchMarksVisibility(team.id),
        isLeaderRole ? TeamService.fetchJoinRequests(team.id, true) : Promise.resolve([]),
      ]);
      setContributions(contribs);
      setUpcomingMeeting(meeting);
      setFeedbackList(feedback);
      setEvaluations(evals);
      setIsMarksVisible(vis);
      setJoinRequests(requests || []);
    } catch (e) {
      console.error('Error loading dashboard data:', e);
    } finally {
      setLoading(false);
    }
  }, [team, isLead, user]);

  useEffect(() => {
    loadDashboardData();
  }, [loadDashboardData]);

  useTeamSyncSubscription(team?.id, 'all', loadDashboardData);

  const displayContributions: ContributionModel[] = contributions;
  const verifiedCount = displayContributions.filter(
    (c) => c.status === 'CONFIRMED' || (c.status as string) === 'Verified'
  ).length;

  const p1Eval = evaluations.find((e) => (e.phaseName || '').toLowerCase().includes('phase 1'));
  const p2Eval = evaluations.find((e) => (e.phaseName || '').toLowerCase().includes('phase 2'));
  const p3Eval = evaluations.find((e) => (e.phaseName || '').toLowerCase().includes('phase 3'));

  const p1 = p1Eval ? (p1Eval.memberMarks[user?.id || ''] ?? p1Eval.totalMarks ?? 0) : 0;
  const p2 = p2Eval ? (p2Eval.memberMarks[user?.id || ''] ?? p2Eval.totalMarks ?? 0) : 0;
  const p3 = p3Eval ? (p3Eval.memberMarks[user?.id || ''] ?? p3Eval.totalMarks ?? 0) : 0;
  const total = p1 + p2 + p3;
  const hasMarks = evaluations.length > 0;

  const activeSummons = selectActiveMeetMeSummons(feedbackList, upcomingMeeting);
  const directives = feedbackList.filter((f) => {
    const text = (f.content || f.comment || '').trim();
    if (text.startsWith('Broadcast Notice:') && f.createdAt) {
      const ageMs = Date.now() - Date.parse(f.createdAt);
      if (!Number.isNaN(ageMs) && ageMs > 3 * 24 * 60 * 60 * 1000) {
        return false;
      }
    }
    return true;
  });

  const handleAcknowledgeSummons = async () => {
    if (!team || !activeSummons) return;
    setAcknowledgingSummons(true);
    try {
      await FeedbackService.broadcastMeetMeAck({
        teamId: team.id,
        acknowledgedBy: profile?.fullName || user?.email || 'Team Member',
        mentorName: activeSummons.mentorName || mentorName,
        summonsText: activeSummons.content || 'Mandatory consultation requested',
        issuedAt: activeSummons.createdAt,
      });
      setSummonsAcked(true);
      setAckBanner({
        by: profile?.fullName || user?.email || 'Team member',
        text: activeSummons.content || 'Mandatory consultation requested',
      });
      showToast('Summons acknowledged and team notified.', 'success');
    } catch {
      showToast('Could not broadcast acknowledgement.', 'error');
    } finally {
      setAcknowledgingSummons(false);
    }
  };

  const meetingTimeStr = upcomingMeeting
    ? new Date(upcomingMeeting.confirmedSlot || upcomingMeeting.requestedSlot).toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      })
    : 'None';
  const meetingDateStr = upcomingMeeting
    ? new Date(upcomingMeeting.confirmedSlot || upcomingMeeting.requestedSlot).toLocaleDateString([], {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
      })
    : 'No Meeting Booked';

  const mentorName = mentor?.fullName || 'Assigned faculty mentor';

  if (loading && contributions.length === 0 && evaluations.length === 0) {
    return <SkeletonDashboard />;
  }

  return (
    <div className="space-y-5">
      {/* Interactive Companion Banner */}
      <MascotCompanionBanner
        mentorName={mentorName}
        defaultMessage={
          activeSummons
            ? `Your mentor requested an urgent review: "${activeSummons.content || 'Consultation requested'}"`
            : upcomingMeeting
            ? `Upcoming meeting with ${mentorName} on ${meetingDateStr}`
            : `All milestones aligned. Keep pushing forward with your team.`
        }
        subtitle="Your project workspace summary"
        actionText="Submit proof"
        onAction={() => navigate('/student/contributions')}
      />

      {/* 2-col Mobile / 4-col Desktop KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="surface-card rounded-[14px] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Milestone progress
              </div>
              <div className="mt-1.5 flex items-baseline gap-2">
                <RollNumber
                  value={`${team?.currentProgressPct ?? 0}%`}
                  className="text-2xl sm:text-[28px] font-medium font-mono text-[var(--text-primary)] tabular-nums"
                />
              </div>
            </div>
            <div className="w-8 h-8 rounded-[8px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] hidden sm:flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" strokeWidth={1.6} />
            </div>
          </div>
          <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs gap-2">
            <span className="text-[var(--text-muted)] truncate">Target 100%</span>
            <button
              type="button"
              onClick={() => navigate('/student/team-info')}
              className="font-medium text-[var(--accent)] hover:underline shrink-0"
            >
              Workspace
            </button>
          </div>
        </div>

        <div className="surface-card rounded-[14px] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Mentor meeting
              </div>
              <div className="mt-1.5 flex items-center gap-2 flex-wrap">
                <span className="text-xl sm:text-2xl font-medium font-mono text-[var(--text-primary)] tabular-nums">
                  {meetingTimeStr}
                </span>
                {upcomingMeeting && (
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)] border border-[var(--border-subtle)] text-[11px] font-medium inline-flex items-center gap-1">
                    {upcomingMeeting.status}
                  </span>
                )}
              </div>
            </div>
            <div className="w-8 h-8 rounded-[8px] bg-[var(--status-confirmed-bg)] border border-[var(--border-subtle)] text-[var(--status-confirmed-text)] hidden sm:flex items-center justify-center shrink-0">
              <Calendar className="w-4 h-4" strokeWidth={1.6} />
            </div>
          </div>
          <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs gap-2">
            <span className="text-[var(--text-muted)] truncate">{meetingDateStr}</span>
            <button
              type="button"
              onClick={() => navigate('/student/meeting')}
              className="font-medium text-[var(--accent)] hover:underline shrink-0"
            >
              Schedule
            </button>
          </div>
        </div>

        <div className="surface-card rounded-[14px] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Contributions
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                <RollNumber
                  value={displayContributions.length}
                  className="text-2xl sm:text-[28px] font-medium font-mono text-[var(--text-primary)] tabular-nums"
                />
                <span className="px-2 py-0.5 rounded-[6px] bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)] border border-[var(--border-subtle)] text-[11px] font-medium font-mono">
                  {verifiedCount} verified
                </span>
              </div>
            </div>
            <div className="w-8 h-8 rounded-[8px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] hidden sm:flex items-center justify-center shrink-0">
              <CheckCircle className="w-4 h-4" strokeWidth={1.6} />
            </div>
          </div>
          <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs gap-2">
            <span className="text-[var(--text-muted)] truncate">
              {displayContributions.length - verifiedCount} pending
            </span>
            {isLeader ? (
              <button
                type="button"
                onClick={() => navigate('/lead/review')}
                className="font-medium text-[var(--status-pending-text)] hover:underline shrink-0"
              >
                Review
              </button>
            ) : (
              <button
                type="button"
                onClick={() => navigate('/student/contributions')}
                className="font-medium text-[var(--accent)] hover:underline shrink-0"
              >
                Submit
              </button>
            )}
          </div>
        </div>

        <div className="surface-card rounded-[14px] p-4 sm:p-5 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                Cumulative score
              </div>
              <div className="mt-1.5 flex items-baseline gap-2 flex-wrap">
                <RollNumber
                  value={hasMarks && isMarksVisible ? `${total}/200` : '--/200'}
                  className="text-2xl sm:text-[28px] font-medium font-mono text-[var(--text-primary)] tabular-nums"
                />
                <span
                  className={`px-2 py-0.5 rounded-[6px] text-[11px] font-medium font-mono border border-[var(--border-subtle)] ${
                    hasMarks && isMarksVisible
                      ? 'bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)]'
                      : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                  }`}
                >
                  {hasMarks && isMarksVisible ? 'Released' : 'Pending'}
                </span>
              </div>
            </div>
            <div className="w-8 h-8 rounded-[8px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] hidden sm:flex items-center justify-center shrink-0">
              <Award className="w-4 h-4" strokeWidth={1.6} />
            </div>
          </div>
          <div className="pt-2.5 border-t border-[var(--border-subtle)] flex items-center justify-between text-xs gap-2">
            <span className="text-[var(--text-muted)] truncate">
              {hasMarks && isMarksVisible ? `P1 ${p1} · P2 ${p2} · P3 ${p3}` : 'Awaiting faculty release'}
            </span>
            <button
              type="button"
              onClick={() => navigate('/student/team-info')}
              className="font-medium text-[var(--accent)] hover:underline shrink-0"
            >
              Rubrics
            </button>
          </div>
        </div>
      </div>

      {/* Mentor Summons Alert Banner */}
      {activeSummons && (
        <div className="surface-card rounded-[14px] p-4 bg-[var(--status-danger-bg)] border border-[var(--border-subtle)] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3">
            <div className="w-9 h-9 rounded-[8px] bg-[var(--status-danger-text)] text-white flex items-center justify-center shrink-0">
              <AlertTriangle className="w-4 h-4" strokeWidth={1.6} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-[4px] bg-[var(--status-danger-text)] text-white text-[11px] font-medium">
                  Mentor summons
                </span>
                <span className="text-xs font-medium text-[var(--text-primary)]">
                  Mandatory consultation requested
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-0.5">
                {activeSummons.content || 'Your mentor requested an in-person meeting with your team.'}
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Issued by {activeSummons.mentorName || mentorName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            <button
              type="button"
              disabled={acknowledgingSummons || summonsAcked}
              onClick={handleAcknowledgeSummons}
              className="btn btn-sm"
            >
              {summonsAcked ? (
                <>
                  <Check className="w-3.5 h-3.5" strokeWidth={1.6} />
                  <span>Acknowledged</span>
                </>
              ) : acknowledgingSummons ? (
                'Notifying...'
              ) : (
                'Acknowledge'
              )}
            </button>
            <button
              type="button"
              onClick={() => navigate('/student/meeting')}
              className="btn btn-primary btn-sm"
            >
              Review meeting details
            </button>
          </div>
        </div>
      )}

      {ackBanner && (
        <div className="surface-card rounded-[12px] p-3.5 bg-[var(--status-confirmed-bg)] border border-[var(--border-subtle)] flex items-center justify-between gap-3 text-xs">
          <div className="text-[var(--status-confirmed-text)] font-medium">
            <strong>{ackBanner.by}</strong> acknowledged the mentor summons: &quot;{ackBanner.text}&quot;
          </div>
          <button
            type="button"
            onClick={() => setAckBanner(null)}
            className="text-[var(--status-confirmed-text)] font-medium hover:underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 2-Column Desktop Grid (8 cols / 4 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <div className="lg:col-span-8 surface-card rounded-[14px] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[14.5px] font-medium text-[var(--text-primary)]">
                Recent team contributions
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Verified proof ledger for continuous evaluation
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {isLeader &&
                displayContributions.some(
                  (c) => c.status !== 'CONFIRMED' && (c.status as string) !== 'Verified'
                ) && (
                  <button
                    type="button"
                    onClick={() => navigate('/lead/review')}
                    className="text-xs font-medium px-2.5 py-1 rounded-[6px] bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] border border-[var(--border-subtle)]"
                  >
                    Review queue
                  </button>
                )}
              <button
                type="button"
                onClick={() => navigate('/student/contributions')}
                className="text-xs font-medium text-[var(--accent)] hover:underline"
              >
                Submit proof
              </button>
            </div>
          </div>

          {displayContributions.length === 0 ? (
            <div className="p-4">
              <EmptyStateView
                title="No team contributions yet"
                reason="Submit your first weekly deliverable link or proof file to start logging evaluation progress."
                ctaLabel="Submit proof"
                onCtaClick={() => navigate('/student/contributions')}
              />
            </div>
          ) : (
            <>
              {/* Mobile Cards (<768px) */}
              <div className="md:hidden divide-y divide-[var(--border-subtle)]">
                {displayContributions.slice(0, 8).map((c) => {
                  const isVerified =
                    c.status === 'CONFIRMED' || (c.status as string) === 'Verified';
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setSelectedContribution(c)}
                      className="w-full p-4 text-left flex items-start justify-between gap-3 active:bg-[var(--surface-subtle)]"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                          {c.title}
                        </div>
                        <div className="text-xs text-[var(--text-secondary)] mt-0.5">
                          {c.authorName || c.author_name || 'Member'}
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-[6px] text-[11px] font-medium border border-[var(--border-subtle)] ${
                          isVerified
                            ? 'bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)]'
                            : 'bg-[var(--status-pending-bg)] text-[var(--status-pending-text)]'
                        }`}
                      >
                        {isVerified ? 'Verified' : 'Pending'}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Desktop Table (>=768px) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-[var(--surface-subtle)] border-b border-[var(--border-subtle)] text-[11.5px] font-medium text-[var(--text-secondary)]">
                      <th className="py-3 px-5">Contribution and module</th>
                      <th className="py-3 px-4">Author</th>
                      <th className="py-3 px-4">Uploaded</th>
                      <th className="py-3 px-5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)] text-[13px]">
                    {displayContributions.map((c) => {
                      const isVerified =
                        c.status === 'CONFIRMED' || (c.status as string) === 'Verified';
                      return (
                        <tr
                          key={c.id}
                          onClick={() => setSelectedContribution(c)}
                          className="hover:bg-[var(--surface-subtle)] transition-colors cursor-pointer"
                        >
                          <td className="py-3.5 px-5">
                            <div className="font-medium text-[var(--text-primary)]">{c.title}</div>
                            <div className="text-xs text-[var(--text-muted)] font-mono mt-0.5">
                              {c.contribution_type || 'Core implementation'}
                            </div>
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[var(--text-secondary)]">
                            {c.authorName || c.author_name || 'Member'}
                          </td>
                          <td className="py-3.5 px-4 text-xs text-[var(--text-muted)] font-mono">
                            {new Date(c.createdAt || c.created_at || Date.now()).toLocaleDateString()}
                          </td>
                          <td className="py-3.5 px-5 text-right whitespace-nowrap">
                            {isVerified ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-[6px] text-xs font-medium bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)] border border-[var(--border-subtle)]">
                                <Check className="w-3 h-3" strokeWidth={1.6} />
                                <span>Verified</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-2.5 py-0.5 rounded-[6px] text-xs font-medium bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] border border-[var(--border-subtle)]">
                                Pending review
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Right (4 cols): Mentor Guidance, Marks, Checklist & Quick Navigation */}
        <div className="lg:col-span-4 space-y-5">
          <div className="surface-card rounded-[14px] p-5 space-y-3.5">
            <div className="flex items-center justify-between">
              <h2 className="text-[14.5px] font-medium text-[var(--text-primary)]">
                Mentor guidance
              </h2>
              <span className="font-mono text-xs text-[var(--text-muted)]">
                {directives.length}
              </span>
            </div>

            {directives.length === 0 ? (
              <EmptyStateView
                title="No mentor guidance yet"
                reason="Advising notes and consultation directives appear here once published."
              />
            ) : (
              <div className="space-y-3">
                {directives.map((d: any, idx) => {
                  const isSummons =
                    (d.directiveType || '').toLowerCase().includes('summons') ||
                    d.feedbackType === 'MEET_ME';
                  return (
                    <div
                      key={d.id || idx}
                      className={`p-3.5 rounded-[10px] border border-[var(--border-subtle)] space-y-1.5 ${
                        isSummons ? 'bg-[var(--status-danger-bg)]' : 'bg-[var(--accent-soft)]'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`px-2 py-0.5 rounded-[4px] text-[10.5px] font-medium ${
                            isSummons
                              ? 'bg-[var(--status-danger-text)] text-white'
                              : 'bg-[var(--accent)] text-white'
                          }`}
                        >
                          {d.directiveType || d.feedbackType || 'Directive'}
                        </span>
                        <span className="text-[11px] text-[var(--text-muted)] font-mono">
                          {d.createdAt ? new Date(d.createdAt).toLocaleDateString() : ''}
                        </span>
                      </div>
                      <div className="text-xs font-medium text-[var(--text-primary)]">
                        {d.mentorName || d.author || mentorName}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                        {d.content || d.comment}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {isLeader && (
            <div className="surface-card rounded-[14px] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
                    Lead controls
                  </h3>
                  <span className="px-1.5 py-0.5 rounded-[4px] bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] text-[10.5px] font-medium">
                    Lead
                  </span>
                </div>
              </div>
              <div className="space-y-2">
                <button
                  type="button"
                  onClick={() => navigate('/lead/review')}
                  className="w-full p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] flex items-center justify-between text-left transition-colors"
                >
                  <div>
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      Review submissions
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {
                        displayContributions.filter(
                          (c) => c.status !== 'CONFIRMED' && (c.status as string) !== 'Verified'
                        ).length
                      }{' '}
                      pending peer submissions
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[var(--accent)]">Review</span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/lead/join-requests')}
                  className="w-full p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] flex items-center justify-between text-left transition-colors"
                >
                  <div>
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      Join requests
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      {joinRequests.length} application(s)
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] border border-[var(--border-subtle)] font-mono text-[11px] font-medium">
                    {joinRequests.length}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/team-formation/browse-students?isRecruitingMode=true')}
                  className="w-full p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] flex items-center justify-between text-left transition-colors"
                >
                  <div>
                    <div className="text-xs font-medium text-[var(--text-primary)]">
                      Invite candidates
                    </div>
                    <div className="text-[11px] text-[var(--text-muted)]">
                      Discover unallocated peers
                    </div>
                  </div>
                  <span className="text-xs font-medium text-[var(--accent)]">Browse</span>
                </button>
              </div>
            </div>
          )}

          <StudentAcademicMarksCard
            evaluations={evaluations}
            team={team}
            isMarksVisible={isMarksVisible}
            loading={loading}
          />

          {team && (
            <ObjectivesChecklistWidget
              team={team}
              isLeader={isLeader}
              onUpdated={loadDashboardData}
              compact
            />
          )}

          <div className="surface-card rounded-[14px] p-5 space-y-3">
            <h3 className="text-[14px] font-medium text-[var(--text-primary)]">
              Quick navigation
            </h3>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => navigate('/student/team-info')}
                className="w-full p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] flex items-center justify-between text-left transition-colors"
              >
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Team workspace
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Deliverables, checklist and marks
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--accent)]">Open</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/student/contributions')}
                className="w-full p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] flex items-center justify-between text-left transition-colors"
              >
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Add contribution
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Submit proofs and repository links
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--accent)]">Open</span>
              </button>

              <button
                type="button"
                onClick={() => navigate('/student/ledger')}
                className="w-full p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] hover:border-[var(--accent)] flex items-center justify-between text-left transition-colors"
              >
                <div>
                  <div className="text-xs font-medium text-[var(--text-primary)]">
                    Official entry ledger
                  </div>
                  <div className="text-[11px] text-[var(--text-muted)]">
                    Verified consultation attendance
                  </div>
                </div>
                <span className="text-xs font-medium text-[var(--accent)]">Logs</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <ContributionDetailSheet
        isOpen={Boolean(selectedContribution)}
        onClose={() => setSelectedContribution(null)}
        contribution={selectedContribution}
        teamName={team?.teamName}
        onDeleted={loadDashboardData}
      />
    </div>
  );
};
