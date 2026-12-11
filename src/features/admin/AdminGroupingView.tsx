import React, { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FolderCog,
  Layers,
  Users,
} from 'lucide-react';
import {
  AdminGroupBy,
  AdminProjectGroupModel,
  AdminTeamRow,
} from '../../types/admin';

export interface AdminGroupingViewProps {
  rows: AdminTeamRow[];
  projectGroups: AdminProjectGroupModel[];
  onSelectTeam: (team: AdminTeamRow) => void;
  onOpenGroupsDialog: () => void;
}

const GROUP_BY_OPTIONS: Array<{ value: AdminGroupBy; label: string }> = [
  { value: 'branch', label: 'Department / Branch' },
  { value: 'batch', label: 'Admission Batch' },
  { value: 'semester', label: 'Semester' },
  { value: 'theme', label: 'Project Theme' },
  { value: 'projectCategory', label: 'Project Category' },
  { value: 'customGroup', label: 'Custom Admin Groups' },
  { value: 'mentor', label: 'Faculty Mentor' },
  { value: 'branchAndBatch', label: 'Branch + Batch' },
  { value: 'semesterAndBranch', label: 'Semester + Branch' },
];

export const AdminGroupingView: React.FC<AdminGroupingViewProps> = ({
  rows,
  projectGroups,
  onSelectTeam,
  onOpenGroupsDialog,
}) => {
  const [groupBy, setGroupBy] = useState<AdminGroupBy>('branch');
  const [collapsedKeys, setCollapsedKeys] = useState<Set<string>>(new Set());

  const groupNameMap = useMemo(() => {
    const map = new Map<string, string>();
    projectGroups.forEach((g) => map.set(g.id, g.name));
    return map;
  }, [projectGroups]);

  const buckets = useMemo(() => {
    const map = new Map<string, AdminTeamRow[]>();
    const add = (key: string, row: AdminTeamRow) => {
      const list = map.get(key) || [];
      list.push(row);
      map.set(key, list);
    };

    for (const row of rows) {
      switch (groupBy) {
        case 'branch':
          add(row.branch || 'Unassigned Branch', row);
          break;
        case 'batch':
          add(row.batch != null ? `Batch ${row.batch}` : 'Unassigned Batch', row);
          break;
        case 'semester':
          add(row.semester != null ? `Semester ${row.semester}` : 'Unassigned Semester', row);
          break;
        case 'theme':
          add(row.theme || 'Unspecified Theme', row);
          break;
        case 'projectCategory':
          add(row.projectCategory || 'STANDARD', row);
          break;
        case 'mentor':
          add(row.mentorName || 'Unassigned Mentor', row);
          break;
        case 'branchAndBatch':
          add(
            `${row.branch || 'Unassigned'} · ${row.batch != null ? `Batch ${row.batch}` : 'No Batch'}`,
            row
          );
          break;
        case 'semesterAndBranch':
          add(
            `${row.semester != null ? `Sem ${row.semester}` : 'No Sem'} · ${row.branch || 'Unassigned'}`,
            row
          );
          break;
        case 'customGroup':
          if (row.customGroupIds.length === 0) {
            add('Ungrouped Teams', row);
          } else {
            row.customGroupIds.forEach((gid) => {
              add(groupNameMap.get(gid) || `Group ${gid.slice(0, 6)}`, row);
            });
          }
          break;
      }
    }

    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [rows, groupBy, groupNameMap]);

  const toggleCollapse = (key: string) => {
    setCollapsedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  return (
    <div className="space-y-4">
      <div className="surface-card p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 flex-wrap">
          <Layers className="w-4 h-4 text-[#0B4D88]" />
          <span className="text-xs font-bold text-[#0A2540]">Group Teams By:</span>
          <select
            value={groupBy}
            onChange={(e) => {
              setGroupBy(e.target.value as AdminGroupBy);
              setCollapsedKeys(new Set());
            }}
            aria-label="Group teams by"
            className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540] outline-none focus:border-[#0B4D88]"
          >
            {GROUP_BY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500">
            {buckets.length} group{buckets.length === 1 ? '' : 's'} &middot; {rows.length} teams
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenGroupsDialog}
          className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B4D88] inline-flex items-center gap-1.5"
        >
          <FolderCog className="w-3.5 h-3.5" />
          <span>Manage Custom Groups ({projectGroups.length})</span>
        </button>
      </div>

      {buckets.length === 0 ? (
        <div className="surface-card p-10 text-center text-xs text-slate-500">
          No teams match your current filters.
        </div>
      ) : (
        <div className="space-y-3">
          {buckets.map(([groupLabel, groupRows]) => {
            const isCollapsed = collapsedKeys.has(groupLabel);
            const avgMarks =
              groupRows.length > 0
                ? Math.round(
                    groupRows.reduce((acc, r) => acc + (r.totalMarks || 0), 0) / groupRows.length
                  )
                : 0;
            const unassignedCount = groupRows.filter((r) => !r.mentorId).length;

            return (
              <div key={groupLabel} className="surface-card overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleCollapse(groupLabel)}
                  className="w-full px-4 py-3 bg-[#F8FAFC] hover:bg-[#EFF6FF]/60 border-b border-[#D6E4EE] flex items-center justify-between gap-3 text-left"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    {isCollapsed ? (
                      <ChevronRight className="w-4 h-4 text-slate-500 shrink-0" />
                    ) : (
                      <ChevronDown className="w-4 h-4 text-[#0B4D88] shrink-0" />
                    )}
                    <span className="text-sm font-bold text-[#0A2540] truncate">{groupLabel}</span>
                    <span className="px-2 py-0.5 rounded-full bg-[#EAF4F7] text-[#0B4D88] text-[10.5px] font-bold font-mono">
                      {groupRows.length} team{groupRows.length === 1 ? '' : 's'}
                    </span>
                  </div>

                  <div className="flex items-center gap-2 text-[11px] font-mono shrink-0">
                    {unassignedCount > 0 && (
                      <span className="px-2 py-0.5 rounded bg-[#FFF1F2] text-[#B34F5C] font-bold">
                        {unassignedCount} unassigned
                      </span>
                    )}
                    <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-600 font-semibold">
                      Avg: {avgMarks}
                    </span>
                  </div>
                </button>

                {!isCollapsed && (
                  <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {groupRows.map((team) => (
                      <button
                        key={team.teamId}
                        type="button"
                        onClick={() => onSelectTeam(team)}
                        className="p-3.5 rounded-xl border border-[#D6E4EE] bg-white hover:border-[#0B4D88] text-left flex flex-col justify-between gap-2 transition-colors"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <span className="text-xs font-bold text-[#0A2540] line-clamp-1">
                              {team.teamName}
                            </span>
                            <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px] font-semibold shrink-0">
                              {team.branch || '—'}
                              {team.semester ? ` S${team.semester}` : ''}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-1 line-clamp-1">
                            Mentor: {team.mentorName || 'Unassigned'}
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px] font-mono">
                          <span className="text-slate-500 inline-flex items-center gap-1">
                            <Users className="w-3 h-3" /> {team.members.length} members
                          </span>
                          <span className="font-bold text-[#0B4D88]">
                            Total: {team.totalMarks}
                          </span>
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
