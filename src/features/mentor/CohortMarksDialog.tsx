import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, Loader2, Lock } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { useEffectiveEvaluationConfig } from '../../hooks/useEvaluationConfigs';
import { TeamService } from '../../services/team.service';
import { Modal } from '../../components/common/Modal';
import { ProfileModel, TeamEvaluation, TeamModel } from '../../types';
import { PhaseConfigModel } from '../../types/evaluationConfig';
import { formatUserError } from '../../utils/errorSanitizer';
import { LargestRemainderAllocator } from '../../utils/largestRemainderAllocator';
import { extractMemberCriteriaMap, matchEvaluationToPhase } from '../../utils/phaseMatcher';

interface CohortMarksDialogProps {
  isOpen: boolean;
  onClose: () => void;
  teamId: number;
  teamName: string;
  members: ProfileModel[];
  evaluations?: TeamEvaluation[];
  team?: TeamModel | null;
  branch?: string;
  semester?: number;
  projectCategory?: string;
  onSaved?: () => void;
}

function formatNum(v: unknown): string {
  if (v === null || v === undefined || v === '') return '';
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n)) return '';
  return n % 1 === 0 ? String(Math.round(n)) : String(Number(n.toFixed(2)));
}

function allocateForPhase(phase: PhaseConfigModel, totalMarks: number): Record<string, number> {
  const keys = new Set(phase.rubrics.map((r) => r.key));
  if (
    phase.maxMarks === 40 &&
    keys.has('problem_definition') &&
    keys.has('objectives') &&
    keys.has('methodology') &&
    phase.rubrics.length === 3
  ) {
    return LargestRemainderAllocator.allocatePhase1(totalMarks);
  }
  if (
    phase.maxMarks === 60 &&
    keys.has('project_execution') &&
    keys.has('tools_techniques') &&
    keys.has('partial_results_clarity') &&
    keys.has('partial_results_progress') &&
    keys.has('partial_results_analysis')
  ) {
    return LargestRemainderAllocator.allocatePhase2(totalMarks);
  }
  if (
    phase.maxMarks === 100 &&
    keys.has('prototype_demo') &&
    keys.has('results_discussion') &&
    keys.has('report') &&
    keys.has('poster_ppt') &&
    keys.has('notable_outcomes')
  ) {
    return LargestRemainderAllocator.allocatePhase3(totalMarks);
  }

  return LargestRemainderAllocator.allocateForCriteria(
    totalMarks,
    phase.rubrics.map((r) => ({
      key: r.key,
      maxMarks: r.maxMarks,
      priorityOrder: r.priorityOrder,
    }))
  );
}

