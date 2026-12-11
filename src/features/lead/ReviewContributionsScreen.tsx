import React, { useEffect, useState, useCallback } from 'react';
import {
  CheckCircle,
  XCircle,
  ExternalLink,
  Loader2,
  Paperclip,
  Eye,
  ShieldCheck,
  Clock,
  Check,
  X,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useToast } from '../../context/ToastContext';
import { ContributionService } from '../../services/contribution.service';
import { supabase } from '../../services/supabase';
import { ContributionModel } from '../../types';
import { sanitizeExternalUrl } from '../../utils/url';
import { formatUserError } from '../../utils/errorSanitizer';
import { ContributionDetailSheet } from '../../components/common/ContributionDetailSheet';

export const ReviewContributionsScreen: React.FC = () => {
  const { user } = useAuth();
  const { team } = useTeam();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [contributions, setContributions] = useState<ContributionModel[]>([]);
  const [filter, setFilter] = useState<'ALL' | 'PENDING' | 'CONFIRMED' | 'REJECTED'>('PENDING');
  const [loading, setLoading] = useState(true);

  // Review Modal state
  const [reviewTarget, setReviewTarget] = useState<ContributionModel | null>(null);
  const [verdict, setVerdict] = useState<'CONFIRMED' | 'REJECTED'>('CONFIRMED');
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Inspector Sheet state
  const [inspectTarget, setInspectTarget] = useState<ContributionModel | null>(null);

  const loadContributions = useCallback(async () => {
    if (!team) return;
    try {
      setLoading(true);
      const data = await ContributionService.fetchForTeam(team.id);
      setContributions(data);
    } catch (e) {
      console.error('Error loading review contributions:', e);
    } finally {
      setLoading(false);
    }
  }, [team]);

  useEffect(() => {
    loadContributions();

    if (!team) return;
    const channel = supabase
      .channel(`realtime:lead_reviews_${team.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'contributions', filter: `team_id=eq.${team.id}` },
        () => {
          loadContributions();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [team, loadContributions]);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reviewTarget || !user) return;
    if (verdict === 'REJECTED' && !reason.trim()) {
      showToast('Please provide a constructive reason when requesting updates.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await ContributionService.submitReview({
        contributionId: reviewTarget.id,
        reviewerId: user.id,
        verdict,
        rejectionReason: reason.trim() || undefined,
      });

      showToast(
        verdict === 'CONFIRMED'
          ? 'Deliverable accepted and verified.'
          : 'Update request submitted to teammate.',
        'success'
      );
      setReviewTarget(null);
      setReason('');
      loadContributions();
    } catch (err: any) {
      showToast(formatUserError(err, 'Failed to submit review.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const pendingCount = contributions.filter((c) => c.status === 'PENDING').length;
  const confirmedCount = contributions.filter((c) => c.status === 'CONFIRMED').length;
  const rejectedCount = contributions.filter((c) => c.status === 'REJECTED').length;

  const filteredList = contributions.filter((c) => {
    if (filter === 'ALL') return true;
    return c.status === filter;
  });

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Top Header Card */}
      <div className="surface-card p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="px-2 py-0.5 rounded bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A] text-[10px] font-bold font-mono">
              QA REVIEW
            </span>
            <h1 className="text-xl font-bold text-[#0A2540] tracking-tight">
              Peer Review Submissions
            </h1>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Examine submitted proof artifacts, verify code and documentation, and recognize peer contributions.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/lead/dashboard')}
            className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors"
          >
            ← Back to Dashboard
          </button>
        </div>
      </div>

      {/* Review Queue Feed */}
      <div className="surface-card p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <h2 className="text-[14.5px] font-bold text-[#0A2540]">
            Deliverables Queue ({filteredList.length})
          </h2>

          <div className="flex items-center gap-1.5 flex-wrap">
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
          <div className="py-16 text-center text-slate-500 space-y-2">
            <Loader2 className="w-8 h-8 animate-spin mx-auto text-[#1D63ED]" />
            <div className="text-sm">Loading submissions queue...</div>
          </div>
        ) : filteredList.length === 0 ? (
          <div className="py-14 text-center space-y-2">
            <CheckCircle className="w-10 h-10 text-emerald-500 mx-auto" />
            <p className="text-sm font-semibold text-[#0A2540]">
              {filter === 'PENDING' ? 'All peer deliverables reviewed!' : 'No deliverables in this category.'}
            </p>
            <p className="text-xs text-slate-500">
              {filter === 'PENDING'
                ? 'No pending student submissions waiting for verification right now.'
                : 'Switch filter tabs to view other submissions.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredList.map((c) => {
              const isOwnLeadWork = c.authorId === user?.id;
              const linksList = c.links || c.proof_links || [];
              const filesList = c.files || [];

              return (
                <div
                  key={c.id}
                  className="p-4 rounded-xl border border-[#D6E4EE] bg-white hover:border-[#BFDBFE] transition-colors flex flex-col md:flex-row md:items-start justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setInspectTarget(c)}
                        className="font-bold text-[14px] text-[#0A2540] hover:text-[#1D63ED] text-left transition-colors"
                      >
                        {c.title}
                      </button>
                      <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10.5px] font-bold font-mono">
                        {c.contributionType || 'Module'}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold font-mono ${
                          c.status === 'CONFIRMED'
                            ? 'bg-[#ECFDF5] text-[#15803D] border border-[#A7F3D0]'
                            : c.status === 'REJECTED'
                            ? 'bg-[#FFF1F2] text-[#BE123C] border border-[#FECDD3]'
                            : 'bg-[#FFFBEB] text-[#B45309] border border-[#FDE68A]'
                        }`}
                      >
                        {c.status === 'CONFIRMED' ? (
                          <CheckCircle className="w-3 h-3" />
                        ) : c.status === 'REJECTED' ? (
                          <XCircle className="w-3 h-3" />
                        ) : (
                          <Clock className="w-3 h-3" />
                        )}
                        {c.status === 'CONFIRMED' ? 'Confirmed' : c.status === 'REJECTED' ? 'Rejected' : 'In Review'}
                      </span>
                    </div>

                    <div className="text-xs text-slate-500 font-mono">
                      By <strong className="text-slate-700">{c.authorName || 'Teammate'}</strong>
                      {isOwnLeadWork && (
                        <span className="ml-1.5 px-1.5 py-0.2 rounded bg-indigo-50 text-indigo-700 font-bold text-[9.5px]">
                          YOU (LEAD)
                        </span>
                      )}{' '}
                      • {new Date(c.createdAt || Date.now()).toLocaleDateString()}
                    </div>

                    {c.description && (
                      <p className="text-xs text-slate-600 leading-relaxed">{c.description}</p>
                    )}

                    {c.status === 'REJECTED' && c.rejectionReason && (
                      <div className="p-2 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] text-[11px] text-[#BE123C]">
                        <strong>Revision Note:</strong> {c.rejectionReason}
                      </div>
                    )}

                    {/* Sanitized Proof Links */}
                    {linksList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {linksList
                          .map((l) => sanitizeExternalUrl(l))
                          .filter((href): href is string => Boolean(href))
                          .map((safeHref, idx) => (
                            <a
                              key={idx}
                              href={safeHref}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 hover:bg-[#EFF6FF] text-[11px] font-mono text-[#1D63ED] border border-[#D6E4EE]"
                            >
                              <ExternalLink className="w-3 h-3" />
                              <span className="truncate max-w-[180px]">{safeHref}</span>
                            </a>
                          ))}
                      </div>
                    )}

                    {/* Proof File Attachments */}
                    {filesList.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {filesList.map((f) => (
                          <button
                            key={f.id}
                            type="button"
                            onClick={() => setInspectTarget(c)}
                            className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-[#F8FAFC] hover:bg-[#EFF6FF] text-[11px] font-semibold text-[#0A2540] border border-[#D6E4EE]"
                          >
                            <Paperclip className="w-3 h-3 text-[#1D63ED]" />
                            <span className="truncate max-w-[160px]">{f.fileName}</span>
                          </button>
                        ))}
                      </div>
                    )}

                    <div>
                      <button
                        type="button"
                        onClick={() => setInspectTarget(c)}
                        className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D63ED] hover:underline mt-0.5"
                      >
                        <Eye className="w-3 h-3" /> Inspect Proofs &amp; Details
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col sm:flex-row md:flex-col lg:flex-row items-stretch sm:items-center gap-2 shrink-0">
                    {isOwnLeadWork ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[11px] font-semibold text-[#1D63ED]">
                        <ShieldCheck className="w-3.5 h-3.5" />
                        Democratic Review (2 members required)
                      </span>
                    ) : c.status === 'PENDING' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewTarget(c);
                            setVerdict('CONFIRMED');
                          }}
                          className="h-8 px-3.5 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-semibold shadow-xs transition-colors inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Verify &amp; Accept</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setReviewTarget(c);
                            setVerdict('REJECTED');
                          }}
                          className="h-8 px-3 rounded-lg border border-[#FECDD3] bg-white hover:bg-[#FFF1F2] text-[#BE123C] text-xs font-semibold transition-colors"
                        >
                          Request Updates
                        </button>
                      </>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Review Confirmation Modal */}
      {reviewTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#0A2540]/40 backdrop-blur-[2px]">
          <div className="surface-card rounded-xl max-w-md w-full overflow-hidden shadow-modal">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-[#0A2540]">
                {verdict === 'CONFIRMED' ? 'Verify Deliverable' : 'Request Deliverable Updates'}
              </h3>
              <button type="button" onClick={() => setReviewTarget(null)} aria-label="Close modal" className="text-slate-400 hover:text-slate-600 p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleReviewSubmit} className="p-5 space-y-3">
              <div>
                <div className="text-xs font-bold text-[#0A2540]">{reviewTarget.title}</div>
                <div className="text-[11px] text-slate-500 font-mono">By {reviewTarget.authorName}</div>
              </div>

              {verdict === 'REJECTED' && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Feedback / Revision Notes *
                  </label>
                  <textarea
                    rows={3}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                    placeholder="Specify necessary changes before accepting..."
                    className="w-full p-2.5 rounded-lg border border-[#D6E4EE] text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
                  />
                </div>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setReviewTarget(null)}
                  className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className={`h-8 px-4 rounded-lg text-white text-xs font-semibold transition-colors disabled:opacity-50 ${
                    verdict === 'CONFIRMED'
                      ? 'bg-[#15803D] hover:bg-emerald-800'
                      : 'bg-[#BE123C] hover:bg-rose-700'
                  }`}
                >
                  {submitting ? 'Submitting...' : verdict === 'CONFIRMED' ? 'Confirm Acceptance' : 'Send Revision Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Contribution Detail & Proof Inspector Sheet */}
      <ContributionDetailSheet
        isOpen={Boolean(inspectTarget)}
        onClose={() => setInspectTarget(null)}
        contribution={inspectTarget}
        teamName={team?.teamName}
        onDeleted={loadContributions}
      />
    </div>
  );
};
