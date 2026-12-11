import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckSquare,
  Download,
  FileSpreadsheet,
  Loader2,
  Square,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { AdminService } from '../../services/admin.service';
import { useEvaluationConfigs } from '../../hooks/useEvaluationConfigs';
import {
  AdminMentorOption,
  AdminProjectGroupModel,
  AdminTeamRow,
} from '../../types/admin';
import {
  ADMIN_EXPORT_COLUMN_LABELS,
  AdminExportColumn,
  AdminExportFormat,
  AdminExportOptions,
  MAX_CUSTOM_EXPORT_ROWS,
  buildCustomAdminExportSheet,
  canEnableCriterionBreakdown,
  downloadAdminCsv,
  downloadAdminExcel,
  filterAdminExportRows,
} from '../../utils/adminExport';
import { useToast } from '../../context/ToastContext';
import { formatUserError } from '../../utils/errorSanitizer';

export interface AdminCustomExportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  rows: AdminTeamRow[];
  mentors: AdminMentorOption[];
  projectGroups: AdminProjectGroupModel[];
}

export const AdminCustomExportDialog: React.FC<AdminCustomExportDialogProps> = ({
  isOpen,
  onClose,
  rows,
  mentors,
  projectGroups,
}) => {
  const { showToast } = useToast();
  const { data: allConfigs = [] } = useEvaluationConfigs();

  const [semester, setSemester] = useState<string>('');
  const [branch, setBranch] = useState<string>('');
  const [batch, setBatch] = useState<string>('');
  const [projectCategory, setProjectCategory] = useState<string>('');
  const [theme, setTheme] = useState<string>('');
  const [customGroupId, setCustomGroupId] = useState<string>('');
  const [mentorId, setMentorId] = useState<string>('');
  const [missingMarksOnly, setMissingMarksOnly] = useState(false);

  const [selectedColumns, setSelectedColumns] = useState<AdminExportColumn[]>([
    'teamName',
    'branch',
    'batch',
    'semester',
    'mentor',
    'members',
  ]);
  const [includePhaseTotals, setIncludePhaseTotals] = useState(true);
  const [includeCriterionBreakdown, setIncludeCriterionBreakdown] = useState(false);
  const [format, setFormat] = useState<AdminExportFormat>('xlsx');
  const [exporting, setExporting] = useState(false);

  const distinctBranches = useMemo(
    () => Array.from(new Set(rows.map((r) => r.branch || '').filter(Boolean))).sort(),
    [rows]
  );
  const distinctBatches = useMemo(
    () =>
      Array.from(
        new Set(rows.map((r) => r.batch).filter((b): b is number => b != null))
      ).sort((a, b) => b - a),
    [rows]
  );
  const distinctThemes = useMemo(
    () => Array.from(new Set(rows.map((r) => r.theme).filter(Boolean))).sort(),
    [rows]
  );

  const currentOptions: AdminExportOptions = useMemo(
    () => ({
      semester: semester ? Number(semester) : null,
      branch: branch || null,
      batch: batch ? Number(batch) : null,
      projectCategory: projectCategory || null,
      theme: theme || null,
      customGroupId: customGroupId || null,
      mentorId: mentorId || null,
      missingMarksOnly,
      selectedColumns,
      includePhaseTotals,
      includeCriterionBreakdown,
      format,
    }),
    [
      semester,
      branch,
      batch,
      projectCategory,
      theme,
      customGroupId,
      mentorId,
      missingMarksOnly,
      selectedColumns,
      includePhaseTotals,
      includeCriterionBreakdown,
      format,
    ]
  );

  const matchingRows = useMemo(
    () => filterAdminExportRows(rows, currentOptions),
    [rows, currentOptions]
  );

  const criterionAllowed = canEnableCriterionBreakdown({
    semester: currentOptions.semester,
    branch: currentOptions.branch,
  });

  const toggleColumn = (col: AdminExportColumn) => {
    setSelectedColumns((prev) =>
      prev.includes(col) ? prev.filter((c) => c !== col) : [...prev, col]
    );
  };

  const handleExport = async () => {
    if (matchingRows.length === 0) {
      showToast('No teams match your chosen export filters.', 'info');
      return;
    }

    setExporting(true);
    try {
      const slicedIds = matchingRows.slice(0, MAX_CUSTOM_EXPORT_ROWS).map((r) => r.teamId);
      const rubricScoresByTeam =
        criterionAllowed && includeCriterionBreakdown
          ? await AdminService.fetchTeamRubricScores(slicedIds)
          : {};

      const sheet = buildCustomAdminExportSheet({
        rows,
        options: {
          ...currentOptions,
          includeCriterionBreakdown: criterionAllowed && includeCriterionBreakdown,
        },
        configs: allConfigs,
        rubricScoresByTeam,
      });

      if (format === 'csv') {
        downloadAdminCsv(sheet, 'TrackMent_Custom_Marks_Sheet');
      } else {
        await downloadAdminExcel(sheet, 'TrackMent_Custom_Marks_Sheet');
      }

      showToast(
        `Exported ${sheet.exportedCount} team record(s) as .${format}.`,
        'success'
      );
      onClose();
    } catch (err: unknown) {
      showToast(formatUserError(err, 'Custom marks export failed.'), 'error');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Export Custom Marks Sheet"
      subtitle="Filter target cohorts, select metadata columns, and optionally include per-criterion rubric marks."
      maxWidth={780}
    >
      <div className="space-y-4">
        {/* Filters */}
        <div className="rounded-xl border border-[#D6E4EE] bg-[#F8FAFC] p-3.5 grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Semester</label>
            <select
              value={semester}
              onChange={(e) => setSemester(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs"
            >
              <option value="">All Semesters</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                <option key={s} value={String(s)}>
                  Sem {s}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Branch</label>
            <select
              value={branch}
              onChange={(e) => setBranch(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs"
            >
              <option value="">All Branches</option>
              {distinctBranches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Batch</label>
            <select
              value={batch}
              onChange={(e) => setBatch(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs"
            >
              <option value="">All Batches</option>
              {distinctBatches.map((b) => (
                <option key={b} value={String(b)}>
                  Batch {b}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Category</label>
            <select
              value={projectCategory}
              onChange={(e) => setProjectCategory(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs"
            >
              <option value="">All Categories</option>
              <option value="STANDARD">STANDARD</option>
              <option value="INTERDISCIPLINARY">INTERDISCIPLINARY</option>
              <option value="HONOURS">HONOURS</option>
              <option value="INDUSTRY">INDUSTRY</option>
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Theme</label>
            <select
              value={theme}
              onChange={(e) => setTheme(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs"
            >
              <option value="">All Themes</option>
              {distinctThemes.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-600 mb-1">Mentor</label>
            <select
              value={mentorId}
              onChange={(e) => setMentorId(e.target.value)}
              className="w-full h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs"
            >
              <option value="">All Mentors</option>
              {mentors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </select>
          </div>

          {projectGroups.length > 0 && (
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">Custom Group</label>
              <select
                value={customGroupId}
                onChange={(e) => setCustomGroupId(e.target.value)}
                className="w-full h-9 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs"
              >
                <option value="">All Custom Groups</option>
                {projectGroups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="flex items-end pb-1">
            <label className="flex items-center gap-2 text-xs font-medium text-[#0A2540] cursor-pointer">
              <input
                type="checkbox"
                checked={missingMarksOnly}
                onChange={(e) => setMissingMarksOnly(e.target.checked)}
              />
              <span>Missing phase marks only</span>
            </label>
          </div>
        </div>

        {/* Columns */}
        <div className="space-y-2">
          <div className="text-xs font-bold text-[#0A2540]">Metadata Columns</div>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {ADMIN_EXPORT_COLUMN_LABELS.map((col) => {
              const checked = selectedColumns.includes(col.key);
              return (
                <button
                  key={col.key}
                  type="button"
                  onClick={() => toggleColumn(col.key)}
                  className={`px-3 py-2 rounded-lg border text-xs font-semibold flex items-center gap-2 text-left ${
                    checked
                      ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#0B4D88]'
                      : 'bg-white border-[#D6E4EE] text-slate-600'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Square className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>{col.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Marks Options */}
        <div className="rounded-xl border border-[#D6E4EE] bg-white p-3.5 space-y-2.5 text-xs">
          <label className="flex items-center gap-2 font-semibold text-[#0A2540] cursor-pointer">
            <input
              type="checkbox"
              checked={includePhaseTotals}
              onChange={(e) => setIncludePhaseTotals(e.target.checked)}
            />
            <span>Include phase totals &amp; overall total</span>
          </label>

          <label
            className={`flex items-start gap-2 ${
              criterionAllowed ? 'cursor-pointer text-[#0A2540]' : 'opacity-60 text-slate-500'
            }`}
          >
            <input
              type="checkbox"
              disabled={!criterionAllowed}
              checked={criterionAllowed && includeCriterionBreakdown}
              onChange={(e) => setIncludeCriterionBreakdown(e.target.checked)}
              className="mt-0.5"
            />
            <div>
              <div className="font-semibold">Include per-criterion rubric breakdown</div>
              <div className="text-[11px] text-slate-500">
                Requires selecting both a single Semester and a single Branch above so rubric
                columns resolve deterministically.
              </div>
            </div>
          </label>
        </div>

        {matchingRows.length > MAX_CUSTOM_EXPORT_ROWS && (
          <div className="rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-3 py-2 text-xs text-[#997027] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              {matchingRows.length} teams matched; export will be capped at {MAX_CUSTOM_EXPORT_ROWS}{' '}
              rows. Narrow filters to export full subset.
            </span>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">Format:</span>
            <select
              value={format}
              onChange={(e) => setFormat(e.target.value as AdminExportFormat)}
              className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-bold"
            >
              <option value="xlsx">Excel (.xlsx)</option>
              <option value="csv">CSV (.csv)</option>
            </select>
            <span className="text-slate-500 ml-2">
              {matchingRows.length} matching team{matchingRows.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={exporting || matchingRows.length === 0}
              onClick={handleExport}
              className="h-9 px-4 rounded-lg bg-[#107C41] hover:bg-[#0C6132] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {exporting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : format === 'xlsx' ? (
                <FileSpreadsheet className="w-3.5 h-3.5" />
              ) : (
                <Download className="w-3.5 h-3.5" />
              )}
              <span>Download .{format}</span>
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
