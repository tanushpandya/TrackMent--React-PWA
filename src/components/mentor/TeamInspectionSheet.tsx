import React, { useEffect, useState } from 'react';
import { CheckCircle2, ShieldCheck, UserPlus, Users } from 'lucide-react';
import { ResponsiveSheet } from '../common/ResponsiveSheet';
import { ProgressButton } from '../common/MotionPrimitives';
import { EmptyStateView, SkeletonBlock } from '../common/StateViews';
import { TeamService } from '../../services/team.service';
import { ProfileModel, TeamDirectoryEntry } from '../../types';

interface TeamInspectionSheetProps {
  isOpen: boolean;
  onClose: () => void;
  entry: TeamDirectoryEntry | null;
  currentMentorId?: string;
  isClaiming?: boolean;
  onClaim: (entry: TeamDirectoryEntry) => void;
  onOpenWorkspace: (teamId: number) => void;
}

export const TeamInspectionSheet: React.FC<TeamInspectionSheetProps> = ({
  isOpen,
  onClose,
  entry,
  currentMentorId,
  isClaiming = false,
  onClaim,
  onOpenWorkspace,
}) => {
  const [roster, setRoster] = useState<ProfileModel[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);

  useEffect(() => {
    if (!isOpen || !entry) return;
    let active = true;
    setLoadingRoster(true);
    TeamService.inspectTeamRoster(entry.team.id)
      .then((list) => {
        if (active) setRoster(list);
      })
      .catch(() => {
        if (active) setRoster([]);
      })
      .finally(() => {
        if (active) setLoadingRoster(false);
      });
    return () => {
      active = false;
    };
  }, [isOpen, entry]);

  if (!entry) return null;

  const team = entry.team;
  const isMine = Boolean(currentMentorId && team.mentorId === currentMentorId);
  const isOtherMentored = Boolean(team.mentorId && !isMine);

  return (
    <ResponsiveSheet
      isOpen={isOpen}
      onClose={onClose}
      title={team.teamName}
      subtitle={`Team code ${team.teamCode}${team.branch ? `, ${team.branch}` : ''}`}
      desktopWidth={540}
      footer={
        <div className="flex items-center justify-end gap-2 w-full flex-wrap">
          <button type="button" onClick={onClose} className="btn btn-sm">
            Close
          </button>

          {isMine ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWorkspace(team.id);
              }}
              className="btn btn-sm bg-[var(--status-confirmed-text)] text-white border-transparent hover:opacity-95"
            >
              <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>Open team workspace</span>
            </button>
          ) : isOtherMentored ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[8px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-secondary)] text-xs font-medium">
              <ShieldCheck className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>Mentored by another faculty</span>
            </span>
          ) : (
            <ProgressButton
              type="button"
              busy={isClaiming}
              onClick={() => onClaim(entry)}
              progressLabel="Claiming team..."
              idleContent={
                <>
                  <UserPlus className="w-3.5 h-3.5" strokeWidth={1.6} />
                  <span>Claim team for mentorship</span>
                </>
              }
              className="btn btn-primary btn-sm"
            />
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <div className="p-3.5 rounded-[12px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
              Project overview
            </span>
            {team.theme && (
              <span className="px-2 py-0.5 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--border-subtle)] text-[11px] font-medium">
                {team.theme}
              </span>
            )}
          </div>
          <div className="text-sm font-medium text-[var(--text-primary)]">{team.projectTitle}</div>
          {team.projectGist && (
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{team.projectGist}</p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)]">
            <Users className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={1.6} />
            <span>Team roster ({roster.length})</span>
          </div>

          {loadingRoster ? (
            <div className="space-y-2">
              <SkeletonBlock className="h-12 w-full" />
              <SkeletonBlock className="h-12 w-full" />
            </div>
          ) : roster.length === 0 ? (
            <EmptyStateView
              title="Roster details limited"
              reason={`Team lead: ${entry.leaderName || 'Student lead'}${entry.leaderUsn ? ` (${entry.leaderUsn})` : ''}`}
            />
          ) : (
            <div className="divide-y divide-[var(--border-subtle)] border border-[var(--border-subtle)] rounded-[12px] overflow-hidden bg-[var(--surface-elevated)]">
              {roster.map((m) => {
                const isLead = m.id === team.leaderId || m.role === 'TEAM_LEAD';
                return (
                  <div
                    key={m.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[var(--text-primary)] flex items-center gap-2">
                        <span className="truncate">{m.fullName}</span>
                        {isLead && (
                          <span className="px-1.5 py-0.5 rounded-[4px] bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-medium">
                            Lead
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-[var(--text-muted)]">
                        {m.usn || 'No ID'}
                        {m.branch ? `, ${m.branch}` : ''}
                        {m.semester ? `, Term ${m.semester}` : ''}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </ResponsiveSheet>
  );
};
