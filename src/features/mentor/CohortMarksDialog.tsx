import React, { useState, useEffect, useMemo } from 'react';
import { Award, CheckCircle2, Loader2, Lock } from 'lucide-react';
import { useToast } from '../../context/ToastContext';
import { TeamService } from '../../services/team.service';
import { Modal } from '../../components/common/Modal';
import { ProfileModel, TeamEvaluation } from '../../types';
import { formatUserError } from '../../utils/errorSanitizer';

interface CohortMarksDialogProps {
  isOpen: boolean;
  onClose: () => void;
  teamId: number;
  teamName: string;
  members: ProfileModel[];
  evaluations?: TeamEvaluation[];
  onSaved?: () => void;
}

const roundHalf = (n: number) => Math.round(n * 2) / 2;

const allocateProportional = (total: number, weights: number[]): number[] => {
  const maxSum = weights.reduce((a, b) => a + b, 0);
  if (maxSum <= 0) return weights.map(() => 0);
  const clamped = Math.max(0, Math.min(total, maxSum));
  const raw = weights.map((w) => (clamped * w) / maxSum);
  const floored = raw.map((v) => Math.floor(v));
  let remainder = Math.round(clamped - floored.reduce((a, b) => a + b, 0));
  const order = raw
    .map((v, i) => ({ i, frac: v - floored[i] }))
    .sort((a, b) => b.frac - a.frac);
  for (const item of order) {
    if (remainder <= 0) break;
    if (floored[item.i] < weights[item.i]) {
      floored[item.i] += 1;
      remainder -= 1;
    }
  }
  return floored;
};

const findEvalByPhase = (evals: TeamEvaluation[], phaseNum: 1 | 2 | 3): TeamEvaluation | undefined => {
  return evals.find((e) => {
    const name = (e.phaseName || '').toLowerCase();
    if (phaseNum === 1) return name.includes('1') || name.includes('synopsis') || name.includes('arch');
    if (phaseNum === 2) return name.includes('2') || name.includes('milestone');
    return name.includes('3') || name.includes('final') || name.includes('defense') || name.includes('cie') || name.includes('viva');
  });
};

const extractCriteria = (ev?: TeamEvaluation): Record<string, any> => {
  if (!ev?.rubricScores) return {};
  const rs = ev.rubricScores as Record<string, any>;
  if (rs.criteria && typeof rs.criteria === 'object') return rs.criteria;
  return rs;
};

