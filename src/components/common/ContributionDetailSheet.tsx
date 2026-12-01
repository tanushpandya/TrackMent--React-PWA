import React, { useEffect, useState } from 'react';
import {
  FileText,
  ExternalLink,
  Eye,
  Trash2,
  Flag,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  User,
} from 'lucide-react';
import { Modal } from './Modal';
import { SecurePdfViewerModal } from './SecurePdfViewerModal';
import { ContentReportDialog } from '../legal/ContentReportDialog';
import { ContributionFile, ContributionModel } from '../../types';
import { StorageService } from '../../services/storage.service';
import { ContributionService } from '../../services/contribution.service';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useToast } from '../../context/ToastContext';
import { sanitizeExternalUrl } from '../../utils/url';
import { formatUserError } from '../../utils/errorSanitizer';

interface ContributionDetailSheetProps {
  isOpen: boolean;
  onClose: () => void;
  contribution: ContributionModel | null;
  teamName?: string;
  onDeleted?: () => void;
}

export const ContributionDetailSheet: React.FC<ContributionDetailSheetProps> = ({
  isOpen,
  onClose,
  contribution,
  teamName,
  onDeleted,
}) => {
  const { user, isLead } = useAuth();
  const { team } = useTeam();
  const { showToast } = useToast();

  const [files, setFiles] = useState<ContributionFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [pdfPreview, setPdfPreview] = useState<ContributionFile | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    targetType: 'CONTRIBUTION' | 'LINK';
    targetRef: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || !contribution) return;
    setConfirmDelete(false);
    if (contribution.files && contribution.files.length > 0) {
      setFiles(contribution.files);
      return;
    }
    let mounted = true;
    setLoadingFiles(true);
    StorageService.filesFor(contribution.id)
      .then((res) => {
        if (mounted) setFiles(res);
      })
      .catch(() => {
        if (mounted) setFiles([]);
      })
      .finally(() => {
        if (mounted) setLoadingFiles(false);
      });
    return () => {
      mounted = false;
    };
  }, [isOpen, contribution]);

  if (!contribution) return null;

  const canDelete =
    contribution.status === 'PENDING' &&
    Boolean(user && (user.id === contribution.authorId || isLead || team?.leaderId === user.id));

  const statusBadge =
    contribution.status === 'CONFIRMED'
      ? { label: 'Confirmed', cls: 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]', icon: <CheckCircle2 className="w-3.5 h-3.5" /> }
      : contribution.status === 'REJECTED'
      ? { label: 'Needs Revision', cls: 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]', icon: <XCircle className="w-3.5 h-3.5" /> }
      : { label: 'Pending Review', cls: 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]', icon: <Clock className="w-3.5 h-3.5" /> };

  const handleOpenFile = async (file: ContributionFile) => {
    const isPdf = file.fileName.toLowerCase().endsWith('.pdf') || file.storagePath.toLowerCase().endsWith('.pdf');
    if (isPdf) {
      setPdfPreview(file);
      return;
    }
    try {
      const signed = await StorageService.getSignedUrl(file.storagePath);
      const safe = sanitizeExternalUrl(signed);
      if (safe) window.open(safe, '_blank', 'noopener,noreferrer');
    } catch (err) {
      showToast(formatUserError(err, 'Could not open file.'), 'error');
    }
  };

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await ContributionService.deleteContribution(contribution.id, contribution.authorId);
      showToast('Contribution deleted.', 'info');
      onDeleted?.();
      onClose();
    } catch (err) {
      showToast(formatUserError(err, 'Could not delete contribution.'), 'error');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        title={contribution.title}
        subtitle={`Submission #${contribution.id}`}
        maxWidth={640}
      >
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className={`px-2.5 py-1 rounded-md border text-xs font-bold inline-flex items-center gap-1.5 ${statusBadge.cls}`}>
              {statusBadge.icon}
              <span>{statusBadge.label}</span>
            </span>

            <div className="flex items-center gap-2 text-xs text-slate-500">
              <User className="w-3.5 h-3.5" />
              <span className="font-semibold text-[#0A2540]">
                {contribution.authorName || 'Team Member'}
              </span>
              {contribution.createdAt && (
                <span>• {new Date(contribution.createdAt).toLocaleDateString()}</span>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 border border-[#D6E4EE] text-xs sm:text-[13px] text-slate-700 leading-relaxed whitespace-pre-wrap">
            {contribution.description || 'No description provided.'}
          </div>

          {/* Proof Files */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Uploaded Proof Files ({files.length})
            </div>
            {loadingFiles ? (
              <div className="text-xs text-slate-400 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading files...
              </div>
            ) : files.length === 0 ? (
              <div className="text-xs text-slate-400">No attached files.</div>
            ) : (
              <div className="space-y-2">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className="p-3 rounded-lg border border-[#D6E4EE] bg-white flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-[#1D63ED] shrink-0" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-[#0A2540] truncate">{file.fileName}</div>
                        <div className="text-[11px] text-slate-400 font-mono">
                          {StorageService.formatBytes(file.fileSizeBytes)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenFile(file)}
                      className="h-7 px-2.5 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D63ED] text-xs font-bold inline-flex items-center gap-1 shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      <span>Preview</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* External Links */}
          <div className="space-y-2">
            <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              External Proof Links ({contribution.links?.length || 0})
            </div>
            {(!contribution.links || contribution.links.length === 0) ? (
              <div className="text-xs text-slate-400">No external links attached.</div>
            ) : (
              <div className="space-y-1.5">
                {contribution.links.map((rawLink, idx) => {
                  const safe = sanitizeExternalUrl(rawLink);
                  if (!safe) return null;
                  return (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF]/60 flex items-center justify-between gap-2"
                    >
                      <a
                        href={safe}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-semibold text-[#1D63ED] hover:underline flex items-center gap-1.5 min-w-0 truncate"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{safe}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setReportTarget({ targetType: 'LINK', targetRef: safe })}
                        title="Report unsafe or infringing link"
                        className="text-slate-400 hover:text-[#BE123C] p-1 shrink-0"
                      >
                        <Flag className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Footer actions */}
          <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-2 flex-wrap">
            <button
              type="button"
              onClick={() =>
                setReportTarget({
                  targetType: 'CONTRIBUTION',
                  targetRef: `contribution:${contribution.id}:${contribution.title}`,
                })
              }
              className="h-8 px-3 rounded-lg border border-[#D6E4EE] text-xs font-semibold text-slate-600 hover:text-[#BE123C] hover:border-[#FECDD3] inline-flex items-center gap-1.5"
            >
              <Flag className="w-3.5 h-3.5" />
              <span>Report Issue</span>
            </button>

            {canDelete && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="h-8 px-3 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] text-[#BE123C] text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Submission</span>
              </button>
            )}

            {canDelete && confirmDelete && (
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold text-[#BE123C]">Delete permanently?</span>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="h-8 px-3 rounded-lg bg-[#BE123C] text-white text-xs font-bold inline-flex items-center gap-1"
                >
                  {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Confirm Delete</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </Modal>

      <SecurePdfViewerModal
        isOpen={Boolean(pdfPreview)}
        onClose={() => setPdfPreview(null)}
        resolveUrl={pdfPreview ? () => StorageService.getSignedUrl(pdfPreview.storagePath) : undefined}
        teamName={teamName || team?.teamName || `Team_${contribution.teamId}`}
        submissionNumber={contribution.id}
        title={pdfPreview?.fileName}
      />

      <ContentReportDialog
        isOpen={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetType={reportTarget?.targetType || 'CONTRIBUTION'}
        targetRef={reportTarget?.targetRef || ''}
        teamId={contribution.teamId}
      />
    </>
  );
};
