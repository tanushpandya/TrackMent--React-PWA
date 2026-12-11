import { describe, expect, it } from 'vitest';
import {
  MAX_CUSTOM_EXPORT_ROWS,
  buildCustomAdminExportSheet,
  buildStandardAdminSheet,
  canEnableCriterionBreakdown,
} from '../utils/adminExport';
import { AdminTeamRow } from '../types/admin';
import { DEFAULT_RVCE_EVALUATION_CONFIG } from '../types/evaluationConfig';

const sampleRow = (overrides: Partial<AdminTeamRow> = {}): AdminTeamRow => ({
  teamId: 1,
  teamName: 'Team Vision',
  branch: 'CSE',
  batch: 2024,
  semester: 6,
  theme: 'AI',
  projectCategory: 'STANDARD',
  customGroupIds: [],
  mentorId: 'm1',
  mentorName: 'Dr. Kavitha',
  mentorEmail: 'kavitha@rvce.edu.in',
  mentorDepartment: 'CSE',
  members: [
    { id: 'u1', fullName: 'Ananya', usn: '1RV24CS010', email: 'ananya@rvce.edu.in' },
  ],
  abstractText: 'Automated inspection',
  objectives: 'Improve recall',
  phase1Marks: 36,
  phase2Marks: 54,
  phase3Marks: 90,
  phaseMarks: {
    'Phase 1: Synopsis & Architecture': 36,
    'Phase 2: Milestone Implementation': 54,
    'Phase 3: Final Defense & Paper': 90,
  },
  totalMarks: 180,
  ...overrides,
});

describe('adminExport utilities', () => {
  it('enforces single-semester and single-branch gate for rubric criterion breakdown', () => {
    expect(canEnableCriterionBreakdown({ semester: 6, branch: 'CSE' })).toBe(true);
    expect(canEnableCriterionBreakdown({ semester: null, branch: 'CSE' })).toBe(false);
    expect(canEnableCriterionBreakdown({ semester: 6, branch: null })).toBe(false);
    expect(canEnableCriterionBreakdown({ semester: 6, branch: 'ALL' })).toBe(false);
  });

  it('sanitizes formula injections in standard cohort export', () => {
    const sheet = buildStandardAdminSheet([
      sampleRow({ teamName: '@BadTeam', abstractText: '=EVIL()' }),
    ]);
    expect(sheet.rows[0][0]).toBe("'@BadTeam");
    expect(sheet.rows[0][7]).toBe("'=EVIL()");
  });

  it('includes criterion columns only when scoped and merges fetched rubric scores', () => {
    const row = sampleRow();
    const sheet = buildCustomAdminExportSheet({
      rows: [row],
      options: {
        semester: 6,
        branch: 'CSE',
        batch: null,
        projectCategory: null,
        theme: null,
        customGroupId: null,
        mentorId: null,
        missingMarksOnly: false,
        selectedColumns: ['teamName', 'branch'],
        includePhaseTotals: true,
        includeCriterionBreakdown: true,
        format: 'xlsx',
      },
      configs: [DEFAULT_RVCE_EVALUATION_CONFIG],
      rubricScoresByTeam: {
        1: {
          'Phase 1: Synopsis & Architecture': {
            problem_definition: 9,
            objectives: 14,
            methodology: 13,
          },
        },
      },
    });

    const idx = sheet.headers.findIndex((h) => h.includes('Problem Definition'));
    expect(idx).toBeGreaterThan(-1);
    expect(sheet.rows[0][idx]).toBe('9');
  });

  it('caps custom exports at MAX_CUSTOM_EXPORT_ROWS (5,000)', () => {
    const manyRows: AdminTeamRow[] = Array.from({ length: MAX_CUSTOM_EXPORT_ROWS + 50 }, (_, i) =>
      sampleRow({ teamId: i + 1, teamName: `Team ${i + 1}` })
    );
    const sheet = buildCustomAdminExportSheet({
      rows: manyRows,
      options: {
        semester: null,
        branch: null,
        batch: null,
        projectCategory: null,
        theme: null,
        customGroupId: null,
        mentorId: null,
        missingMarksOnly: false,
        selectedColumns: ['teamName'],
        includePhaseTotals: false,
        includeCriterionBreakdown: false,
        format: 'csv',
      },
      configs: [DEFAULT_RVCE_EVALUATION_CONFIG],
    });
    expect(sheet.totalMatched).toBe(MAX_CUSTOM_EXPORT_ROWS + 50);
    expect(sheet.exportedCount).toBe(MAX_CUSTOM_EXPORT_ROWS);
    expect(sheet.truncated).toBe(true);
  });
});
