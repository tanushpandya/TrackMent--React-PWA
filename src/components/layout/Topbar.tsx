import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  LogOut,
  Menu,
  Search,
  ShieldCheck,
  User,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import { TeamService } from '../../services/team.service';
import { AppointmentService } from '../../services/appointment.service';
import { ThemeToggle } from '../common/ThemeToggle';

interface TopbarNotificationItem {
  id: string;
  title: string;
  subtitle: string;
  to: string;
  badge?: string;
}

interface TopbarProps {
  onToggleSidebar: () => void;
  onOpenCommandPalette?: () => void;
}

export const Topbar: React.FC<TopbarProps> = ({
  onToggleSidebar,
  onOpenCommandPalette,
}) => {
  const { profile, isMentor, isLead, isAdmin, signOut } = useAuth();
  const { team: currentTeam } = useTeam();
  const { bootstrap } = useBootstrap();
  const navigate = useNavigate();
  const location = useLocation();
  const { showToast } = useToast();

  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [notifications, setNotifications] = useState<TopbarNotificationItem[]>([]);
  const [notifLoading, setNotifLoading] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  const isLeader = Boolean(
    isLead || (currentTeam && profile && currentTeam.leaderId === profile.id) || profile?.role === 'TEAM_LEAD'
  );

  const loadNotifications = useCallback(async () => {
    if (!profile?.id) return;
    setNotifLoading(true);
    try {
      const items: TopbarNotificationItem[] = [];
      if (isMentor) {
        const [mentorReqs, pendingApts] = await Promise.all([
          TeamService.fetchIncomingMentorRequests(profile.id).catch(() => []),
          AppointmentService.fetchPendingForMentor(profile.id).catch(() => []),
        ]);
        for (const r of mentorReqs) {
          items.push({
            id: `mr_${r.id}`,
            title: `Mentorship request: ${r.teamName || `Team #${r.teamId}`}`,
            subtitle: r.projectTitle || 'Open Mentor Dashboard to respond',
            to: '/mentor/dashboard',
            badge: 'Request',
          });
        }
        for (const a of pendingApts) {
          items.push({
            id: `apt_${a.id}`,
            title: `Meeting request: ${a.teamName || `Team #${a.teamId}`}`,
            subtitle: a.agenda || 'Pending appointment review',
            to: '/mentor/triage',
            badge: a.status === 'RESCHEDULED' ? 'Rescheduled' : 'Slot',
          });
        }
      } else if (!isAdmin) {
        const [transfers, invites, joinReqs] = await Promise.all([
          TeamService.fetchIncomingLeadTransfers(profile.id).catch(() => []),
          TeamService.fetchTeamInvitations(profile.id).catch(() => []),
          isLeader && currentTeam
            ? TeamService.fetchJoinRequests(currentTeam.id, true).catch(() => [])
            : Promise.resolve([]),
        ]);
        for (const t of transfers) {
          items.push({
            id: `lt_${t.id}`,
            title: `Leadership transfer: ${t.teamName || `Team #${t.teamId}`}`,
            subtitle: `From ${t.fromUserName || 'Team lead'}`,
            to: '/team-formation/invitations',
            badge: 'Transfer',
          });
        }
        for (const inv of invites) {
          items.push({
            id: `inv_${inv.id}`,
            title: `Team invitation: ${inv.teamName || `Team #${inv.teamId}`}`,
            subtitle: inv.leaderName ? `Invited by ${inv.leaderName}` : 'Pending team invite',
            to: '/team-formation/invitations',
            badge: 'Invite',
          });
        }
        for (const jr of joinReqs) {
          items.push({
            id: `jr_${jr.id}`,
            title: `Join request: ${jr.studentName || 'Student'}`,
            subtitle: jr.studentUsn || jr.studentBranch || 'Awaiting lead review',
            to: '/lead/join-requests',
            badge: 'Join',
          });
        }
      }
      setNotifications(items);
    } finally {
      setNotifLoading(false);
    }
  }, [profile?.id, isMentor, isAdmin, isLeader, currentTeam]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, location.pathname]);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotificationsOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setNotificationsOpen(false);
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  const getInitials = (name?: string) => {
    if (!name || !name.trim()) return 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return parts[0][0].toUpperCase();
  };

  const roleLabel = isAdmin ? 'Admin' : isMentor ? 'Mentor' : isLeader ? 'Team lead' : 'Student';
  const roleBadgeStyle = isAdmin
    ? 'bg-[var(--surface-subtle)] text-[var(--text-primary)] border border-[var(--border-subtle)]'
    : isMentor
    ? 'bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--border-subtle)]'
    : isLeader
    ? 'bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] border border-[var(--border-subtle)]'
    : 'bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)] border border-[var(--border-subtle)]';

  const portalName = isAdmin
    ? 'Admin console'
    : isMentor
    ? 'Faculty portal'
    : 'Student portal';

  const getPageTitle = () => {
    const p = location.pathname;
    if (p.includes('/admin')) return 'Admin console';
    if (p.includes('/dashboard')) return 'Dashboard';
    if (p.includes('/contributions')) return 'Contributions & proof';
    if (p.includes('/submissions')) return 'Submissions queue';
    if (p.includes('/meeting') || p.includes('/meetings')) return 'Consultations & schedule';
    if (p.includes('/team-info')) return 'Team workspace';
    if (p.includes('/leader-votes') || p.includes('/democratic-review')) return 'Peer reviews';
    if (p.includes('/browse-teams')) return 'Browse teams';
    if (p.includes('/browse-mentors')) return 'Find mentor';
    if (p.includes('/recruit-students') || p.includes('/browse-students')) return 'Invite candidates';
    if (p.includes('/create-team')) return 'Create team';
    if (p.includes('/before-team')) return 'Team formation';
    if (p.includes('/invitations')) return 'Invitations';
    if (p.includes('/join-requests')) return 'Join requests';
    if (p.includes('/review')) return 'Review submissions';
    if (p.includes('/progress')) return 'Progress tracking';
    if (p.includes('/triage')) return 'Meeting requests';
    if (p.includes('/queue-monitor')) return 'Appointment scheduler';
    if (p.includes('/ledger')) return 'Official ledger';
    if (p.includes('/add-team')) return 'Browse & add teams';
    if (p.includes('/ai-assistant')) return 'AI command assistant';
    if (p.includes('/profile/edit') || p.includes('/edit')) return 'Profile settings';
    return 'Overview';
  };

  const teamCode = currentTeam?.teamCode || '';

  const copyTeamCode = async () => {
    if (!teamCode) return;
    try {
      await navigator.clipboard.writeText(teamCode);
      setCopiedCode(true);
      showToast(`Team code ${teamCode} copied.`, 'success');
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      showToast('Failed to copy team code.', 'error');
    }
  };

  return (
    <header className="h-14 border-b border-[var(--border-subtle)] px-4 md:px-7 flex items-center justify-between gap-3 sticky top-0 z-40 bg-[var(--surface-nav)]/95 backdrop-blur-md">
      {/* Left: Mobile drawer button + Desktop breadcrumbs */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Toggle navigation menu"
          className="md:hidden tap-target w-9 h-9 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] flex items-center justify-center text-[var(--text-primary)] active:scale-[0.97] transition-transform shrink-0"
        >
          <Menu className="w-4 h-4" strokeWidth={1.6} />
        </button>

        <nav
          aria-label="Breadcrumb"
          className="flex items-center gap-1.5 text-[12.5px] text-[var(--text-secondary)] truncate"
        >
          <span className="text-[var(--text-muted)] hidden md:inline truncate max-w-[140px]">
            {bootstrap.name || 'TrackMent'}
          </span>
          <ChevronRight
            className="w-3.5 h-3.5 text-[var(--text-muted)] hidden md:inline shrink-0"
            strokeWidth={1.6}
          />
          <span className="text-[var(--text-secondary)] hidden sm:inline shrink-0">
            {portalName}
          </span>
          <ChevronRight
            className="w-3.5 h-3.5 text-[var(--text-muted)] hidden sm:inline shrink-0"
            strokeWidth={1.6}
          />
          <span className="font-medium text-[var(--text-primary)] truncate">
            {getPageTitle()}
          </span>
        </nav>
      </div>

      {/* Right: Command trigger, context badge, theme toggle, notifications, user */}
      <div className="flex items-center gap-2 shrink-0">
        {onOpenCommandPalette && (
          <button
            type="button"
            onClick={onOpenCommandPalette}
            aria-label="Open quick navigation command palette"
            className="hidden lg:inline-flex items-center gap-2 h-8 px-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-subtle)] text-[12px] text-[var(--text-secondary)] transition-colors"
          >
            <Search className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
            <span>Quick jump</span>
            <kbd className="px-1.5 py-0.5 rounded-[4px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[10px] font-mono text-[var(--text-muted)]">
              Ctrl K
            </kbd>
          </button>
        )}

        {!isMentor && !isAdmin && Boolean(teamCode) && (
          <button
            type="button"
            onClick={copyTeamCode}
            title="Copy team code"
            className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-subtle)] text-[11px] font-mono font-medium text-[var(--text-primary)] transition-colors active:scale-[0.97]"
          >
            <span>{teamCode}</span>
            {copiedCode ? (
              <Check className="w-3 h-3 text-[var(--status-confirmed-text)]" strokeWidth={1.8} />
            ) : (
              <Copy className="w-3 h-3 text-[var(--text-muted)]" strokeWidth={1.6} />
            )}
          </button>
        )}

        {isMentor && profile?.department && (
          <span className="hidden lg:inline-flex items-center h-7 px-2.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--accent-soft)] text-[11px] font-medium text-[var(--accent)]">
            {profile.department}
          </span>
        )}

        <span className={`hidden sm:inline-flex items-center h-7 px-2.5 rounded-[6px] text-[11px] font-medium ${roleBadgeStyle}`}>
          {roleLabel}
        </span>

        <ThemeToggle compact />

        {/* Origin-aware Notifications Popover */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => {
              const next = !notificationsOpen;
              setNotificationsOpen(next);
              setProfileOpen(false);
              if (next) loadNotifications();
            }}
            aria-label={`Notifications (${notifications.length} pending)`}
            aria-haspopup="menu"
            aria-expanded={notificationsOpen}
            className="relative tap-target w-8 h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-subtle)] text-[var(--text-secondary)] flex items-center justify-center transition-colors active:scale-[0.97]"
          >
            <Bell className="w-4 h-4" strokeWidth={1.6} />
            {notifications.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[var(--status-danger-text)] text-white text-[9px] font-medium flex items-center justify-center">
                {notifications.length > 9 ? '9+' : notifications.length}
              </span>
            )}
          </button>

          {notificationsOpen && (
            <div
              role="menu"
              style={{ transformOrigin: 'top right' }}
              className="popover-enter absolute right-0 mt-2 w-80 bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-[14px] shadow-[var(--shadow-modal)] z-50 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
                <span className="text-[12.5px] font-medium text-[var(--text-primary)]">
                  Notifications {notifications.length > 0 ? `(${notifications.length})` : ''}
                </span>
                {!isMentor && !isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setNotificationsOpen(false);
                      navigate('/team-formation/invitations');
                    }}
                    className="text-[11.5px] font-medium text-[var(--accent)] hover:underline"
                  >
                    Invitations
                  </button>
                )}
              </div>

              {notifLoading && notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-[var(--text-muted)]">
                  Checking updates...
                </div>
              ) : notifications.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <Bell className="w-5 h-5 text-[var(--text-muted)] mx-auto mb-2" strokeWidth={1.6} />
                  <p className="text-xs font-medium text-[var(--text-primary)]">
                    No pending notifications
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1">
                    Incoming team invitations and meeting updates appear here.
                  </p>
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-[var(--border-subtle)]">
                  {notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNotificationsOpen(false);
                        navigate(n.to);
                      }}
                      className="w-full px-4 py-2.5 text-left hover:bg-[var(--surface-subtle)] transition-colors flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                          {n.title}
                        </div>
                        <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                          {n.subtitle}
                        </div>
                      </div>
                      {n.badge && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded-[4px] bg-[var(--accent-soft)] text-[var(--accent)] text-[10px] font-medium">
                          {n.badge}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Origin-aware Profile Popover */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => {
              setProfileOpen((prev) => !prev);
              setNotificationsOpen(false);
            }}
            aria-haspopup="menu"
            aria-expanded={profileOpen}
            className="tap-target h-8 px-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-subtle)] flex items-center gap-2 transition-colors active:scale-[0.97]"
          >
            <span className="w-5 h-5 rounded-[6px] bg-[var(--accent)] text-white text-[10px] font-medium flex items-center justify-center">
              {getInitials(profile?.fullName)}
            </span>
            <span className="hidden sm:inline text-[12.5px] font-medium text-[var(--text-primary)] max-w-[110px] truncate">
              {profile?.fullName || 'User'}
            </span>
          </button>

          {profileOpen && (
            <div
              role="menu"
              style={{ transformOrigin: 'top right' }}
              className="popover-enter absolute right-0 mt-2 w-64 bg-[var(--surface-elevated)] border border-[var(--border-subtle)] rounded-[14px] shadow-[var(--shadow-modal)] z-50 overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-[var(--border-subtle)]">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                    {profile?.fullName || 'User profile'}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded-[4px] text-[10px] font-medium shrink-0 ${roleBadgeStyle}`}>
                    {roleLabel}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-[var(--text-secondary)] mt-0.5">
                  {profile?.usn || profile?.facultyCode || (isMentor ? 'Faculty' : 'Student')}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                  {profile?.email || ''}
                </div>
              </div>

              <div className="p-1.5 space-y-0.5 text-[12.5px]">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    navigate('/profile/edit');
                    setProfileOpen(false);
                  }}
                  className="w-full px-3 py-2 rounded-[8px] text-left font-normal text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] flex items-center gap-2"
                >
                  <User className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
                  <span>Profile settings</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    navigate('/manual');
                    setProfileOpen(false);
                  }}
                  className="w-full px-3 py-2 rounded-[8px] text-left font-normal text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] flex items-center gap-2"
                >
                  <BookOpen className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
                  <span>User manual</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    navigate('/privacy');
                    setProfileOpen(false);
                  }}
                  className="w-full px-3 py-2 rounded-[8px] text-left font-normal text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] flex items-center gap-2"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
                  <span>Privacy policy</span>
                </button>

                {!isMentor && !isAdmin && Boolean(teamCode) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      copyTeamCode();
                      setProfileOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-[8px] text-left font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] flex items-center gap-2"
                  >
                    <Copy className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>Copy team code ({teamCode})</span>
                  </button>
                )}

                <div className="pt-1 border-t border-[var(--border-subtle)]">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      setProfileOpen(false);
                      await signOut();
                      showToast('Logged out.', 'info');
                      navigate('/login');
                    }}
                    className="w-full px-3 py-2 rounded-[8px] text-left font-medium text-[var(--status-danger-text)] hover:bg-[var(--status-danger-bg)] flex items-center gap-2"
                  >
                    <LogOut className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>Sign out</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
