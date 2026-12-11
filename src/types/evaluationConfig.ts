export interface PhaseDeliverableConfig {
  id?: string;
  label: string;
  description?: string;
  required?: boolean;
  dueDate?: string | null;
}

export interface RubricCriterionConfig {
  key: string;
  label: string;
  maxMarks: number;
  weight?: number;
  priorityOrder: number;
}

export interface PhaseConfigModel {
  id: string;
  phaseNumber: number;
  name: string;
  shortName: string;
  description?: string;
  maxMarks: number;
  weightPct: number;
  startDate: string;
  endDate: string;
  deliverables: PhaseDeliverableConfig[];
  rubrics: RubricCriterionConfig[];
}

export interface EvaluationConfigModel {
  scopeKey: string;
  title: string;
  phases: PhaseConfigModel[];
  updatedAt?: string;
}

export const DEFAULT_RVCE_EVALUATION_CONFIG: EvaluationConfigModel = {
  scopeKey: 'default',
  title: 'RVCE Standard 200-Mark Continuous Evaluation',
  phases: [
    {
      id: 'phase_1',
      phaseNumber: 1,
      name: 'Phase 1: Synopsis & Architecture',
      shortName: 'Phase 1',
      description: 'Problem formulation, literature survey, objectives & system architecture.',
      maxMarks: 40,
      weightPct: 20,
      startDate: '2026-09-07T00:00:00+05:30',
      endDate: '2026-09-30T23:59:59+05:30',
      deliverables: [
        { label: 'Synopsis & Literature Survey', required: true },
        { label: 'System Architecture Diagram', required: true },
      ],
      rubrics: [
        { key: 'problem_definition', label: 'Problem Definition', maxMarks: 10, priorityOrder: 1 },
        { key: 'objectives', label: 'Objectives & Scope', maxMarks: 15, priorityOrder: 2 },
        { key: 'methodology', label: 'Methodology', maxMarks: 15, priorityOrder: 3 },
      ],
    },
    {
      id: 'phase_2',
      phaseNumber: 2,
      name: 'Phase 2: Milestone Implementation',
      shortName: 'Phase 2',
      description: 'Core engineering execution, toolchain integration & partial experimental results.',
      maxMarks: 60,
      weightPct: 30,
      startDate: '2026-10-01T00:00:00+05:30',
      endDate: '2026-10-30T23:59:59+05:30',
      deliverables: [
        { label: 'Core Module Implementation', required: true },
        { label: 'Partial Experimental Results', required: true },
      ],
      rubrics: [
        { key: 'project_execution', label: 'Project Execution', maxMarks: 30, priorityOrder: 1 },
        { key: 'tools_techniques', label: 'Tools & Techniques', maxMarks: 20, priorityOrder: 2 },
        { key: 'partial_results_clarity', label: 'Clarity of Results', maxMarks: 4, priorityOrder: 3 },
        { key: 'partial_results_progress', label: 'Milestone Progress', maxMarks: 3, priorityOrder: 4 },
        { key: 'partial_results_analysis', label: 'Preliminary Analysis', maxMarks: 3, priorityOrder: 5 },
      ],
    },
    {
      id: 'phase_3',
      phaseNumber: 3,
      name: 'Phase 3: Final Defense & Paper',
      shortName: 'Phase 3',
      description: 'Working prototype demo, final results analysis, project report & publication.',
      maxMarks: 100,
      weightPct: 50,
      startDate: '2026-10-31T00:00:00+05:30',
      endDate: '2026-12-03T23:59:59+05:30',
      deliverables: [
        { label: 'Working Prototype Demo', required: true },
        { label: 'Project Report PDF', required: true },
        { label: 'Poster & Conference Paper', required: false },
      ],
      rubrics: [
        { key: 'prototype_demo', label: 'Prototype Demonstration', maxMarks: 30, priorityOrder: 1 },
        { key: 'results_discussion', label: 'Results & Discussion', maxMarks: 20, priorityOrder: 2 },
        { key: 'report', label: 'Project Report', maxMarks: 20, priorityOrder: 3 },
        { key: 'poster_ppt', label: 'Poster & Presentation', maxMarks: 10, priorityOrder: 4 },
        { key: 'notable_outcomes', label: 'Notable Outcomes', maxMarks: 20, priorityOrder: 5 },
      ],
    },
  ],
};

const VALID_SCOPE_PATTERN = /^(default|SEM[1-8]|[A-Z][A-Z0-9-]*_SEM[1-8])$/;

export function normalizeScopeKey(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed.toLowerCase() === 'default') return 'default';
  return trimmed.toUpperCase();
}

export function isValidScopeKey(raw: string): boolean {
  const normalized = normalizeScopeKey(raw);
  if (normalized === 'default') return true;
  if (/^ALL_SEM[1-8]$/.test(normalized)) return false;
  return VALID_SCOPE_PATTERN.test(normalized);
}

export function resolveScopeCandidates(params: {
  branch?: string | null;
  semester?: number | null;
  projectCategory?: string | null;
}): string[] {
  const { branch, semester, projectCategory } = params;
  if (semester == null || semester < 1 || semester > 8) {
    return ['default'];
  }
  const normBranch = branch?.trim().toUpperCase() || '';
  const isInterdisciplinary =
    (projectCategory || '').trim().toUpperCase() === 'INTERDISCIPLINARY';
  if (isInterdisciplinary || !normBranch || normBranch === 'ALL') {
    return [`SEM${semester}`, 'default'];
  }
  return [`${normBranch}_SEM${semester}`, `SEM${semester}`, 'default'];
}

export function pickBestMatch(
  configs: EvaluationConfigModel[],
  params: {
    branch?: string | null;
    semester?: number | null;
    projectCategory?: string | null;
  }
): EvaluationConfigModel {
  const byScope = new Map<string, EvaluationConfigModel>();
  for (const cfg of configs) {
    byScope.set(normalizeScopeKey(cfg.scopeKey), cfg);
  }
  const candidates = resolveScopeCandidates(params);
  for (const key of candidates) {
    const found = byScope.get(key);
    if (found) return found;
  }
  return DEFAULT_RVCE_EVALUATION_CONFIG;
}

export function getConfigTotalMaxMarks(config: EvaluationConfigModel): number {
  return config.phases.reduce((sum, p) => sum + (Number(p.maxMarks) || 0), 0);
}
