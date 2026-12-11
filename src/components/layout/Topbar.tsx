import React, { useState, useRef, useEffect, useCallback } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Menu, Bell, LogOut, Copy, Check, ChevronRight, User, BookOpen, ShieldCheck, Clock, Users } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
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
}

export const Topbar: React.FC<TopbarProps> = ({ onToggleSidebar }) => {
  const { profile, isMentor, isLead, signOut } = useAuth();
  const { team: currentTeam } = useTeam();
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
            title: `Mentorship Request: ${r.teamName || `Team #${r.teamId}`}`,
            subtitle: r.projectTitle || 'Tap to review on Mentor Dashboard',
            to: '/mentor/dashboard',
            badge: 'Request',
          });
        }
        for (const a of pendingApts) {
          items.push({
            id: `apt_${a.id}`,
            title: `Meeting Request: ${a.teamName || `Team #${a.teamId}`}`,
            subtitle: a.agenda || 'Pending appointment review',
            to: '/mentor/triage',
            badge: a.status === 'RESCHEDULED' ? 'Rescheduled' : 'Slot',
          });
        }
      } else {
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
            title: `Leadership Transfer: ${t.teamName || `Team #${t.teamId}`}`,
            subtitle: `From ${t.fromUserName || 'Team Lead'}`,
            to: '/team-formation/invitations',
            badge: 'Transfer',
          });
        }
        for (const inv of invites) {
          items.push({
            id: `inv_${inv.id}`,
            title: `Team Invitation: ${inv.teamName || `Team #${inv.teamId}`}`,
            subtitle: inv.leaderName ? `Invited by ${inv.leaderName}` : 'Pending team invite',
            to: '/team-formation/invitations',
            badge: 'Invite',
          });
        }
        for (const jr of joinReqs) {
          items.push({
            id: `jr_${jr.id}`,
            title: `Join Request: ${jr.studentName || 'Student'}`,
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
  }, [profile?.id, isMentor, isLeader, currentTeam]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications, location.pathname]);

  // Close popovers on click outside or Escape key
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

  const roleLabel = isMentor ? 'MENTOR' : isLeader ? 'TEAM LEAD' : 'STUDENT';
  const roleBadgeStyle = isMentor
    ? 'bg-[#EFF6FF] text-[#1D63ED] border border-[#BFDBFE]'
    : isLeader
    ? 'bg-[#FEF3C7] text-[#B45309] border border-[#FDE68A]'
    : 'bg-[#ECFDF5] text-[#15803D] border border-[#A7F3D0]';

  const portalName = isMentor ? 'Faculty Portal' : 'Student Portal';

  const getPageTitle = () => {
    const p = location.pathname;
    if (p.includes('/dashboard')) return 'Dashboard';
    if (p.includes('/contributions')) return 'Contributions & Proof';
    if (p.includes('/submissions')) return 'Submissions Queue';
    if (p.includes('/meeting') || p.includes('/meetings')) return 'Consultations & Schedule';
    if (p.includes('/team-info')) return 'Team Workspace';
    if (p.includes('/leader-votes') || p.includes('/democratic-review')) return 'Peer Reviews';
    if (p.includes('/browse-teams')) return 'Browse Teams';
    if (p.includes('/browse-mentors')) return 'Find Mentor';
    if (p.includes('/recruit-students') || p.includes('/browse-students')) return 'Invite Candidates';
    if (p.includes('/create-team')) return 'Create Team';
    if (p.includes('/before-team')) return 'Team Formation';
    if (p.includes('/invitations')) return 'Invitations';
    if (p.includes('/join-requests')) return 'Join Requests';
    if (p.includes('/review')) return 'Review Submissions';
    if (p.includes('/progress')) return 'Progress Tracking';
    if (p.includes('/triage')) return 'Meeting Requests';
    if (p.includes('/queue-monitor')) return 'Appointment Scheduler';
    if (p.includes('/ledger')) return 'Official Ledger';
    if (p.includes('/add-team')) return 'Browse & Add Teams';
    if (p.includes('/ai-assistant')) return 'AI CommandBot';
    if (p.includes('/profile/edit') || p.includes('/edit')) return 'Profile Settings';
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
    <header className="h-14 frosted-chrome border-b border-[#D6E4EE] px-4 md:px-7 flex items-center justify-between sticky top-0 z-40 bg-white/95 backdrop-blur-md">
      {/* Left: Mobile Menu Toggle & Breadcrumbs */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="Toggle navigation menu"
          className="md:hidden w-8 h-8 rounded-lg border border-[#D6E4EE] bg-white flex items-center justify-center text-[#0A2540] hover:bg-slate-50 transition-colors shrink-0"
        >
          <Menu className="w-4 h-4" />
        </button>

        {/* Dynamic Breadcrumbs */}
        <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-slate-500 font-medium truncate">
          <span className="text-slate-400 hidden sm:inline">TrackMent</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-300 hidden sm:inline shrink-0" />
          <span className="text-slate-500 hidden sm:inline">{portalName}</span>
          <ChevronRight className="w-3.5 h-3.5 text-slate-300 hidden sm:inline shrink-0" />
          <span className="font-bold text-[#0A2540] truncate">{getPageTitle()}</span>
        </nav>
      </div>

      {/* Right: Team/Context Pill, Role Badge, Notifications, User Chip */}
      <div className="flex items-center gap-2.5 shrink-0">
        {/* Team Code / Context Pill (for students and leads) */}
        {!isMentor && Boolean(teamCode) && (
          <button
            type="button"
            onClick={copyTeamCode}
            title="Click to copy team code"
            className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-[11px] font-mono font-bold text-[#0A2540] transition-colors"
          >
            <span>{teamCode}</span>
            {copiedCode ? (
              <Check className="w-3 h-3 text-[#15803D]" />
            ) : (
              <Copy className="w-3 h-3 text-slate-400" />
            )}
          </button>
        )}

        {/* Mentor Department Context Pill */}
        {isMentor && profile?.department && (
          <div className="hidden sm:inline-flex items-center px-2.5 py-1 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] text-[11px] font-semibold text-[#1D63ED]">
            {profile.department}
          </div>
        )}

        {/* Role Badge */}
        <span
          className={`px-2.5 py-0.5 rounded-md text-[10px] font-bold tracking-wide uppercase ${roleBadgeStyle}`}
        >
          {roleLabel}
        </span>

        {/* Theme Switcher */}
        <ThemeToggle />

        {/* Notifications Popover */}
        <div className="relative" ref={notifRef}>
          <button
            type="button"
            onClick={() => {
              const next = !notificationsOpen;
              setNotificationsOpen(next);
              setProfileOpen(false);
              if (next) loadNotifications();
            }}
            aria-label={`Notifications (${notifications.length} unread)`}
            aria-haspopup="menu"
            aria-expanded={notificationsOpen}
            className="relative w-8 h-8 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-colors shadow-2xs"
          >
            <Bell className="w-4 h-4" />
            {notifications.length > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-[#BE123C] text-white text-[9px] font-bold flex items-center justify-center">
                {notifications.length > 9 ? '9+' : notifications.length}
              </span>
            )}
          </button>

          {notificationsOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-80 bg-white border border-[#D6E4EE] rounded-xl shadow-lg z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100"
            >
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <span className="text-xs font-bold text-[#0A2540]">
                  Notifications {notifications.length > 0 ? `(${notifications.length})` : ''}
                </span>
                {!isMentor && (
                  <button
                    type="button"
                    onClick={() => {
                      setNotificationsOpen(false);
                      navigate('/team-formation/invitations');
                    }}
                    className="text-[11px] font-semibold text-[#1D63ED] hover:underline"
                  >
                    View Invitations
                  </button>
                )}
              </div>
              {notifLoading && notifications.length === 0 ? (
                <div className="px-4 py-8 text-center text-xs text-slate-400">Checking updates...</div>
              ) : notifications.length === 0 ? (
                <div className="px-4 py-8 text-center">
                  <Bell className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                  <p className="text-xs font-semibold text-[#0A2540]">You're all caught up</p>
                  <p className="text-[11px] text-slate-400 mt-1">
                    No pending requests or invitations right now.
                  </p>
                </div>
              ) : (
                <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
                  {notifications.map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setNotificationsOpen(false);
                        navigate(n.to);
                      }}
                      className="w-full px-4 py-2.5 text-left hover:bg-slate-50 transition-colors flex items-start justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-[#0A2540] truncate">{n.title}</div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">{n.subtitle}</div>
                      </div>
                      {n.badge && (
                        <span className="shrink-0 px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10px] font-bold">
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

        {/* User Profile Chip & Popover */}
        <div className="relative" ref={profileRef}>
          <button
            type="button"
            onClick={() => {
              setProfileOpen((prev) => !prev);
              setNotificationsOpen(false);
            }}
            aria-haspopup="menu"
            aria-expanded={profileOpen}
            className="h-8 px-2 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 flex items-center gap-2 transition-colors shadow-2xs"
          >
            <span className="w-5 h-5 rounded-md bg-[#0F4C81] text-white text-[10px] font-bold flex items-center justify-center">
              {getInitials(profile?.fullName)}
            </span>
            <span className="hidden sm:inline text-xs font-semibold text-[#0A2540] max-w-[110px] truncate">
              {profile?.fullName || 'User'}
            </span>
          </button>

          {profileOpen && (
            <div
              role="menu"
              className="absolute right-0 mt-2 w-64 bg-white border border-[#D6E4EE] rounded-xl shadow-lg z-50 overflow-hidden animate-in fade-in zoom-in-95 duration-100"
            >
              <div className="px-4 py-3 border-b border-slate-100">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#0A2540] truncate">
                    {profile?.fullName || 'User Profile'}
                  </span>
                  <span className={`px-1.5 py-0.5 rounded text-[9.5px] font-bold shrink-0 ${roleBadgeStyle}`}>
                    {roleLabel}
                  </span>
                </div>
                <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                  {profile?.usn || profile?.facultyCode || (isMentor ? 'Faculty' : 'Student')}
                </div>
                <div className="text-[11px] text-slate-400 truncate mt-0.5">
                  {profile?.email || ''}
                </div>
              </div>

              <div className="p-1.5 space-y-0.5 text-xs">
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    navigate('/profile/edit');
                    setProfileOpen(false);
                  }}
                  className="w-full px-3 py-2 rounded-lg text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <User className="w-3.5 h-3.5 text-slate-400" />
                  <span>Profile Settings</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    navigate('/manual');
                    setProfileOpen(false);
                  }}
                  className="w-full px-3 py-2 rounded-lg text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <BookOpen className="w-3.5 h-3.5 text-slate-400" />
                  <span>User Manual</span>
                </button>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    navigate('/privacy');
                    setProfileOpen(false);
                  }}
                  className="w-full px-3 py-2 rounded-lg text-left font-medium text-slate-700 hover:bg-slate-50 flex items-center gap-2"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-slate-400" />
                  <span>Privacy Policy</span>
                </button>

                {!isMentor && Boolean(teamCode) && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      copyTeamCode();
                      setProfileOpen(false);
                    }}
                    className="w-full px-3 py-2 rounded-lg text-left font-semibold text-[#1D63ED] hover:bg-[#EFF6FF] flex items-center gap-2"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copy Team Code ({teamCode})</span>
                  </button>
                )}

                <div className="pt-1 border-t border-slate-100">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      setProfileOpen(false);
                      await signOut();
                      showToast('Logged out.', 'info');
                      navigate('/login');
                    }}
                    className="w-full px-3 py-2 rounded-lg text-left font-medium text-rose-600 hover:bg-rose-50 flex items-center gap-2"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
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
