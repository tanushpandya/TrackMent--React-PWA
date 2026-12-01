import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Vote,
  ThumbsUp,
  ThumbsDown,
  ExternalLink,
  Paperclip,
  Eye,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useToast } from '../../context/ToastContext';
import { ContributionService } from '../../services/contribution.service';
import { ContributionModel, ContributionVote } from '../../types';
import { PageHeader } from '../../components/common/PageHeader';
import { AppCard } from '../../components/common/AppCard';
import { StatusPill } from '../../components/common/StatusPill';
import { Modal } from '../../components/common/Modal';
import { ContributionDetailSheet } from '../../components/common/ContributionDetailSheet';
import { MascotCompanionBanner } from '../../components/mascot/MascotCompanionBanner';
import { sanitizeExternalUrl } from '../../utils/url';
import { formatUserError } from '../../utils/errorSanitizer';

export const LeaderVotesScreen: React.FC = () => {
  const { user } = useAuth();
  const { team } = useTeam();
  const { showToast } = useToast();

  const [leadContributions, setLeadContributions] = useState<ContributionModel[]>([]);
  const [votes, setVotes] = useState<ContributionVote[]>([]);
  const [loading, setLoading] = useState(true);

  // Voting Modal state
  const [activeContrib, setActiveContrib] = useState<ContributionModel | null>(null);
  const [inspectContrib, setInspectContrib] = useState<ContributionModel | null>(null);
  const [voteVerdict, setVoteVerdict] = useState<'CONFIRMED' | 'REJECTED'>('CONFIRMED');
  const [rejectionReason, setRejectionReason] = useState('');
  const [votingLoading, setVotingLoading] = useState(false);

  const loadData = useCallback(async () => {
    if (!team) return;
    try {
      setLoading(true);
      const allContribs = await ContributionService.fetchForTeam(team.id);
      // Filter contributions authored by the team lead
      const leaderContribs = allContribs.filter((c) => c.authorId === team.leaderId);
      setLeadContributions(leaderContribs);

      if (leaderContribs.length > 0) {
        const votesData = await ContributionService.fetchVotes(leaderContribs.map((c) => c.id));
        setVotes(votesData);
      }
    } catch (e) {
      console.error('Error loading leader votes data:', e);
    } finally {
      setLoading(false);
    }
  }, [team]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCastVote = async () => {
    if (!activeContrib) return;
    if (voteVerdict === 'REJECTED' && !rejectionReason.trim()) {
      showToast('A reason is required when rejecting a contribution deliverable.', 'error');
      return;
    }

    setVotingLoading(true);
    try {
      const newStatus = await ContributionService.castVote({
        contributionId: activeContrib.id,
        verdict: voteVerdict,
        reason: rejectionReason.trim() || undefined,
      });

      showToast(`Vote recorded! Deliverable status: ${newStatus}`, 'success');
      setActiveContrib(null);
      setRejectionReason('');
      loadData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Failed to record vote.'), 'error');
    } finally {
      setVotingLoading(false);
    }
  };

  const isLeader = team && user && team.leaderId === user.id;

  // Single-pass O(V) index map converting O(C * V) nested scan to O(C + V)
  const votesSummaryByContribId = useMemo(() => {
    const map = new Map<number, { confirms: number; rejects: number; myVote: ContributionVote | null }>();
    const uid = user?.id;

    for (let i = 0; i < votes.length; i++) {
      const v = votes[i];
      let entry = map.get(v.contributionId);
      if (!entry) {
        entry = { confirms: 0, rejects: 0, myVote: null };
        map.set(v.contributionId, entry);
      }
      if (v.verdict === 'CONFIRMED') entry.confirms++;
      if (v.verdict === 'REJECTED') entry.rejects++;
      if (uid && v.voterId === uid) entry.myVote = v;
    }
    return map;
  }, [votes, user?.id]);

  return (
    <div style={{ animation: 'pageIn 0.35s ease both' }}>
      <PageHeader
        eyebrow="DEMOCRATIC REVIEW"
        title="Leader Votes"
        subtitle="Democratic peer verification of work submitted by the Team Lead. At least two members must vote to confirm."
      />

      <MascotCompanionBanner
        defaultMood="thinking"
        defaultMessage="Your voice helps shape the team's academic output."
        subtitle="Democratic governance ensures fairness and mutual accountability."
      />

      <AppCard title="Team Lead Contributions Awaiting Member Review">
        {loading ? (
          <div style={{ padding: '30px 0', textAlign: 'center', color: '#7992A1' }}>
            Loading deliverables...
          </div>
        ) : leadContributions.length === 0 ? (
          <div style={{ padding: '36px 0', textAlign: 'center', color: '#7992A1', fontSize: 13 }}>
            No contributions submitted by the Team Lead yet.
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {leadContributions.map((c) => {
              const summary = votesSummaryByContribId.get(c.id) || { confirms: 0, rejects: 0, myVote: null };
              const { confirms, rejects, myVote } = summary;

              return (
                <div
                  key={c.id}
                  style={{
                    padding: '18px 20px',
                    borderRadius: 14,
                    border: '1px solid #D5E8EF',
                    background: '#FFFFFF',
                    boxShadow: '0 4px 12px rgba(12, 64, 101, 0.05)',
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'flex-start',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 10,
                      marginBottom: 8,
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <h3 style={{ fontSize: 16, fontWeight: 800, color: '#102F48', margin: 0 }}>
                          {c.title}
                        </h3>
                        <span className="badge badge-lead">TEAM LEAD WORK</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: '#7992A1', marginTop: 3 }}>
                        By {c.authorName || 'Team Lead'} · Submitted{' '}
                        {c.createdAt
                          ? new Date(c.createdAt).toLocaleDateString([], {
                              month: 'short',
                              day: 'numeric',
                            })
                          : 'Recently'}
                      </div>
                    </div>
                    <StatusPill status={c.status} />
                  </div>

                  <p style={{ fontSize: 13, color: '#31566E', lineHeight: 1.5, margin: '10px 0' }}>
                    {c.description}
                  </p>

                  {/* Sanitized Proof Links */}
                  {(c.links || c.proof_links || []).length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {(c.links || c.proof_links || [])
                        .map((l) => sanitizeExternalUrl(l))
                        .filter((href): href is string => Boolean(href))
                        .map((safeHref, idx) => (
                          <a
                            key={idx}
                            href={safeHref}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              padding: '3px 8px',
                              borderRadius: 6,
                              background: '#F4FAFC',
                              border: '1px solid #D5E8EF',
                              color: '#0B4D88',
                              fontSize: 11,
                              textDecoration: 'none',
                            }}
                          >
                            <ExternalLink size={11} />
                            <span style={{ maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                              {safeHref}
                            </span>
                          </a>
                        ))}
                    </div>
                  )}

                  {/* Uploaded Proof Files */}
                  {c.files && c.files.length > 0 && (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                      {c.files.map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setInspectContrib(c)}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 5,
                            padding: '4px 9px',
                            borderRadius: 6,
                            background: '#EFF6FF',
                            border: '1px solid #BFDBFE',
                            color: '#1D63ED',
                            fontSize: 11,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          <Paperclip size={11} />
                          <span>{f.fileName}</span>
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Vote Tally */}
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      gap: 12,
                      padding: '10px 14px',
                      borderRadius: 10,
                      background: '#F4FAFC',
                      marginTop: 12,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16, fontSize: 12, flexWrap: 'wrap' }}>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#328F81', fontWeight: 800 }}>
                        <ThumbsUp size={14} /> {confirms} Confirmed (Need 2)
                      </span>
                      <span style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#B34F5C', fontWeight: 800 }}>
                        <ThumbsDown size={14} /> {rejects} Rejected
                      </span>
                      {myVote && (
                        <span style={{ color: '#5E788C', fontWeight: 700 }}>
                          Your vote: <strong>{myVote.verdict}</strong>
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => setInspectContrib(c)}
                        style={{
                          background: 'none',
                          border: 'none',
                          color: '#0B4D88',
                          fontWeight: 700,
                          fontSize: 12,
                          cursor: 'pointer',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Eye size={13} /> Inspect Proofs
                      </button>
                    </div>

                    {!isLeader && c.status === 'PENDING' && (
                      myVote ? (
                        <div
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                            padding: '6px 12px',
                            borderRadius: 8,
                            fontSize: 12,
                            fontWeight: 700,
                            background: myVote.verdict === 'CONFIRMED' ? 'rgba(34, 197, 94, 0.1)' : 'rgba(239, 68, 68, 0.1)',
                            color: myVote.verdict === 'CONFIRMED' ? '#16a34a' : '#dc2626',
                            border: `1px solid ${myVote.verdict === 'CONFIRMED' ? 'rgba(34, 197, 94, 0.25)' : 'rgba(239, 68, 68, 0.25)'}`,
                          }}
                        >
                          <Vote size={13} />
                          <span>Vote Recorded: {myVote.verdict}</span>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setActiveContrib(c);
                            setVoteVerdict('CONFIRMED');
                            setRejectionReason('');
                          }}
                          className="btn btn-primary btn-sm"
                          style={{ display: 'flex', alignItems: 'center', gap: 6 }}
                        >
                          <Vote size={14} /> Cast Vote ↗
                        </button>
                      )
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </AppCard>

      {/* Cast Vote Modal */}
      <Modal
        isOpen={Boolean(activeContrib)}
        onClose={() => setActiveContrib(null)}
        title="Cast Democratic Vote"
        subtitle={`Review and vote on "${activeContrib?.title || 'Deliverable'}"`}
      >
        <div style={{ marginBottom: 16 }}>
          <div className="form-label">Your Verdict</div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              type="button"
              onClick={() => setVoteVerdict('CONFIRMED')}
              style={{
                flex: 1,
                padding: '12px',
                borderRadius: 12,
                border: voteVerdict === 'CONFIRMED' ? '2px solid #328F81' : '1px solid #D5E8EF',
                background: voteVerdict === 'CONFIRMED' ? '#E4F6F0' : '#FFFFFF',
                color: voteVerdict === 'CONFIRMED' ? '#328F81' : '#5E788C',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <ThumbsUp size={16} /> Confirm & Accept
            </button>
            <button
              type="button"
              onClick={() => setVoteVerdict('REJECTED')}
              style={{
                flex: 1,
                padding: '12px',
                borderRadius: 12,
                border: voteVerdict === 'REJECTED' ? '2px solid #B34F5C' : '1px solid #D5E8EF',
                background: voteVerdict === 'REJECTED' ? '#FBECEB' : '#FFFFFF',
                color: voteVerdict === 'REJECTED' ? '#B34F5C' : '#5E788C',
                fontWeight: 800,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
              }}
            >
              <ThumbsDown size={16} /> Reject with Reason
            </button>
          </div>
        </div>

        {voteVerdict === 'REJECTED' && (
          <div className="form-group">
            <label className="form-label" htmlFor="reject-reason">
              Rejection Reason (Required)
            </label>
            <textarea
              id="reject-reason"
              required
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              className="form-textarea"
              placeholder="Explain clearly what changes or additions are required before acceptance..."
            />
          </div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
          <button type="button" onClick={() => setActiveContrib(null)} className="btn">
            Cancel
          </button>
          <button
            type="button"
            disabled={votingLoading}
            onClick={handleCastVote}
            className="btn btn-primary"
          >
            {votingLoading ? 'Submitting...' : 'Submit Vote ↗'}
          </button>
        </div>
      </Modal>

      <ContributionDetailSheet
        isOpen={Boolean(inspectContrib)}
        onClose={() => setInspectContrib(null)}
        contribution={inspectContrib}
        teamName={team?.teamName}
        onDeleted={loadData}
      />
    </div>
  );
};
