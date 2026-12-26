import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Mail, Plus, RefreshCw, Search, Users, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useToast } from '../../context/ToastContext';
import { TeamService } from '../../services/team.service';
import { TeamInvitationModel } from '../../types';
import { AppCard } from '../../components/common/AppCard';
import { MascotCompanionBanner } from '../../components/mascot/MascotCompanionBanner';
import { EmptyStateView, SkeletonBlock } from '../../components/common/StateViews';
import { formatUserError } from '../../utils/errorSanitizer';

export const BeforeTeamScreen: React.FC = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { team, refreshTeam } = useTeam();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [invitations, setInvitations] = useState<TeamInvitationModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [respondingId, setRespondingId] = useState<number | null>(null);

  useEffect(() => {
    if (team) {
      navigate('/student/dashboard', { replace: true });
    }
  }, [team, navigate]);

  const loadInvitations = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      const data = await TeamService.fetchStudentInvitations(user.id);
      setInvitations(data.filter((i) => i.status === 'PENDING'));
    } catch (e) {
      console.error('Error loading invitations:', e);
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    loadInvitations();
  }, [loadInvitations]);

  const handleRespond = async (invitationId: number, accept: boolean, teamName: string) => {
    setRespondingId(invitationId);
    try {
      await TeamService.respondToInvitation(invitationId, accept);
      showToast(accept ? `Joined ${teamName}!` : 'Invitation declined.', accept ? 'success' : 'info');
      await refreshProfile();
      await refreshTeam();
      if (accept) {
        navigate('/student/dashboard');
      } else {
        await loadInvitations();
      }
    } catch (e: unknown) {
      showToast(formatUserError(e, 'Could not respond to invitation.'), 'error');
    } finally {
      setRespondingId(null);
    }
  };

  const firstName = profile?.fullName ? profile.fullName.split(' ')[0] : 'Student';

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-canvas)] text-[var(--text-primary)] px-4 sm:px-6 py-6 sm:py-10">
      <div className="max-w-4xl mx-auto space-y-6">
        {/* Top Onboarding Header */}
        <div className="flex items-center justify-between gap-3">
          <div>
            <h1 className="text-[18px] font-medium text-[var(--text-primary)]">
              Team onboarding
            </h1>
            <p className="text-xs text-[var(--text-secondary)]">
              Form your own squad or accept a team invitation
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/team-formation/invitations')}
              className={`btn btn-sm ${
                invitations.length > 0
                  ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              <Mail className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span>Invites</span>
              {invitations.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-[4px] bg-[var(--status-danger-text)] text-white text-[10px] font-medium">
                  {invitations.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={loadInvitations}
              title="Refresh invitations"
              className="btn btn-sm w-9 px-0 tap-target"
              aria-label="Refresh invitations"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.6} />
            </button>
          </div>
        </div>

        {/* Dual-Layout Onboarding Hub: Single-Col Mobile / 2-Col Desktop */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
          {/* Left: Welcome + Pending Invitations */}
          <div className="md:col-span-6 space-y-5">
            <MascotCompanionBanner
              defaultMood="thinking"
              defaultMessage="Find peers for your project idea or create a squad."
            />

            <AppCard title="Pending invitations" subtitle="Incoming requests from team leads">
              {loading ? (
                <div className="space-y-2">
                  <SkeletonBlock className="h-16 w-full" />
                  <SkeletonBlock className="h-16 w-full" />
                </div>
              ) : invitations.length === 0 ? (
                <EmptyStateView
                  title="No pending invitations"
                  reason="Browse recruiting teams or start your own team using the options alongside."
                  ctaLabel="Browse teams"
                  onCtaClick={() => navigate('/team-formation/browse-teams')}
                />
              ) : (
                <div className="space-y-3">
                  {invitations.map((inv) => (
                    <div
                      key={inv.id}
                      className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="text-sm font-medium text-[var(--text-primary)]">
                          {inv.teamName || `Team #${inv.teamId}`}
                        </div>
                        {inv.leaderBranch && (
                          <span className="px-2 py-0.5 rounded-[4px] bg-[var(--accent-soft)] text-[var(--accent)] text-[11px] font-medium">
                            {inv.leaderBranch}
                          </span>
                        )}
                      </div>
                      {inv.projectTitle && (
                        <div className="text-xs text-[var(--text-secondary)]">{inv.projectTitle}</div>
                      )}
                      {inv.leaderName && (
                        <div className="text-[11.5px] text-[var(--text-muted)]">
                          Invited by {inv.leaderName}
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-2 pt-1">
                        <button
                          type="button"
                          disabled={respondingId === inv.id}
                          onClick={() => handleRespond(inv.id, false, inv.teamName || 'Team')}
                          className="btn btn-sm btn-danger"
                        >
                          Decline
                        </button>
                        <button
                          type="button"
                          disabled={respondingId === inv.id}
                          onClick={() => handleRespond(inv.id, true, inv.teamName || 'Team')}
                          className="btn btn-sm btn-primary"
                        >
                          {respondingId === inv.id ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            'Accept'
                          )}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </AppCard>
          </div>

          {/* Right: Primary Onboarding Actions */}
          <div className="md:col-span-6">
            <AppCard>
              <div className="text-center space-y-3 py-2">
                <div className="w-14 h-14 rounded-[14px] bg-[var(--accent-soft)] border border-[var(--border-subtle)] text-[var(--accent)] flex items-center justify-center mx-auto">
                  <Users className="w-7 h-7" strokeWidth={1.6} />
                </div>

                <h2 className="text-[20px] font-medium text-[var(--text-primary)]">
                  Welcome, {firstName}
                </h2>
                <p className="text-[13.5px] text-[var(--text-secondary)] leading-relaxed">
                  Create your own squad as team lead or browse recruiting teams to send a join
                  request.
                </p>

                <div className="space-y-3 pt-3">
                  <button
                    type="button"
                    onClick={() => navigate('/team-formation/create-team')}
                    className="btn btn-primary w-full h-11 text-[13.5px]"
                  >
                    <Plus className="w-4 h-4" strokeWidth={1.6} />
                    <span>Create a team</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/team-formation/browse-teams')}
                    className="btn w-full h-11 text-[13.5px]"
                  >
                    <Search className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.6} />
                    <span>Browse recruiting teams</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('/team-formation/invitations')}
                    className="btn w-full h-11 text-[13.5px]"
                  >
                    <Mail className="w-4 h-4 text-[var(--accent)]" strokeWidth={1.6} />
                    <span>
                      View invitations{invitations.length > 0 ? ` (${invitations.length})` : ''}
                    </span>
                  </button>
                </div>
              </div>
            </AppCard>
          </div>
        </div>
      </div>
    </div>
  );
};
