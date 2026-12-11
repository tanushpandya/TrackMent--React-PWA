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
import {
  extractMemberCriteriaMap,
  matchEvaluationToPhase,
  resolveMemberEvaluationScore,
} from '../../utils/phaseMatcher';

interface IndividualMemberMarksDialogProps {
  isOpen: boolean;
  onClose: () => void;
  teamId: number;
  member: ProfileModel;
  members?: ProfileModel[];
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

export const IndividualMemberMarksDialog: React.FC<IndividualMemberMarksDialogProps> = ({
  isOpen,
  onClose,
  teamId,
  member,
  evaluations = [],
  team = null,
  branch,
  semester,
  projectCategory,
  onSaved,
}) => {
  const { showToast } = useToast();

  const { config } = useEffectiveEvaluationConfig({
    branch: team?.branch ?? branch ?? member.branch,
    semester: team?.semester ?? semester ?? member.semester,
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

    config.phases.forEach((phase, idx) => {
      const ev = matchedEvals[idx];
      const maxVal = Number(ev?.maxMarks || phase.maxMarks || 0);
      const resolved = resolveMemberEvaluationScore(ev, member.id, member.usn);
      const scoreVal = resolved ? resolved.score : null;

      initMax[phase.id] = formatNum(maxVal) || String(phase.maxMarks);
      initTotals[phase.id] = scoreVal !== null ? formatNum(scoreVal) : '';

      const existingCriteria = extractMemberCriteriaMap(ev, member.id, member.usn);
      const critStrings: Record<string, string> = {};
      const allocated =
        Object.keys(existingCriteria).length === 0 && scoreVal !== null
          ? allocateForPhase(phase, scoreVal)
          : null;

      phase.rubrics.forEach((criterion) => {
        if (existingCriteria[criterion.key] !== undefined) {
          critStrings[criterion.key] = formatNum(existingCriteria[criterion.key]);
        } else if (allocated && allocated[criterion.key] !== undefined) {
          critStrings[criterion.key] = String(allocated[criterion.key]);
        } else {
          critStrings[criterion.key] = '';
        }
      });
      initCriteria[phase.id] = critStrings;
    });

    setTotalsByPhase(initTotals);
    setMaxByPhase(initMax);
    setCriteriaByPhase(initCriteria);
    setRemarks(matchedEvals.find((e) => e?.remarks?.trim())?.remarks || '');
    setSelectedIndex(0);
    setErrorMsg(null);
  }, [isOpen, config, matchedEvals, member.id, member.usn]);

  const isPhaseFilled = (idx: number): boolean => {
    const phase = config.phases[idx];
    if (!phase) return false;
    const raw = (totalsByPhase[phase.id] ?? '').trim();
    if (!raw) return false;
    const n = Number(raw);
    const maxM = Number(maxByPhase[phase.id] || phase.maxMarks);
    return Number.isFinite(n) && n >= 0 && n <= maxM;
  };

  const isPhaseUnlocked = (idx: number): boolean => {
    for (let i = 0; i < idx; i++) {
      if (!isPhaseFilled(i) && !matchedEvals[i]) return false;
    }
    return true;
  };

  const handlePhaseTotalChange = (phase: PhaseConfigModel, value: string) => {
    setErrorMsg(null);
    setTotalsByPhase((prev) => ({ ...prev, [phase.id]: value }));
    const trimmed = value.trim();
    if (!trimmed) {
      const cleared: Record<string, string> = {};
      phase.rubrics.forEach((r) => {
        cleared[r.key] = '';
      });
      setCriteriaByPhase((prev) => ({ ...prev, [phase.id]: cleared }));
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
    setErrorMsg(null);

    const pendingSaves: {
      phase: PhaseConfigModel;
      idx: number;
      score: number;
      maxM: number;
    }[] = [];

    for (let i = 0; i < config.phases.length; i++) {
      const phase = config.phases[i];
      const raw = (totalsByPhase[phase.id] ?? '').trim();
      if (!raw) continue;
      const score = Number(raw);
      const maxM = Number(maxByPhase[phase.id] || phase.maxMarks);
      if (!Number.isFinite(maxM) || maxM <= 0) {
        setErrorMsg(`Max marks for ${phase.name} must be greater than 0.`);
        return;
      }
      if (!Number.isFinite(score) || score < 0 || score > maxM) {
        setErrorMsg(`${phase.name} marks must be between 0 and ${formatNum(maxM)}.`);
        return;
      }
      pendingSaves.push({ phase, idx: i, score, maxM });
    }

    if (pendingSaves.length === 0) {
      setErrorMsg('Please enter marks for at least one evaluation phase.');
      return;
    }

    setSaving(true);
    try {
      for (const item of pendingSaves) {
        const existing = matchedEvals[item.idx];
        const map: Record<string, number> = { ...(existing?.memberMarks || {}) };
        map[member.id] = item.score;
        const vals = Object.values(map).map(Number);
        const avg = vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : item.score;

        const existingRubrics: Record<string, unknown> = {
          ...((existing?.rubricScores as Record<string, unknown>) || {}),
        };
        const membersMap: Record<string, Record<string, number>> = {
          ...((existingRubrics.members as Record<string, Record<string, number>>) || {}),
        };

        const currentCriteria = criteriaByPhase[item.phase.id] || {};
        const memberCriteriaPayload: Record<string, number> = {};
        for (const r of item.phase.rubrics) {
          const val = Number((currentCriteria[r.key] ?? '').trim() || '0');
          memberCriteriaPayload[r.key] = Number.isFinite(val) ? val : 0;
        }
        if ('partial_results_clarity' in memberCriteriaPayload) {
          memberCriteriaPayload.partial_results =
            (memberCriteriaPayload.partial_results_clarity ?? 0) +
            (memberCriteriaPayload.partial_results_progress ?? 0) +
            (memberCriteriaPayload.partial_results_analysis ?? 0);
        }

        membersMap[member.id] = memberCriteriaPayload;
        existingRubrics.members = membersMap;
        existingRubrics.phase = item.phase.name;

        await TeamService.recordTeamEvaluation({
          teamId,
          phaseName: existing?.phaseName || item.phase.name,
          totalMarks: Number(avg.toFixed(2)),
          maxMarks: item.maxM,
          memberMarks: map,
          rubricScores: existingRubrics,
          remarks: remarks.trim() || existing?.remarks || undefined,
        });
      }

      showToast(`Saved individual marks for ${member.fullName}.`, 'success');
      onSaved?.();
      onClose();
    } catch (err: unknown) {
      setErrorMsg(formatUserError(err, 'Failed to save individual evaluation.'));
    } finally {
      setSaving(false);
    }
  };

  const safeIdx = isPhaseUnlocked(selectedIndex) ? selectedIndex : 0;
  const activePhase = config.phases[safeIdx] || config.phases[0];
  if (!activePhase) return null;

  const activeTotal = totalsByPhase[activePhase.id] ?? '';
  const activeMax = maxByPhase[activePhase.id] ?? String(activePhase.maxMarks);
  const activeCriteria = criteriaByPhase[activePhase.id] || {};

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Individual Evaluation — ${member.fullName}`}
      subtitle={`${member.usn || 'Student'} · ${config.title}`}
      maxWidth={620}
    >
      <form onSubmit={handleSave} className="space-y-4">
        {errorMsg && (
          <div className="p-3 rounded-lg bg-[#FBECEB] border border-[#EABEC3] text-xs font-semibold text-[#B34F5C]">
            {errorMsg}
          </div>
        )}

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
                  {phase.shortName || phase.name} ({totalsByPhase[phase.id] || '--'}/
                  {maxByPhase[phase.id] || phase.maxMarks})
                </span>
              </button>
            );
          })}
        </div>

        <div className="p-4 rounded-xl border border-[#D1E2EC] dark:border-[#253B56] bg-[#EFF6F9] dark:bg-[#182B42] space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-[#102F48] dark:text-[#E7F0F7]">
              {activePhase.name}
            </span>
            <span className="text-[11px] font-mono text-[#0B4D88] dark:text-[#72B6F0] font-bold">
              Max {activeMax}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-bold text-[#48647D] dark:text-[#A9BDD0] mb-1">
                Student Marks Awarded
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
                Phase Max Ceiling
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
                Individual Rubric Criteria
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
            placeholder="Record member-specific performance observations..."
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
            <span>{saving ? 'Saving...' : 'Save Student Marks'}</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
