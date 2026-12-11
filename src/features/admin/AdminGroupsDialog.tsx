import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  FolderPlus,
  Loader2,
  Pencil,
  Search,
  Square,
  Trash2,
  Users,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { AdminService } from '../../services/admin.service';
import { AdminProjectGroupModel, AdminTeamRow } from '../../types/admin';
import { useToast } from '../../context/ToastContext';
import { formatUserError } from '../../utils/errorSanitizer';

export interface AdminGroupsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  groups: AdminProjectGroupModel[];
  rows: AdminTeamRow[];
  onUpdated: () => void;
}

export const AdminGroupsDialog: React.FC<AdminGroupsDialogProps> = ({
  isOpen,
  onClose,
  groups,
  rows,
  onUpdated,
}) => {
  const { showToast } = useToast();
  const [selectedGroupId, setSelectedGroupId] = useState<string>(groups[0]?.id || '');
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newSemester, setNewSemester] = useState<string>('');
  const [renameValue, setRenameValue] = useState('');
  const [teamSearch, setTeamSearch] = useState('');
  const [memberTeamIds, setMemberTeamIds] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);

  const activeGroup = groups.find((g) => g.id === selectedGroupId) || groups[0] || null;

  const selectGroup = (group: AdminProjectGroupModel) => {
    setSelectedGroupId(group.id);
    setRenameValue(group.name);
    const ids = new Set<number>();
    rows.forEach((r) => {
      if (r.customGroupIds.includes(group.id)) ids.add(r.teamId);
    });
    setMemberTeamIds(ids);
  };

  React.useEffect(() => {
    if (isOpen && activeGroup && renameValue === '') {
      selectGroup(activeGroup);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, activeGroup?.id]);

  const filteredTeams = useMemo(() => {
    const q = teamSearch.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (r) =>
        r.teamName.toLowerCase().includes(q) ||
        (r.branch || '').toLowerCase().includes(q) ||
        (r.mentorName || '').toLowerCase().includes(q)
    );
  }, [rows, teamSearch]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setBusy(true);
    try {
      await AdminService.manageProjectGroup({
        action: 'create',
        name: newName.trim(),
        description: newDesc.trim() || null,
        semester: newSemester ? Number(newSemester) : null,
      });
      setNewName('');
      setNewDesc('');
      setNewSemester('');
      showToast('Custom project group created.', 'success');
      onUpdated();
    } catch (err: unknown) {
      showToast(formatUserError(err, 'Failed to create group.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleRename = async () => {
    if (!activeGroup || !renameValue.trim()) return;
    setBusy(true);
    try {
      await AdminService.manageProjectGroup({
        action: 'rename',
        groupId: activeGroup.id,
        name: renameValue.trim(),
      });
      showToast('Group renamed.', 'success');
      onUpdated();
    } catch (err: unknown) {
      showToast(formatUserError(err, 'Failed to rename group.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (groupId: string) => {
    setBusy(true);
    try {
      await AdminService.manageProjectGroup({
        action: 'delete',
        groupId,
      });
      if (selectedGroupId === groupId) setSelectedGroupId('');
      showToast('Custom project group deleted.', 'success');
      onUpdated();
    } catch (err: unknown) {
      showToast(formatUserError(err, 'Failed to delete group.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleSaveMembers = async () => {
    if (!activeGroup) return;
    setBusy(true);
    try {
      await AdminService.manageProjectGroup({
        action: 'set_members',
        groupId: activeGroup.id,
        teamIds: Array.from(memberTeamIds),
      });
      showToast(`Saved ${memberTeamIds.size} team assignments for ${activeGroup.name}.`, 'success');
      onUpdated();
    } catch (err: unknown) {
      showToast(formatUserError(err, 'Failed to update group members.'), 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleTeam = (tid: number) => {
    setMemberTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(tid)) next.delete(tid);
      else next.add(tid);
      return next;
    });
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Manage Custom Project Groups"
      subtitle="Create cohorts (Honours, Industry, Sponsored, Special Panels) and assign teams."
      maxWidth={820}
    >
      <div className="space-y-4">
        <form
          onSubmit={handleCreate}
          className="rounded-xl border border-[#D6E4EE] bg-[#F8FAFC] p-3.5 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
        >
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Group Name *</label>
            <input
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="e.g. Honours Panel A"
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540]"
            />
          </div>
          <div className="sm:col-span-4">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Description</label>
            <input
              type="text"
              value={newDesc}
              onChange={(e) => setNewDesc(e.target.value)}
              placeholder="Optional description"
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540]"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Semester</label>
            <select
              value={newSemester}
              onChange={(e) => setNewSemester(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540]"
            >
              <option value="">All</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                <option key={s} value={s}>
                  Sem {s}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={busy || !newName.trim()}
              className="w-full h-9 px-3 rounded-lg bg-[#0B4D88] hover:bg-[#093D6E] text-white text-xs font-semibold inline-flex items-center justify-center gap-1 disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FolderPlus className="w-3.5 h-3.5" />}
              <span>Create</span>
            </button>
          </div>
        </form>

        {groups.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 border border-dashed border-slate-200 rounded-xl">
            No custom groups created yet. Use the form above to add one.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-4 border border-[#D6E4EE] rounded-xl divide-y divide-slate-100 max-h-80 overflow-y-auto bg-white">
              {groups.map((g) => {
                const selected = activeGroup?.id === g.id;
                return (
                  <div
                    key={g.id}
                    className={`p-3 flex items-center justify-between gap-2 cursor-pointer ${
                      selected ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                    }`}
                    onClick={() => selectGroup(g)}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#0A2540] truncate">{g.name}</div>
                      <div className="text-[11px] text-slate-500 truncate">
                        {g.semester != null ? `Sem ${g.semester}` : 'All Sems'}
                        {g.description ? ` · ${g.description}` : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete ${g.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(g.id);
                      }}
                      className="p-1 rounded text-slate-400 hover:text-[#B34F5C] hover:bg-rose-50"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>

            {activeGroup && (
              <div className="md:col-span-8 border border-[#D6E4EE] rounded-xl p-3.5 bg-white space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={renameValue}
                    onChange={(e) => setRenameValue(e.target.value)}
                    className="flex-1 h-8 px-2.5 rounded-lg border border-[#D6E4EE] text-xs font-bold text-[#0A2540]"
                  />
                  <button
                    type="button"
                    disabled={busy || !renameValue.trim()}
                    onClick={handleRename}
                    className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-[#0B4D88] inline-flex items-center gap-1"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>Rename</span>
                  </button>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={teamSearch}
                      onChange={(e) => setTeamSearch(e.target.value)}
                      placeholder="Filter teams to assign..."
                      className="w-full h-8 pl-8 pr-3 rounded-lg border border-[#D6E4EE] text-xs"
                    />
                  </div>
                  <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1">
                    <Users className="w-3.5 h-3.5" /> {memberTeamIds.size} selected
                  </span>
                </div>

                <div className="max-h-52 overflow-y-auto border border-slate-100 rounded-lg divide-y divide-slate-100">
                  {filteredTeams.map((t) => {
                    const checked = memberTeamIds.has(t.teamId);
                    return (
                      <button
                        key={t.teamId}
                        type="button"
                        onClick={() => toggleTeam(t.teamId)}
                        className={`w-full px-3 py-2 flex items-center justify-between text-left text-xs ${
                          checked ? 'bg-[#F8FBFF]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {checked ? (
                            <CheckSquare className="w-4 h-4 text-[#0B4D88] shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-400 shrink-0" />
                          )}
                          <span className="font-semibold text-[#0A2540] truncate">{t.teamName}</span>
                        </div>
                        <span className="text-[11px] text-slate-500 shrink-0">
                          {t.branch || 'All'} {t.semester ? `Sem ${t.semester}` : ''}
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSaveMembers}
                    className="h-9 px-4 rounded-lg bg-[#328F81] hover:bg-[#277367] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Save Team Assignments</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
};
