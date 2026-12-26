import React, { useEffect, useState, useCallback } from 'react';
import { sanitizeExternalUrl } from '../../utils/url';
import { formatUserError } from '../../utils/errorSanitizer';
import {
  ExternalLink,
  CheckCircle2,
  XCircle,
  Clock,
  Link as LinkIcon,
  X,
  Loader2,
  FileText,
  Upload,
  Paperclip,
  Eye,
  Plus,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useToast } from '../../context/ToastContext';
import { ContributionService } from '../../services/contribution.service';
import { StorageService, UploadPhase } from '../../services/storage.service';
import { useTeamSyncSubscription } from '../../hooks/useTeamSync';
import { ContributionModel } from '../../types';
import { Modal } from '../../components/common/Modal';
import { ContributionDetailSheet } from '../../components/common/ContributionDetailSheet';
import { SubmitContributionModal } from './SubmitContributionModal';
import { SlowNetworkProgress } from '../../components/common/StateViews';

interface MyContributionsScreenProps {
  submissionsOnly?: boolean;
}

export const MyContributionsScreen: React.FC<MyContributionsScreenProps> = ({
  submissionsOnly = false,
}) => {
  const { user } = useAuth();
  const { team } = useTeam();
  const { showToast } = useToast();

  const [contributions, setContributions] = useState<ContributionModel[]>([]);
  const [filter, setFilter] = useState<'ALL' | 'MINE' | 'CONFIRMED' | 'PENDING' | 'REJECTED'>('ALL');
  const [loading, setLoading] = useState(true);

  // Inline Quick Form State
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [linkInput, setLinkInput] = useState('');
  const [proofLinks, setProofLinks] = useState<string[]>([]);
  const [files, setFiles] = useState<File[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [uploadPhase, setUploadPhase] = useState<UploadPhase | null>(null);

  // Modals / Sheets
  const [pendingDeleteId, setPendingDeleteId] = useState<number | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [selectedContrib, setSelectedContrib] = useState<ContributionModel | null>(null);
  const [isSubmitModalOpen, setIsSubmitModalOpen] = useState(false);

  const loadContributions = useCallback(async () => {
    if (!team) return;
    try {
      setLoading(true);
      const data = await ContributionService.fetchForTeam(team.id);
      setContributions(data);
    } catch (e) {
      console.error('Error loading contributions:', e);
    } finally {
      setLoading(false);
    }
  }, [team]);

  useEffect(() => {
    loadContributions();
  }, [loadContributions]);

  useTeamSyncSubscription(team?.id, ['contributions'], loadContributions);

  const handleAddLink = () => {
    const val = linkInput.trim();
    if (!val) return;
    const safe = sanitizeExternalUrl(val);
    if (!safe) {
      showToast('Please enter a valid http:// or https:// URL.', 'error');
      return;
    }
    if (proofLinks.length >= 10) {
      showToast('Maximum 10 proof links allowed per contribution.', 'error');
      return;
    }
    setProofLinks((prev) => [...prev, safe]);
    setLinkInput('');
  };

  const handleRemoveLink = (idx: number) => {
    setProofLinks((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files) return;
    const selected = Array.from(e.target.files);
    const valid: File[] = [];

    for (const f of selected) {
      const check = StorageService.validateFile(f);
      if (!check.isValid) {
        showToast(check.errorMessage || 'Invalid file format or size.', 'error');
        return;
      }
      const sigOk = await StorageService.validateFileSignature(f);
      if (!sigOk) {
        showToast(`File "${f.name}" failed content signature verification.`, 'error');
        return;
      }
      if (!files.some((ex) => ex.name === f.name && ex.size === f.size)) {
        valid.push(f);
      }
    }

    setFiles((prev) => [...prev, ...valid]);
    e.target.value = '';
  };

  const handleRemoveFile = (idx: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmitContribution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !description.trim()) {
      showToast('Please fill out both Title and Description before submitting.', 'error');
      return;
    }
    if (!team || !user) return;

    const allLinks = [...proofLinks];
    if (linkInput.trim()) {
      const safe = sanitizeExternalUrl(linkInput.trim());
      if (!safe) {
        showToast('Pending proof link must be a valid https:// URL.', 'error');
        return;
      }
      allLinks.push(safe);
    }

    setIsSubmitting(true);
    let createdId: number | null = null;
    const uploadedPaths: string[] = [];

    try {
      const contrib = await ContributionService.createContribution({
        teamId: team.id,
        studentId: user.id,
        title: title.trim(),
        description: description.trim(),
        contributionType: 'Feature Implementation',
        proofLinks: allLinks,
      });
      createdId = contrib.id;

      for (const file of files) {
        const uploaded = await StorageService.uploadProof({
          teamId: team.id,
          contributionId: contrib.id,
          file,
          onPhase: setUploadPhase,
        });
        uploadedPaths.push(uploaded.storagePath);
      }

      showToast('Contribution submitted successfully.', 'success');
      setTitle('');
      setDescription('');
      setLinkInput('');
      setProofLinks([]);
      setFiles([]);
      await loadContributions();
    } catch (err: any) {
      if (uploadedPaths.length > 0) {
        await StorageService.removeProofs(uploadedPaths).catch(() => {});
      }
      if (createdId) {
        await ContributionService.deleteContribution(createdId, user.id).catch(() => {});
      }
      showToast(formatUserError(err, 'Failed to submit contribution.'), 'error');
    } finally {
      setIsSubmitting(false);
      setUploadPhase(null);
    }
  };

  const confirmDelete = async () => {
    if (!user || pendingDeleteId === null) return;
    setIsDeleting(true);
    try {
      await ContributionService.deleteContribution(pendingDeleteId, user.id);
      showToast('Contribution deleted.', 'info');
      setPendingDeleteId(null);
      loadContributions();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not delete contribution.'), 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  const isOwnedByUser = (c: ContributionModel) =>
    c.authorId === user?.id || (c as any).student_id === user?.id;

  const filteredContributions = contributions.filter((c) => {
    if (filter === 'MINE') return isOwnedByUser(c);
    if (filter === 'CONFIRMED') return c.status === 'CONFIRMED';
    if (filter === 'PENDING') return c.status === 'PENDING';
    if (filter === 'REJECTED') return c.status === 'REJECTED';
    return true;
  });

  const confirmedCount = contributions.filter((c) => c.status === 'CONFIRMED').length;
  const pendingCount = contributions.filter((c) => c.status === 'PENDING').length;
  const rejectedCount = contributions.filter((c) => c.status === 'REJECTED').length;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Header Card */}
      <div className="surface-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-[#0A2540] tracking-tight">
            {submissionsOnly ? 'Team Deliverables & Submissions' : 'My Contributions & Proof Log'}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {submissionsOnly
              ? 'Complete audit log of all team deliverables, evidence links, and peer verification status.'
              : 'Record commits, deliverables, and proof artifacts for team verification and mentor grading.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsSubmitModalOpen(true)}
            className="h-8 px-3 rounded-lg bg-[#0F4C81] hover:bg-[#1D63ED] text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" /> Submit Deliverable
          </button>
        </div>
      </div>

      {/* Responsive Split Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column (5 of 12 cols): Add Contribution Form (hidden in submissionsOnly view) */}
        {!submissionsOnly && (
          <div className="lg:col-span-5 surface-card p-5 space-y-4">
            <div className="pb-2 border-b border-slate-100">
              <h2 className="text-[14.5px] font-bold text-[#0A2540]">Add New Contribution</h2>
              <p className="text-xs text-slate-500">Provide title, description, links, or file proofs</p>
            </div>

            <form onSubmit={handleSubmitContribution} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Deliverable Title *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. REST API Authentication Integration"
                  className="w-full h-9 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Detailed Description *
                </label>
                <textarea
                  rows={4}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe architectural choices, test coverage, and functionality built..."
                  className="w-full p-3 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#1D63ED] focus:ring-2 focus:ring-[#1D63ED]/15 resize-none"
                />
              </div>

              {/* Proof Links Builder */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Verifiable Proof Links (PRs, Commits, Colab)
                </label>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={linkInput}
                    onChange={(e) => setLinkInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddLink();
                      }
                    }}
                    placeholder="https://github.com/..."
                    className="flex-1 h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
                  />
                  <button
                    type="button"
                    onClick={handleAddLink}
                    className="h-8 px-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D63ED] text-xs font-semibold hover:bg-blue-100 transition-colors"
                  >
                    + Add Link
                  </button>
                </div>

                {proofLinks.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {proofLinks.map((link, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#EFF6FF] text-[#1D63ED] border border-[#BFDBFE] text-[11px] font-mono max-w-[240px] truncate"
                      >
                        <LinkIcon className="w-3 h-3 shrink-0" />
                        <span className="truncate">{link}</span>
                        <button
                          type="button"
                          onClick={() => handleRemoveLink(idx)}
                          aria-label="Remove link"
                          className="hover:text-rose-600 ml-0.5"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* Proof File Upload */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Proof Files (Max 35MB each)
                </label>
                <label className="flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border-2 border-dashed border-[#BFDBFE] bg-[#F8FAFC] hover:bg-[#EFF6FF]/60 cursor-pointer transition-colors text-xs font-semibold text-[#0F4C81]">
                  <Upload className="w-3.5 h-3.5" />
                  <span>Attach PDF, Image, Doc, Slide, Zip, or Video</span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,.doc,.docx,.ppt,.pptx,.zip,.mp4,.mov,.mkv,.jpg,.jpeg,.png"
                    onChange={handleFileChange}
                    className="hidden"
                    disabled={isSubmitting}
                  />
                </label>

                {files.length > 0 && (
                  <div className="space-y-1.5 mt-2">
                    {files.map((f, idx) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between px-2.5 py-1.5 rounded-md bg-white border border-[#D6E4EE] text-[11px]"
                      >
                        <span className="flex items-center gap-1.5 truncate font-semibold text-[#0A2540]">
                          <Paperclip className="w-3 h-3 text-[#1D63ED] shrink-0" />
                          <span className="truncate">{f.name}</span>
                          <span className="text-slate-400 font-normal">
                            ({StorageService.formatBytes(f.size)})
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleRemoveFile(idx)}
                          className="text-slate-400 hover:text-rose-600 ml-2"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {isSubmitting && uploadPhase && (
                <SlowNetworkProgress
                  phase={uploadPhase}
                  fileName={files[0]?.name}
                />
              )}

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full h-9 rounded-[8px] bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white text-xs font-medium transition-colors flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                <span>Submit contribution for review</span>
              </button>
            </form>
          </div>
        )}

        {/* Right Column: Contributions Feed */}
        <div className={`${submissionsOnly ? 'lg:col-span-12' : 'lg:col-span-7'} surface-card p-5 space-y-4`}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div>
              <h2 className="text-[14.5px] font-bold text-[#0A2540]">Team Contributions Feed</h2>
              <p className="text-xs text-slate-500">Live verified proof ledger for continuous evaluation</p>
            </div>

            {/* Filter Pills */}
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setFilter('ALL')}
                className={`h-7 px-2.5 rounded-md text-xs font-semibold transition-colors ${
                  filter === 'ALL'
                    ? 'bg-[#1D63ED] text-white font-bold'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                All ({contributions.length})
              </button>
              <button
                type="button"
                onClick={() => setFilter('MINE')}
                className={`h-7 px-2.5 rounded-md text-xs font-semibold border transition-colors ${
                  filter === 'MINE'
                    ? 'bg-[#EFF6FF] text-[#1D63ED] border-[#BFDBFE] font-bold'
                    : 'bg-white text-slate-600 border-[#D6E4EE] hover:bg-slate-50'
                }`}
              >
                My Proof
              </button>
              <button
                type="button"
                onClick={() => setFilter('CONFIRMED')}
                className={`h-7 px-2.5 rounded-md text-xs font-semibold border transition-colors ${
                  filter === 'CONFIRMED'
                    ? 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0] font-bold'
                    : 'bg-white text-slate-600 border-[#D6E4EE] hover:bg-slate-50'
                }`}
              >
                Confirmed ({confirmedCount})
              </button>
              <button
                type="button"
                onClick={() => setFilter('PENDING')}
                className={`h-7 px-2.5 rounded-md text-xs font-semibold border transition-colors ${
                  filter === 'PENDING'
                    ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A] font-bold'
                    : 'bg-white text-slate-600 border-[#D6E4EE] hover:bg-slate-50'
                }`}
              >
                In Review ({pendingCount})
              </button>
              <button
                type="button"
                onClick={() => setFilter('REJECTED')}
                className={`h-7 px-2.5 rounded-md text-xs font-semibold border transition-colors ${
                  filter === 'REJECTED'
                    ? 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3] font-bold'
                    : 'bg-white text-slate-600 border-[#D6E4EE] hover:bg-slate-50'
                }`}
              >
                Rejected ({rejectedCount})
              </button>
            </div>
          </div>

          {loading ? (
            <div className="p-12 text-center text-slate-400">
              <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#1D63ED]" />
            </div>
          ) : filteredContributions.length === 0 ? (
            <div className="p-12 text-center text-slate-400 space-y-1">
              <FileText className="w-8 h-8 mx-auto text-slate-300" />
              <p className="text-xs font-semibold text-slate-600">No contributions found for this filter</p>
            </div>
          ) : (
            <div className="space-y-3">
              {filteredContributions.map((c) => {
                const isConfirmed = c.status === 'CONFIRMED';
                const isRejected = c.status === 'REJECTED';
                const isMine = isOwnedByUser(c);
                const linksList = c.links || c.proof_links || [];
                const filesList = c.files || [];

                return (
                  <div
                    key={c.id}
                    className="p-4 rounded-xl border border-[#D6E4EE] bg-white hover:border-[#BFDBFE] transition-colors space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => setSelectedContrib(c)}
                            className="font-bold text-[13.5px] text-[#0A2540] hover:text-[#1D63ED] text-left transition-colors"
                          >
                            {c.title}
                          </button>
                          <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10.5px] font-bold font-mono">
                            {c.contributionType || c.contribution_type || 'Module'}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 font-mono mt-0.5">
                          Submitted by <strong className="text-slate-700">{c.authorName || c.author_name || 'Member'}</strong>
                          {isMine && (
                            <span className="ml-1.5 px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-bold text-[9.5px]">
                              YOU
                            </span>
                          )}{' '}
                          • {new Date(c.createdAt || c.created_at || Date.now()).toLocaleDateString()}
                        </div>
                      </div>

                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold font-mono shrink-0 ${
                          isConfirmed
                            ? 'bg-[#ECFDF5] text-[#15803D] border border-[#A7F3D0]'
                            : isRejected
                            ? 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]'
                            : 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                        }`}
                      >
                        {isConfirmed ? (
                          <CheckCircle2 className="w-3 h-3" />
                        ) : isRejected ? (
                          <XCircle className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {isConfirmed ? 'Confirmed' : isRejected ? 'Rejected' : 'In Review'}
                      </span>
                    </div>

                    {c.description && (
                      <p className="text-xs text-slate-600 leading-relaxed">{c.description}</p>
                    )}

                    {isRejected && c.rejectionReason && (
                      <div className="p-2.5 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-[11.5px] text-[#BE123C]">
                        <strong>Revision Note:</strong> {c.rejectionReason}
                      </div>
                    )}

                    {/* Proof Links */}
                    {linksList.length > 0 && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {linksList
                          .map((link: string) => sanitizeExternalUrl(link))
                          .filter((href): href is string => Boolean(href))
                          .map((safeHref: string, idx: number) => (
                            <a
                              key={idx}
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 hover:bg-[#EFF6FF] text-[11px] font-mono text-[#1D63ED] border border-[#D6E4EE] hover:border-[#BFDBFE] transition-colors"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span className="truncate max-w-[200px]">{safeHref}</span>
                            </a>
                          ))}
                      </div>
                    )}

                    {/* Attached Proof Files Summary */}
                    {filesList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {filesList.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setSelectedContrib(c)}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[11px] font-semibold text-[#0A2540] border border-[#D6E4EE] transition-colors"
                          >
                            <Paperclip className="w-3 h-3 text-[#1D63ED]" />
                            <span className="truncate max-w-[160px]">{f.fileName}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    <div className="pt-1 flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedContrib(c)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D63ED] hover:underline"
                      >
                        <Eye className="w-3 h-3" /> Inspect Details &amp; Proofs
                      </button>

                      {isMine && c.status === 'PENDING' && (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(c.id)}
                          className="text-[11px] font-semibold text-rose-600 hover:text-rose-700 hover:underline"
                        >
                          Delete Pending Submission
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Delete Confirmation Modal */}
      <Modal
        isOpen={pendingDeleteId !== null}
        onClose={() => !isDeleting && setPendingDeleteId(null)}
        title="Delete Pending Contribution"
        maxWidth={440}
        footer={
          <>
            <button
              type="button"
              onClick={() => setPendingDeleteId(null)}
              disabled={isDeleting}
              className="btn btn-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={isDeleting}
              className="btn btn-danger btn-sm"
            >
              {isDeleting ? 'Deleting...' : 'Delete'}
            </button>
          </>
        }
      >
        <p className="text-xs text-slate-600 leading-relaxed">
          Are you sure you want to delete this pending contribution? This action cannot be undone.
        </p>
      </Modal>

      {/* Contribution Detail & Proof Inspector Sheet */}
      <ContributionDetailSheet
        isOpen={Boolean(selectedContrib)}
        onClose={() => setSelectedContrib(null)}
        contribution={selectedContrib}
        teamName={team?.teamName}
        onDeleted={loadContributions}
      />

      {/* Full Modal Submission Flow */}
      <SubmitContributionModal
        isOpen={isSubmitModalOpen}
        onClose={() => setIsSubmitModalOpen(false)}
        onSuccess={loadContributions}
      />
    </div>
  );
};
