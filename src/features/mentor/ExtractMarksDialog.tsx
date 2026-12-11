import React, { useEffect, useMemo, useState } from 'react';
import {
  Search,
  X,
  FileSpreadsheet,
  Download,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import { TeamService } from '../../services/team.service';
import { EvaluationConfigService } from '../../services/evaluationConfig.service';
import { pickBestMatch } from '../../types/evaluationConfig';
import { TeamModel } from '../../types';
import { Modal } from '../../components/common/Modal';
import { sanitizeSpreadsheetText } from '../../utils/spreadsheet';
import {
  CompiledTeamMarksGroup,
  buildMarksCsvString,
  buildMarksExportMatrix,
  compileTeamMarksGroup,
  formatMarkValue,
  formatTotalWithMax,
} from '../../utils/extractMarksHelper';

export function resolveFallbackPhaseMax(
  phaseNumber: number,
  phase1Max?: number,
  phase2Max?: number,
  phase3Max?: number
): number {
  if (phaseNumber === 1) return phase1Max || 40;
  if (phaseNumber === 2) return phase2Max || 60;
  return phase3Max || 100;
}

export interface ExtractMarksDialogProps {
  isOpen: boolean;
  onClose: () => void;
  teams: TeamModel[];
}

export const ExtractMarksDialog: React.FC<ExtractMarksDialogProps> = ({
  isOpen,
  onClose,
  teams,
}) => {
  const [loading, setLoading] = useState(true);
  const [groups, setGroups] = useState<CompiledTeamMarksGroup[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [includeRubrics, setIncludeRubrics] = useState(true);

  useEffect(() => {
    if (!isOpen || teams.length === 0) return;

    let isMounted = true;
    async function loadData() {
      try {
        setLoading(true);
        const allConfigs = await EvaluationConfigService.fetchAllConfigs();
        const compiledGroups: CompiledTeamMarksGroup[] = await Promise.all(
          teams.map(async (team) => {
            const [roster, evals] = await Promise.all([
              TeamService.fetchRoster(team.id),
              TeamService.fetchTeamEvaluations(team.id),
            ]);
            const resolved = pickBestMatch(allConfigs, {
              branch: team.branch,
              semester: team.semester,
              projectCategory: team.projectCategory,
            });
            return compileTeamMarksGroup({
              team,
              roster,
              evaluations: evals,
              config: resolved,
            });
          })
        );

        if (isMounted) {
          setGroups(compiledGroups);
        }
      } catch (err) {
        console.error('Error compiling marks:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    loadData();
    return () => {
      isMounted = false;
    };
  }, [isOpen, teams]);

  const totalStudentsCount = useMemo(
    () => groups.reduce((acc, g) => acc + g.rows.length, 0),
    [groups]
  );

  const filteredGroups = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        rows: g.rows.filter(
          (r) =>
            r.studentName.toLowerCase().includes(q) ||
            r.usn.toLowerCase().includes(q) ||
            r.teamCode.toLowerCase().includes(q) ||
            r.teamName.toLowerCase().includes(q) ||
            r.email.toLowerCase().includes(q)
        ),
      }))
      .filter((g) => g.rows.length > 0);
  }, [groups, searchQuery]);

  const handleDownloadExcel = async () => {
    if (totalStudentsCount === 0) return;
    const XLSX = await import('xlsx');
    const matrix = buildMarksExportMatrix(groups, {
      includeRubrics,
      searchQuery,
    });
    const safeHeaders = matrix.headers.map((h) => sanitizeSpreadsheetText(h));
    const safeRows = matrix.rows.map((r) =>
      r.map((cell) => sanitizeSpreadsheetText(cell))
    );
    const worksheet = XLSX.utils.aoa_to_sheet([safeHeaders, ...safeRows]);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'TrackMent Marks');
    XLSX.writeFile(
      workbook,
      `TrackMent_Academic_Marks_${new Date().toISOString().split('T')[0]}.xlsx`
    );
  };

  const handleDownloadCsv = () => {
    if (totalStudentsCount === 0) return;
    const matrix = buildMarksExportMatrix(groups, {
      includeRubrics,
      searchQuery,
    });
    const csvContent = buildMarksCsvString(matrix);
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `TrackMent_Marks_${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Extract Academic Marks"
      subtitle={`Scoped evaluation marks across ${teams.length} assigned team${teams.length === 1 ? '' : 's'} (${totalStudentsCount} students)`}
      maxWidth={980}
    >
      <div className="flex flex-col gap-4">
        {/* Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
          {/* Search Input */}
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student, USN, team..."
              className="w-full h-9 pl-9 pr-8 rounded-lg border border-slate-300 bg-white text-xs text-[#0A2540] outline-none focus:border-[#0B4D88]"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearchQuery('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {/* Rubrics ON / No Rubrics Toggle */}
            <button
              type="button"
              onClick={() => setIncludeRubrics((v) => !v)}
              aria-pressed={includeRubrics}
              className={`h-9 px-3 rounded-lg border text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                includeRubrics
                  ? 'bg-[#EFF6FF] text-[#0B4D88] border-[#93C5FD]'
                  : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{includeRubrics ? 'Rubrics: ON' : 'No Rubrics'}</span>
            </button>

            <button
              type="button"
              disabled={loading || totalStudentsCount === 0}
              onClick={handleDownloadExcel}
              className="h-9 px-3.5 rounded-lg bg-[#107C41] hover:bg-[#0C6132] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <FileSpreadsheet className="w-4 h-4" />
              <span>Download Excel (.xlsx)</span>
            </button>

            <button
              type="button"
              disabled={loading || totalStudentsCount === 0}
              onClick={handleDownloadCsv}
              className="h-9 px-3 rounded-lg bg-white hover:bg-slate-50 text-[#0B4D88] border border-[#93C5FD] text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV</span>
            </button>
          </div>
        </div>

        {/* Grouped Preview Content */}
        {loading ? (
          <div className="py-14 text-center text-slate-500">
            <Loader2 className="w-7 h-7 animate-spin mx-auto mb-2 text-[#0B4D88]" />
            <div className="text-xs font-semibold">
              Compiling scoped student marks and rubric breakdowns...
            </div>
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            {searchQuery
              ? `No students found matching "${searchQuery}".`
              : 'No student evaluation records available.'}
          </div>
        ) : (
          <div className="max-h-[460px] overflow-y-auto space-y-4 pr-1">
            {filteredGroups.map((group) => {
              const sortedPhases = [...group.config.phases].sort((a, b) => a.phaseNumber - b.phaseNumber);
              return (
                <div
                  key={group.team.id}
                  className="rounded-xl border border-[#D6E4EE] overflow-hidden bg-white"
                >
                  <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#D6E4EE] flex items-center justify-between gap-2 flex-wrap">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="px-2 py-0.5 rounded bg-[#EAF4F7] text-[#0B4D88] font-mono text-[11px] font-bold">
                        {group.team.teamCode}
                      </span>
                      <span className="text-xs font-bold text-[#0A2540] truncate">
                        {group.team.teamName}
                      </span>
                      <span className="text-[11px] text-slate-500">
                        · {group.team.branch || 'All'}
                        {group.team.semester ? ` Sem ${group.team.semester}` : ''}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold text-slate-500">
                      Scheme: {group.config.scopeKey} (Max {formatMarkValue(group.totalMax)})
                    </span>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse text-[12px]">
                      <thead>
                        <tr className="bg-[#F1F5F9] border-b border-[#CBD5E1] text-[#475569]">
                          <th className="py-2.5 px-3 whitespace-nowrap">Student</th>
                          <th className="py-2.5 px-3 whitespace-nowrap">USN</th>
                          {sortedPhases.map((phase) => (
                            <th
                              key={phase.id}
                              className="py-2.5 px-3 text-center whitespace-nowrap"
                            >
                              {phase.name} ({formatMarkValue(phase.maxMarks)})
                            </th>
                          ))}
                          <th className="py-2.5 px-3 text-center whitespace-nowrap font-bold text-[#0A2540]">
                            Total (Max)
                          </th>
                          <th className="py-2.5 px-3 text-center whitespace-nowrap">Out of 40</th>
                          <th className="py-2.5 px-3 text-center whitespace-nowrap">Out of 20</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {group.rows.map((r) => (
                          <tr key={`${r.teamId}-${r.studentId}`} className="hover:bg-slate-50/60">
                            <td className="py-2.5 px-3">
                              <div className="flex items-center gap-1.5">
                                <span className="font-semibold text-[#1E293B]">
                                  {r.studentName}
                                </span>
                                {r.isLead && (
                                  <span className="px-1.5 py-0.2 rounded bg-[#FFF3D7] text-[#997027] text-[10px] font-bold">
                                    LEAD
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-600 whitespace-nowrap">
                              {r.usn || '—'}
                            </td>
                            {r.phases.map((ph, pIdx) => {
                              const effectiveMax = ph.maxMarks || resolveFallbackPhaseMax(pIdx + 1);
                              return (
                              <td
                                key={ph.phaseId}
                                className="py-2.5 px-3 text-center align-top whitespace-nowrap"
                              >
                                {ph.score !== null ? (
                                  <div>
                                    <span className="font-bold text-[#0F172A] tabular-nums">
                                      {formatMarkValue(ph.score)}
                                    </span>
                                    <span className="text-[10px] text-slate-400">
                                      /{formatMarkValue(effectiveMax)}
                                    </span>
                                    {includeRubrics && ph.rubrics.length > 0 && (
                                      <div className="mt-1 flex flex-wrap justify-center gap-1 max-w-[200px] mx-auto">
                                        {ph.rubrics.map((rub) => {
                                          const val = ph.criteria[rub.key];
                                          return (
                                            <span
                                              key={rub.key}
                                              title={rub.label}
                                              className="px-1 py-0.2 rounded bg-slate-100 text-[9.5px] font-mono text-slate-600"
                                            >
                                              {rub.label.split(' ')[0]}:{' '}
                                              {val !== undefined ? formatMarkValue(val) : '—'}
                                            </span>
                                          );
                                        })}
                                      </div>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-slate-300">—</span>
                                )}
                              </td>
                              );
                            })}
                            <td className="py-2.5 px-3 text-center font-bold font-mono tabular-nums whitespace-nowrap">
                              <span
                                className={
                                  r.totalEarned !== null ? 'text-[#15803D]' : 'text-slate-300'
                                }
                              >
                                {formatTotalWithMax(r.totalEarned, r.totalMax)}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold font-mono tabular-nums text-[#0B4D88]">
                              {r.outOf40 !== null ? formatMarkValue(r.outOf40) : '—'}
                            </td>
                            <td className="py-2.5 px-3 text-center font-bold font-mono tabular-nums text-[#328F81]">
                              {r.outOf20 !== null ? formatMarkValue(r.outOf20) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};
