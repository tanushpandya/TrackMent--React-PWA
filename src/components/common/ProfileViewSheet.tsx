import React from 'react';
import { Building, Crown, GraduationCap, Hash, Mail, Shield } from 'lucide-react';
import { ResponsiveSheet } from './ResponsiveSheet';
import { HoldToConfirmButton } from './MotionPrimitives';
import { ProfileModel, TeamEvaluation } from '../../types';
import { useBootstrap } from '../../context/BootstrapContext';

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
  const { bootstrap } = useBootstrap();
  if (!profile) return null;

  const isMentor = profile.role === 'MENTOR';
  const isLead = profile.role === 'TEAM_LEAD';
  const initial = profile.fullName ? profile.fullName.charAt(0).toUpperCase() : '?';

  const roleLabel = isMentor ? 'Faculty mentor' : isLead ? 'Team lead' : 'Student';
  const roleCls = isMentor
    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--border-subtle)]'
    : isLead
    ? 'bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] border-[var(--border-subtle)]'
    : 'bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)] border-[var(--border-subtle)]';

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onClose}
      title={profile.fullName || 'Member profile'}
      subtitle={roleLabel}
      desktopWidth={540}
      footer={
        (onMakeTeamLead || onRemoveFromTeam || footerActions) && (
          <div className="flex flex-wrap items-center justify-end gap-2 w-full">
            {onMakeTeamLead && (
              <button
                type="button"
                onClick={onMakeTeamLead}
                className="btn btn-sm bg-[var(--status-pending-bg)] text-[var(--status-pending-text)]"
              >
                <Crown className="w-3.5 h-3.5" strokeWidth={1.6} />
                <span>Transfer lead</span>
              </button>
            )}
            {onRemoveFromTeam && (
              <HoldToConfirmButton
                label="Hold to leave team"
                holdingLabel="Keep holding..."
                onConfirm={onRemoveFromTeam}
              />
            )}
            {footerActions}
          </div>
        )
      }
    >
      <div className="space-y-4">
        <div className="p-4 rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] flex items-center gap-3.5">
          <div
            className={`w-12 h-12 rounded-[10px] flex items-center justify-center font-medium text-lg shrink-0 ${
              isLead
                ? 'bg-[var(--status-pending-bg)] text-[var(--status-pending-text)]'
                : 'bg-[var(--accent)] text-white'
            }`}
          >
            {initial}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-sm font-medium text-[var(--text-primary)] truncate">
                {profile.fullName}
              </span>
              <span className={`px-2 py-0.5 rounded-[6px] border text-[11px] font-medium ${roleCls}`}>
                {roleLabel}
              </span>
            </div>
            {profile.email && (
              <div className="text-xs text-[var(--text-secondary)] flex items-center gap-1.5 mt-1 truncate">
                <Mail className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" strokeWidth={1.6} />
                <span className="truncate">{profile.email}</span>
              </div>
            )}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          {!isMentor ? (
            <>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)]">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">
                  {bootstrap.studentIdLabel}
                </div>
                <div className="font-mono font-medium text-[var(--text-primary)] mt-1 flex items-center gap-1.5">
                  <Hash className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
                  <span>{profile.usn || '—'}</span>
                </div>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)]">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">
                  Academic cohort
                </div>
                <div className="font-medium text-[var(--text-primary)] mt-1 flex items-center gap-1.5">
                  <GraduationCap className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
                  <span>
                    {profile.branch || '—'}
                    {profile.semester ? `, Term ${profile.semester}` : ''}
                    {profile.section ? `, Sec ${profile.section}` : ''}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)]">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">Department</div>
                <div className="font-medium text-[var(--text-primary)] mt-1 flex items-center gap-1.5">
                  <Building className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
                  <span>{profile.department || bootstrap.name}</span>
                </div>
              </div>
              <div className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)]">
                <div className="text-[11px] font-medium text-[var(--text-muted)]">Faculty code</div>
                <div className="font-mono font-medium text-[var(--text-primary)] mt-1 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
                  <span>{profile.facultyCode || 'Verified'}</span>
                </div>
              </div>
            </>
          )}
        </div>

        {!isMentor && (
          <>
            <div>
              <div className="text-[11.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                Skills
              </div>
              {profile.skills && profile.skills.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {profile.skills.map((s) => (
                    <span
                      key={s}
                      className="px-2.5 py-1 rounded-[6px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] text-xs font-medium"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[var(--text-muted)]">No skills listed yet.</div>
              )}
            </div>

            <div>
              <div className="text-[11.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                Interests
              </div>
              {profile.interests && profile.interests.length > 0 ? (
                <div className="flex flex-wrap gap-1.5">
                  {profile.interests.map((i) => (
                    <span
                      key={i}
                      className="px-2.5 py-1 rounded-[6px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs font-medium"
                    >
                      {i}
                    </span>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[var(--text-muted)]">No interests listed yet.</div>
              )}
            </div>
          </>
        )}

        {validatedContributionCount !== undefined && (
          <div className="p-3 rounded-[10px] bg-[var(--status-confirmed-bg)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--status-confirmed-text)]">
            Verified contributions: <span className="font-mono">{validatedContributionCount}</span>
          </div>
        )}

        {evaluations && evaluations.length > 0 && (
          <div className="space-y-2 pt-2 border-t border-[var(--border-subtle)]">
            <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
              Evaluation breakdown
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {evaluations.slice(0, 3).map((ev) => {
                const score =
                  ev.memberMarks?.[profile.id] ??
                  (profile.usn ? ev.memberMarks?.[profile.usn] : undefined) ??
                  ev.totalMarks;
                return (
                  <div
                    key={ev.id}
                    className="p-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-xs"
                  >
                    <div className="font-medium text-[var(--text-primary)] truncate">
                      {ev.phaseName}
                    </div>
                    <div className="font-mono font-medium text-[var(--accent)] mt-0.5 tabular-nums">
                      {score ?? '—'} / {ev.maxMarks}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </ResponsiveSheet>
  );
};
