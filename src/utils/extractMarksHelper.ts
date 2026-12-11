import { EvaluationConfigModel, PhaseConfigModel } from '../types/evaluationConfig';
import { ProfileModel, TeamEvaluation, TeamModel } from '../types';
import {
  extractMemberCriteriaMap,
  matchEvaluationToPhase,
  resolveMemberEvaluationScore,
} from './phaseMatcher';
import { sanitizeCsvCell, sanitizeSpreadsheetText } from './spreadsheet';

export interface CompiledPhaseMark {
  phaseId: string;
  phaseName: string;
  maxMarks: number;
  score: number | null;
  criteria: Record<string, number>;
  rubrics: PhaseConfigModel['rubrics'];
}

export interface CompiledStudentMarkRow {
  teamId: number;
  teamCode: string;
  teamName: string;
  scopeKey: string;
  scopeTitle: string;
  studentId: string;
  studentName: string;
  usn: string;
  email: string;
  isLead: boolean;
  phases: CompiledPhaseMark[];
  totalEarned: number | null;
  totalMax: number;
  outOf40: number | null;
  outOf20: number | null;
}

export interface CompiledTeamMarksGroup {
  team: TeamModel;
  config: EvaluationConfigModel;
  rows: CompiledStudentMarkRow[];
  totalMax: number;
}

export function formatMarkValue(value: number | null | undefined, decimals = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  const rounded = Number(value.toFixed(decimals));
  return Number.isInteger(rounded) ? String(rounded) : String(rounded);
}

export function scaleMark(earned: number, totalMax: number, targetScale: number): number {
  if (!Number.isFinite(earned) || !Number.isFinite(totalMax) || totalMax <= 0) return 0;
  return Number(((earned / totalMax) * targetScale).toFixed(2));
}

export function formatTotalWithMax(earned: number | null, totalMax: number): string {
  if (earned === null) return '—';
  return `${formatMarkValue(earned)} (${formatMarkValue(totalMax)})`;
}

export function isRealEvaluation(e: TeamEvaluation): boolean {
  const p = (e.phaseName || '').toLowerCase().trim();
  return Boolean(
    p &&
      !p.startsWith('__') &&
      !p.includes('visibility') &&
      !p.includes('dummy') &&
      !p.includes('mock') &&
      !p.includes('test') &&
      !p.includes('demo')
  );
}

export function compileTeamMarksGroup(params: {
  team: TeamModel;
  roster: ProfileModel[];
  evaluations: TeamEvaluation[];
  config: EvaluationConfigModel;
}): CompiledTeamMarksGroup {
  const { team, roster, evaluations, config } = params;
  const realEvals = evaluations.filter(isRealEvaluation);

  const sortedPhases = [...config.phases].sort((a, b) => a.phaseNumber - b.phaseNumber);
  const totalMax = sortedPhases.reduce((acc, p) => acc + p.maxMarks, 0);

  const evalByPhaseId = new Map<string, TeamEvaluation | null>();
  for (const phase of sortedPhases) {
    evalByPhaseId.set(phase.id, matchEvaluationToPhase(realEvals, phase) || null);
  }

  const rows: CompiledStudentMarkRow[] = roster.map((member) => {
    const isLead = member.id === team.leaderId;
    let hasAnyScore = false;
    let earnedSum = 0;

    const phases: CompiledPhaseMark[] = sortedPhases.map((phase) => {
      const matched = evalByPhaseId.get(phase.id) || null;
      const resolvedScore = matched
        ? resolveMemberEvaluationScore(matched, member.id, member.usn)
        : null;
      const score = resolvedScore ? resolvedScore.score : null;
      const criteria = matched ? extractMemberCriteriaMap(matched, member.id) : {};
      if (score !== null && Number.isFinite(score)) {
        hasAnyScore = true;
        earnedSum += score;
      }
      return {
        phaseId: phase.id,
        phaseName: phase.name,
        maxMarks: phase.maxMarks,
        score,
        criteria,
        rubrics: phase.rubrics,
      };
    });

    const totalEarned = hasAnyScore ? Number(earnedSum.toFixed(2)) : null;

    return {
      teamId: team.id,
      teamCode: team.teamCode,
      teamName: team.teamName,
      scopeKey: config.scopeKey,
      scopeTitle: config.title,
      studentId: member.id,
      studentName: member.fullName || 'Student',
      usn: member.usn || '',
      email: member.email || '',
      isLead,
      phases,
      totalEarned,
      totalMax,
      outOf40: totalEarned !== null ? scaleMark(totalEarned, totalMax, 40) : null,
      outOf20: totalEarned !== null ? scaleMark(totalEarned, totalMax, 20) : null,
    };
  });

  return {
    team,
    config,
    rows,
    totalMax,
  };
}

