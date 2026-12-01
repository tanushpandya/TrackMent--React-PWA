import React, { useEffect, useState } from 'react';
import { Users, Loader2, UserPlus, CheckCircle2, ArrowRight, ShieldCheck } from 'lucide-react';
import { Modal } from '../common/Modal';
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
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={team.teamName}
      subtitle={`Team Code: ${team.teamCode}${team.branch ? ` • ${team.branch}` : ''}`}
      maxWidth={560}
    >
      <div className="space-y-4">
        <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500">
              Project Overview
            </span>
            {team.theme && (
              <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10.5px] font-bold">
                {team.theme}
              </span>
            )}
          </div>
          <div className="text-sm font-bold text-[#0A2540]">{team.projectTitle}</div>
          {team.projectGist && (
            <p className="text-xs text-slate-600 leading-relaxed">{team.projectGist}</p>
          )}
        </div>

        {/* Live Team Roster */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-[#1D63ED]" />
              Team Roster ({roster.length})
            </span>
          </div>

          {loadingRoster ? (
            <div className="py-6 text-center text-slate-400">
              <Loader2 className="w-5 h-5 animate-spin mx-auto text-[#1D63ED]" />
            </div>
          ) : roster.length === 0 ? (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-500">
              Leader: {entry.leaderName || 'Student Lead'}{' '}
              {entry.leaderUsn ? `(${entry.leaderUsn})` : ''}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-[#D6E4EE] rounded-xl overflow-hidden">
              {roster.map((m) => {
                const isLead = m.id === team.leaderId || m.role === 'TEAM_LEAD';
                return (
                  <div
                    key={m.id}
                    className="px-3.5 py-2.5 bg-white flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0A2540] flex items-center gap-1.5">
                        <span className="truncate">{m.fullName}</span>
                        {isLead && (
                          <span className="px-1.5 py-0.2 rounded bg-[#EFF6FF] text-[#1D63ED] text-[9.5px] font-extrabold">
                            LEAD
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {m.usn || 'No USN'} {m.branch ? `• ${m.branch}` : ''}{' '}
                        {m.semester ? `• Sem ${m.semester}` : ''}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-600"
          >
            Close
          </button>

          {isMine ? (
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenWorkspace(team.id);
              }}
              className="h-9 px-4 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>Open Team Workspace</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          ) : isOtherMentored ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 text-slate-600 text-xs font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" /> Mentored by Another Faculty
            </span>
          ) : (
            <button
              type="button"
              disabled={isClaiming}
              onClick={() => onClaim(entry)}
              className="h-9 px-4 rounded-lg bg-[#0F4C81] hover:bg-[#1D63ED] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              {isClaiming ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <UserPlus className="w-3.5 h-3.5" />
              )}
              <span>Claim Team for Mentorship</span>
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
};
