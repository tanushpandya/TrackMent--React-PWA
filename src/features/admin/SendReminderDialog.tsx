import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Clock,
  Loader2,
  Mail,
  Send,
  Square,
} from 'lucide-react';
import { Modal } from '../../components/common/Modal';
import { AdminService } from '../../services/admin.service';
import {
  AdminMentorOption,
  AdminTeamRow,
  ReminderDispatchResult,
} from '../../types/admin';
import { useToast } from '../../context/ToastContext';
import { formatUserError } from '../../utils/errorSanitizer';

export interface SendReminderDialogProps {
  isOpen: boolean;
  onClose: () => void;
  mentors: AdminMentorOption[];
  rows: AdminTeamRow[];
  filterJson: Record<string, unknown>;
  onSent?: () => void;
}

const PHASE_LABELS = [
  'Phase 1 Evaluation',
  'Phase 2 Evaluation',
  'Phase 3 Evaluation',
  'General Follow-up',
];

export const SendReminderDialog: React.FC<SendReminderDialogProps> = ({
  isOpen,
  onClose,
  mentors,
  rows,
  filterJson,
  onSent,
}) => {
  const { showToast } = useToast();
  const [cooldownIds, setCooldownIds] = useState<Set<string>>(new Set());
  const [loadingCooldown, setLoadingCooldown] = useState(false);

  const mentorsMissingMarks = useMemo(() => {
    const ids = new Set<string>();
    for (const r of rows) {
      if (
        r.mentorId &&
        (r.phase1Marks === null || r.phase2Marks === null || r.phase3Marks === null)
      ) {
        ids.add(r.mentorId);
      }
    }
    return ids;
  }, [rows]);

  const [selectedMentorIds, setSelectedMentorIds] = useState<Set<string>>(new Set());
  const [phaseLabel, setPhaseLabel] = useState(PHASE_LABELS[0]);
  const [subject, setSubject] = useState('TrackMent CIE Evaluation Reminder');
  const [message, setMessage] = useState(
    'Please update and publish pending evaluation marks for your assigned teams in TrackMent at your earliest convenience.'
  );
  const [sending, setSending] = useState(false);
  const [dispatchResult, setDispatchResult] = useState<ReminderDispatchResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setDispatchResult(null);
    setErrorMsg(null);
    let mounted = true;
    setLoadingCooldown(true);
    AdminService.fetchCooldownMentorIds(24)
      .then((cd) => {
        if (!mounted) return;
        setCooldownIds(cd);
        const initialSelected = new Set<string>();
        mentors.forEach((m) => {
          if (mentorsMissingMarks.has(m.id) && !cd.has(m.id)) {
            initialSelected.add(m.id);
          }
        });
        setSelectedMentorIds(initialSelected);
      })
      .finally(() => {
        if (mounted) setLoadingCooldown(false);
      });

    return () => {
      mounted = false;
    };
  }, [isOpen, mentors, mentorsMissingMarks]);

  const toggleMentor = (id: string) => {
    setSelectedMentorIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleSelectEligible = () => {
    const next = new Set<string>();
    mentors.forEach((m) => {
      if (!cooldownIds.has(m.id)) next.add(m.id);
    });
    setSelectedMentorIds(next);
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (selectedMentorIds.size === 0) {
      setErrorMsg('Select at least one mentor recipient.');
      return;
    }
    if (!subject.trim() || !message.trim()) {
      setErrorMsg('Subject and message are required.');
      return;
    }

    setSending(true);
    try {
      const res = await AdminService.sendFacultyReminder({
        mentorIds: Array.from(selectedMentorIds),
        subject: subject.trim(),
        message: message.trim(),
        phaseLabel,
        filterJson,
      });
      setDispatchResult(res);
      showToast(
        `Reminders dispatched: ${res.succeededCount} sent, ${res.skippedCooldownCount} skipped.`,
        res.failedCount > 0 ? 'info' : 'success'
      );
      onSent?.();
    } catch (err: unknown) {
      setErrorMsg(formatUserError(err, 'Failed to send faculty reminder notifications.'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Remind Mentors (Missing Marks Follow-up)"
      subtitle="Dispatch email follow-ups to faculty with a 24-hour anti-spam cooldown safeguard."
      maxWidth={660}
    >
      <form onSubmit={handleSend} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-[#0A2540] mb-1">Evaluation Phase</label>
            <select
              value={phaseLabel}
              onChange={(e) => setPhaseLabel(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540]"
            >
              {PHASE_LABELS.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-[#0A2540] mb-1">Email Subject *</label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#0B4D88]"
            />
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#0A2540] mb-1">Message Body *</label>
          <textarea
            rows={3}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full p-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#0B4D88]"
          />
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-2">
            <span className="text-xs font-bold text-[#0A2540]">
              Faculty Recipients ({selectedMentorIds.size}/{mentors.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleSelectEligible}
                className="text-xs font-semibold text-[#0B4D88] hover:underline"
              >
                Select All Non-Cooldown
              </button>
              <button
                type="button"
                onClick={() => setSelectedMentorIds(new Set())}
                className="text-xs font-semibold text-slate-500 hover:underline"
              >
                Clear
              </button>
            </div>
          </div>

          <div className="max-h-52 overflow-y-auto rounded-xl border border-[#D6E4EE] divide-y divide-slate-100 bg-white">
            {loadingCooldown ? (
              <div className="py-6 text-center text-xs text-slate-500">
                <Loader2 className="w-4 h-4 animate-spin inline mr-1.5" />
                Checking 24h cooldown status...
              </div>
            ) : mentors.length === 0 ? (
              <div className="py-6 text-center text-xs text-slate-500">No mentors loaded.</div>
            ) : (
              mentors.map((mentor) => {
                const checked = selectedMentorIds.has(mentor.id);
                const onCooldown = cooldownIds.has(mentor.id);
                const needsFollowUp = mentorsMissingMarks.has(mentor.id);
                return (
                  <button
                    key={mentor.id}
                    type="button"
                    onClick={() => toggleMentor(mentor.id)}
                    className={`w-full px-3.5 py-2 flex items-center justify-between gap-2 text-left transition-colors ${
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
                        <div className="text-xs font-bold text-[#0A2540] truncate">
                          {mentor.fullName}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                          <Mail className="w-3 h-3" />
                          <span>{mentor.email}</span>
                          {mentor.department ? ` · ${mentor.department}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {needsFollowUp && (
                        <span className="px-1.5 py-0.5 rounded bg-[#FFF3D7] text-[#997027] text-[10px] font-bold">
                          Missing Marks
                        </span>
                      )}
                      {onCooldown && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-semibold inline-flex items-center gap-1">
                          <Clock className="w-2.5 h-2.5" /> 24h Cooldown
                        </span>
                      )}
                    </div>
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

        {dispatchResult && (
          <div className="rounded-lg border border-[#A7F3D0] bg-[#ECFDF5] px-3 py-2 text-xs text-[#15803D] space-y-1">
            <div className="font-bold">
              Sent: {dispatchResult.succeededCount} · Cooldown Skipped: {dispatchResult.skippedCooldownCount} · Failed: {dispatchResult.failedCount}
            </div>
            {dispatchResult.errors.length > 0 && (
              <div className="text-rose-700">{dispatchResult.errors.join('; ')}</div>
            )}
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-9 px-3.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-700"
          >
            Close
          </button>
          <button
            type="submit"
            disabled={sending || selectedMentorIds.size === 0}
            className="h-9 px-4 rounded-lg bg-[#0B4D88] hover:bg-[#093D6E] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {sending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>Send Reminders</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
