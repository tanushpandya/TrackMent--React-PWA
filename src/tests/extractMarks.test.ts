import { describe, expect, it } from 'vitest';
import {
  buildMarksCsvString,
  buildMarksExportMatrix,
  compileTeamMarksGroup,
  formatTotalWithMax,
  scaleMark,
} from '../utils/extractMarksHelper';
import { DEFAULT_RVCE_EVALUATION_CONFIG } from '../types/evaluationConfig';
import { ProfileModel, TeamEvaluation, TeamModel } from '../types';

const mockTeam: TeamModel = {
  id: 42,
  teamCode: 'TM-042',
  teamName: '=FORMULA_TEAM',
  projectTitle: 'Smart Grid Monitoring',
  projectGist: 'Telemetry',
  theme: 'Energy',
  branch: 'CSE',
  semester: 6,
  leaderId: 's1',
  currentProgressPct: 80,
};

const mockRoster: ProfileModel[] = [
  {
    id: 's1',
    email: 'lead@rvce.edu.in',
    fullName: '+MaliciousLead',
    role: 'TEAM_LEAD',
    usn: '1RV24CS001',
    skills: [],
    interests: [],
  },
  {
    id: 's2',
    email: 'member@rvce.edu.in',
    fullName: 'Asha Rao',
    role: 'STUDENT',
    usn: '1RV24CS002',
    skills: [],
    interests: [],
  },
];

const mockEvals: TeamEvaluation[] = [
  {
    id: 100,
    teamId: 42,
    evaluatorId: 'm1',
    phaseName: 'Phase 1: Synopsis & Architecture',
    totalMarks: 36,
    maxMarks: 40,
    memberMarks: { s1: 38, s2: 34 },
    createdAt: '2026-09-20T00:00:00Z',
    rubricScores: {
      phase: 'Phase 1',
      members: {
        s1: { problem_definition: 10, objectives: 14, methodology: 14 },
        s2: { problem_definition: 8, objectives: 13, methodology: 13 },
      },
    },
  },
  {
    id: 101,
    teamId: 42,
    evaluatorId: 'm1',
    phaseName: 'Phase 2: Milestone Implementation',
    totalMarks: 52,
    maxMarks: 60,
    memberMarks: {},
    createdAt: '2026-10-20T00:00:00Z',
  },
  {
    id: 102,
    teamId: 42,
    evaluatorId: 'm1',
    phaseName: 'Phase 3: Final Defense & Paper',
    totalMarks: 90,
    maxMarks: 100,
    memberMarks: {},
    createdAt: '2026-11-20T00:00:00Z',
  },
];

describe('extractMarksHelper', () => {
  it('compiles totals, Out of 40, and Out of 20 accurately across dynamic phases', () => {
    const group = compileTeamMarksGroup({
      team: mockTeam,
      roster: mockRoster,
      evaluations: mockEvals,
      config: DEFAULT_RVCE_EVALUATION_CONFIG,
    });

    expect(group.totalMax).toBe(200);
    const leadRow = group.rows[0];
    expect(leadRow.totalEarned).toBe(180); // 38 + 52 + 90
    expect(leadRow.outOf40).toBe(36); // 180 / 200 * 40
    expect(leadRow.outOf20).toBe(18); // 180 / 200 * 20
    expect(formatTotalWithMax(leadRow.totalEarned, leadRow.totalMax)).toBe('180 (200)');

    expect(scaleMark(150, 200, 40)).toBe(30);
    expect(scaleMark(150, 200, 20)).toBe(15);
  });

  it('toggles rubric criterion columns and sanitizes exported formulas', () => {
    const group = compileTeamMarksGroup({
      team: mockTeam,
      roster: mockRoster,
      evaluations: mockEvals,
      config: DEFAULT_RVCE_EVALUATION_CONFIG,
    });

    const noRubrics = buildMarksExportMatrix([group], { includeRubrics: false });
    expect(noRubrics.headers).toContain('Total (Max)');
    expect(noRubrics.headers).toContain('Out of 40');
    expect(noRubrics.headers).toContain('Out of 20');
    expect(noRubrics.headers.some((h) => h.includes('Problem Definition'))).toBe(false);

    const withRubrics = buildMarksExportMatrix([group], { includeRubrics: true });
    expect(withRubrics.headers.some((h) => h.includes('Problem Definition'))).toBe(true);
    expect(withRubrics.rows[0][1]).toBe("'=FORMULA_TEAM");
    expect(withRubrics.rows[0][2]).toBe("'+MaliciousLead");

    const csv = buildMarksCsvString(withRubrics);
    expect(csv).toContain('"\'=FORMULA_TEAM"');
    expect(csv).toContain('"\'+MaliciousLead"');
  });
});
