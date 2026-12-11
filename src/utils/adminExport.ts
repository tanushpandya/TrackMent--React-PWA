import { AdminTeamRow } from '../types/admin';
import { EvaluationConfigModel, pickBestMatch } from '../types/evaluationConfig';
import { sanitizeCsvCell, sanitizeSpreadsheetText } from './spreadsheet';

export const MAX_CUSTOM_EXPORT_ROWS = 5000;

export type AdminExportColumn =
  | 'teamName'
  | 'branch'
  | 'batch'
  | 'semester'
  | 'theme'
  | 'projectCategory'
  | 'mentor'
  | 'mentorDept'
  | 'members';

export const ADMIN_EXPORT_COLUMN_LABELS: Array<{ key: AdminExportColumn; label: string }> = [
  { key: 'teamName', label: 'Team Name' },
  { key: 'branch', label: 'Branch' },
  { key: 'batch', label: 'Batch' },
  { key: 'semester', label: 'Semester' },
  { key: 'theme', label: 'Theme' },
  { key: 'projectCategory', label: 'Category' },
  { key: 'mentor', label: 'Mentor' },
  { key: 'mentorDept', label: 'Mentor Branch' },
  { key: 'members', label: 'Members / USNs' },
];

export type AdminExportFormat = 'xlsx' | 'csv';

export interface AdminExportOptions {
  semester: number | null;
  branch: string | null;
  batch: number | null;
  projectCategory: string | null;
  theme: string | null;
  customGroupId: string | null;
  mentorId: string | null;
  missingMarksOnly: boolean;
  selectedColumns: AdminExportColumn[];
  includePhaseTotals: boolean;
  includeCriterionBreakdown: boolean;
  format: AdminExportFormat;
}

export interface BuiltAdminExportSheet {
  headers: string[];
  rows: Array<Array<string | number>>;
  totalMatched: number;
  exportedCount: number;
  truncated: boolean;
}

function formatMark(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '';
  return Number.isInteger(val) ? String(val) : val.toFixed(1);
}

function formatMembersSummary(row: AdminTeamRow): string {
  return row.members
    .map((m) => (m.usn ? `${m.fullName} (${m.usn})` : m.fullName))
    .join('; ');
}

export function canEnableCriterionBreakdown(options: {
  semester: number | null;
  branch: string | null;
}): boolean {
  const b = (options.branch || '').trim();
  return (
    options.semester !== null &&
    Number.isFinite(options.semester) &&
    Boolean(b) &&
    b !== 'ALL' &&
    b !== '__UNASSIGNED__'
  );
}

export function buildStandardAdminSheet(rows: AdminTeamRow[]): BuiltAdminExportSheet {
  const headers = [
    'Team Name',
    'Department',
    'Batch',
    'Semester',
    'Mentor',
    'Mentor Branch',
    'Members',
    'Abstract',
    'Objectives',
    'Phase 1 (40)',
    'Phase 2 (60)',
    'Phase 3 (100)',
    'Total (200)',
  ].map(sanitizeSpreadsheetText);

  const sliced = rows.slice(0, MAX_CUSTOM_EXPORT_ROWS);
  const sheetRows = sliced.map((row) => [
    sanitizeSpreadsheetText(row.teamName),
    sanitizeSpreadsheetText(row.branch || 'Unassigned'),
    row.batch ?? 'Unassigned',
    row.semester != null ? `Sem ${row.semester}` : 'Unassigned',
    sanitizeSpreadsheetText(row.mentorName || 'Unassigned'),
    sanitizeSpreadsheetText(row.mentorDepartment || 'Unassigned'),
    sanitizeSpreadsheetText(formatMembersSummary(row)),
    sanitizeSpreadsheetText(row.abstractText),
    sanitizeSpreadsheetText(row.objectives),
    formatMark(row.phase1Marks),
    formatMark(row.phase2Marks),
    formatMark(row.phase3Marks),
    formatMark(row.totalMarks),
  ]);

  return {
    headers,
    rows: sheetRows,
    totalMatched: rows.length,
    exportedCount: sliced.length,
    truncated: rows.length > MAX_CUSTOM_EXPORT_ROWS,
  };
}

