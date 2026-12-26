import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Calendar,
  Clock,
  RefreshCw,
  Loader2,
  AlertTriangle,
  MessageSquarePlus,
  FileCheck,
  Users,
  Eye,
  Check,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import { AppointmentService } from '../../services/appointment.service';
import { TeamService } from '../../services/team.service';
import { ContributionService } from '../../services/contribution.service';
import { LedgerService } from '../../services/ledger.service';
import { AppointmentModel, ContributionModel, ProfileModel, TeamModel } from '../../types';
import { AppCard } from '../../components/common/AppCard';
import { StatusPill } from '../../components/common/StatusPill';
import { Modal } from '../../components/common/Modal';
import { ContributionDetailSheet } from '../../components/common/ContributionDetailSheet';
import { FeedbackModal } from './FeedbackModal';
import { MentorAiFloatingMascot } from '../../components/mentor/MentorAiFloatingMascot';
import { formatUserError } from '../../utils/errorSanitizer';

export const SplitTriageScreen: React.FC = () => {
  const { user, profile } = useAuth();
  const { bootstrap } = useBootstrap();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [teams, setTeams] = useState<TeamModel[]>([]);
  const [rostersByTeam, setRostersByTeam] = useState<Record<number, ProfileModel[]>>({});
  const [pendingList, setPendingList] = useState<AppointmentModel[]>([]);
  const [confirmedList, setConfirmedList] = useState<AppointmentModel[]>([]);
  const [pendingSubmissions, setPendingSubmissions] = useState<
    { team: TeamModel; contribution: ContributionModel }[]
  >([]);
  const [redFlags, setRedFlags] = useState<{ team: TeamModel; member: ProfileModel }[]>([]);
  const [loading, setLoading] = useState(true);

  // Reschedule Modal
  const [rescheduleApt, setRescheduleApt] = useState<AppointmentModel | null>(null);
  const [newDate, setNewDate] = useState('');
  const [newTime, setNewTime] = useState('11:00');
  const [rescheduleNotes, setRescheduleNotes] = useState('');
  const [isRescheduling, setIsRescheduling] = useState(false);

  // Feedback Modal
  const [feedbackTargetTeam, setFeedbackTargetTeam] = useState<{ id: number; name: string } | null>(null);

  // Submission Inspector
  const [inspectSub, setInspectSub] = useState<{ team: TeamModel; contribution: ContributionModel } | null>(null);

  const [actingId, setActingId] = useState<number | null>(null);

  const loadTriageData = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      const [mentorTeams, pending, confirmed] = await Promise.all([
        TeamService.fetchMentorTeams(user.id),
        AppointmentService.fetchPendingForMentor(user.id),
        AppointmentService.fetchConfirmedForMentor(user.id),
      ]);

      setTeams(mentorTeams);
      setPendingList(pending);
      setConfirmedList(confirmed);

      if (mentorTeams.length > 0) {
        const teamIds = mentorTeams.map((t) => t.id);
        const [rosters, subsList, flagsList] = await Promise.all([
          TeamService.fetchBatchRosters(teamIds),
          Promise.all(
            mentorTeams.map(async (team) => {
              try {
                const contribs = await ContributionService.fetchPendingForTeam(team.id);
                return contribs.map((contribution) => ({ team, contribution }));
              } catch {
                return [];
              }
            })
          ),
          Promise.all(
            mentorTeams.map(async (team) => {
              try {
                const flaggedSet = await LedgerService.fetchRedFlaggedIds(team.id);
                return { team, flaggedSet };
              } catch {
                return { team, flaggedSet: new Set<string>() };
              }
            })
          ),
        ]);

        setRostersByTeam(rosters);
        setPendingSubmissions(subsList.flat());

        const compiledFlags: { team: TeamModel; member: ProfileModel }[] = [];
        for (const item of flagsList) {
          if (item.flaggedSet.size === 0) continue;
          const teamRoster = rosters[item.team.id] || [];
          for (const member of teamRoster) {
            if (item.flaggedSet.has(member.id)) {
              compiledFlags.push({ team: item.team, member });
            }
          }
        }
        setRedFlags(compiledFlags);
      }
    } catch (e) {
      console.error('Error loading triage screen:', e);
      showToast('Could not load triage workspace', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    loadTriageData();
  }, [loadTriageData]);

  const handleConfirm = async (aptId: number) => {
    setActingId(aptId);
    try {
      await AppointmentService.confirm(aptId);
      showToast('Meeting slot confirmed! Added to schedule.', 'success');
      await loadTriageData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not confirm appointment.'), 'error');
    } finally {
      setActingId(null);
    }
  };

  const handleReject = async (aptId: number) => {
    setActingId(aptId);
    try {
      await AppointmentService.reject(aptId, 'Mentor unavailable at this slot.');
      showToast('Meeting request declined.', 'info');
      await loadTriageData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not reject appointment.'), 'error');
    } finally {
      setActingId(null);
    }
  };

  const handleRescheduleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleApt || !newDate || !newTime) return;

    setIsRescheduling(true);
    try {
      const slotUtc = new Date(`${newDate}T${newTime}:00`).toISOString();
      await AppointmentService.reschedule(rescheduleApt.id, slotUtc, rescheduleNotes.trim());
      showToast('Reschedule proposal sent to team for confirmation!', 'success');
      setRescheduleApt(null);
      setNewDate('');
      setRescheduleNotes('');
      await loadTriageData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not reschedule appointment.'), 'error');
    } finally {
      setIsRescheduling(false);
    }
  };

  const rawFacultyName = (profile?.fullName || 'Faculty Mentor').trim();
  const facultyDisplayName = rawFacultyName.toLowerCase().startsWith('prof')
    ? rawFacultyName
    : `Prof. ${rawFacultyName}`;
  const instSuffix = bootstrap.slug ? ` • ${bootstrap.name}` : '';
  const facultyDept = profile?.department
    ? `${profile.department}${instSuffix}`
    : `${bootstrap.slug ? `${bootstrap.name} ` : ''}Faculty Mentor`;

  return (
    <div style={{ maxWidth: '1040px', margin: '0 auto', padding: '0 8px 40px' }}>
      <button
        type="button"
        onClick={() => navigate('/mentor/dashboard')}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '8px',
          background: 'white',
          border: '1px solid var(--color-border)',
          padding: '8px 16px',
          borderRadius: '9999px',
          color: 'var(--color-text-secondary)',
          fontSize: '13px',
          fontWeight: 600,
          cursor: 'pointer',
          marginBottom: '20px',
          boxShadow: 'var(--shadow-subtle)',
        }}
      >
        <ArrowLeft size={16} />
        Back to Dashboard
      </button>

      {/* Sub-Header Faculty Bar */}
      <AppCard style={{ padding: '16px 20px', marginBottom: '24px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div
              style={{
                width: '42px',
                height: '42px',
                borderRadius: '50%',
                background: 'var(--color-primary)',
                color: 'white',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: '17px',
              }}
            >
              {(rawFacultyName || 'M')[0].toUpperCase()}
            </div>
            <div>
              <div style={{ fontSize: '15px', fontWeight: 800, color: 'var(--color-text-primary)' }}>
                {facultyDisplayName}
              </div>
              <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)' }}>
                {facultyDept}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {teams.length > 0 && (
              <button
                type="button"
                onClick={() => setFeedbackTargetTeam({ id: teams[0].id, name: teams[0].teamName })}
                style={{
                  padding: '8px 14px',
                  borderRadius: '8px',
                  background: 'var(--color-primary)',
                  border: 'none',
                  color: 'white',
                  fontSize: '12.5px',
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: '6px',
                }}
              >
                <MessageSquarePlus size={14} />
                + Add Feedback Note
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/mentor/queue-monitor')}
              style={{
                padding: '8px 14px',
                borderRadius: '8px',
                background: 'white',
                border: '1.5px solid var(--color-border)',
                color: 'var(--color-primary)',
                fontSize: '12.5px',
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
              }}
            >
              <Calendar size={14} />
              Open Queue Monitor
            </button>
            <button
              type="button"
              onClick={loadTriageData}
              title="Refresh"
              style={{
                width: '36px',
                height: '36px',
                borderRadius: '50%',
                background: 'white',
                border: '1px solid var(--color-border)',
                color: 'var(--color-text-secondary)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <RefreshCw size={15} className={loading ? 'spin' : ''} />
            </button>
          </div>
        </div>
      </AppCard>

      <div style={{ marginBottom: '20px' }}>
        <h1 style={{ fontSize: '22px', fontWeight: 800, color: 'var(--color-text-primary)', margin: '0 0 4px 0' }}>
          Split Triage Console
        </h1>
        <p style={{ margin: 0, fontSize: '13.5px', color: 'var(--color-text-secondary)' }}>
          Approve or reschedule meetings, inspect pending deliverables, send quick team notes, and review absence alerts.
        </p>
      </div>

      {loading ? (
        <div style={{ textAlign: 'center', padding: '60px 0', color: 'var(--color-text-secondary)' }}>
          <Loader2 size={32} className="spin" style={{ margin: '0 auto 12px' }} />
          <div>Loading triage workspace...</div>
        </div>
      ) : (
        <div className="space-y-6">
          {/* 1. Pending Appointment Requests */}
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <Clock size={18} color="var(--color-pending)" />
              <h2 style={{ fontSize: '16px', fontWeight: 800, color: 'var(--color-text-primary)', margin: 0 }}>
                Pending Appointment Requests ({pendingList.length})
              </h2>
            </div>

            {pendingList.length === 0 ? (
              <AppCard style={{ textAlign: 'center', padding: '28px 20px', color: 'var(--color-text-secondary)' }}>
                No pending appointment requests awaiting your review.
              </AppCard>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                {pendingList.map((apt) => {
                  const roster = rostersByTeam[apt.teamId] || [];
                  const teamName =
                    teams.find((t) => t.id === apt.teamId)?.teamName || apt.teamName || `Team #${apt.teamId}`;

                  return (
                    <AppCard key={apt.id} style={{ padding: '18px' }}>
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: '12px' }}>
                        <div style={{ flex: 1, minWidth: '240px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px' }}>
                            <span style={{ fontSize: '16px', fontWeight: 800, color: 'var(--color-text-primary)' }}>
                              {teamName}
                            </span>
                            <StatusPill status={apt.status} />
                          </div>

                          <div style={{ fontSize: '12.5px', color: 'var(--color-text-secondary)', marginBottom: '8px' }}>
                            {new Date(apt.requestedSlot).toLocaleString([], {
                              weekday: 'short',
                              month: 'short',
                              day: 'numeric',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </div>

                          {apt.agenda && (
                            <div
                              style={{
                                padding: '8px 12px',
                                background: 'var(--color-canvas)',
                                borderRadius: '8px',
                                border: '1px solid var(--color-border)',
                                fontSize: '12.5px',
                                marginBottom: '8px',
                              }}
                            >
                              <strong>Agenda:</strong> {apt.agenda}
                            </div>
                          )}

                          {roster.length > 0 && (
                            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                              <Users size={13} color="var(--color-text-secondary)" style={{ marginTop: 3 }} />
                              {roster.map((m) => (
                                <span
                                  key={m.id}
                                  style={{
                                    fontSize: '11px',
                                    fontWeight: 600,
                                    padding: '2px 8px',
                                    borderRadius: '999px',
                                    background: '#F1F5F9',
                                    color: '#334155',
                                  }}
                                >
                                  {m.fullName}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          <button
                            type="button"
                            onClick={() => setFeedbackTargetTeam({ id: apt.teamId, name: teamName })}
                            style={{
                              padding: '7px 12px',
                              borderRadius: '8px',
                              border: '1px solid var(--color-border)',
                              background: 'white',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Feedback Note
                          </button>
                          <button
                            type="button"
                            disabled={actingId === apt.id}
                            onClick={() => {
                              setRescheduleApt(apt);
                              setNewDate(new Date(apt.requestedSlot).toISOString().split('T')[0]);
                            }}
                            style={{
                              padding: '7px 12px',
                              borderRadius: '8px',
                              border: '1px solid var(--color-border)',
                              background: 'white',
                              color: 'var(--color-primary)',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Reschedule
                          </button>
                          <button
                            type="button"
                            disabled={actingId === apt.id}
                            onClick={() => handleReject(apt.id)}
                            style={{
                              padding: '7px 12px',
                              borderRadius: '8px',
                              border: '1px solid #FECDD3',
                              background: 'white',
                              color: '#BE123C',
                              fontSize: '12px',
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            Decline
                          </button>
                          <button
                            type="button"
                            disabled={actingId === apt.id}
                            onClick={() => handleConfirm(apt.id)}
                            style={{
                              padding: '7px 14px',
                              borderRadius: '8px',
                              border: 'none',
                              background: '#15803D',
                              color: 'white',
                              fontSize: '12px',
                              fontWeight: 700,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '4px',
                            }}
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Approve</span>
                          </button>
                        </div>
                      </div>
                    </AppCard>
                  );
                })}
              </div>
            )}
          </div>

          {/* 2. Confirmed Sessions & Pending Deliverables */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <AppCard title={`Confirmed Consultations (${confirmedList.length})`}>
              {confirmedList.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">No confirmed upcoming sessions.</p>
              ) : (
                <div className="space-y-2.5">
                  {confirmedList.map((apt) => {
                    const teamName =
                      teams.find((t) => t.id === apt.teamId)?.teamName || apt.teamName || `Team #${apt.teamId}`;
                    return (
                      <div
                        key={apt.id}
                        className="p-3 rounded-xl border border-[#D6E4EE] bg-white flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0A2540]">{teamName}</div>
                          <div className="text-[11px] text-slate-500">
                            {new Date(apt.confirmedSlot || apt.requestedSlot).toLocaleString()}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/mentor/ledger?teamId=${apt.teamId}&appointmentId=${apt.id}`)
                          }
                          className="h-7 px-3 rounded-md bg-[#0F4C81] text-white text-[11px] font-semibold shrink-0"
                        >
                          Log Attendance
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </AppCard>

            <AppCard title={`Deliverables Awaiting Review (${pendingSubmissions.length})`}>
              {pendingSubmissions.length === 0 ? (
                <p className="text-xs text-slate-500 py-4">
                  No pending deliverables across your teams.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {pendingSubmissions.map(({ team, contribution }) => (
                    <div
                      key={contribution.id}
                      className="p-3 rounded-xl border border-[#D6E4EE] bg-white flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5">
                          <FileCheck className="w-3.5 h-3.5 text-[#1D63ED] shrink-0" />
                          <span className="text-xs font-bold text-[#0A2540] truncate">
                            {contribution.title}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {team.teamName} · By {contribution.authorName || 'Student'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setInspectSub({ team, contribution })}
                        className="h-7 px-2.5 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D63ED] text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                      >
                        <Eye className="w-3 h-3" /> Inspect
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </AppCard>
          </div>

          {/* 3. Absence Red Flags Section */}
          <AppCard title={`Attendance Red Flags — 2+ Absences (${redFlags.length})`}>
            {redFlags.length === 0 ? (
              <p className="text-xs text-slate-500 py-3">
                No red flags — all cohort members are regularly attending consultations.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {redFlags.map(({ team, member }) => (
                  <div
                    key={`${team.id}_${member.id}`}
                    className="p-3 rounded-xl bg-[#FFF1F2] border border-[#FECDD3] flex items-center justify-between gap-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <AlertTriangle className="w-4 h-4 text-[#BE123C] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0A2540] truncate">
                          {member.fullName} {member.usn ? `(${member.usn})` : ''}
                        </div>
                        <div className="text-[11px] text-[#BE123C] font-semibold">
                          {team.teamName} · 2+ Absences Logged
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate(`/mentor/ledger?teamId=${team.id}`)}
                      className="text-[11px] font-bold text-[#0F4C81] hover:underline shrink-0"
                    >
                      View Ledger →
                    </button>
                  </div>
                ))}
              </div>
            )}
          </AppCard>
        </div>
      )}

      {/* Reschedule Modal */}
      <Modal
        isOpen={Boolean(rescheduleApt)}
        onClose={() => setRescheduleApt(null)}
        title="Propose Rescheduled Slot"
      >
        <form onSubmit={handleRescheduleSubmit} className="space-y-3">
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Proposed Date *</label>
            <input
              type="date"
              required
              value={newDate}
              onChange={(e) => setNewDate(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Proposed Time *</label>
            <input
              type="time"
              required
              value={newTime}
              onChange={(e) => setNewTime(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Mentor Note</label>
            <textarea
              rows={2}
              value={rescheduleNotes}
              onChange={(e) => setRescheduleNotes(e.target.value)}
              placeholder="Explain the new proposed window..."
              className="w-full p-2.5 rounded-lg border border-[#D6E4EE] text-xs"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setRescheduleApt(null)} className="btn btn-sm">
              Cancel
            </button>
            <button type="submit" disabled={isRescheduling} className="btn btn-primary btn-sm">
              {isRescheduling ? 'Sending...' : 'Send Reschedule'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Feedback Note Modal */}
      {feedbackTargetTeam && (
        <FeedbackModal
          isOpen={Boolean(feedbackTargetTeam)}
          onClose={() => setFeedbackTargetTeam(null)}
          teamId={feedbackTargetTeam.id}
          teamName={feedbackTargetTeam.name}
          onFeedbackSent={loadTriageData}
        />
      )}

      {/* Contribution Detail Sheet */}
      <ContributionDetailSheet
        isOpen={Boolean(inspectSub)}
        onClose={() => setInspectSub(null)}
        contribution={inspectSub?.contribution || null}
        teamName={inspectSub?.team.teamName}
        onDeleted={loadTriageData}
      />

      <MentorAiFloatingMascot />
    </div>
  );
};