export interface ExportSheetData {
  headers: string[];
  rows: Array<Array<string | number>>;
}

export function buildMarksExportMatrix(
  groups: CompiledTeamMarksGroup[],
  options: { includeRubrics: boolean; searchQuery?: string }
): ExportSheetData {
  const q = (options.searchQuery || '').trim().toLowerCase();

  // Build union of phase definitions (by phase name + order) so homogeneous & mixed cohorts export cleanly
  const phaseColumns: Array<{
    phaseName: string;
    maxMarks: number;
    rubrics: PhaseConfigModel['rubrics'];
  }> = [];
  const seenPhaseNames = new Set<string>();

  for (const g of groups) {
    const sorted = [...g.config.phases].sort((a, b) => a.phaseNumber - b.phaseNumber);
    for (const ph of sorted) {
      const norm = ph.name.trim().toLowerCase();
      if (!seenPhaseNames.has(norm)) {
        seenPhaseNames.add(norm);
        phaseColumns.push({
          phaseName: ph.name,
          maxMarks: ph.maxMarks,
          rubrics: ph.rubrics,
        });
      }
    }
  }

  const headers: string[] = [
    'Team Code',
    'Team Name',
    'Student Name',
    'USN',
    'Role',
    ...phaseColumns.flatMap((col) => {
      const base = [`${col.phaseName} (${formatMarkValue(col.maxMarks)})`];
      if (!options.includeRubrics) return base;
      const criterionCols = col.rubrics.map(
        (r: PhaseConfigModel['rubrics'][number]) =>
          `${col.phaseName} - ${r.label} (${formatMarkValue(r.maxMarks)})`
      );
      return [...base, ...criterionCols];
    }),
    'Total (Max)',
    'Out of 40',
    'Out of 20',
    'Email',
  ].map(sanitizeSpreadsheetText);

  const exportRows: Array<Array<string | number>> = [];

  for (const group of groups) {
    const matchingRows = q
      ? group.rows.filter(
          (r) =>
            r.studentName.toLowerCase().includes(q) ||
            r.usn.toLowerCase().includes(q) ||
            r.teamCode.toLowerCase().includes(q) ||
            r.teamName.toLowerCase().includes(q) ||
            r.email.toLowerCase().includes(q)
        )
      : group.rows;

    for (const r of matchingRows) {
      const rowCells: Array<string | number> = [
        sanitizeSpreadsheetText(r.teamCode),
        sanitizeSpreadsheetText(r.teamName),
        sanitizeSpreadsheetText(r.studentName),
        sanitizeSpreadsheetText(r.usn || '—'),
        sanitizeSpreadsheetText(r.isLead ? 'Team Lead' : 'Member'),
      ];

      for (const col of phaseColumns) {
        const ph = r.phases.find(
          (p) => p.phaseName.trim().toLowerCase() === col.phaseName.trim().toLowerCase()
        );
        if (!ph) {
          rowCells.push('—');
          if (options.includeRubrics) {
            col.rubrics.forEach(() => rowCells.push('—'));
          }
        } else {
          rowCells.push(ph.score !== null ? formatMarkValue(ph.score) : '—');
          if (options.includeRubrics) {
            for (const rub of col.rubrics) {
              const val = ph.criteria[rub.key];
              rowCells.push(
                val !== undefined && Number.isFinite(val) ? formatMarkValue(val) : '—'
              );
            }
          }
        }
      }

      rowCells.push(sanitizeSpreadsheetText(formatTotalWithMax(r.totalEarned, r.totalMax)));
      rowCells.push(r.outOf40 !== null ? formatMarkValue(r.outOf40) : '—');
      rowCells.push(r.outOf20 !== null ? formatMarkValue(r.outOf20) : '—');
      rowCells.push(sanitizeSpreadsheetText(r.email));

      exportRows.push(rowCells);
    }
  }

  return { headers, rows: exportRows };
}

export function buildMarksCsvString(sheet: ExportSheetData): string {
  const headerLine = sheet.headers.map((h) => sanitizeCsvCell(h)).join(',');
  const lines = sheet.rows.map((r) =>
    r.map((cell) => sanitizeCsvCell(cell === '—' ? '' : cell)).join(',')
  );
  return [headerLine, ...lines].join('\n');
}
