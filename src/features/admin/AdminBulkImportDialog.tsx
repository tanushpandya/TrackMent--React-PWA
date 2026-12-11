import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Play,
  Upload,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { AdminService } from '../../services/admin.service';
import { AdminBulkImportResult, AdminBulkImportType } from '../../types/admin';
import { useToast } from '../../context/ToastContext';
import { formatUserError } from '../../utils/errorSanitizer';
import { sanitizeSpreadsheetText } from '../../utils/spreadsheet';

export interface AdminBulkImportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onCommitted: () => void;
}

const TEMPLATE_HEADERS: Record<AdminBulkImportType, string[]> = {
  students: ['email', 'full_name', 'usn', 'branch', 'semester', 'section'],
  faculty: ['email', 'full_name', 'faculty_code', 'department'],
  teams: [
    'team_name',
    'branch',
    'semester',
    'batch',
    'leader_email',
    'member_emails',
    'mentor_email',
    'theme',
    'project_category',
  ],
};

const CHUNK_SIZE = 500;

export const AdminBulkImportDialog: React.FC<AdminBulkImportDialogProps> = ({
  isOpen,
  onClose,
  onCommitted,
}) => {
  const { showToast } = useToast();
  const [importType, setImportType] = useState<AdminBulkImportType>('students');
  const [updateExisting, setUpdateExisting] = useState(false);
  const [bypassPolicy, setBypassPolicy] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [parsedRows, setParsedRows] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AdminBulkImportResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleDownloadTemplate = async () => {
    const XLSX = await import('xlsx');
    const headers = TEMPLATE_HEADERS[importType].map((h) => sanitizeSpreadsheetText(h));
    const ws = XLSX.utils.aoa_to_sheet([headers]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, importType);
    XLSX.writeFile(wb, `trackment_${importType}_template.xlsx`);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg(null);
    setResult(null);

    try {
      const XLSX = await import('xlsx');
      const buffer = await file.arrayBuffer();
      const workbook = XLSX.read(buffer, { type: 'array' });
      const firstSheetName = workbook.SheetNames[0];
      if (!firstSheetName) {
        setErrorMsg('Spreadsheet contains no sheets.');
        return;
      }
      const ws = workbook.Sheets[firstSheetName];
      const matrix = XLSX.utils.sheet_to_json<string[]>(ws, {
        header: 1,
        defval: '',
        blankrows: false,
      });

      if (matrix.length < 2) {
        setErrorMsg('Spreadsheet must contain a header row and at least one data row.');
        return;
      }

      const rawHeaders = matrix[0].map((h) => String(h || '').trim().toLowerCase());
      const rows: Array<Record<string, unknown>> = [];

      for (let r = 1; r < matrix.length; r++) {
        const cells = matrix[r];
        const obj: Record<string, unknown> = {};
        let hasValue = false;
        rawHeaders.forEach((key, cIdx) => {
          if (!key) return;
          const val = String(cells[cIdx] ?? '').trim();
          if (val) hasValue = true;
          obj[key] = val;
        });
        if (hasValue) rows.push(obj);
      }

      if (rows.length === 0) {
        setErrorMsg('No populated data rows found in spreadsheet.');
        return;
      }

      setFileName(file.name);
      setParsedRows(rows);
    } catch (err: unknown) {
      setErrorMsg(formatUserError(err, 'Failed to parse uploaded spreadsheet.'));
    }
  };

  const runChunkedImport = async (dryRun: boolean) => {
    if (parsedRows.length === 0) return;
    setBusy(true);
    setErrorMsg(null);

    const combined: AdminBulkImportResult = {
      dryRun,
      insertedCount: 0,
      updatedCount: 0,
      skippedCount: 0,
      errorCount: 0,
      errors: [],
    };

    try {
      for (let offset = 0; offset < parsedRows.length; offset += CHUNK_SIZE) {
        const chunk = parsedRows.slice(offset, offset + CHUNK_SIZE);
        const chunkRes = await AdminService.bulkImportRows({
          importType,
          rows: chunk,
          updateExisting,
          dryRun,
          bypassPolicy,
        });
        combined.insertedCount += chunkRes.insertedCount;
        combined.updatedCount += chunkRes.updatedCount;
        combined.skippedCount += chunkRes.skippedCount;
        combined.errorCount += chunkRes.errorCount;
        combined.errors.push(
          ...chunkRes.errors.map((err) => ({
            row: err.row + offset,
            message: err.message,
          }))
        );
      }

      setResult(combined);
      if (!dryRun && combined.errorCount === 0) {
        showToast(
          `Committed ${parsedRows.length} row(s) (${combined.insertedCount} inserted, ${combined.updatedCount} updated).`,
          'success'
        );
        onCommitted();
      } else if (dryRun) {
        showToast(
          `Dry run complete: ${combined.errorCount} validation error(s).`,
          combined.errorCount > 0 ? 'info' : 'success'
        );
      }
    } catch (err: unknown) {
      setErrorMsg(formatUserError(err, 'Bulk import RPC failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Bulk Import Roster & Teams (.xlsx / .csv)"
      subtitle="Upload Students, Verified Faculty, or Pre-allocated Teams with server-side dry-run validation."
      maxWidth={720}
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-[#0A2540] mb-1">
              Roster Template Type
            </label>
            <select
              value={importType}
              onChange={(e) => {
                setImportType(e.target.value as AdminBulkImportType);
                setResult(null);
              }}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540]"
            >
              <option value="students">Students (Pending / Active Profiles)</option>
              <option value="faculty">Faculty (Verified Faculty Roster)</option>
              <option value="teams">Teams (Pre-allocated Teams &amp; Leads)</option>
            </select>
          </div>

          <div className="flex items-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={handleDownloadTemplate}
              className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B4D88] inline-flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download Template</span>
            </button>

            <label className="h-9 px-3.5 rounded-lg bg-[#0B4D88] hover:bg-[#093D6E] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
              <Upload className="w-3.5 h-3.5" />
              <span>{fileName ? 'Replace File' : 'Select .xlsx'}</span>
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileChange}
                className="hidden"
              />
            </label>
          </div>
        </div>

        <div className="rounded-xl border border-[#D6E4EE] bg-slate-50 p-3 text-xs space-y-1.5">
          <div className="font-bold text-[#0A2540] flex items-center gap-1.5">
            <FileSpreadsheet className="w-3.5 h-3.5 text-[#328F81]" />
            Expected Columns ({importType}):
          </div>
          <div className="font-mono text-[11px] text-slate-600 break-words">
            {TEMPLATE_HEADERS[importType].join(', ')}
          </div>
          {fileName && (
            <div className="text-[11px] font-semibold text-[#0B4D88] pt-1">
              Loaded: {fileName} ({parsedRows.length} rows)
            </div>
          )}
        </div>

        <div className="flex flex-wrap gap-4 text-xs text-[#0A2540]">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={updateExisting}
              onChange={(e) => setUpdateExisting(e.target.checked)}
            />
            <span>Update existing records if matched</span>
          </label>
          {importType === 'teams' && (
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={bypassPolicy}
                onChange={(e) => setBypassPolicy(e.target.checked)}
              />
              <span>Bypass cohort team-size/branch policy checks</span>
            </label>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {result && (
          <div className="rounded-xl border border-[#D6E4EE] bg-white p-3.5 space-y-2">
            <div className="flex items-center justify-between flex-wrap gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1.5 text-[#0A2540]">
                <CheckCircle2
                  className={`w-4 h-4 ${result.errorCount === 0 ? 'text-[#328F81]' : 'text-[#A67827]'}`}
                />
                {result.dryRun ? 'Dry-Run Validation Result' : 'Commit Import Result'}
              </span>
              <span className="font-mono text-slate-600">
                Valid/Inserted: {result.insertedCount} · Updated: {result.updatedCount} · Skipped:{' '}
                {result.skippedCount} · Errors: {result.errorCount}
              </span>
            </div>

            {result.errors.length > 0 && (
              <div className="max-h-40 overflow-y-auto rounded-lg border border-rose-200 bg-rose-50 p-2 text-[11px] font-mono text-rose-800 space-y-1">
                {result.errors.map((err, idx) => (
                  <div key={idx}>
                    Row {err.row}: {err.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-700"
          >
            Close
          </button>
          <button
            type="button"
            disabled={busy || parsedRows.length === 0}
            onClick={() => runChunkedImport(true)}
            className="h-9 px-3.5 rounded-lg border border-[#93C5FD] bg-[#EFF6FF] hover:bg-blue-100 text-[#0B4D88] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Play className="w-3.5 h-3.5" />}
            <span>Dry Run (Validate)</span>
          </button>
          <button
            type="button"
            disabled={busy || parsedRows.length === 0}
            onClick={() => runChunkedImport(false)}
            className="h-9 px-4 rounded-lg bg-[#328F81] hover:bg-[#277367] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Commit Import</span>
          </button>
        </div>
      </div>
    </Modal>
  );
};
