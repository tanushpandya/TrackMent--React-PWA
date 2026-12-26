import React, { useEffect, useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Copy,
  Check,
  Award,
  UserMinus,
  ArrowRightLeft,
  ShieldCheck,
  XCircle,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useToast } from '../../context/ToastContext';
import { useEffectiveEvaluationConfig } from '../../hooks/useEvaluationConfigs';
import { TeamService } from '../../services/team.service';
import {
  LeadTransferRequestModel,
  MentorRequestModel,
  ProfileModel,
  TeamDeparture,
  TeamEvaluation,
} from '../../types';
import { ObjectivesChecklistWidget } from '../../components/dashboard/ObjectivesChecklistWidget';
import { TeamReportSubmissionCard } from '../../components/common/TeamReportSubmissionCard';
import { DepartedMembersSection } from '../../components/common/DepartedMembersSection';
import { ProfileViewSheet } from '../../components/common/ProfileViewSheet';
import { formatUserError } from '../../utils/errorSanitizer';
import { matchEvaluationToPhase, resolveMemberEvaluationScore } from '../../utils/phaseMatcher';

export const TeamInfoScreen: React.FC = () => {
  const { user, profile, isLead, refreshProfile } = useAuth();
  const { team, members, mentor, refreshTeam } = useTeam();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [copiedCode, setCopiedCode] = useState(false);
  const [departures, setDepartures] = useState<TeamDeparture[]>([]);
  const [evaluations, setEvaluations] = useState<TeamEvaluation[]>([]);
  const [isMarksVisible, setIsMarksVisible] = useState<boolean>(true);
  const [outgoingTransfer, setOutgoingTransfer] = useState<LeadTransferRequestModel | null>(null);
  const [sentMentorRequests, setSentMentorRequests] = useState<MentorRequestModel[]>([]);

  // Inline team name edit state
  const [isEditingName, setIsEditingName] = useState(false);
  const [teamNameDraft, setTeamNameDraft] = useState('');

  // Edit Project Info modal state
  const [isEditProjectOpen, setIsEditProjectOpen] = useState(false);
  const [projectTitleDraft, setProjectTitleDraft] = useState('');
  const [projectThemeDraft, setProjectThemeDraft] = useState('');
  const [projectBranchDraft, setProjectBranchDraft] = useState('');
  const [projectCategoryDraft, setProjectCategoryDraft] = useState<'INTRA_DEPT' | 'INTERDISCIPLINARY'>('INTRA_DEPT');
  const [projectGistDraft, setProjectGistDraft] = useState('');
  const [abstractDraft, setAbstractDraft] = useState('');
  const [objectivesDraft, setObjectivesDraft] = useState('');
  const [savingProject, setSavingProject] = useState(false);

  const { config: evalConfig } = useEffectiveEvaluationConfig({
    branch: team?.branch,
    semester: team?.semester,
    projectCategory: team?.projectCategory,
  });

  // Member inspection & governance modals
  const [inspectedProfile, setInspectedProfile] = useState<ProfileModel | null>(null);
  const [isLeaveModalOpen, setIsLeaveModalOpen] = useState(false);
  const [isRevertModalOpen, setIsRevertModalOpen] = useState(false);
  const [isTransferModalOpen, setIsTransferModalOpen] = useState(false);
  const [selectedMemberForTransfer, setSelectedMemberForTransfer] = useState<ProfileModel | null>(null);
  const [memberToRemove, setMemberToRemove] = useState<ProfileModel | null>(null);
  const [actionLoading, setActionLoading] = useState(false);

  const isLeader = Boolean(isLead || (team && user && team.leaderId === user.id));

  useEffect(() => {
    if (team) {
      setTeamNameDraft(team.teamName);
      setProjectTitleDraft(team.projectTitle || '');
      setProjectThemeDraft(team.theme || '');
      setProjectBranchDraft(team.branch || 'CSE');
      setProjectCategoryDraft(
        (team.projectCategory || '').toUpperCase() === 'INTERDISCIPLINARY'
          ? 'INTERDISCIPLINARY'
          : 'INTRA_DEPT'
      );
      setProjectGistDraft(team.projectGist || '');
      setAbstractDraft(team.abstractText || team.projectGist || '');
      setObjectivesDraft(team.objectives || '');
    }
  }, [team]);

  const loadExtras = useCallback(async () => {
    if (!team) return;
    try {
      const [deps, evals, vis, outTx, mentorReqs] = await Promise.all([
        TeamService.fetchDepartures(team.id),
        TeamService.fetchTeamEvaluations(team.id),
        TeamService.fetchMarksVisibility(team.id),
        TeamService.fetchOutgoingLeadTransfer(team.id).catch(() => null),
        !team.mentorId ? TeamService.fetchTeamSentMentorRequests(team.id).catch(() => []) : Promise.resolve([]),
      ]);
      setDepartures(deps);
      setEvaluations(evals);
      setIsMarksVisible(vis);
      setOutgoingTransfer(outTx);
      setSentMentorRequests(mentorReqs.filter((r) => r.status === 'PENDING'));
    } catch (e) {
      console.error('Error loading team extras:', e);
    }
  }, [team]);

  useEffect(() => {
    loadExtras();
  }, [loadExtras]);

  const copyCode = async () => {
    const code = team?.teamCode;
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      showToast(`Team code ${code} copied!`, 'success');
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      showToast('Failed to copy code', 'error');
    }
  };

  const handleSaveTeamName = async () => {
    if (!team || !teamNameDraft.trim()) return;
    try {
      await TeamService.updateTeamName(team.id, teamNameDraft.trim());
      await refreshTeam();
      setIsEditingName(false);
      showToast(`Team name updated to ${teamNameDraft.trim()}.`, 'success');
    } catch (err) {
      showToast(formatUserError(err, 'Failed to update team name'), 'error');
    }
  };

  const handleSaveProjectInfo = async () => {
    if (!team) return;
    setSavingProject(true);
    try {
      await TeamService.updateProjectInfo({
        teamId: team.id,
        projectTitle: projectTitleDraft.trim() || team.projectTitle,
        projectGist: projectGistDraft.trim() || abstractDraft.trim(),
        theme: projectThemeDraft.trim() || team.theme,
        branch: projectBranchDraft.trim() || team.branch,
        projectCategory: projectCategoryDraft,
        abstractText: abstractDraft.trim(),
        objectives: objectivesDraft.trim() || team.objectives,
      });
      await refreshTeam();
      setIsEditProjectOpen(false);
      showToast('Project details updated successfully.', 'success');
    } catch (err) {
      showToast(formatUserError(err, 'Failed to update project info'), 'error');
    } finally {
      setSavingProject(false);
    }
  };

  const handleLeaveTeam = async () => {
    setActionLoading(true);
    try {
      const removed = await TeamService.leaveTeam();
      showToast(
        `You have left the team. ${removed} contribution(s) removed from project history.`,
        'info'
      );
      await refreshTeam();
      navigate('/team-formation/before-team');
    } catch (err) {
      showToast(formatUserError(err, 'Failed to leave team.'), 'error');
      setIsLeaveModalOpen(false);
    } finally {
      setActionLoading(false);
    }
  };

  const handleRevertToMember = async () => {
    setActionLoading(true);
    try {
      await TeamService.revertLeadToMember();
      await Promise.all([refreshTeam(), refreshProfile()]);
      showToast('Team disbanded and role reverted to Student.', 'info');
      setIsRevertModalOpen(false);
      navigate('/team-formation/before-team');
    } catch (err) {
      showToast(formatUserError(err, 'Could not revert to member while teammates remain.'), 'error');
      setIsRevertModalOpen(false);
    } finally {
      setActionLoading(false);
    }
  };

  const handleTransferLeadership = async () => {
    if (!team || !user || !selectedMemberForTransfer) return;
    setActionLoading(true);
    try {
      await TeamService.requestLeadTransfer(team.id, user.id, selectedMemberForTransfer.id);
      showToast(`Leadership transfer request sent to ${selectedMemberForTransfer.fullName}.`, 'success');
      setIsTransferModalOpen(false);
      setSelectedMemberForTransfer(null);
      await loadExtras();
    } catch (err) {
      showToast(formatUserError(err, 'Failed to initiate leadership transfer'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelLeadTransfer = async () => {
    if (!outgoingTransfer) return;
    try {
      await TeamService.cancelLeadTransfer(outgoingTransfer.id);
      showToast('Leadership transfer request cancelled.', 'info');
      setOutgoingTransfer(null);
    } catch (err) {
      showToast(formatUserError(err, 'Could not cancel leadership transfer.'), 'error');
    }
  };

  const handleRemoveMember = async () => {
    if (!team || !memberToRemove) return;
    setActionLoading(true);
    try {
      await TeamService.removeTeamMember(team.id, memberToRemove.id);
      showToast(`${memberToRemove.fullName} removed from team.`, 'info');
      setMemberToRemove(null);
      await Promise.all([refreshTeam(), loadExtras()]);
    } catch (err) {
      showToast(formatUserError(err, 'Failed to remove team member.'), 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleCancelMentorRequest = async (mentorId: string) => {
    if (!team) return;
    try {
      await TeamService.cancelMentorRequest(team.id, mentorId);
      showToast('Mentorship request cancelled.', 'info');
      await loadExtras();
    } catch (err) {
      showToast(formatUserError(err, 'Could not cancel mentorship request.'), 'error');
    }
  };

  const defaultAbstract =
    team?.abstractText ||
    team?.projectGist ||
    'No project abstract has been added yet. Click "Edit Project Info" to define your project scope, objectives, and tech stack.';

  const validEvaluations = evaluations.filter((e) => e.phaseName !== '__MARKS_VISIBILITY__');
  const dynamicPhaseRows = evalConfig.phases.map((phase) => {
    const evalRow = matchEvaluationToPhase(validEvaluations, phase);
    const resolved = resolveMemberEvaluationScore(evalRow, user?.id, profile?.usn);
    const maxMarks = Number(evalRow?.maxMarks || phase.maxMarks || 0);
    return {
      phase,
      evalRow,
      score: resolved ? resolved.score : null,
      maxMarks,
    };
  });

  const total = dynamicPhaseRows.reduce((sum, row) => sum + (row.score ?? 0), 0);
  const maxTotal = dynamicPhaseRows.reduce((sum, row) => sum + row.maxMarks, 0);

  return (
    <div className="space-y-5">
      {/* Top Team Identity & Inline Name Editor Header */}
      <div className="surface-card p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2.5 flex-wrap">
            {isEditingName ? (
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={teamNameDraft}
                  onChange={(e) => setTeamNameDraft(e.target.value)}
                  className="h-9 px-3 rounded-lg border border-[#1D63ED] bg-white text-base font-bold text-[#0A2540] outline-none"
                />
                <button
                  onClick={handleSaveTeamName}
                  className="h-9 px-3.5 rounded-lg bg-[#1D63ED] text-white text-xs font-semibold hover:bg-[#1752C9]"
                >
                  Save
                </button>
                <button
                  onClick={() => setIsEditingName(false)}
                  className="h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <>
                <h1 className="text-xl font-bold text-[#0A2540] tracking-tight">
                  {team?.teamName || 'Team Workspace'}
                </h1>
                {isLeader && (
                  <button
                    type="button"
                    onClick={() => setIsEditingName(true)}
                    className="h-7 px-2.5 rounded-md border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-blue-100 text-[#1D63ED] text-xs font-semibold transition-colors"
                  >
                    Edit Name
                  </button>
                )}
              </>
            )}

            {Boolean(team?.teamCode) && (
              <button
                type="button"
                onClick={copyCode}
                title="Click to copy team code"
                className="h-7 px-2.5 rounded-md border border-[#D6E4EE] bg-slate-50 hover:bg-slate-100 font-mono text-xs font-bold text-[#0A2540] inline-flex items-center gap-1.5 transition-colors"
              >
                <span>{team?.teamCode}</span>
                {copiedCode ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3 text-slate-400" />}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <span className="px-2.5 py-0.5 rounded-md bg-[#EAF3FA] text-[#0B4D88] border border-[#B9D4EA] text-xs font-semibold">
              {team?.theme || 'General'}
            </span>
            <span className="px-2.5 py-0.5 rounded-md bg-slate-100 text-slate-700 border border-slate-200 text-xs font-semibold">
              {team?.branch || 'CSE'}
            </span>
            {team?.projectCategory && (
              <span className="px-2.5 py-0.5 rounded-md bg-[#F6EFE2] text-[#A67827] border border-[#E5CE9F] text-xs font-semibold">
                {team.projectCategory === 'INTERDISCIPLINARY' ? 'Interdisciplinary' : 'Intra-Dept'}
              </span>
            )}
            {mentor && (
              <button
                type="button"
                onClick={() => setInspectedProfile(mentor)}
                className="px-2.5 py-0.5 rounded-md bg-indigo-50 text-indigo-700 border border-indigo-200 text-xs font-semibold hover:bg-indigo-100 transition-colors"
              >
                Mentor: {mentor.fullName}
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
          {isLeader && (
            <button
              type="button"
              onClick={() => navigate('/lead/progress')}
              className="h-9 px-3.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] hover:bg-blue-100 text-[#1D63ED] text-xs font-semibold transition-colors"
            >
              Update Progress ({team?.currentProgressPct ?? 0}%)
            </button>
          )}
          <button
            onClick={() => navigate(isLeader ? '/lead/ledger' : '/student/ledger')}
            className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-[#0A2540] text-xs font-semibold transition-colors"
          >
            View Entry Ledger →
          </button>
        </div>
      </div>

      {/* Outgoing Lead Transfer Banner */}
      {isLeader && outgoingTransfer && (
        <div className="surface-card p-4 border-[#FDE68A] bg-[#FFFBEB] flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2.5 text-xs text-[#92400E]">
            <ArrowRightLeft className="w-4 h-4 shrink-0" />
            <span>
              Pending leadership transfer to <strong>{outgoingTransfer.toUserName || 'teammate'}</strong>. Waiting for acceptance.
            </span>
          </div>
          <button
            type="button"
            onClick={handleCancelLeadTransfer}
            className="h-7 px-3 rounded-lg border border-[#F59E0B] bg-white text-[#B45309] text-xs font-bold hover:bg-amber-50"
          >
            Cancel Transfer
          </button>
        </div>
      )}

      {/* 2-Column Desktop Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column (7 cols): Abstract, Objectives Checklist & Real Institutional Reports */}
        <div className="lg:col-span-7 space-y-5">
          {/* Project Information & Overview */}
          <div className="surface-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-[14.5px] font-bold text-[#0A2540]">
                  {team?.projectTitle || 'Project Information & Overview'}
                </h2>
                <p className="text-xs text-slate-500">Abstract &amp; problem statement visible to your faculty mentor</p>
              </div>
              {isLeader && (
                <button
                  onClick={() => setIsEditProjectOpen(true)}
                  className="h-8 px-3 rounded-lg bg-[#0F4C81] hover:bg-[#1D63ED] text-white text-xs font-semibold transition-colors shrink-0"
                >
                  Edit Project Info
                </button>
              )}
            </div>

            <p className="text-[13.5px] text-slate-700 leading-relaxed whitespace-pre-wrap">{defaultAbstract}</p>

            {/* Interactive Objectives Checklist */}
            <div className="pt-4 border-t border-slate-100">
              {team && (
                <ObjectivesChecklistWidget team={team} isLeader={isLeader} onUpdated={refreshTeam} />
              )}
            </div>
          </div>

          {/* Real Institutional Team Project Reports */}
          {team && (
            <TeamReportSubmissionCard team={team} isLeader={isLeader} onUpdated={refreshTeam} />
          )}
        </div>

        {/* Right Column (5 cols): Marks, Mentor Card & Roster */}
        <div className="lg:col-span-5 space-y-5">
          {/* CIE Academic Marks */}
          <div className="surface-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-[14px] font-bold text-[#0A2540]">Academic Marks</h3>
                <p className="text-xs text-slate-500">
                  {mentor ? `Evaluated by ${mentor.fullName}` : 'Faculty Evaluation'}
                </p>
              </div>
              <span
                className={`px-2 py-0.5 rounded text-xs font-bold font-mono ${
                  evaluations.length > 0 && isMarksVisible
                    ? 'bg-[#ECFDF5] text-[#15803D] border border-[#A7F3D0]'
                    : 'bg-slate-100 text-slate-600 border border-slate-200'
                }`}
              >
                {evaluations.length > 0 && isMarksVisible ? 'Released' : 'Under Review'}
              </span>
            </div>

            {/* Score Progress Bar */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-slate-600">Total Progress</span>
                <span className="font-mono text-[#1D63ED] font-bold">
                  {evaluations.length > 0 && isMarksVisible
                    ? `${total} / ${maxTotal} (${Math.round((total / maxTotal) * 100)}%)`
                    : 'Pending Faculty Release'}
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#1D63ED]"
                  style={{
                    width: `${evaluations.length > 0 && isMarksVisible ? Math.min(100, (total / maxTotal) * 100) : 0}%`,
                  }}
                />
              </div>
            </div>

            {/* Dynamic Scoped Evaluation Phases */}
            {isMarksVisible ? (
              <div className="space-y-2.5">
                {dynamicPhaseRows.map(({ phase, evalRow, score, maxMarks }) => (
                  <div
                    key={phase.id}
                    className={`p-3 rounded-lg border flex items-center justify-between ${
                      score !== null
                        ? 'border-[#A9DAD2] bg-[#E3F3F0]/60'
                        : 'border-slate-200 bg-slate-50/50'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-bold text-[#102F48]">{phase.name}</div>
                      <div className="text-[11px] text-[#48647D] font-mono">
                        {evalRow?.createdAt
                          ? `Evaluated on ${new Date(evalRow.createdAt).toLocaleDateString()}`
                          : 'Awaiting Review'}
                      </div>
                    </div>
                    <span
                      className={`font-mono font-bold text-sm ${
                        score !== null ? 'text-[#226B60]' : 'text-slate-400'
                      }`}
                    >
                      {score !== null ? `${score}/${maxMarks}` : `--/${maxMarks}`}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-3.5 rounded-lg border border-[#D6E4EE] bg-slate-50 text-xs text-slate-600">
                Marks are currently withheld for review by your faculty mentor.
              </div>
            )}
          </div>

          {/* Faculty Mentor Supervision Card */}
          <div className="surface-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-[14px] font-bold text-[#0A2540]">Faculty Mentor</h3>
                <p className="text-xs text-slate-500">Academic guide &amp; CIE evaluator</p>
              </div>
              {!mentor && isLeader && (
                <button
                  type="button"
                  onClick={() => navigate('/lead/browse-mentors')}
                  className="h-7 px-3 rounded-lg bg-[#1D63ED] hover:bg-[#1752C9] text-white text-xs font-semibold"
                >
                  Find Mentor
                </button>
              )}
            </div>

            {mentor ? (
              <button
                type="button"
                onClick={() => setInspectedProfile(mentor)}
                className="w-full p-3 rounded-xl border border-[#D6E4EE] bg-white hover:bg-slate-50 flex items-center justify-between gap-3 text-left transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D63ED] flex items-center justify-center shrink-0">
                    <Award className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#0A2540] truncate">{mentor.fullName}</div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {mentor.department || 'Faculty Mentor'} {mentor.facultyCode ? `• ${mentor.facultyCode}` : ''}
                    </div>
                  </div>
                </div>
                <span className="text-xs font-semibold text-[#1D63ED] shrink-0">Inspect →</span>
              </button>
            ) : (
              <div className="space-y-2">
                <div className="p-3 rounded-xl border border-dashed border-[#D6E4EE] bg-slate-50/70 text-xs text-slate-500">
                  No mentor assigned yet.
                </div>
                {sentMentorRequests.map((req) => (
                  <div
                    key={req.id}
                    className="p-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-bold text-[#0A2540] truncate">{req.mentorName || 'Faculty Mentor'}</div>
                      <div className="text-[11px] text-[#B45309]">Request Pending</div>
                    </div>
                    {isLeader && (
                      <button
                        type="button"
                        onClick={() => handleCancelMentorRequest(req.mentorId)}
                        className="text-xs font-bold text-[#BE123C] hover:underline shrink-0"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Team Roster & Members */}
          <div className="surface-card p-5 space-y-4">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h3 className="text-[14px] font-bold text-[#0A2540]">Team Roster</h3>
                <p className="text-xs text-slate-500">{members.length} active engineering members</p>
              </div>
              {!isLeader && (
                <button
                  onClick={() => setIsLeaveModalOpen(true)}
                  className="text-xs font-semibold text-[#BE123C] hover:underline"
                >
                  Leave Team
                </button>
              )}
              {isLeader && members.length <= 1 && (
                <button
                  onClick={() => setIsRevertModalOpen(true)}
                  className="text-xs font-semibold text-[#BE123C] hover:underline"
                >
                  Revert to Member &amp; Disband
                </button>
              )}
            </div>

            <div className="space-y-2.5">
              {members.length === 0 ? (
                <div className="p-4 rounded-xl border border-[#D6E4EE] text-center text-xs text-slate-400">
                  No teammates joined yet. Share your team code to recruit members!
                </div>
              ) : (
                members.map((m) => {
                  const isMemberLead = team?.leaderId === m.id || m.role === 'TEAM_LEAD';
                  return (
                    <div
                      key={m.id}
                      onClick={() => setInspectedProfile(m)}
                      className="p-3 rounded-xl border border-[#D6E4EE] bg-white flex items-center justify-between gap-3 hover:bg-slate-50/70 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-[#0F4C81] text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-2xs">
                          {m.fullName.charAt(0)}
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-[#0A2540] truncate">{m.fullName}</div>
                          <div className="text-[11px] text-slate-500 font-mono truncate">
                            {m.usn || m.email || 'Student'}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                        {isMemberLead ? (
                          <span className="px-2 py-0.5 rounded bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] text-[10px] font-bold font-mono">
                            LEAD
                          </span>
                        ) : (
                          <>
                            <span className="px-2 py-0.5 rounded bg-[#DCFCE7] text-[#15803D] border border-[#BBF7D0] text-[10px] font-bold font-mono">
                              MEMBER
                            </span>
                            {isLeader && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedMemberForTransfer(m);
                                    setIsTransferModalOpen(true);
                                  }}
                                  className="h-6 px-2 rounded border border-[#D6E4EE] bg-white hover:bg-slate-50 text-[10.5px] font-semibold text-slate-600 transition-colors"
                                >
                                  Make Lead
                                </button>
                                <button
                                  type="button"
                                  title="Remove member from team"
                                  onClick={() => setMemberToRemove(m)}
                                  className="h-6 w-6 rounded border border-[#FECDD3] bg-[#FFF1F2] hover:bg-rose-100 text-[#BE123C] flex items-center justify-center transition-colors"
                                >
                                  <UserMinus className="w-3 h-3" />
                                </button>
                              </>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {departures.length > 0 && <DepartedMembersSection departures={departures} />}
          </div>
        </div>
      </div>

      {/* Edit Project Info Modal */}
      {isEditProjectOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A2540]/40 backdrop-blur-[2px]">
          <div className="surface-card rounded-xl max-w-lg w-full overflow-hidden shadow-modal">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-base font-bold text-[#102F48]">Edit Project Information</h3>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setIsEditProjectOpen(false)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold text-[#102F48] mb-1">Project Title</label>
                <input
                  type="text"
                  value={projectTitleDraft}
                  onChange={(e) => setProjectTitleDraft(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#D1E2EC] bg-white text-[#102F48] outline-none focus:border-[#0B4D88]"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-[#102F48] mb-1">Theme / Track</label>
                  <input
                    type="text"
                    value={projectThemeDraft}
                    onChange={(e) => setProjectThemeDraft(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-[#D1E2EC] bg-white text-[#102F48] outline-none focus:border-[#0B4D88]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#102F48] mb-1">Branch</label>
                  <input
                    type="text"
                    value={projectBranchDraft}
                    onChange={(e) => setProjectBranchDraft(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-[#D1E2EC] bg-white text-[#102F48] outline-none focus:border-[#0B4D88]"
                  />
                </div>
                <div>
                  <label className="block font-bold text-[#102F48] mb-1">Category</label>
                  <select
                    value={projectCategoryDraft}
                    onChange={(e) => setProjectCategoryDraft(e.target.value as 'INTRA_DEPT' | 'INTERDISCIPLINARY')}
                    className="w-full h-9 px-2.5 rounded-lg border border-[#D1E2EC] bg-white text-[#102F48] outline-none focus:border-[#0B4D88]"
                  >
                    <option value="INTRA_DEPT">Intra-Department</option>
                    <option value="INTERDISCIPLINARY">Interdisciplinary</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold text-[#102F48] mb-1">Project Gist (Short Summary)</label>
                <input
                  type="text"
                  value={projectGistDraft}
                  onChange={(e) => setProjectGistDraft(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#D1E2EC] bg-white text-[#102F48] outline-none focus:border-[#0B4D88]"
                />
              </div>
              <div>
                <label className="block font-bold text-[#102F48] mb-1">Full Abstract</label>
                <textarea
                  rows={4}
                  value={abstractDraft}
                  onChange={(e) => setAbstractDraft(e.target.value)}
                  placeholder="Enter refined problem formulation, dataset characteristics, and algorithmic scope..."
                  className="w-full p-3 rounded-lg border border-[#D1E2EC] bg-white text-[#102F48] outline-none focus:border-[#0B4D88] leading-relaxed"
                />
              </div>
              <div>
                <label className="block font-bold text-[#102F48] mb-1">Objectives Checklist</label>
                <textarea
                  rows={3}
                  value={objectivesDraft}
                  onChange={(e) => setObjectivesDraft(e.target.value)}
                  placeholder="[ ] Complete architecture and schema design"
                  className="w-full p-3 rounded-lg border border-[#D1E2EC] bg-white text-[#102F48] outline-none focus:border-[#0B4D88] leading-relaxed"
                />
              </div>
            </div>
            <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-100 flex justify-end gap-2.5">
              <button
                onClick={() => setIsEditProjectOpen(false)}
                className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-600"
              >
                Cancel
              </button>
              <button
                disabled={savingProject}
                onClick={handleSaveProjectInfo}
                className="h-8 px-4 rounded-lg bg-[#1D63ED] text-white text-xs font-semibold hover:bg-[#1752C9] disabled:opacity-50"
              >
                {savingProject ? 'Saving...' : 'Save Changes'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Transfer Leadership Modal */}
      {isTransferModalOpen && selectedMemberForTransfer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A2540]/40 backdrop-blur-[2px]">
          <div className="surface-card rounded-xl max-w-md w-full overflow-hidden shadow-modal p-5 space-y-4">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] text-[11px] font-bold">
              Leadership Transfer
            </div>
            <h3 className="text-base font-bold text-[#0A2540]">
              Transfer Team Lead Role to {selectedMemberForTransfer.fullName}?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Once <strong>{selectedMemberForTransfer.fullName}</strong> accepts this invitation, they will assume all Team Lead governance privileges and your role will transition to Student Member.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                onClick={() => {
                  setIsTransferModalOpen(false);
                  setSelectedMemberForTransfer(null);
                }}
                className="h-8 px-3 rounded-lg border border-[#D6E4EE] text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                disabled={actionLoading}
                onClick={handleTransferLeadership}
                className="h-8 px-4 rounded-lg bg-[#1D63ED] hover:bg-[#1752C9] text-white text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {actionLoading ? 'Sending...' : 'Send Transfer Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove Member Confirmation Modal */}
      {memberToRemove && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A2540]/40 backdrop-blur-[2px]">
          <div className="surface-card rounded-xl max-w-md w-full overflow-hidden shadow-modal p-5 space-y-4">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-rose-50 text-[#DC2626] border border-rose-200 text-[11px] font-bold">
              Remove Member
            </div>
            <h3 className="text-base font-bold text-[#0A2540]">
              Remove {memberToRemove.fullName} from {team?.teamName}?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              This will remove their access to the team workspace and record their departure in the departed members audit log.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                onClick={() => setMemberToRemove(null)}
                className="h-8 px-3 rounded-lg border border-[#D6E4EE] text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                disabled={actionLoading}
                onClick={handleRemoveMember}
                className="h-8 px-4 rounded-lg bg-[#DC2626] hover:bg-red-700 text-white text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {actionLoading ? 'Removing...' : 'Confirm Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Solo Lead Revert & Disband Modal */}
      {isRevertModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A2540]/40 backdrop-blur-[2px]">
          <div className="surface-card rounded-xl max-w-md w-full overflow-hidden shadow-modal p-5 space-y-4">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-rose-50 text-[#DC2626] border border-rose-200 text-[11px] font-bold">
              Disband Empty Team
            </div>
            <h3 className="text-base font-bold text-[#0A2540]">
              Revert to Student &amp; Delete {team?.teamName}?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              As the sole remaining member, reverting to a standard student account will permanently delete this empty team so you can join or create another team.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                onClick={() => setIsRevertModalOpen(false)}
                className="h-8 px-3 rounded-lg border border-[#D6E4EE] text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                disabled={actionLoading}
                onClick={handleRevertToMember}
                className="h-8 px-4 rounded-lg bg-[#DC2626] hover:bg-red-700 text-white text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {actionLoading ? 'Disbanding...' : 'Confirm Disband & Revert'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Leave Team Confirmation Modal */}
      {isLeaveModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A2540]/40 backdrop-blur-[2px]">
          <div className="surface-card rounded-xl max-w-md w-full overflow-hidden shadow-modal p-5 space-y-4">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-rose-50 text-[#DC2626] border border-rose-200 text-[11px] font-bold">
              Confirm Action
            </div>
            <h3 className="text-base font-bold text-[#0A2540]">
              Leave {team?.teamName || 'Team'}?
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Leaving this team will revoke your access to shared project deliverables and future milestone evaluations under <strong>{mentor?.fullName || 'Faculty Mentor'}</strong>. Your verified contributions remain archived in the cohort audit log.
            </p>
            <div className="flex justify-end gap-2.5 pt-2">
              <button
                onClick={() => setIsLeaveModalOpen(false)}
                className="h-8 px-3 rounded-lg border border-[#D6E4EE] text-xs font-semibold text-slate-600 hover:bg-slate-50"
              >
                Stay in Team
              </button>
              <button
                disabled={actionLoading}
                onClick={handleLeaveTeam}
                className="h-8 px-4 rounded-lg bg-[#DC2626] hover:bg-red-700 text-white text-xs font-semibold transition-colors disabled:opacity-50"
              >
                {actionLoading ? 'Leaving...' : 'Confirm Leave'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unified Profile Sheet for Members & Mentor */}
      <ProfileViewSheet
        isOpen={Boolean(inspectedProfile)}
        onClose={() => setInspectedProfile(null)}
        profile={inspectedProfile}
        evaluations={inspectedProfile && inspectedProfile.role !== 'MENTOR' ? evaluations : undefined}
        onMakeTeamLead={
          isLeader &&
          inspectedProfile &&
          inspectedProfile.role !== 'MENTOR' &&
          inspectedProfile.id !== team?.leaderId
            ? () => {
                setSelectedMemberForTransfer(inspectedProfile);
                setInspectedProfile(null);
                setIsTransferModalOpen(true);
              }
            : undefined
        }
        onRemoveFromTeam={
          isLeader &&
          inspectedProfile &&
          inspectedProfile.role !== 'MENTOR' &&
          inspectedProfile.id !== team?.leaderId
            ? () => {
                setMemberToRemove(inspectedProfile);
                setInspectedProfile(null);
              }
            : undefined
        }
      />
    </div>
  );
};
