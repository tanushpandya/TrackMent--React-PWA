import React, { useMemo, useState } from 'react';
import { Search, Users, ArrowRight, X } from 'lucide-react';
import { Modal } from '../common/Modal';
import { ProfileModel, TeamModel } from '../../types';

export type MentorTeamSortOption =
  | 'nameAsc'
  | 'nameDesc'
  | 'leaderAsc'
  | 'progressDesc'
  | 'progressAsc'
  | 'mostRecent';

interface AssignedTeamsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  teams: TeamModel[];
  rostersByTeam: Record<number, ProfileModel[]>;
  onSelectTeam: (teamId: number) => void;
}

export const AssignedTeamsDialog: React.FC<AssignedTeamsDialogProps> = ({
  isOpen,
  onClose,
  teams,
  rostersByTeam,
  onSelectTeam,
}) => {
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<MentorTeamSortOption>('nameAsc');

  const getLeader = (team: TeamModel): ProfileModel | undefined => {
    const roster = rostersByTeam[team.id] || [];
    return roster.find((m) => m.id === team.leaderId || m.role === 'TEAM_LEAD') || roster[0];
  };

  const sorted = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = teams.filter((t) => {
      if (!q) return true;
      if (
        t.teamName.toLowerCase().includes(q) ||
        t.teamCode.toLowerCase().includes(q) ||
        t.projectTitle.toLowerCase().includes(q)
      ) {
        return true;
      }
      const roster = rostersByTeam[t.id] || [];
      return roster.some(
        (m) =>
          m.fullName.toLowerCase().includes(q) ||
          (m.usn || '').toLowerCase().includes(q)
      );
    });

    return [...filtered].sort((a, b) => {
      switch (sortBy) {
        case 'nameAsc':
          return a.teamName.localeCompare(b.teamName);
        case 'nameDesc':
          return b.teamName.localeCompare(a.teamName);
        case 'leaderAsc': {
          const leadA = getLeader(a)?.fullName || a.teamName;
          const leadB = getLeader(b)?.fullName || b.teamName;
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
  }, [teams, rostersByTeam, query, sortBy]);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Assigned Teams Directory (${teams.length})`}
      subtitle="Search by team name, code, leader name, or USN"
      maxWidth={600}
    >
      <div className="space-y-3">
        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search team, leader name, or USN..."
              className="w-full h-9 pl-8 pr-7 rounded-lg border border-[#D6E4EE] bg-slate-50 text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as MentorTeamSortOption)}
            className="h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540] outline-none focus:border-[#1D63ED]"
          >
            <option value="nameAsc">Team Name (A–Z)</option>
            <option value="nameDesc">Team Name (Z–A)</option>
            <option value="leaderAsc">Leader Name (A–Z)</option>
            <option value="progressDesc">Progress (High–Low)</option>
            <option value="progressAsc">Progress (Low–High)</option>
            <option value="mostRecent">Most Recent</option>
          </select>
        </div>

        <div className="max-h-[380px] overflow-y-auto divide-y divide-slate-100 border border-[#D6E4EE] rounded-xl">
          {sorted.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No assigned teams match your search.
            </div>
          ) : (
            sorted.map((team) => {
              const roster = rostersByTeam[team.id] || [];
              const leader = getLeader(team);
              return (
                <button
                  key={team.id}
                  type="button"
                  onClick={() => {
                    onClose();
                    onSelectTeam(team.id);
                  }}
                  className="w-full p-3.5 bg-white hover:bg-[#F8FAFC] flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-xs text-[#0A2540]">{team.teamName}</span>
                      <span className="px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10px] font-bold font-mono">
                        {team.teamCode}
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 text-[10px] font-semibold">
                        {team.currentProgressPct || 0}%
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      {leader
                        ? `Lead: ${leader.fullName}${leader.usn ? ` (${leader.usn})` : ''} · `
                        : ''}
                      <Users className="w-3 h-3 inline mr-0.5" />
                      {roster.length} member{roster.length === 1 ? '' : 's'}
                      {leader?.semester ? ` · Sem ${leader.semester}` : ''}
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#1D63ED] shrink-0" />
                </button>
              );
            })
          )}
        </div>
      </div>
    </Modal>
  );
};