export function filterAdminExportRows(
  rows: AdminTeamRow[],
  options: AdminExportOptions
): AdminTeamRow[] {
  return rows.filter((row) => {
    if (options.semester !== null && row.semester !== options.semester) return false;
    if (options.branch && options.branch !== 'ALL') {
      if (options.branch === '__UNASSIGNED__') {
        if (row.branch) return false;
      } else if ((row.branch || '').toUpperCase() !== options.branch.toUpperCase()) {
        return false;
      }
    }
    if (options.batch !== null && row.batch !== options.batch) return false;
    if (
      options.projectCategory &&
      (row.projectCategory || 'STANDARD').toUpperCase() !== options.projectCategory.toUpperCase()
    ) {
      return false;
    }
    if (options.theme && row.theme.toLowerCase() !== options.theme.toLowerCase()) {
      return false;
    }
    if (options.customGroupId && !row.customGroupIds.includes(options.customGroupId)) {
      return false;
    }
    if (options.mentorId && row.mentorId !== options.mentorId) {
      return false;
    }
    if (options.missingMarksOnly) {
      const missing =
        row.phase1Marks === null || row.phase2Marks === null || row.phase3Marks === null;
      if (!missing) return false;
    }
    return true;
  });
}

function resolvePhaseScoreForRow(row: AdminTeamRow, phaseName: string, phaseNum: number): number | null {
  const direct = row.phaseMarks[phaseName];
  if (direct !== undefined) return direct;
  const lowerTarget = phaseName.trim().toLowerCase();
  for (const [k, v] of Object.entries(row.phaseMarks)) {
    if (k.trim().toLowerCase() === lowerTarget) return v;
  }
  if (phaseNum === 1) return row.phase1Marks;
  if (phaseNum === 2) return row.phase2Marks;
  if (phaseNum === 3) return row.phase3Marks;
  return null;
}

