import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Flag,
  User,
  XCircle,
} from 'lucide-react';
import { ResponsiveSheet } from './ResponsiveSheet';
import { SecurePdfViewerModal } from './SecurePdfViewerModal';
import { ContentReportDialog } from '../legal/ContentReportDialog';
import { HoldToConfirmButton } from './MotionPrimitives';
import { EmptyStateView, SkeletonBlock } from './StateViews';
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
  const [pdfPreview, setPdfPreview] = useState<ContributionFile | null>(null);
  const [reportTarget, setReportTarget] = useState<{
    targetType: 'CONTRIBUTION' | 'LINK';
    targetRef: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen || !contribution) return;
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
      ? {
          label: 'Confirmed',
          cls: 'bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)] border-[var(--border-subtle)]',
          icon: <CheckCircle2 className="w-3.5 h-3.5" strokeWidth={1.6} />,
        }
      : contribution.status === 'REJECTED'
      ? {
          label: 'Needs revision',
          cls: 'bg-[var(--status-danger-bg)] text-[var(--status-danger-text)] border-[var(--border-subtle)]',
          icon: <XCircle className="w-3.5 h-3.5" strokeWidth={1.6} />,
        }
      : {
          label: 'Pending review',
          cls: 'bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] border-[var(--border-subtle)]',
          icon: <Clock className="w-3.5 h-3.5" strokeWidth={1.6} />,
        };

  const handleOpenFile = async (file: ContributionFile) => {
    const isPdf =
      file.fileName.toLowerCase().endsWith('.pdf') ||
      file.storagePath.toLowerCase().endsWith('.pdf');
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
      <ResponsiveSheet
        isOpen={isOpen}
        onClose={onClose}
        title={contribution.title}
        subtitle={`Submission #${contribution.id}`}
        desktopWidth={620}
        footer={
          <div className="flex items-center justify-between gap-2 flex-wrap w-full">
            <button
              type="button"
              onClick={() =>
                setReportTarget({
                  targetType: 'CONTRIBUTION',
                  targetRef: `contribution:${contribution.id}:${contribution.title}`,
                })
              }
              className="btn btn-sm text-[var(--text-secondary)] hover:text-[var(--status-danger-text)]"
            >
              <Flag className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>Report issue</span>
            </button>

            {canDelete && (
              <HoldToConfirmButton
                label="Hold to delete"
                holdingLabel="Keep holding..."
                disabled={deleting}
                onConfirm={handleDelete}
              />
            )}
          </div>
        }
      >
        <div className="space-y-5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span
              className={`px-2.5 py-1 rounded-[6px] border text-xs font-medium inline-flex items-center gap-1.5 ${statusBadge.cls}`}
            >
              {statusBadge.icon}
              <span>{statusBadge.label}</span>
            </span>

            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <User className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
              <span className="font-medium text-[var(--text-primary)]">
                {contribution.authorName || 'Team member'}
              </span>
              {contribution.createdAt && (
                <span className="text-[var(--text-muted)]">
                  {new Date(contribution.createdAt).toLocaleDateString()}
                </span>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-[10px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[13px] text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
            {contribution.description || 'No description provided.'}
          </div>

          {/* Proof Files */}
          <div className="space-y-2">
            <div className="text-[12px] font-medium text-[var(--text-secondary)]">
              Uploaded proof files ({files.length})
            </div>
            {loadingFiles ? (
              <div className="space-y-2">
                <SkeletonBlock className="h-12 w-full" />
                <SkeletonBlock className="h-12 w-full" />
              </div>
            ) : files.length === 0 ? (
              <EmptyStateView
                title="No attached proof files"
                reason="Files uploaded alongside this deliverable will appear here."
              />
            ) : (
              <div className="space-y-2">
                {files.map((file) => (
                  <div
                    key={file.id}
                    className="p-3 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileText className="w-4 h-4 text-[var(--accent)] shrink-0" strokeWidth={1.6} />
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-[var(--text-primary)] truncate">
                          {file.fileName}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] font-mono">
                          {StorageService.formatBytes(file.fileSizeBytes)}
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleOpenFile(file)}
                      className="btn btn-sm bg-[var(--accent-soft)] text-[var(--accent)] shrink-0"
                    >
                      <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
                      <span>Preview</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* External Links */}
          <div className="space-y-2">
            <div className="text-[12px] font-medium text-[var(--text-secondary)]">
              External proof links ({contribution.links?.length || 0})
            </div>
            {!contribution.links || contribution.links.length === 0 ? (
              <div className="text-xs text-[var(--text-muted)]">No external links attached.</div>
            ) : (
              <div className="space-y-1.5">
                {contribution.links.map((rawLink, idx) => {
                  const safe = sanitizeExternalUrl(rawLink);
                  if (!safe) return null;
                  return (
                    <div
                      key={idx}
                      className="p-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--accent-soft)] flex items-center justify-between gap-2"
                    >
                      <a
                        href={safe}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-xs font-medium text-[var(--accent)] hover:underline flex items-center gap-1.5 min-w-0 truncate"
                      >
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                        <span className="truncate">{safe}</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => setReportTarget({ targetType: 'LINK', targetRef: safe })}
                        title="Report unsafe or broken link"
                        className="text-[var(--text-muted)] hover:text-[var(--status-danger-text)] p-1 shrink-0"
                      >
                        <Flag className="w-3.5 h-3.5" strokeWidth={1.6} />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </ResponsiveSheet>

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
