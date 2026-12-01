import React from 'react';
import { Mail, Hash, Building, GraduationCap, Shield, UserMinus, Crown } from 'lucide-react';
import { Modal } from './Modal';
import { ProfileModel, TeamEvaluation } from '../../types';

interface ProfileViewSheetProps {
  isOpen: boolean;
  onClose: () => void;
  profile: ProfileModel | null;
  evaluations?: TeamEvaluation[];
  validatedContributionCount?: number;
  onMakeTeamLead?: () => void;
  onRemoveFromTeam?: () => void;
  footerActions?: React.ReactNode;
}

export const ProfileViewSheet: React.FC<ProfileViewSheetProps> = ({
  isOpen,
  onClose,
  profile,
  evaluations,
  validatedContributionCount,
  onMakeTeamLead,
  onRemoveFromTeam,
  footerActions,
}) => {
  if (!profile) return null;

  const isMentor = profile.role === 'MENTOR';
  const isLead = profile.role === 'TEAM_LEAD';
  const initial = profile.fullName ? profile.fullName.charAt(0).toUpperCase() : '?';

  const roleLabel = isMentor ? 'FACULTY MENTOR' : isLead ? 'TEAM LEAD' : 'STUDENT';
  const roleCls = isMentor
    ? 'bg-[#EFF6FF] text-[#1D63ED] border-[#BFDBFE]'
    : isLead
    ? 'bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]'
    : 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={profile.fullName || 'Member Profile'}
      subtitle={roleLabel}
      maxWidth={560}
      footer={
        (onMakeTeamLead || onRemoveFromTeam || footerActions) && (
          <div className="flex flex-wrap items-center justify-end gap-2 w-full">
            {onMakeTeamLead && (
              <button
                type="button"
                onClick={onMakeTeamLead}
                className="h-8 px-3 rounded-lg bg-[#FEF3C7] border border-[#FDE68A] text-[#B45309] hover:bg-amber-100 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Crown className="w-3.5 h-3.5" />
                <span>Make Lead</span>
              </button>
            )}
            {onRemoveFromTeam && (
              <button
                type="button"
                onClick={onRemoveFromTeam}
                className="h-8 px-3 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-[#BE123C] hover:bg-rose-100 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <UserMinus className="w-3.5 h-3.5" />
                <span>Remove Member</span>
              </button>
            )}
            {footerActions}
          </div>
        )
      }
    >
      <div className="space-y-4">
        <div className="p-4 rounded-xl bg-slate-50 border border-[#D6E4EE] flex items-center gap-3.5">
          <div
            className={`w-12 h-12 rounded-xl flex items-center justify-center font-extrabold text-lg shrink-0 ${
              isLead ? 'bg-[#FEF3C7] text-[#B45309]' : 'bg-[#0F4C81] text-white'
            }`}
          >
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-bold text-[#0A2540] truncate">{profile.fullName}</span>
              <span className={`px-2 py-0.5 rounded border text-[10px] font-bold ${roleCls}`}>
                {roleLabel}
              </span>
            </div>
            {profile.email && (
              <div className="text-xs text-slate-500 flex items-center gap-1.5 mt-1 truncate">
                <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">{profile.email}</span>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          {!isMentor ? (
            <>
              <div className="p-3 rounded-lg border border-[#D6E4EE] bg-white">
                <div className="text-[10.5px] font-bold uppercase text-slate-400">USN</div>
                <div className="font-mono font-bold text-[#0A2540] mt-0.5 flex items-center gap-1">
                  <Hash className="w-3.5 h-3.5 text-slate-400" />
                  <span>{profile.usn || '—'}</span>
                </div>
              </div>
              <div className="p-3 rounded-lg border border-[#D6E4EE] bg-white">
                <div className="text-[10.5px] font-bold uppercase text-slate-400">Academic Cohort</div>
                <div className="font-semibold text-[#0A2540] mt-0.5 flex items-center gap-1">
                  <GraduationCap className="w-3.5 h-3.5 text-slate-400" />
                  <span>
                    {profile.branch || '—'}
                    {profile.semester ? ` • Sem ${profile.semester}` : ''}
                    {profile.section ? ` • Sec ${profile.section}` : ''}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="p-3 rounded-lg border border-[#D6E4EE] bg-white">
                <div className="text-[10.5px] font-bold uppercase text-slate-400">Department</div>
                <div className="font-semibold text-[#0A2540] mt-0.5 flex items-center gap-1">
                  <Building className="w-3.5 h-3.5 text-slate-400" />
                  <span>{profile.department || 'RVCE'}</span>
                </div>
              </div>
              <div className="p-3 rounded-lg border border-[#D6E4EE] bg-white">
                <div className="text-[10.5px] font-bold uppercase text-slate-400">Faculty Code</div>
                <div className="font-mono font-bold text-[#0A2540] mt-0.5 flex items-center gap-1">
                  <Shield className="w-3.5 h-3.5 text-slate-400" />
                  <span>{profile.facultyCode || 'Verified'}</span>
                </div>
              </div>
            </>
          )}
        </div>

        {!isMentor && (
          <>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Skills
              </div>
              {profile.skills && profile.skills.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {profile.skills.map((s) => (
                    <span
                      key={s}
                      className="px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D63ED] text-xs font-semibold"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-400">No skills listed yet.</div>
              )}
            </div>

            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
                Interests
              </div>
              {profile.interests && profile.interests.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {profile.interests.map((i) => (
                    <span
                      key={i}
                      className="px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-700 text-xs font-semibold"
                    >
                      {i}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-400">No project interests listed yet.</div>
              )}
            </div>
          </>
        )}

        {validatedContributionCount !== undefined && (
          <div className="p-3 rounded-lg bg-[#ECFDF5] border border-[#A7F3D0] text-xs font-semibold text-[#15803D]">
            Verified Contributions: <span className="font-mono font-bold">{validatedContributionCount}</span>
          </div>
        )}

        {evaluations && evaluations.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-slate-100">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Evaluation Breakdown
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {evaluations.slice(0, 3).map((ev) => {
                const score =
                  ev.memberMarks?.[profile.id] ??
                  (profile.usn ? ev.memberMarks?.[profile.usn] : undefined) ??
                  ev.totalMarks;
                return (
                  <div key={ev.id} className="p-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs">
                    <div className="font-bold text-[#0A2540] truncate">{ev.phaseName}</div>
                    <div className="font-mono font-bold text-[#1D63ED] mt-0.5">
                      {score ?? '—'} / {ev.maxMarks}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
};
