import React, { useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  Plus,
  Save,
  ShieldCheck,
} from 'lucide-react';
import { AdminService } from '../../services/admin.service';
import { CohortPolicyModel } from '../../types/admin';
import { useToast } from '../../context/ToastContext';
import { formatUserError } from '../../utils/errorSanitizer';

export interface AdminPolicyRulesPanelProps {
  policies: CohortPolicyModel[];
  availableBranches: string[];
  onSaved: () => void;
}

const DEFAULT_DRAFT: CohortPolicyModel = {
  semester: 6,
  branch: 'ALL',
  minTeamSize: 1,
  maxTeamSize: 4,
  minDistinctBranches: 1,
  maxDistinctBranches: null,
  maxMembersPerBranch: null,
  allowCrossDeptMentorIfAllocated: true,
  maxTeamsPerMentor: null,
  teamLockDate: null,
};

export const AdminPolicyRulesPanel: React.FC<AdminPolicyRulesPanelProps> = ({
  policies,
  availableBranches,
  onSaved,
}) => {
  const { showToast } = useToast();
  const [draft, setDraft] = useState<CohortPolicyModel>(DEFAULT_DRAFT);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const normalizedBranch = draft.branch.trim().toUpperCase() || 'ALL';
  const showCrossBranchAllWarning =
    normalizedBranch === 'ALL' && draft.minDistinctBranches >= 2;

  const validatePolicy = (p: CohortPolicyModel): string | null => {
    if (p.semester < 1 || p.semester > 8) return 'Semester must be between 1 and 8.';
    if (p.minTeamSize < 1) return 'Minimum team size must be at least 1.';
    if (p.maxTeamSize < p.minTeamSize) {
      return `Maximum team size (${p.maxTeamSize}) cannot be less than minimum (${p.minTeamSize}).`;
    }
    if (p.minDistinctBranches < 1) return 'Minimum distinct branches must be at least 1.';
    if (p.maxDistinctBranches != null && p.maxDistinctBranches < p.minDistinctBranches) {
      return 'Maximum distinct branches cannot be less than minimum.';
    }
    if (p.maxMembersPerBranch != null && p.maxMembersPerBranch < 1) {
      return 'Max members per branch must be at least 1.';
    }
    if (p.maxTeamsPerMentor != null && p.maxTeamsPerMentor < 1) {
      return 'Max teams per mentor must be at least 1.';
    }
    return null;
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const valErr = validatePolicy(draft);
    if (valErr) {
      setErrorMsg(valErr);
      return;
    }

    setSaving(true);
    try {
      await AdminService.upsertCohortPolicy({
        ...draft,
        branch: normalizedBranch,
      });
      showToast(
        `Saved policy for ${normalizedBranch === 'ALL' ? `Sem ${draft.semester} (ALL)` : `${normalizedBranch} Sem ${draft.semester}`}.`,
        'success'
      );
      onSaved();
    } catch (err: unknown) {
      const msg = formatUserError(err, 'Failed to save cohort policy rule.');
      setErrorMsg(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      <form onSubmit={handleSave} className="surface-card p-5 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-[#0B4D88]" />
            <h3 className="text-sm font-bold text-[#0A2540]">
              Cohort Policy &amp; Team-Formation Rules
            </h3>
          </div>
          <button
            type="button"
            onClick={() => {
              setDraft(DEFAULT_DRAFT);
              setErrorMsg(null);
            }}
            className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B4D88] inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Policy Rule</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Semester *</label>
            <select
              value={draft.semester}
              onChange={(e) => setDraft((p) => ({ ...p, semester: Number(e.target.value) }))}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold"
            >
              {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                <option key={s} value={s}>
                  Semester {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Branch Scope
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                list="admin-policy-branches"
                value={draft.branch}
                onChange={(e) => setDraft((p) => ({ ...p, branch: e.target.value.toUpperCase() }))}
                placeholder="ALL or CSE"
                className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-mono"
              />
              <datalist id="admin-policy-branches">
                <option value="ALL" />
                {availableBranches.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Min Team Size</label>
            <input
              type="number"
              min={1}
              max={10}
              value={draft.minTeamSize}
              onChange={(e) => setDraft((p) => ({ ...p, minTeamSize: Number(e.target.value) || 1 }))}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Max Team Size</label>
            <input
              type="number"
              min={1}
              max={10}
              value={draft.maxTeamSize}
              onChange={(e) => setDraft((p) => ({ ...p, maxTeamSize: Number(e.target.value) || 1 }))}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Min Distinct Branches
            </label>
            <input
              type="number"
              min={1}
              max={10}
              value={draft.minDistinctBranches}
              onChange={(e) =>
                setDraft((p) => ({ ...p, minDistinctBranches: Number(e.target.value) || 1 }))
              }
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Max Distinct Branches
            </label>
            <input
              type="number"
              min={1}
              max={10}
              placeholder="No limit"
              value={draft.maxDistinctBranches ?? ''}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  maxDistinctBranches: e.target.value ? Number(e.target.value) : null,
                }))
              }
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Max Members / Branch
            </label>
            <input
              type="number"
              min={1}
              max={10}
              placeholder="No limit"
              value={draft.maxMembersPerBranch ?? ''}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  maxMembersPerBranch: e.target.value ? Number(e.target.value) : null,
                }))
              }
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Max Teams / Mentor
            </label>
            <input
              type="number"
              min={1}
              max={50}
              placeholder="No cap"
              value={draft.maxTeamsPerMentor ?? ''}
              onChange={(e) =>
                setDraft((p) => ({
                  ...p,
                  maxTeamsPerMentor: e.target.value ? Number(e.target.value) : null,
                }))
              }
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs font-mono"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">
              Team Lock Date
            </label>
            <input
              type="date"
              value={draft.teamLockDate ? draft.teamLockDate.split('T')[0] : ''}
              onChange={(e) => setDraft((p) => ({ ...p, teamLockDate: e.target.value || null }))}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] text-xs"
            />
          </div>

          <div className="sm:col-span-2 lg:col-span-3 flex items-end pb-1">
            <label className="flex items-center gap-2 text-xs font-medium text-[#0A2540] cursor-pointer">
              <input
                type="checkbox"
                checked={draft.allowCrossDeptMentorIfAllocated}
                onChange={(e) =>
                  setDraft((p) => ({
                    ...p,
                    allowCrossDeptMentorIfAllocated: e.target.checked,
                  }))
                }
              />
              <span>Allow cross-department mentor assignment for allocated teams</span>
            </label>
          </div>
        </div>

        {showCrossBranchAllWarning && (
          <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3.5 py-2.5 text-xs text-[#997027] flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Setting Min Distinct Branches &ge; 2 on scope ALL enforces cross-branch formation
              across every single-department team in Semester {draft.semester}. Scope to
              specific branches or keep ALL = 1 for interdisciplinary flexibility.
            </span>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 font-medium">
            {errorMsg}
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="h-9 px-4 rounded-lg bg-[#0B4D88] hover:bg-[#093D6E] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            <span>Save Policy Rule</span>
          </button>
        </div>
      </form>

      {/* Saved Policies Table */}
      <div className="surface-card overflow-hidden">
        <div className="px-4 py-3 border-b border-[#D6E4EE] bg-[#F8FAFC] flex items-center justify-between">
          <span className="text-xs font-bold text-[#0A2540]">
            Active Saved Cohort Policies ({policies.length})
          </span>
          <span className="text-[11px] text-slate-500">Click any row to edit</span>
        </div>

        {policies.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No custom cohort policy rules saved yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-[#D6E4EE] text-[11px] font-bold uppercase text-slate-500">
                  <th className="py-2.5 px-4">Scope</th>
                  <th className="py-2.5 px-3">Team Size</th>
                  <th className="py-2.5 px-3">Branch Diversity</th>
                  <th className="py-2.5 px-3">Mentor Cap</th>
                  <th className="py-2.5 px-3">Lock Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {policies.map((pol) => (
                  <tr
                    key={`${pol.semester}-${pol.branch}`}
                    onClick={() => setDraft({ ...pol })}
                    className="hover:bg-[#F8FBFF] cursor-pointer"
                  >
                    <td className="py-2.5 px-4 font-bold text-[#0B4D88]">
                      {pol.branch === 'ALL'
                        ? `Sem ${pol.semester} (ALL / Interdisciplinary)`
                        : `${pol.branch} — Sem ${pol.semester}`}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {pol.minTeamSize}–{pol.maxTeamSize}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      Min {pol.minDistinctBranches}
                      {pol.maxDistinctBranches != null ? `–${pol.maxDistinctBranches}` : ''}
                      {pol.maxMembersPerBranch != null ? ` (${pol.maxMembersPerBranch}/br)` : ''}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {pol.maxTeamsPerMentor != null ? `${pol.maxTeamsPerMentor} teams` : 'Unlimited'}
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {pol.teamLockDate ? pol.teamLockDate.split('T')[0] : 'Unlocked'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
