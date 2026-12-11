import { describe, expect, it } from 'vitest';
import {
  extractMemberCriteriaMap,
  formatCriterionLabel,
  matchEvaluationToPhase,
  resolveMemberEvaluationScore,
} from '../utils/phaseMatcher';
import { DEFAULT_RVCE_EVALUATION_CONFIG } from '../types/evaluationConfig';
import { TeamEvaluation } from '../types';

describe('phaseMatcher utilities', () => {
  const evals: TeamEvaluation[] = [
    {
      id: 1,
      teamId: 10,
      evaluatorId: 'm1',
      phaseName: '__MARKS_VISIBILITY__',
      totalMarks: 0,
      maxMarks: 0,
      memberMarks: {},
      createdAt: '2026-09-01T00:00:00Z',
    },
    {
      id: 2,
      teamId: 10,
      evaluatorId: 'm1',
      phaseName: 'Synopsis & Architecture Evaluation',
      totalMarks: 36,
      maxMarks: 40,
      memberMarks: { u1: 38, u2: 34 },
      createdAt: '2026-09-20T00:00:00Z',
      rubricScores: {
        phase: 'Phase 1',
        criteria: { problem_definition: 18, objectives: 9, methodology: 9 },
        members: {
          u1: { problem_definition: 19, objectives: 10, methodology: 9 },
        },
      },
    },
    {
      id: 3,
      teamId: 10,
      evaluatorId: 'm1',
      phaseName: 'Phase 4: Custom Capstone Jury',
      totalMarks: 45,
      maxMarks: 50,
      memberMarks: {},
      createdAt: '2026-11-10T00:00:00Z',
    },
  ];

  it('ignores __MARKS_VISIBILITY__ sentinel and matches canonical synonyms & phase numbers', () => {
    const p1 = DEFAULT_RVCE_EVALUATION_CONFIG.phases[0];
    const matched = matchEvaluationToPhase(evals, p1);
    expect(matched?.id).toBe(2);

    const customPhase4 = {
      ...DEFAULT_RVCE_EVALUATION_CONFIG.phases[0],
      id: 'phase_4',
      phaseNumber: 4,
      name: 'Phase 4: Custom Capstone Jury',
      shortName: 'Phase 4',
    };
    expect(matchEvaluationToPhase(evals, customPhase4)?.id).toBe(3);
  });

  it('resolves individual member marks and falls back to cohort totalMarks', () => {
    const ev = evals[1];
    expect(resolveMemberEvaluationScore(ev, 'u1')).toEqual({ score: 38, isIndividual: true });
    expect(resolveMemberEvaluationScore(ev, 'u3')).toEqual({ score: 36, isIndividual: false });
    expect(resolveMemberEvaluationScore(undefined, 'u1')).toBeNull();
  });

  it('extracts per-member criteria before cohort criteria fallback', () => {
    const ev = evals[1];
    expect(extractMemberCriteriaMap(ev, 'u1')).toEqual({
      problem_definition: 19,
      objectives: 10,
      methodology: 9,
    });
    expect(extractMemberCriteriaMap(ev, 'u2')).toEqual({
      problem_definition: 18,
      objectives: 9,
      methodology: 9,
    });
  });

  it('formats configured rubric labels and humanizes unknown snake_case keys', () => {
    const p1 = DEFAULT_RVCE_EVALUATION_CONFIG.phases[0];
    expect(formatCriterionLabel('problem_definition', p1)).toBe('Problem Definition');
    expect(formatCriterionLabel('novel_hardware_integration')).toBe('Novel Hardware Integration');
  });
});