export const CohortMarksDialog: React.FC<CohortMarksDialogProps> = ({
  isOpen,
  onClose,
  teamId,
  teamName,
  members,
  evaluations = [],
  onSaved,
}) => {
  const { showToast } = useToast();

  const p1Eval = useMemo(() => findEvalByPhase(evaluations, 1), [evaluations]);
  const p2Eval = useMemo(() => findEvalByPhase(evaluations, 2), [evaluations]);
  const p3Eval = useMemo(() => findEvalByPhase(evaluations, 3), [evaluations]);

  // Phase 1 state (Max 40)
  const [p1Max, setP1Max] = useState('40');
  const [p1Total, setP1Total] = useState('');
  const [p1Problem, setP1Problem] = useState('0');
  const [p1Objectives, setP1Objectives] = useState('0');
  const [p1Methodology, setP1Methodology] = useState('0');

  // Phase 2 state (Max 60) — sub-criteria Partial Results 10 = 4 + 3 + 3
  const [p2Max, setP2Max] = useState('60');
  const [p2Total, setP2Total] = useState('');
  const [p2Execution, setP2Execution] = useState('0');
  const [p2Tools, setP2Tools] = useState('0');
  const [p2Clarity, setP2Clarity] = useState('0');
  const [p2Progress, setP2Progress] = useState('0');
  const [p2Analysis, setP2Analysis] = useState('0');

  // Phase 3 state (Max 100)
  const [p3Max, setP3Max] = useState('100');
  const [p3Total, setP3Total] = useState('');
  const [p3Prototype, setP3Prototype] = useState('0');
  const [p3Results, setP3Results] = useState('0');
  const [p3Report, setP3Report] = useState('0');
  const [p3Poster, setP3Poster] = useState('0');
  const [p3Notable, setP3Notable] = useState('0');

  const [remarks, setRemarks] = useState('');
  const [activePhase, setActivePhase] = useState<1 | 2 | 3>(1);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    // Hydrate from existing evaluations
    const c1 = extractCriteria(p1Eval);
    setP1Max(String(p1Eval?.maxMarks ?? 40));
    setP1Total(p1Eval?.totalMarks != null ? String(p1Eval.totalMarks) : '');
    setP1Problem(String(c1['Problem Definition'] ?? c1.problem ?? 0));
    setP1Objectives(String(c1['Objectives'] ?? c1.objectives ?? 0));
    setP1Methodology(String(c1['Methodology'] ?? c1.methodology ?? 0));

    const c2 = extractCriteria(p2Eval);
    setP2Max(String(p2Eval?.maxMarks ?? 60));
    setP2Total(p2Eval?.totalMarks != null ? String(p2Eval.totalMarks) : '');
    setP2Execution(String(c2['Project Execution'] ?? c2.execution ?? 0));
    setP2Tools(String(c2['Tools & Methodology'] ?? c2['Tools'] ?? c2.tools ?? 0));
    setP2Clarity(String(c2['Partial Results - Clarity'] ?? c2.clarity ?? 0));
    setP2Progress(String(c2['Partial Results - Progress'] ?? c2.progress ?? 0));
    setP2Analysis(String(c2['Partial Results - Analysis'] ?? c2.analysis ?? 0));

    const c3 = extractCriteria(p3Eval);
    setP3Max(String(p3Eval?.maxMarks ?? 100));
    setP3Total(p3Eval?.totalMarks != null ? String(p3Eval.totalMarks) : '');
    setP3Prototype(String(c3['Working Prototype'] ?? c3.prototype ?? 0));
    setP3Results(String(c3['Results & Discussion'] ?? c3.results ?? 0));
    setP3Report(String(c3['Technical Report'] ?? c3.report ?? 0));
    setP3Poster(String(c3['Poster Presentation'] ?? c3.poster ?? 0));
    setP3Notable(String(c3['Notable Outcomes & Publications'] ?? c3.notable ?? 0));

    setRemarks(p3Eval?.remarks || p2Eval?.remarks || p1Eval?.remarks || '');
    setError(null);
  }, [isOpen, p1Eval, p2Eval, p3Eval]);

  const p1Unlocked = true;
  const p2Unlocked = p1Total.trim() !== '' && Number(p1Total) >= 0;
  const p3Unlocked = p2Unlocked && p2Total.trim() !== '' && Number(p2Total) >= 0;

  // Sync helpers: criteria -> total
  const syncP1FromCriteria = (a: string, b: string, c: string) => {
    const sum = (Number(a) || 0) + (Number(b) || 0) + (Number(c) || 0);
    setP1Total(String(roundHalf(sum)));
  };

  const syncP1FromTotal = (val: string) => {
    setP1Total(val);
    const num = Number(val);
    if (!Number.isNaN(num) && val.trim() !== '') {
      const [a, b, c] = allocateProportional(num, [20, 10, 10]);
      setP1Problem(String(a));
      setP1Objectives(String(b));
      setP1Methodology(String(c));
    }
  };

  const syncP2FromCriteria = (ex: string, to: string, cl: string, pr: string, an: string) => {
    const sum = (Number(ex) || 0) + (Number(to) || 0) + (Number(cl) || 0) + (Number(pr) || 0) + (Number(an) || 0);
    setP2Total(String(roundHalf(sum)));
  };

  const syncP2FromTotal = (val: string) => {
    setP2Total(val);
    const num = Number(val);
    if (!Number.isNaN(num) && val.trim() !== '') {
      const [ex, to, cl, pr, an] = allocateProportional(num, [30, 20, 4, 3, 3]);
      setP2Execution(String(ex));
      setP2Tools(String(to));
      setP2Clarity(String(cl));
      setP2Progress(String(pr));
      setP2Analysis(String(an));
    }
  };

  const syncP3FromCriteria = (pr: string, re: string, rp: string, po: string, no: string) => {
    const sum = (Number(pr) || 0) + (Number(re) || 0) + (Number(rp) || 0) + (Number(po) || 0) + (Number(no) || 0);
    setP3Total(String(roundHalf(sum)));
  };

  const syncP3FromTotal = (val: string) => {
    setP3Total(val);
    const num = Number(val);
    if (!Number.isNaN(num) && val.trim() !== '') {
      const [pr, re, rp, po, no] = allocateProportional(num, [30, 20, 20, 10, 20]);
      setP3Prototype(String(pr));
      setP3Results(String(re));
      setP3Report(String(rp));
      setP3Poster(String(po));
      setP3Notable(String(no));
    }
  };

  const cumulativeEarned =
    (Number(p1Total) || 0) + (Number(p2Total) || 0) + (Number(p3Total) || 0);
  const cumulativeMax =
    (Number(p1Max) || 40) + (Number(p2Max) || 60) + (Number(p3Max) || 100);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const p1Num = p1Total.trim() !== '' ? Number(p1Total) : null;
    const p2Num = p2Total.trim() !== '' ? Number(p2Total) : null;
    const p3Num = p3Total.trim() !== '' ? Number(p3Total) : null;
    const m1 = Number(p1Max) || 40;
    const m2 = Number(p2Max) || 60;
    const m3 = Number(p3Max) || 100;

    if (p1Num === null && p2Num === null && p3Num === null) {
      setError('Please enter marks for at least Phase 1.');
      return;
    }
    if (p1Num !== null && (p1Num < 0 || p1Num > m1)) {
      setError(`Phase 1 marks must be between 0 and ${m1}.`);
      return;
    }
    if (p2Num !== null && (!p2Unlocked || p2Num < 0 || p2Num > m2)) {
      setError(`Phase 2 requires Phase 1 first and must be between 0 and ${m2}.`);
      return;
    }
    if (p3Num !== null && (!p3Unlocked || p3Num < 0 || p3Num > m3)) {
      setError(`Phase 3 requires Phase 2 first and must be between 0 and ${m3}.`);
      return;
    }

    setIsSaving(true);
    try {
      const savePhase = async (
        phaseName: string,
        score: number,
        maxMarks: number,
        criteriaObj: Record<string, number>,
        existingEval?: TeamEvaluation
      ) => {
        const mergedMemberMarks: Record<string, number> = {
          ...(existingEval?.memberMarks || {}),
        };
        for (const m of members) {
          mergedMemberMarks[m.id] = score;
        }
        const existingMembersRubric =
          (existingEval?.rubricScores?.members as Record<string, any> | undefined) || {};
        const mergedMembersRubric: Record<string, any> = { ...existingMembersRubric };
        for (const m of members) {
          mergedMembersRubric[m.id] = criteriaObj;
        }

        await TeamService.recordTeamEvaluation({
          teamId,
          phaseName,
          totalMarks: score,
          maxMarks,
          memberMarks: mergedMemberMarks,
          remarks: remarks.trim() || undefined,
          rubricScores: {
            ...(existingEval?.rubricScores || {}),
            criteria: criteriaObj,
            members: mergedMembersRubric,
          },
        });
      };

      if (p1Num !== null) {
        await savePhase(
          'Phase 1: Problem Synopsis & Architecture',
          p1Num,
          m1,
          {
            'Problem Definition': Number(p1Problem) || 0,
            'Objectives': Number(p1Objectives) || 0,
            'Methodology': Number(p1Methodology) || 0,
          },
          p1Eval
        );
      }

      if (p2Num !== null) {
        await savePhase(
          'Phase 2: Milestone & Execution Review',
          p2Num,
          m2,
          {
            'Project Execution': Number(p2Execution) || 0,
            'Tools & Methodology': Number(p2Tools) || 0,
            'Partial Results - Clarity': Number(p2Clarity) || 0,
            'Partial Results - Progress': Number(p2Progress) || 0,
            'Partial Results - Analysis': Number(p2Analysis) || 0,
          },
          p2Eval
        );
      }

      if (p3Num !== null) {
        await savePhase(
          'Phase 3: Final Defense & Outcomes',
          p3Num,
          m3,
          {
            'Working Prototype': Number(p3Prototype) || 0,
            'Results & Discussion': Number(p3Results) || 0,
            'Technical Report': Number(p3Report) || 0,
            'Poster Presentation': Number(p3Poster) || 0,
            'Notable Outcomes & Publications': Number(p3Notable) || 0,
          },
          p3Eval
        );
      }

      showToast(`Cohort marks saved for ${teamName}!`, 'success');
      if (onSaved) onSaved();
      onClose();
    } catch (err: any) {
      setError(formatUserError(err, 'Could not save cohort marks.'));
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Cohort Evaluation — ${teamName}`}
      subtitle={`RVCE 200-Mark Scheme • Applied across ${members.length} team member${members.length === 1 ? '' : 's'}`}
      maxWidth={620}
    >
      <form onSubmit={handleSave} className="space-y-4">
        {/* Cumulative Score Banner */}
        <div className="p-3 rounded-xl bg-[#EFF6FF] border border-[#BFDBFE] flex items-center justify-between">
          <div className="flex items-center gap-2 text-xs font-bold text-[#0F4C81]">
            <Award className="w-4 h-4 text-[#1D63ED]" />
            <span>Cumulative Cohort Score</span>
          </div>
          <span className="font-mono text-sm font-extrabold text-[#1D63ED]">
            {roundHalf(cumulativeEarned)} / {cumulativeMax}
          </span>
        </div>

        {/* Phase Tabs */}
        <div className="grid grid-cols-3 gap-2">
          {[
            { p: 1 as const, label: 'Phase 1 (40)', unlocked: p1Unlocked },
            { p: 2 as const, label: 'Phase 2 (60)', unlocked: p2Unlocked },
            { p: 3 as const, label: 'Phase 3 (100)', unlocked: p3Unlocked },
          ].map(({ p, label, unlocked }) => (
            <button
              key={p}
              type="button"
              onClick={() => unlocked && setActivePhase(p)}
              disabled={!unlocked}
              className={`h-9 px-2 rounded-lg border text-xs font-bold flex items-center justify-center gap-1.5 transition-colors ${
                activePhase === p
                  ? 'bg-[#0F4C81] text-white border-[#0F4C81]'
                  : unlocked
                  ? 'bg-white text-[#0A2540] border-[#D6E4EE] hover:bg-slate-50'
                  : 'bg-slate-100 text-slate-400 border-slate-200 cursor-not-allowed'
              }`}
            >
              {!unlocked && <Lock className="w-3 h-3" />}
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Phase 1 Panel */}
        {activePhase === 1 && (
          <div className="p-4 rounded-xl border border-[#D6E4EE] bg-[#F8FAFC] space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Phase 1 Marks</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={Number(p1Max) || 40}
                  value={p1Total}
                  onChange={(e) => syncP1FromTotal(e.target.value)}
                  placeholder="0 – 40"
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-bold text-[#0A2540]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Max Marks</label>
                <input
                  type="number"
                  min={1}
                  value={p1Max}
                  onChange={(e) => setP1Max(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-slate-700"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="text-[11px] font-bold uppercase text-slate-500">Rubric Breakdown (40)</div>
              {[
                { label: 'Problem Definition (max 20)', val: p1Problem, max: 20, set: (v: string) => { setP1Problem(v); syncP1FromCriteria(v, p1Objectives, p1Methodology); } },
                { label: 'Objectives (max 10)', val: p1Objectives, max: 10, set: (v: string) => { setP1Objectives(v); syncP1FromCriteria(p1Problem, v, p1Methodology); } },
                { label: 'Methodology (max 10)', val: p1Methodology, max: 10, set: (v: string) => { setP1Methodology(v); syncP1FromCriteria(p1Problem, p1Objectives, v); } },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-700">{row.label}</span>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={row.max}
                    value={row.val}
                    onChange={(e) => row.set(e.target.value)}
                    className="w-20 h-8 px-2 rounded-md border border-[#D6E4EE] bg-white text-xs font-mono text-right"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Phase 2 Panel */}
        {activePhase === 2 && (
          <div className="p-4 rounded-xl border border-[#D6E4EE] bg-[#F8FAFC] space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Phase 2 Marks</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={Number(p2Max) || 60}
                  value={p2Total}
                  onChange={(e) => syncP2FromTotal(e.target.value)}
                  placeholder="0 – 60"
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-bold text-[#0A2540]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Max Marks</label>
                <input
                  type="number"
                  min={1}
                  value={p2Max}
                  onChange={(e) => setP2Max(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-slate-700"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="text-[11px] font-bold uppercase text-slate-500">Rubric Breakdown (60)</div>
              {[
                { label: 'Project Execution (max 30)', val: p2Execution, max: 30, set: (v: string) => { setP2Execution(v); syncP2FromCriteria(v, p2Tools, p2Clarity, p2Progress, p2Analysis); } },
                { label: 'Tools & Methodology (max 20)', val: p2Tools, max: 20, set: (v: string) => { setP2Tools(v); syncP2FromCriteria(p2Execution, v, p2Clarity, p2Progress, p2Analysis); } },
                { label: 'Partial Results — Clarity (max 4)', val: p2Clarity, max: 4, set: (v: string) => { setP2Clarity(v); syncP2FromCriteria(p2Execution, p2Tools, v, p2Progress, p2Analysis); } },
                { label: 'Partial Results — Progress (max 3)', val: p2Progress, max: 3, set: (v: string) => { setP2Progress(v); syncP2FromCriteria(p2Execution, p2Tools, p2Clarity, v, p2Analysis); } },
                { label: 'Partial Results — Analysis (max 3)', val: p2Analysis, max: 3, set: (v: string) => { setP2Analysis(v); syncP2FromCriteria(p2Execution, p2Tools, p2Clarity, p2Progress, v); } },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-700">{row.label}</span>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={row.max}
                    value={row.val}
                    onChange={(e) => row.set(e.target.value)}
                    className="w-20 h-8 px-2 rounded-md border border-[#D6E4EE] bg-white text-xs font-mono text-right"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Phase 3 Panel */}
        {activePhase === 3 && (
          <div className="p-4 rounded-xl border border-[#D6E4EE] bg-[#F8FAFC] space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Phase 3 Marks</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={Number(p3Max) || 100}
                  value={p3Total}
                  onChange={(e) => syncP3FromTotal(e.target.value)}
                  placeholder="0 – 100"
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-bold text-[#0A2540]"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">Max Marks</label>
                <input
                  type="number"
                  min={1}
                  value={p3Max}
                  onChange={(e) => setP3Max(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-slate-700"
                />
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-slate-200">
              <div className="text-[11px] font-bold uppercase text-slate-500">Core (80) &amp; Recognition (20)</div>
              {[
                { label: 'Working Prototype (max 30)', val: p3Prototype, max: 30, set: (v: string) => { setP3Prototype(v); syncP3FromCriteria(v, p3Results, p3Report, p3Poster, p3Notable); } },
                { label: 'Results & Discussion (max 20)', val: p3Results, max: 20, set: (v: string) => { setP3Results(v); syncP3FromCriteria(p3Prototype, v, p3Report, p3Poster, p3Notable); } },
                { label: 'Technical Report (max 20)', val: p3Report, max: 20, set: (v: string) => { setP3Report(v); syncP3FromCriteria(p3Prototype, p3Results, v, p3Poster, p3Notable); } },
                { label: 'Poster Presentation (max 10)', val: p3Poster, max: 10, set: (v: string) => { setP3Poster(v); syncP3FromCriteria(p3Prototype, p3Results, p3Report, v, p3Notable); } },
                { label: 'Notable Outcomes & Publications (max 20)', val: p3Notable, max: 20, set: (v: string) => { setP3Notable(v); syncP3FromCriteria(p3Prototype, p3Results, p3Report, p3Poster, v); } },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-2">
                  <span className="text-xs text-slate-700">{row.label}</span>
                  <input
                    type="number"
                    step="0.5"
                    min={0}
                    max={row.max}
                    value={row.val}
                    onChange={(e) => row.set(e.target.value)}
                    className="w-20 h-8 px-2 rounded-md border border-[#D6E4EE] bg-white text-xs font-mono text-right"
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-semibold text-slate-700 mb-1">
            Evaluation Remarks (Optional)
          </label>
          <textarea
            rows={2}
            value={remarks}
            onChange={(e) => setRemarks(e.target.value)}
            placeholder="e.g. Robust methodology and clear experimental benchmarks..."
            className="w-full p-2.5 rounded-lg border border-[#D6E4EE] text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
          />
        </div>

        {error && (
          <div className="p-2.5 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-xs font-semibold text-[#BE123C]">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-4 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-600"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="h-9 px-4 rounded-lg bg-[#0F4C81] hover:bg-[#1D63ED] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            {isSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <CheckCircle2 className="w-3.5 h-3.5" />}
            <span>Save Cohort Marks</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
