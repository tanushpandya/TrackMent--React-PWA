import React, { useMemo, useState } from 'react';
import { Check, Loader2, Search, UserCheck, UserX, X } from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { AdminService } from '../../services/admin.service';
import { AdminMentorOption } from '../../types/admin';
import { useToast } from '../../context/ToastContext';
import { formatUserError } from '../../utils/errorSanitizer';

export interface ReassignMentorDialogProps {
  isOpen: boolean;
  onClose: () => void;
  teamId: number;
  teamName: string;
  currentMentorId: string | null;
  mentors: AdminMentorOption[];
  onReassigned: () => void;
}

export const ReassignMentorDialog: React.FC<ReassignMentorDialogProps> = ({
  isOpen,
  onClose,
  teamId,
  teamName,
  currentMentorId,
  mentors,
  onReassigned,
}) => {
  const { showToast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(currentMentorId);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredMentors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return mentors;
    return mentors.filter(
      (m) =>
        m.fullName.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q) ||
        m.department.toLowerCase().includes(q)
    );
  }, [mentors, searchQuery]);

  const handleSave = async () => {
    setErrorMsg(null);
    setSaving(true);
    try {
      await AdminService.reassignMentor(teamId, selectedId);
      showToast(
        selectedId ? `Reassigned mentor for ${teamName}.` : `Unassigned mentor from ${teamName}.`,
        'success'
      );
      onReassigned();
      onClose();
    } catch (err: unknown) {
      setErrorMsg(formatUserError(err, 'Could not update mentor assignment.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Assign / Reassign Mentor — ${teamName}`}
      subtitle="Select a faculty mentor or return this team to the unassigned pool."
      maxWidth={560}
    >
      <div className="space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search mentor by name, email, or branch..."
            className="w-full h-9 pl-9 pr-8 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#0B4D88]"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSelectedId(null)}
          className={`w-full p-3 rounded-xl border text-left flex items-center justify-between transition-colors ${
            selectedId === null
              ? 'bg-[#FFF1F2] border-[#FECDD3] text-[#BE123C]'
              : 'bg-slate-50 border-[#D6E4EE] text-slate-700 hover:bg-slate-100'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-bold">
            <UserX className="w-4 h-4" />
            <span>Unassign Mentor (Move to Unassigned Pool)</span>
          </div>
          {selectedId === null && <Check className="w-4 h-4" />}
        </button>

        <div className="max-h-64 overflow-y-auto rounded-xl border border-[#D6E4EE] divide-y divide-slate-100 bg-white">
          {filteredMentors.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-500">
              No mentors match "{searchQuery}".
            </div>
          ) : (
            filteredMentors.map((mentor) => {
              const isSelected = selectedId === mentor.id;
              return (
                <button
                  key={mentor.id}
                  type="button"
                  onClick={() => setSelectedId(mentor.id)}
                  className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                    isSelected ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-[#0A2540] truncate flex items-center gap-1.5">
                      <span>{mentor.fullName}</span>
                      {mentor.department && (
                        <span className="px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">
                          {mentor.department}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">{mentor.email}</div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="px-2 py-0.5 rounded bg-slate-100 text-[10.5px] font-mono font-semibold text-slate-600">
                      {mentor.teamCount} team{mentor.teamCount === 1 ? '' : 's'}
                    </span>
                    {isSelected && <Check className="w-4 h-4 text-[#0B4D88]" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 font-medium">
            {errorMsg}
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-700"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving || selectedId === currentMentorId}
            onClick={handleSave}
            className="h-9 px-4 rounded-lg bg-[#0B4D88] hover:bg-[#093D6E] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {saving ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <UserCheck className="w-3.5 h-3.5" />
            )}
            <span>Confirm Reassignment</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
