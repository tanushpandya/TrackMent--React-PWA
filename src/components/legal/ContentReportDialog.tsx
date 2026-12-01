import React, { useState } from 'react';
import { Flag, Loader2 } from 'lucide-react';
import { Modal } from '../common/Modal';
import { ContentReportService } from '../../services/content-report.service';
import { useToast } from '../../context/ToastContext';
import { ContentReportReason } from '../../types';
import { formatUserError } from '../../utils/errorSanitizer';

interface ContentReportDialogProps {
  isOpen: boolean;
  onClose: () => void;
  targetType: 'CONTRIBUTION' | 'LINK' | 'TEAM_REPORT' | 'FEEDBACK';
  targetRef: string;
  teamId?: number | null;
}

const REASONS: { value: ContentReportReason; label: string }[] = [
  { value: 'COPYRIGHT', label: 'Copyright infringement / unauthorized material' },
  { value: 'PLAGIARISM', label: 'Academic plagiarism or uncredited work' },
  { value: 'PRIVACY_PII', label: 'Exposes personal data or credentials' },
  { value: 'MALICIOUS_LINK', label: 'Unsafe, phishing, or broken external link' },
  { value: 'INAPPROPRIATE', label: 'Inappropriate or abusive content' },
  { value: 'OTHER', label: 'Other policy concern' },
];

export const ContentReportDialog: React.FC<ContentReportDialogProps> = ({
  isOpen,
  onClose,
  targetType,
  targetRef,
  teamId,
}) => {
  const { showToast } = useToast();
  const [reason, setReason] = useState<ContentReportReason>('COPYRIGHT');
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await ContentReportService.submitReport({
        teamId,
        targetType,
        targetRef: targetRef.slice(0, 500),
        reason,
        details: details.trim() || undefined,
      });
      showToast('Report submitted for review. Thank you.', 'success');
      setDetails('');
      onClose();
    } catch (err) {
      showToast(formatUserError(err, 'Could not submit report. Please try again.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => !submitting && onClose()}
      title="Report Content or Copyright Issue"
      subtitle="Select the reason for reporting this item. Reports are logged for faculty mentor and institutional review."
      maxWidth={460}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-xs text-[#BE123C] font-semibold">
          <Flag className="w-3.5 h-3.5 shrink-0" />
          <span className="truncate">Target: {targetType} ({targetRef})</span>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#0A2540] mb-1.5" htmlFor="report-reason">
            Reason
          </label>
          <select
            id="report-reason"
            value={reason}
            disabled={submitting}
            onChange={(e) => setReason(e.target.value as ContentReportReason)}
            className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
          >
            {REASONS.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-[#0A2540] mb-1.5" htmlFor="report-details">
            Details (optional)
          </label>
          <textarea
            id="report-details"
            rows={3}
            maxLength={500}
            value={details}
            disabled={submitting}
            onChange={(e) => setDetails(e.target.value)}
            placeholder="Describe the copyright source or concern..."
            className="w-full p-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
          />
        </div>

        <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="h-8 px-4 rounded-lg bg-[#BE123C] hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Submit Report</span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
