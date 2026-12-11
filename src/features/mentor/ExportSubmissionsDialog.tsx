import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  Download,
  FileArchive,
  FolderArchive,
  Loader2,
  Search,
  Square,
  X,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { ENV } from '../../config/env';
import { supabase } from '../../services/supabase';
import { useToast } from '../../context/ToastContext';
import { TeamModel, TeamReportSlot } from '../../types';
import { formatUserError } from '../../utils/errorSanitizer';

export interface ExportSubmissionsDialogProps {
  isOpen: boolean;
  onClose: () => void;
  teams: TeamModel[];
}

const REPORT_SLOTS: Array<{ key: TeamReportSlot; label: string; hint: string }> = [
  { key: 'primary', label: 'Primary Report', hint: 'Main project report PDF' },
  { key: 'supplementary', label: 'Poster / Secondary', hint: 'Project poster or presentation PDF' },
  { key: 'tertiary', label: 'Conference Paper', hint: 'Published or draft paper PDF' },
];

export const ExportSubmissionsDialog: React.FC<ExportSubmissionsDialogProps> = ({
  isOpen,
  onClose,
  teams,
}) => {
  const { showToast } = useToast();
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedTeamIds, setSelectedTeamIds] = useState<Set<number>>(
    () => new Set(teams.map((t) => t.id))
  );
  const [selectedSlots, setSelectedSlots] = useState<Set<TeamReportSlot>>(
    () => new Set<TeamReportSlot>(['primary', 'supplementary', 'tertiary'])
  );
  const [includeEmpty, setIncludeEmpty] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const filteredTeams = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return teams;
    return teams.filter(
      (t) =>
        t.teamName.toLowerCase().includes(q) ||
        t.teamCode.toLowerCase().includes(q) ||
        (t.branch || '').toLowerCase().includes(q)
    );
  }, [teams, searchQuery]);

  const toggleTeam = (id: number) => {
    setSelectedTeamIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSlot = (slot: TeamReportSlot) => {
    setSelectedSlots((prev) => {
      const next = new Set(prev);
      if (next.has(slot)) next.delete(slot);
      else next.add(slot);
      return next;
    });
  };

  const handleSelectAllFiltered = () => {
    setSelectedTeamIds((prev) => {
      const next = new Set(prev);
      const allFilteredSelected = filteredTeams.every((t) => next.has(t.id));
      if (allFilteredSelected) {
        filteredTeams.forEach((t) => next.delete(t.id));
      } else {
        filteredTeams.forEach((t) => next.add(t.id));
      }
      return next;
    });
  };

  const handleDownloadZip = async () => {
    setErrorMsg(null);
    if (selectedTeamIds.size === 0) {
      setErrorMsg('Select at least one team to export.');
      return;
    }
    if (selectedSlots.size === 0) {
      setErrorMsg('Select at least one submission slot.');
      return;
    }

    setExporting(true);
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (!session?.access_token) {
        throw new Error('Authentication session required to download submissions.');
      }

      const params = new URLSearchParams({
        team_ids: Array.from(selectedTeamIds).join(','),
        slots: Array.from(selectedSlots).join(','),
        include_empty: includeEmpty ? 'true' : 'false',
      });

      const response = await fetch(
        `${ENV.mentorAiBaseUrl}/api/mentor/submissions/export?${params.toString()}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
          },
        }
      );

      if (!response.ok) {
        let message = `Export failed (HTTP ${response.status}).`;
        try {
          const json = await response.json();
          if (json?.error) message = String(json.error);
          else if (json?.message) message = String(json.message);
        } catch {
          // non-JSON response
        }
        throw new Error(message);
      }

      const blob = await response.blob();
      if (blob.size === 0) {
        throw new Error('No submission files found for the selected criteria.');
      }

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `TrackMent_Submissions_${new Date().toISOString().split('T')[0]}.zip`;
      document.body.appendChild(anchor);
      anchor.click();
      document.body.removeChild(anchor);
      URL.revokeObjectURL(url);

      showToast(
        `Exported ZIP archive for ${selectedTeamIds.size} team${selectedTeamIds.size === 1 ? '' : 's'}.`,
        'success'
      );
      onClose();
    } catch (err: unknown) {
      setErrorMsg(formatUserError(err, 'Could not export submission ZIP archive.'));
    } finally {
      setExporting(false);
    }
  };

  const allFilteredChecked =
    filteredTeams.length > 0 && filteredTeams.every((t) => selectedTeamIds.has(t.id));

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Select & Export Team Submissions"
      subtitle="Package uploaded team PDFs across chosen slots into a structured .zip archive."
      maxWidth={680}
    >
      <div className="space-y-4">
        {/* Submission Slots */}
        <div className="rounded-xl border border-[#D6E4EE] bg-[#F8FAFC] p-3.5 space-y-2.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
            Submission Slots to Include
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {REPORT_SLOTS.map((slot) => {
              const checked = selectedSlots.has(slot.key);
              return (
                <button
                  key={slot.key}
                  type="button"
                  onClick={() => toggleSlot(slot.key)}
                  className={`p-2.5 rounded-lg border text-left transition-colors flex items-start gap-2 ${
                    checked
                      ? 'bg-[#EFF6FF] border-[#93C5FD] text-[#0B4D88]'
                      : 'bg-white border-[#D6E4EE] text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {checked ? (
                    <CheckSquare className="w-4 h-4 text-[#0B4D88] shrink-0 mt-0.5" />
                  ) : (
                    <Square className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-bold">{slot.label}</div>
                    <div className="text-[11px] text-slate-500 truncate">{slot.hint}</div>
                  </div>
                </button>
              );
            })}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-600 pt-1 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeEmpty}
              onChange={(e) => setIncludeEmpty(e.target.checked)}
              className="rounded border-slate-300"
            />
            <span>Include folders for teams without uploaded PDFs</span>
          </label>
        </div>

        {/* Team Picker */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter teams by name, code, branch..."
                className="w-full h-9 pl-9 pr-8 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#0B4D88]"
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

            <button
              type="button"
              onClick={handleSelectAllFiltered}
              className="h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0B4D88]"
            >
              {allFilteredChecked ? 'Deselect Visible' : 'Select All Visible'} ({selectedTeamIds.size}/{teams.length})
            </button>
          </div>

          <div className="max-h-60 overflow-y-auto rounded-xl border border-[#D6E4EE] divide-y divide-slate-100 bg-white">
            {filteredTeams.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                No teams match your filter.
              </div>
            ) : (
              filteredTeams.map((team) => {
                const checked = selectedTeamIds.has(team.id);
                const uploadedCount = (team.reports || []).length;
                return (
                  <button
                    key={team.id}
                    type="button"
                    onClick={() => toggleTeam(team.id)}
                    className={`w-full px-3.5 py-2.5 flex items-center justify-between gap-3 text-left transition-colors ${
                      checked ? 'bg-[#F8FBFF]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      {checked ? (
                        <CheckSquare className="w-4 h-4 text-[#0B4D88] shrink-0" />
                      ) : (
                        <Square className="w-4 h-4 text-slate-400 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0A2540] truncate flex items-center gap-1.5">
                          <span>{team.teamName}</span>
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-600 font-mono text-[10px]">
                            {team.teamCode}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {team.branch || 'General'}
                          {team.semester ? ` · Sem ${team.semester}` : ''}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                        uploadedCount > 0
                          ? 'bg-[#ECFDF5] text-[#15803D] border border-[#A7F3D0]'
                          : 'bg-slate-100 text-slate-500 border border-slate-200'
                      }`}
                    >
                      {uploadedCount}/3 PDFs
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700 font-medium">
            {errorMsg}
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
          <div className="text-[11px] text-slate-500 flex items-center gap-1.5">
            <FolderArchive className="w-3.5 h-3.5 text-[#0B4D88]" />
            <span>
              {selectedTeamIds.size} team{selectedTeamIds.size === 1 ? '' : 's'} &middot;{' '}
              {selectedSlots.size} slot{selectedSlots.size === 1 ? '' : 's'} selected
            </span>
          </div>

          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={exporting || selectedTeamIds.size === 0 || selectedSlots.size === 0}
              onClick={handleDownloadZip}
              className="h-9 px-4 rounded-lg bg-[#0B4D88] hover:bg-[#093D6E] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              {exporting ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Preparing ZIP...</span>
                </>
              ) : (
                <>
                  <FileArchive className="w-3.5 h-3.5" />
                  <Download className="w-3.5 h-3.5" />
                  <span>Download ZIP Archive</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
