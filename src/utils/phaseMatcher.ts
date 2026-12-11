import { TeamEvaluation } from '../types';
import { PhaseConfigModel } from '../types/evaluationConfig';

const CANONICAL_CRITERION_LABELS: Record<string, string> = {
  problem_definition: 'Problem Formulation & Survey',
  objectives: 'Objectives & Scope',
  methodology: 'Methodology & Architecture',
  project_execution: 'Project Execution',
  tools_techniques: 'Tools & Techniques',
  partial_results: 'Partial Results',
  partial_results_clarity: 'Clarity of Results',
  partial_results_progress: 'Milestone Progress',
  partial_results_analysis: 'Preliminary Analysis',
  prototype_demo: 'Prototype Demonstration',
  results_discussion: 'Results & Discussion',
  report: 'Project Report',
  poster_ppt: 'Poster & PPT Presentation',
  notable_outcomes: 'Notable Outcomes & Publications',
};

export function formatCriterionLabel(key: string, phase?: PhaseConfigModel): string {
  if (phase) {
    const found = phase.rubrics.find((r) => r.key === key);
    if (found?.label) return found.label;
  }
  if (CANONICAL_CRITERION_LABELS[key]) {
    return CANONICAL_CRITERION_LABELS[key];
  }
  return key
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function matchEvaluationToPhase(
  evaluations: TeamEvaluation[],
  phase: PhaseConfigModel
): TeamEvaluation | undefined {
  const valid = evaluations.filter((e) => e.phaseName !== '__MARKS_VISIBILITY__');
  const pNameLower = phase.name.trim().toLowerCase();
  const pShortLower = (phase.shortName || '').trim().toLowerCase();
  const pNum = phase.phaseNumber;

  for (const ev of valid) {
    const name = (ev.phaseName || '').trim().toLowerCase();
    if (name === pNameLower || (pShortLower && name === pShortLower)) return ev;
    if (pNameLower && name.includes(pNameLower)) return ev;
  }

  for (const ev of valid) {
    const name = (ev.phaseName || '').trim().toLowerCase();
    if (pNum === 1 && (name.includes('synopsis') || name.includes('arch') || name.includes('1st'))) {
      return ev;
    }
    if (pNum === 2 && (name.includes('milestone') || name.includes('2nd'))) {
      return ev;
    }
    if (
      pNum === 3 &&
      (name.includes('final') ||
        name.includes('defense') ||
        name.includes('cie') ||
        name.includes('viva') ||
        name.includes('3rd'))
    ) {
      return ev;
    }
    if (new RegExp(`\\bphase\\s*${pNum}\\b`, 'i').test(name)) {
      return ev;
    }
  }

  return undefined;
}

export function resolveMemberEvaluationScore(
  ev: TeamEvaluation | undefined,
  memberId?: string,
  memberUsn?: string
): { score: number; isIndividual: boolean } | null {
  if (!ev) return null;
  const marksMap = ev.memberMarks || {};
  if (memberId && marksMap[memberId] !== undefined) {
    return { score: Number(marksMap[memberId]), isIndividual: true };
  }
  if (memberUsn && marksMap[memberUsn] !== undefined) {
    return { score: Number(marksMap[memberUsn]), isIndividual: true };
  }
  return { score: Number(ev.totalMarks ?? 0), isIndividual: false };
}

export function extractMemberCriteriaMap(
  ev: TeamEvaluation | undefined,
  memberId?: string,
  memberUsn?: string
): Record<string, number> {
  const raw = ev?.rubricScores;
  if (!raw || typeof raw !== 'object') return {};

  const obj = raw as Record<string, unknown>;
  let source: Record<string, unknown> | null = null;

  if (obj.members && typeof obj.members === 'object') {
    const membersObj = obj.members as Record<string, unknown>;
    if (memberId && membersObj[memberId] && typeof membersObj[memberId] === 'object') {
      source = membersObj[memberId] as Record<string, unknown>;
    } else if (memberUsn && membersObj[memberUsn] && typeof membersObj[memberUsn] === 'object') {
      source = membersObj[memberUsn] as Record<string, unknown>;
    }
  }

  if (!source && obj.criteria && typeof obj.criteria === 'object') {
    source = obj.criteria as Record<string, unknown>;
  }

  if (!source) {
    source = obj;
  }

  const clean: Record<string, number> = {};
  for (const [k, v] of Object.entries(source)) {
    if (k === 'phase' || k === 'criteria' || k === 'members') continue;
    if (typeof v === 'number' && Number.isFinite(v)) {
      clean[k] = v;
    } else if (typeof v === 'string' && v.trim() !== '' && !Number.isNaN(Number(v))) {
      clean[k] = Number(v);
    }
  }
  return clean;
}
