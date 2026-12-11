import React, { useEffect } from 'react';
import { Award, Mail, RefreshCw, Users, X } from 'lucide-react';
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

  useEffect(() => {
    if (!team) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [team, onClose]);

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
    <div
      className="fixed inset-0 z-50 flex justify-end bg-[#0A2540]/40 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-label={`Team overview for ${team.teamName}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-white h-full shadow-2xl border-l border-[#D6E4EE] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-[#D6E4EE] bg-[#F8FAFC] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-base font-bold text-[#0A2540]">{team.teamName}</h2>
              {team.teamCode && (
                <span className="px-2 py-0.5 rounded bg-[#EAF4F7] text-[#0B4D88] text-[10.5px] font-mono font-bold">
                  {team.teamCode}
                </span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10.5px] font-semibold">
                {team.branch || 'Unassigned'}
              </span>
              {team.semester != null && (
                <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#0B4D88] text-[10.5px] font-semibold">
                  Sem {team.semester}
                </span>
              )}
              {team.batch != null && (
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[10.5px] font-semibold">
                  Batch {team.batch}
                </span>
              )}
              {team.projectCategory && (
                <span className="px-2 py-0.5 rounded bg-[#F3F2FA] text-[#6D65A5] text-[10.5px] font-bold">
                  {team.projectCategory}
                </span>
              )}
              {team.theme && (
                <span className="px-2 py-0.5 rounded bg-[#ECFDF5] text-[#15803D] text-[10.5px] font-semibold">
                  {team.theme}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close team overview"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Assigned Mentor */}
          <div className="rounded-xl border border-[#D6E4EE] p-4 bg-[#F8FBFF] flex items-center justify-between gap-3 flex-wrap">
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Faculty Mentor
              </div>
              <div className="text-sm font-bold text-[#0A2540] mt-0.5">
                {team.mentorName || 'Unassigned'}
              </div>
              {(team.mentorEmail || team.mentorDepartment) && (
                <div className="text-xs text-slate-500 mt-0.5">
                  {team.mentorDepartment || ''}
                  {team.mentorDepartment && team.mentorEmail ? ' · ' : ''}
                  {team.mentorEmail || ''}
                </div>
              )}
            </div>
            {onReassignMentor && (
              <button
                type="button"
                onClick={() => onReassignMentor(team)}
                className="h-8 px-3 rounded-lg border border-[#93C5FD] bg-white hover:bg-[#EFF6FF] text-xs font-semibold text-[#0B4D88] inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Reassign Mentor</span>
              </button>
            )}
          </div>

          {/* Abstract & Objectives */}
          <div className="space-y-3">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Project Abstract
              </h3>
              <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 border border-[#D6E4EE] rounded-xl p-3.5 whitespace-pre-wrap">
                {team.abstractText?.trim() || 'No project abstract submitted yet.'}
              </p>
            </div>
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1.5">
                Objectives
              </h3>
              <p className="text-xs text-slate-700 leading-relaxed bg-slate-50 border border-[#D6E4EE] rounded-xl p-3.5 whitespace-pre-wrap">
                {team.objectives?.trim() || 'No project objectives specified yet.'}
              </p>
            </div>
          </div>

          {/* Scoped Marks */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                <Award className="w-3.5 h-3.5 text-[#0B4D88]" />
                Evaluation Marks ({evalConfig.scopeKey})
              </h3>
              <span className="text-xs font-bold font-mono text-[#15803D]">
                Total: {team.totalMarks}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {sortedPhases.map((ph) => {
                const score = resolvePhaseScore(ph.name, ph.phaseNumber);
                return (
                  <div
                    key={ph.id}
                    className="rounded-xl border border-[#D6E4EE] p-3 bg-white flex flex-col justify-between"
                  >
                    <span className="text-[11px] font-semibold text-slate-500 truncate">
                      {ph.shortName || ph.name}
                    </span>
                    <div className="mt-1 text-base font-bold font-mono text-[#0A2540]">
                      {score !== null ? score : '—'}
                      <span className="text-xs font-normal text-slate-400">
                        /{ph.maxMarks}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Roster Members */}
          <div className="space-y-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#0B4D88]" />
              Team Members ({team.members.length})
            </h3>
            {team.members.length === 0 ? (
              <div className="rounded-xl border border-[#D6E4EE] p-4 text-xs text-slate-500 text-center">
                No members recorded for this team.
              </div>
            ) : (
              <div className="rounded-xl border border-[#D6E4EE] divide-y divide-slate-100 bg-white">
                {team.members.map((m) => (
                  <div key={m.id} className="px-4 py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0A2540] truncate">
                        {m.fullName}
                      </div>
                      {m.email && (
                        <div className="text-[11px] text-slate-500 truncate flex items-center gap-1 mt-0.5">
                          <Mail className="w-3 h-3 shrink-0" />
                          <span>{m.email}</span>
                        </div>
                      )}
                    </div>
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[11px] font-semibold shrink-0">
                      {m.usn || 'No USN'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
