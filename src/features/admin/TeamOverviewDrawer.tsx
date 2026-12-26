import React from 'react';
import { Award, Mail, RefreshCw, Users } from 'lucide-react';
import { ResponsiveSheet } from '../../components/common/ResponsiveSheet';
import { EmptyStateView } from '../../components/common/StateViews';
import { AdminTeamRow } from '../../types/admin';
import { useEffectiveEvaluationConfig } from '../../hooks/useEvaluationConfigs';

export interface TeamOverviewDrawerProps {
  team: AdminTeamRow | null;
  onClose: () => void;
  onReassignMentor?: (team: AdminTeamRow) => void;
}

export const TeamOverviewDrawer: React.FC<TeamOverviewDrawerProps> = ({
  team,
  onClose,
  onReassignMentor,
}) => {
  const { config: evalConfig } = useEffectiveEvaluationConfig({
    branch: team?.branch,
    semester: team?.semester,
    projectCategory: team?.projectCategory,
  });

  if (!team) return null;

  const sortedPhases = [...evalConfig.phases].sort((a, b) => a.phaseNumber - b.phaseNumber);
  const resolvePhaseScore = (phaseName: string, phaseNum: number): number | null => {
    if (team.phaseMarks[phaseName] !== undefined) return team.phaseMarks[phaseName];
    const targetLower = phaseName.trim().toLowerCase();
    for (const [k, v] of Object.entries(team.phaseMarks)) {
      if (k.trim().toLowerCase() === targetLower) return v;
    }
    if (phaseNum === 1) return team.phase1Marks;
    if (phaseNum === 2) return team.phase2Marks;
    if (phaseNum === 3) return team.phase3Marks;
    return null;
  };

  return (
    <ResponsiveSheet
      isOpen={Boolean(team)}
      onClose={onClose}
      title={team.teamName}
      subtitle={team.teamCode ? `Code ${team.teamCode}` : undefined}
      desktopWidth={580}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap gap-1.5">
          <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[11px] font-medium">
            {team.branch || 'Unassigned'}
          </span>
          {team.semester != null && (
            <span className="px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] text-[11px] font-medium">
              Term {team.semester}
            </span>
          )}
          {team.batch != null && (
            <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-[11px] font-medium">
              Batch {team.batch}
            </span>
          )}
          {team.projectCategory && (
            <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-[11px] font-medium">
              {team.projectCategory}
            </span>
          )}
          {team.theme && (
            <span className="px-2 py-0.5 rounded-[6px] bg-[var(--status-confirmed-bg)] border border-[var(--border-subtle)] text-[var(--status-confirmed-text)] text-[11px] font-medium">
              {team.theme}
            </span>
          )}
        </div>

        {/* Assigned Mentor */}
        <div className="rounded-[12px] border border-[var(--border-subtle)] p-4 bg-[var(--surface-subtle)] flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="text-[11.5px] font-medium text-[var(--text-muted)]">Faculty mentor</div>
            <div className="text-sm font-medium text-[var(--text-primary)] mt-0.5">
              {team.mentorName || 'Unassigned'}
            </div>
            {(team.mentorEmail || team.mentorDepartment) && (
              <div className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
                {team.mentorDepartment || ''}
                {team.mentorDepartment && team.mentorEmail ? ', ' : ''}
                {team.mentorEmail || ''}
              </div>
            )}
          </div>
          {onReassignMentor && (
            <button
              type="button"
              onClick={() => onReassignMentor(team)}
              className="btn btn-sm text-[var(--accent)]"
            >
              <RefreshCw className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>Reassign mentor</span>
            </button>
          )}
        </div>

        {/* Abstract & Objectives */}
        <div className="space-y-3">
          <div>
            <h3 className="text-[12px] font-medium text-[var(--text-secondary)] mb-1.5">
              Project abstract
            </h3>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed bg-[var(--surface-subtle)] border border-[var(--border-subtle)] rounded-[12px] p-3.5 whitespace-pre-wrap">
              {team.abstractText?.trim() || 'No project abstract submitted yet.'}
            </p>
          </div>
          <div>
            <h3 className="text-[12px] font-medium text-[var(--text-secondary)] mb-1.5">
              Objectives
            </h3>
            <p className="text-xs text-[var(--text-primary)] leading-relaxed bg-[var(--surface-subtle)] border border-[var(--border-subtle)] rounded-[12px] p-3.5 whitespace-pre-wrap">
              {team.objectives?.trim() || 'No project objectives specified yet.'}
            </p>
          </div>
        </div>

        {/* Scoped Marks */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h3 className="text-[12px] font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={1.6} />
              <span>Evaluation marks ({evalConfig.scopeKey})</span>
            </h3>
            <span className="text-xs font-medium font-mono text-[var(--status-confirmed-text)] tabular-nums">
              Total {team.totalMarks}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {sortedPhases.map((ph) => {
              const score = resolvePhaseScore(ph.name, ph.phaseNumber);
              return (
                <div
                  key={ph.id}
                  className="rounded-[10px] border border-[var(--border-subtle)] p-3 bg-[var(--surface-elevated)] flex flex-col justify-between"
                >
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)] truncate">
                    {ph.shortName || ph.name}
                  </span>
                  <div className="mt-1 text-base font-medium font-mono text-[var(--text-primary)] tabular-nums">
                    {score !== null ? score : '—'}
                    <span className="text-xs text-[var(--text-muted)]">/{ph.maxMarks}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Roster Members */}
        <div className="space-y-2">
          <h3 className="text-[12px] font-medium text-[var(--text-secondary)] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={1.6} />
            <span>Team members ({team.members.length})</span>
          </h3>
          {team.members.length === 0 ? (
            <EmptyStateView
              title="No members recorded"
              reason="Students joining or assigned to this team will appear in this list."
            />
          ) : (
            <div className="rounded-[12px] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] bg-[var(--surface-elevated)]">
              {team.members.map((m) => (
                <div key={m.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                      {m.fullName}
                    </div>
                    {m.email && (
                      <div className="text-[11px] text-[var(--text-muted)] truncate flex items-center gap-1 mt-0.5">
                        <Mail className="w-3 h-3 shrink-0" strokeWidth={1.6} />
                        <span>{m.email}</span>
                      </div>
                    )}
                  </div>
                  <span className="px-2 py-0.5 rounded-[6px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-mono text-[11px] shrink-0">
                    {m.usn || 'No ID'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </ResponsiveSheet>
  );
};
