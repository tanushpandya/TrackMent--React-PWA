import React, { useMemo, useState } from 'react';
import { Award, ShieldCheck, ChevronDown, ChevronUp, ListChecks } from 'lucide-react';
import { TeamEvaluation, TeamModel } from '../../types';
import { EvaluationConfigModel, PhaseConfigModel } from '../../types/evaluationConfig';
import { useAuth } from '../../context/AuthContext';
import { useEffectiveEvaluationConfig } from '../../hooks/useEvaluationConfigs';
import { AppCard } from './AppCard';
import { LargestRemainderAllocator } from '../../utils/largestRemainderAllocator';
import {
  extractMemberCriteriaMap,
  formatCriterionLabel,
  matchEvaluationToPhase,
  resolveMemberEvaluationScore,
} from '../../utils/phaseMatcher';

interface StudentAcademicMarksCardProps {
  evaluations: TeamEvaluation[];
  team?: TeamModel | null;
  config?: EvaluationConfigModel;
  isMarksVisible?: boolean;
  loading?: boolean;
}

interface ResolvedMarkItem {
  key: string;
  evalRow: TeamEvaluation;
  phaseConfig?: PhaseConfigModel;
  score: number;
  maxMarks: number;
  isIndividual: boolean;
}

export const StudentAcademicMarksCard: React.FC<StudentAcademicMarksCardProps> = ({
  evaluations = [],
  team = null,
  config: providedConfig,
  isMarksVisible = true,
  loading = false,
}) => {
  const { user, profile } = useAuth();
  const [expandedKey, setExpandedKey] = useState<string | null>(null);

  const { config: hookConfig } = useEffectiveEvaluationConfig({
    branch: team?.branch ?? profile?.branch,
    semester: team?.semester ?? profile?.semester,
    projectCategory: team?.projectCategory,
  });

  const effectiveConfig = providedConfig ?? hookConfig;

  const items = useMemo<ResolvedMarkItem[]>(() => {
    const validEvals = evaluations.filter((e) => e.phaseName !== '__MARKS_VISIBILITY__');
    if (validEvals.length === 0) return [];

    const matchedEvalIds = new Set<number>();
    const resolved: ResolvedMarkItem[] = [];

    for (const phase of effectiveConfig.phases) {
      const ev = matchEvaluationToPhase(validEvals, phase);
      if (!ev) continue;
      matchedEvalIds.add(ev.id);
      const res = resolveMemberEvaluationScore(ev, user?.id, profile?.usn);
      if (!res) continue;
      resolved.push({
        key: `phase_${phase.phaseNumber}_${ev.id}`,
        evalRow: ev,
        phaseConfig: phase,
        score: res.score,
        maxMarks: Number(ev.maxMarks || phase.maxMarks || 50),
        isIndividual: res.isIndividual,
      });
    }

    // Preserve any legacy or custom evaluations that did not match configured phase titles
    for (const ev of validEvals) {
      if (matchedEvalIds.has(ev.id)) continue;
      const res = resolveMemberEvaluationScore(ev, user?.id, profile?.usn);
      if (!res) continue;
      resolved.push({
        key: `legacy_${ev.id}`,
        evalRow: ev,
        score: res.score,
        maxMarks: Number(ev.maxMarks || 50),
        isIndividual: res.isIndividual,
      });
    }

    return resolved;
  }, [evaluations, effectiveConfig, user?.id, profile?.usn]);

  if (!loading && !isMarksVisible) {
    return (
      <div style={{ marginBottom: 20 }}>
        <AppCard
          title="Academic Evaluations & Milestone Marks"
          subtitle="Continuous Internal Evaluation (CIE) status"
        >
          <div className="p-4 rounded-xl border border-[#D1E2EC] dark:border-[#253B56] bg-[#EFF6F9] dark:bg-[#182B42] text-xs text-[#48647D] dark:text-[#A9BDD0]">
            Marks have been temporarily withheld for moderation by your faculty mentor.
          </div>
        </AppCard>
      </div>
    );
  }

  if (loading || items.length === 0) {
    return null;
  }

  const totalAwarded = items.reduce((sum, item) => sum + item.score, 0);
  const totalMax = items.reduce((sum, item) => sum + item.maxMarks, 0);
  const cumulativePct = totalMax > 0 ? ((totalAwarded / totalMax) * 100).toFixed(1) : '0';

  return (
    <div style={{ marginBottom: 20 }}>
      <AppCard
        title="Academic Evaluations & Milestone Marks"
        subtitle={`${effectiveConfig.title} (${effectiveConfig.phases.map((p) => p.maxMarks).join(' + ')} marks)`}
      >
        <div className="flex flex-col gap-3">
          {items.map(({ key, evalRow: ev, phaseConfig, score, maxMarks, isIndividual }) => {
            const pct = maxMarks > 0 ? ((score / maxMarks) * 100).toFixed(0) : '0';
            const criteriaMap = extractMemberCriteriaMap(ev, user?.id, profile?.usn);
            const hasRubrics = Object.keys(criteriaMap).length > 0;
            const isExpanded = expandedKey === key;

            const criteriaList =
              phaseConfig && phaseConfig.rubrics.length > 0
                ? phaseConfig.rubrics
                : LargestRemainderAllocator.getCriteriaForPhase(
                    LargestRemainderAllocator.resolvePhaseNumber(ev.phaseName)
                  );

            const criteriaRows: { key: string; label: string; score: number; maxMarks: number }[] = [];
            const seenKeys = new Set<string>();
            for (const c of criteriaList) {
              if (criteriaMap[c.key] !== undefined) {
                criteriaRows.push({
                  key: c.key,
                  label: c.label,
                  score: criteriaMap[c.key],
                  maxMarks: c.maxMarks,
                });
                seenKeys.add(c.key);
              }
            }
            for (const [k, val] of Object.entries(criteriaMap)) {
              if (seenKeys.has(k) || k === 'partial_results') continue;
              criteriaRows.push({
                key: k,
                label: formatCriterionLabel(k, phaseConfig),
                score: val,
                maxMarks,
              });
            }

            return (
              <div
                key={key}
                className="p-4 rounded-xl bg-white dark:bg-[#182B42] border border-[#D1E2EC] dark:border-[#253B56] flex flex-col gap-2.5"
              >
                <div className="flex items-center justify-between flex-wrap gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-extrabold text-[#102F48] dark:text-[#E7F0F7] inline-flex items-center gap-1.5">
                        <Award className="w-4 h-4 text-[#0B4D88] dark:text-[#4B9CE2]" />
                        {phaseConfig?.name || ev.phaseName}
                      </span>
                      <span className="badge badge-confirmed">
                        {score} / {maxMarks} Marks
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                          isIndividual
                            ? 'bg-[#EAF3FA] text-[#0B4D88] border-[#B9D4EA] dark:bg-[#152E47] dark:text-[#72B6F0] dark:border-[#2B4B6E]'
                            : 'bg-slate-100 text-slate-600 border-slate-300 dark:bg-[#122134] dark:text-[#A9BDD0] dark:border-[#253B56]'
                        }`}
                      >
                        {isIndividual ? 'Individual' : 'Cohort'}
                      </span>
                    </div>
                    <div className="text-[11.5px] text-[#6E859A] dark:text-[#9BB0C9] mt-1">
                      Evaluated by {ev.evaluatorName || 'Faculty Mentor'}
                      {ev.createdAt && (
                        <>
                          {' · '}
                          {new Date(ev.createdAt).toLocaleDateString([], {
                            month: 'short',
                            day: 'numeric',
                          })}
                        </>
                      )}
                    </div>
                    {ev.remarks && (
                      <div className="text-xs text-[#48647D] dark:text-[#A9BDD0] mt-1.5">
                        &ldquo;{ev.remarks}&rdquo;
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="text-lg font-black text-[#0B4D88] dark:text-[#4B9CE2]">
                      {pct}%
                    </div>
                    {hasRubrics && (
                      <button
                        type="button"
                        onClick={() => setExpandedKey(isExpanded ? null : key)}
                        className="px-2.5 py-1.5 rounded-lg bg-[#EAF3FA] dark:bg-[#152E47] text-[#0B4D88] dark:text-[#72B6F0] text-[11px] font-bold inline-flex items-center gap-1 hover:opacity-90 transition-opacity"
                      >
                        <ListChecks className="w-3.5 h-3.5" />
                        <span>{isExpanded ? 'Hide Rubric' : 'View Rubric'}</span>
                        {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                {hasRubrics && isExpanded && (
                  <div className="mt-1 p-3 rounded-xl bg-[#F6FAFC] dark:bg-[#122134] border border-[#D1E2EC] dark:border-[#253B56]">
                    <div className="text-[11px] font-bold text-[#48647D] dark:text-[#A9BDD0] mb-2">
                      Criteria-level Marks Breakdown:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {criteriaRows.map((c) => (
                        <div
                          key={c.key}
                          className="bg-white dark:bg-[#182B42] px-3 py-2 rounded-lg border border-[#D1E2EC] dark:border-[#253B56] flex justify-between items-center gap-2"
                        >
                          <span className="text-[11px] font-semibold text-[#102F48] dark:text-[#E7F0F7]">
                            {c.label}
                          </span>
                          <span className="text-[11.5px] font-extrabold font-mono text-[#0B4D88] dark:text-[#72B6F0] shrink-0">
                            {c.score} / {c.maxMarks}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}

          {totalMax > 0 && items.length > 1 && (
            <div className="mt-1 px-4 py-3 rounded-xl bg-gradient-to-r from-[#0B4D88] to-[#328F81] text-white flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#A9DAD2]" />
                <span className="text-xs font-extrabold">Cumulative Academic Score</span>
              </div>
              <div className="flex items-center gap-2.5">
                <span className="text-base font-black font-mono">
                  {totalAwarded} / {totalMax} Marks
                </span>
                <span className="px-2 py-0.5 rounded-md bg-white/20 text-xs font-extrabold font-mono">
                  {cumulativePct}%
                </span>
              </div>
            </div>
          )}
        </div>
      </AppCard>
    </div>
  );
};