export const CohortMarksDialog: React.FC<CohortMarksDialogProps> = ({
  isOpen,
  onClose,
  teamId,
  teamName,
  members,
  evaluations = [],
  team = null,
  branch,
  semester,
  projectCategory,
  onSaved,
}) => {
  const { showToast } = useToast();

  const { config } = useEffectiveEvaluationConfig({
    branch: team?.branch ?? branch,
    semester: team?.semester ?? semester,
    projectCategory: team?.projectCategory ?? projectCategory,
  });

  const [selectedIndex, setSelectedIndex] = useState(0);
  const [totalsByPhase, setTotalsByPhase] = useState<Record<string, string>>({});
  const [maxByPhase, setMaxByPhase] = useState<Record<string, string>>({});
  const [criteriaByPhase, setCriteriaByPhase] = useState<Record<string, Record<string, string>>>({});
  const [remarks, setRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const matchedEvals = useMemo(
    () => config.phases.map((p) => matchEvaluationToPhase(evaluations, p)),
    [config.phases, evaluations]
  );

  useEffect(() => {
    if (!isOpen) return;
    const initTotals: Record<string, string> = {};
    const initMax: Record<string, string> = {};
    const initCriteria: Record<string, Record<string, string>> = {};
    let firstUnfilledIdx = -1;

    config.phases.forEach((phase, idx) => {
      const ev = matchedEvals[idx];
      const maxVal = Number(ev?.maxMarks || phase.maxMarks || 0);
      const totalVal = ev ? Number(ev.totalMarks ?? 0) : null;
      initMax[phase.id] = formatNum(maxVal) || String(phase.maxMarks);
      initTotals[phase.id] = totalVal !== null ? formatNum(totalVal) : '';

      if (firstUnfilledIdx === -1 && totalVal === null) {
        firstUnfilledIdx = idx;
      }

      const existingCriteria = extractMemberCriteriaMap(ev);
      const critStrings: Record<string, string> = {};
      const allocated =
        Object.keys(existingCriteria).length === 0 && totalVal !== null
          ? allocateForPhase(phase, totalVal)
          : null;

      for (const criterion of phase.rubrics) {
        if (existingCriteria[criterion.key] !== undefined) {
          critStrings[criterion.key] = formatNum(existingCriteria[criterion.key]);
        } else if (allocated && allocated[criterion.key] !== undefined) {
          critStrings[criterion.key] = String(allocated[criterion.key]);
        } else {
          critStrings[criterion.key] = '';
        }
      }
      initCriteria[phase.id] = critStrings;
    });

    setMaxByPhase(initMax);
    setTotalsByPhase(initTotals);
    setCriteriaByPhase(initCriteria);

    const firstRemark = matchedEvals.find((e) => e?.remarks?.trim())?.remarks || '';
    setRemarks(firstRemark);
    setSelectedIndex(
      firstUnfilledIdx >= 0 ? firstUnfilledIdx : Math.max(0, config.phases.length - 1)
    );
    setErrorMsg(null);
  }, [isOpen, config, matchedEvals]);

  const isPhaseFilled = (idx: number): boolean => {
    const phase = config.phases[idx];
    if (!phase) return false;
    const rawTotal = (totalsByPhase[phase.id] ?? '').trim();
    if (!rawTotal) return false;
    const val = Number(rawTotal);
    const maxVal = Number(maxByPhase[phase.id] || phase.maxMarks);
    return Number.isFinite(val) && val >= 0 && val <= maxVal;
  };

  const isPhaseUnlocked = (idx: number): boolean => {
    for (let i = 0; i < idx; i++) {
      if (!isPhaseFilled(i) && !matchedEvals[i]) return false;
    }
    return true;
  };

  const safeIdx = isPhaseUnlocked(selectedIndex) ? selectedIndex : 0;
  const activePhase = config.phases[safeIdx] || config.phases[0];

  const handlePhaseTotalChange = (phase: PhaseConfigModel, value: string) => {
    setErrorMsg(null);
    setTotalsByPhase((prev) => ({ ...prev, [phase.id]: value }));
    const trimmed = value.trim();
    if (!trimmed) {
      const emptyCrit: Record<string, string> = {};
      phase.rubrics.forEach((r) => {
        emptyCrit[r.key] = '';
      });
      setCriteriaByPhase((prev) => ({ ...prev, [phase.id]: emptyCrit }));
      return;
    }

    const numeric = Number(trimmed);
    const maxM = Number(maxByPhase[phase.id] || phase.maxMarks);
    if (!Number.isFinite(numeric) || numeric < 0 || numeric > maxM) return;

    const alloc = allocateForPhase(phase, numeric);
    const nextCrit: Record<string, string> = {};
    phase.rubrics.forEach((r) => {
      nextCrit[r.key] = alloc[r.key] !== undefined ? String(alloc[r.key]) : '0';
    });
    setCriteriaByPhase((prev) => ({ ...prev, [phase.id]: nextCrit }));
  };

  const handleCriterionChange = (phase: PhaseConfigModel, key: string, value: string) => {
    setErrorMsg(null);
    const current = { ...(criteriaByPhase[phase.id] || {}), [key]: value };
    setCriteriaByPhase((prev) => ({ ...prev, [phase.id]: current }));

    let sum = 0;
    let hasAny = false;
    for (const r of phase.rubrics) {
      const raw = (current[r.key] ?? '').trim();
      if (raw !== '' && !Number.isNaN(Number(raw))) {
        hasAny = true;
        sum += Number(raw);
      }
    }
    if (hasAny) {
      setTotalsByPhase((prev) => ({ ...prev, [phase.id]: formatNum(sum) }));
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePhase) return;

    const rawTotal = (totalsByPhase[activePhase.id] ?? '').trim();
    const targetMarks = Number(rawTotal);
    const maxMarks = Number(maxByPhase[activePhase.id] || activePhase.maxMarks);

    if (!Number.isFinite(maxMarks) || maxMarks <= 0) {
      setErrorMsg(`Max marks for ${activePhase.name} must be greater than 0.`);
      return;
    }
    if (!rawTotal || !Number.isFinite(targetMarks) || targetMarks < 0 || targetMarks > maxMarks) {
      setErrorMsg(`${activePhase.name} marks must be between 0 and ${formatNum(maxMarks)}.`);
      return;
    }

    const currentCriteria = criteriaByPhase[activePhase.id] || {};
    const criteriaPayload: Record<string, number> = {};
    for (const r of activePhase.rubrics) {
      const val = Number((currentCriteria[r.key] ?? '').trim() || '0');
      criteriaPayload[r.key] = Number.isFinite(val) ? val : 0;
    }
    if ('partial_results_clarity' in criteriaPayload) {
      criteriaPayload.partial_results =
        (criteriaPayload.partial_results_clarity ?? 0) +
        (criteriaPayload.partial_results_progress ?? 0) +
        (criteriaPayload.partial_results_analysis ?? 0);
    }

    const memberMarks: Record<string, number> = {};
    members.forEach((m) => {
      memberMarks[m.id] = targetMarks;
    });

    setSaving(true);
    setErrorMsg(null);
    try {
      await TeamService.recordTeamEvaluation({
        teamId,
        phaseName: activePhase.name,
        totalMarks: targetMarks,
        maxMarks,
        memberMarks,
        rubricScores: {
          phase: activePhase.name,
          criteria: criteriaPayload,
        },
        remarks: remarks.trim() || undefined,
      });

      showToast(
        `Saved ${activePhase.name} cohort marks (${formatNum(targetMarks)}/${formatNum(maxMarks)}) for ${teamName}.`,
        'success'
      );
      onSaved?.();
      onClose();
    } catch (err: unknown) {
      setErrorMsg(formatUserError(err, 'Failed to record cohort marks.'));
    } finally {
      setSaving(false);
    }
  };

  if (!activePhase) return null;

  const activeTotal = totalsByPhase[activePhase.id] ?? '';
  const activeMax = maxByPhase[activePhase.id] ?? String(activePhase.maxMarks);
  const activeCriteria = criteriaByPhase[activePhase.id] || {};
  const schemeSummary = config.phases.map((p) => formatNum(p.maxMarks)).join(' + ');
  const totalSchemeMax = config.phases.reduce((s, p) => s + p.maxMarks, 0);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Cohort Rubric Evaluation — ${teamName}`}
      subtitle={`${config.title} (${formatNum(totalSchemeMax)} marks: ${schemeSummary})`}
      maxWidth={640}
    >
      <form onSubmit={handleSave} className="space-y-4">
        {errorMsg && (
          <div className="p-3 rounded-lg bg-[#FBECEB] border border-[#EABEC3] text-xs font-semibold text-[#B34F5C]">
            {errorMsg}
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-[#102F48] dark:text-[#E7F0F7] mb-1.5">
            Target Evaluation Phase
          </label>
          <div className="flex flex-wrap gap-1.5">
            {config.phases.map((phase, idx) => {
              const unlocked = isPhaseUnlocked(idx);
              const selected = safeIdx === idx;
              const filled = isPhaseFilled(idx);
              return (
                <button
                  key={phase.id}
                  type="button"
                  disabled={!unlocked}
                  onClick={() => setSelectedIndex(idx)}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                    selected
                      ? 'bg-[#EAF3FA] border-[#0B4D88] text-[#0B4D88] dark:bg-[#152E47] dark:border-[#4B9CE2] dark:text-[#72B6F0]'
                      : !unlocked
                      ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed dark:bg-[#122134] dark:border-[#253B56]'
                      : 'bg-white border-[#D1E2EC] text-[#48647D] hover:border-[#0B4D88] dark:bg-[#182B42] dark:border-[#253B56] dark:text-[#A9BDD0]'
                  }`}
                >
                  {!unlocked ? (
                    <Lock className="w-3 h-3" />
                  ) : filled ? (
                    <CheckCircle2 className="w-3 h-3 text-[#328F81]" />
                  ) : (
                    <Award className="w-3 h-3" />
                  )}
                  <span>
                    {phase.shortName || phase.name} ({maxByPhase[phase.id] || phase.maxMarks})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="p-4 rounded-xl border border-[#D1E2EC] dark:border-[#253B56] bg-[#EFF6F9] dark:bg-[#182B42] space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-bold text-[#102F48] dark:text-[#E7F0F7]">
                {activePhase.name}
              </div>
              {activePhase.description && (
                <div className="text-[11px] text-[#48647D] dark:text-[#A9BDD0] mt-0.5">
                  {activePhase.description}
                </div>
              )}
            </div>
            <span className="text-[11px] font-mono font-bold text-[#0B4D88] dark:text-[#72B6F0] shrink-0">
              Weight {activePhase.weightPct}%
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-[#48647D] dark:text-[#A9BDD0] mb-1">
                Cohort Marks Awarded (applies to {members.length} members)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max={Number(activeMax) || activePhase.maxMarks}
                value={activeTotal}
                onChange={(e) => handlePhaseTotalChange(activePhase, e.target.value)}
                placeholder={`0 – ${activeMax}`}
                className="w-full h-9 px-3 rounded-lg border border-[#D1E2EC] dark:border-[#253B56] bg-white dark:bg-[#122134] text-sm font-mono font-bold text-[#102F48] dark:text-[#E7F0F7]"
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold text-[#48647D] dark:text-[#A9BDD0] mb-1">
                Max Marks Ceiling
              </label>
              <input
                type="number"
                min="1"
                value={activeMax}
                onChange={(e) =>
                  setMaxByPhase((prev) => ({ ...prev, [activePhase.id]: e.target.value }))
                }
                className="w-full h-9 px-3 rounded-lg border border-[#D1E2EC] dark:border-[#253B56] bg-white dark:bg-[#122134] text-sm font-mono text-[#102F48] dark:text-[#E7F0F7]"
              />
            </div>
          </div>

          {activePhase.rubrics.length > 0 && (
            <div className="pt-2 border-t border-[#D1E2EC] dark:border-[#253B56] space-y-2">
              <div className="text-[11px] font-bold text-[#48647D] dark:text-[#A9BDD0]">
                Rubric Criteria Allocation (auto-balanced via Hamilton-Hare)
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {activePhase.rubrics.map((r) => (
                  <div
                    key={r.key}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-[#122134] border border-[#D1E2EC] dark:border-[#253B56]"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-[#102F48] dark:text-[#E7F0F7] truncate">
                        {r.label}
                      </div>
                      <div className="text-[10px] font-mono text-[#6E859A] dark:text-[#9BB0C9]">
                        Max {formatNum(r.maxMarks)}
                      </div>
                    </div>
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      max={r.maxMarks}
                      value={activeCriteria[r.key] ?? ''}
                      onChange={(e) => handleCriterionChange(activePhase, r.key, e.target.value)}
                      className="w-20 h-8 px-2 rounded-md border border-[#D1E2EC] dark:border-[#253B56] bg-[#F8FAFC] dark:bg-[#182B42] text-right font-mono text-xs font-bold text-[#0B4D88] dark:text-[#72B6F0]"
                    />
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-bold text-[#102F48] dark:text-[#E7F0F7] mb-1">
            Evaluation Remarks (Optional)
          </label>
          <textarea
            rows={2}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="Record oral defense observations or milestone guidance..."
            className="w-full p-2.5 rounded-lg border border-[#D1E2EC] dark:border-[#253B56] bg-white dark:bg-[#182B42] text-xs text-[#102F48] dark:text-[#E7F0F7]"
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn btn-sm">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn btn-sm btn-primary inline-flex items-center gap-1.5"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{saving ? 'Saving...' : `Save ${activePhase.shortName || activePhase.name} Marks`}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