export function buildCustomAdminExportSheet(params: {
  rows: AdminTeamRow[];
  options: AdminExportOptions;
  configs: EvaluationConfigModel[];
  rubricScoresByTeam?: Record<number, Record<string, Record<string, number>>>;
}): BuiltAdminExportSheet {
  const { rows, options, configs, rubricScoresByTeam = {} } = params;
  const filtered = filterAdminExportRows(rows, options);
  const sliced = filtered.slice(0, MAX_CUSTOM_EXPORT_ROWS);

  const labelByCol = new Map(ADMIN_EXPORT_COLUMN_LABELS.map((c) => [c.key, c.label]));
  const baseColumns: AdminExportColumn[] =
    options.selectedColumns.length > 0 ? options.selectedColumns : ['teamName'];

  const headers: string[] = baseColumns.map((col) =>
    sanitizeSpreadsheetText(labelByCol.get(col) || col)
  );

  const criteriaBreakdownAllowed =
    options.includeCriterionBreakdown &&
    canEnableCriterionBreakdown({ semester: options.semester, branch: options.branch });

  const resolvedConfig = pickBestMatch(configs, {
    semester: options.semester,
    branch: options.branch,
    projectCategory: options.projectCategory,
  });
  const sortedPhases = [...resolvedConfig.phases].sort((a, b) => a.phaseNumber - b.phaseNumber);

  const criterionSpecs: Array<{
    phaseName: string;
    phaseNumber: number;
    criterionKey: string;
    header: string;
  }> = [];

  if (options.includePhaseTotals) {
    for (const ph of sortedPhases) {
      headers.push(sanitizeSpreadsheetText(`${ph.shortName || ph.name} (${ph.maxMarks})`));
    }
    headers.push('Total');
  }

  if (criteriaBreakdownAllowed) {
    for (const ph of sortedPhases) {
      for (const rub of ph.rubrics) {
        const hdr = `${ph.shortName || ph.name} - ${rub.label} (${rub.maxMarks})`;
        headers.push(sanitizeSpreadsheetText(hdr));
        criterionSpecs.push({
          phaseName: ph.name,
          phaseNumber: ph.phaseNumber,
          criterionKey: rub.key,
          header: hdr,
        });
      }
    }
  }

  const sheetRows: Array<Array<string | number>> = sliced.map((row) => {
    const cells: Array<string | number> = baseColumns.map((col) => {
      switch (col) {
        case 'teamName':
          return sanitizeSpreadsheetText(row.teamName);
        case 'branch':
          return sanitizeSpreadsheetText(row.branch || 'Unassigned');
        case 'batch':
          return row.batch ?? 'Unassigned';
        case 'semester':
          return row.semester != null ? `Sem ${row.semester}` : 'Unassigned';
        case 'theme':
          return sanitizeSpreadsheetText(row.theme || '—');
        case 'projectCategory':
          return sanitizeSpreadsheetText(row.projectCategory || 'STANDARD');
        case 'mentor':
          return sanitizeSpreadsheetText(row.mentorName || 'Unassigned');
        case 'mentorDept':
          return sanitizeSpreadsheetText(row.mentorDepartment || 'Unassigned');
        case 'members':
          return sanitizeSpreadsheetText(formatMembersSummary(row));
      }
    });

    if (options.includePhaseTotals) {
      for (const ph of sortedPhases) {
        const score = resolvePhaseScoreForRow(row, ph.name, ph.phaseNumber);
        cells.push(formatMark(score));
      }
      cells.push(formatMark(row.totalMarks));
    }

    if (criteriaBreakdownAllowed) {
      const teamRubrics = rubricScoresByTeam[row.teamId] || {};
      for (const spec of criterionSpecs) {
        let phaseRubricMap = teamRubrics[spec.phaseName];
        if (!phaseRubricMap) {
          const targetLower = spec.phaseName.trim().toLowerCase();
          for (const [k, v] of Object.entries(teamRubrics)) {
            if (
              k.trim().toLowerCase() === targetLower ||
              new RegExp(`\\bphase\\s*${spec.phaseNumber}\\b`, 'i').test(k)
            ) {
              phaseRubricMap = v;
              break;
            }
          }
        }
        const val = phaseRubricMap?.[spec.criterionKey];
        cells.push(val !== undefined && Number.isFinite(val) ? formatMark(val) : '');
      }
    }

    return cells;
  });

  return {
    headers,
    rows: sheetRows,
    totalMatched: filtered.length,
    exportedCount: sliced.length,
    truncated: filtered.length > MAX_CUSTOM_EXPORT_ROWS,
  };
}

export async function downloadAdminExcel(
  sheet: BuiltAdminExportSheet,
  filePrefix = 'TrackMent_Admin_Cohort'
): Promise<void> {
  const XLSX = await import('xlsx');
  const safeHeaders = sheet.headers.map((h) => sanitizeSpreadsheetText(h));
  const safeRows = sheet.rows.map((r) => r.map((c) => sanitizeSpreadsheetText(c)));
  const ws = XLSX.utils.aoa_to_sheet([safeHeaders, ...safeRows]);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Cohort Export');
  const dateStr = new Date().toISOString().split('T')[0];
  XLSX.writeFile(wb, `${filePrefix}_${dateStr}.xlsx`);
}

export function buildAdminCsvContent(sheet: BuiltAdminExportSheet): string {
  const head = sheet.headers.map((h) => sanitizeCsvCell(h)).join(',');
  const body = sheet.rows.map((r) => r.map((c) => sanitizeCsvCell(c)).join(','));
  return [head, ...body].join('\n');
}

export function downloadAdminCsv(
  sheet: BuiltAdminExportSheet,
  filePrefix = 'TrackMent_Admin_Cohort'
): void {
  const csv = buildAdminCsvContent(sheet);
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${filePrefix}_${new Date().toISOString().split('T')[0]}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
