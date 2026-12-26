import React from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  Award,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Inbox,
  Layers,
  LayoutDashboard,
  LogOut,
  LucideIcon,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  UserPlus,
  Users,
  Vote,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import { isMentorAiFeatureEnabled } from '../../services/mentor-ai.service';

interface SidebarProps {
  isOpen: boolean;
  onClose: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}

interface NavItemProps {
  to: string;
  label: string;
  icon: LucideIcon;
  onClose: () => void;
  collapsed?: boolean;
  tone?: 'lead' | 'default';
}

const SidebarNavItem: React.FC<NavItemProps> = ({
  to,
  label,
  icon: Icon,
  onClose,
  collapsed = false,
  tone = 'default',
}) => (
  <NavLink
    to={to}
    onClick={onClose}
    title={collapsed ? label : undefined}
    className={({ isActive }) =>
      `w-full min-h-[38px] px-2.5 rounded-[8px] flex items-center ${
        collapsed ? 'justify-center' : 'justify-between gap-2'
      } text-left transition-colors text-[13px] active:scale-[0.98] ${
        isActive
          ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium border border-[var(--border-subtle)]'
          : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] font-normal border border-transparent'
      }`
    }
  >
    {({ isActive }) => (
      <span className={`flex items-center ${collapsed ? 'justify-center' : 'gap-2.5 min-w-0'}`}>
        <Icon
          strokeWidth={1.6}
          className={`w-[17px] h-[17px] shrink-0 ${
            isActive
              ? 'text-[var(--accent)]'
              : tone === 'lead'
              ? 'text-[var(--status-pending-text)]'
              : 'text-[var(--text-muted)]'
          }`}
        />
        {!collapsed && <span className="truncate">{label}</span>}
      </span>
    )}
  </NavLink>
);

export const Sidebar: React.FC<SidebarProps> = ({
  isOpen,
  onClose,
  collapsed = false,
  onToggleCollapse,
}) => {
  const { profile, isMentor, isLead, isAdmin, signOut } = useAuth();
  const { team } = useTeam();
  const { bootstrap, isFeatureEnabled } = useBootstrap();
  const navigate = useNavigate();
  const { showToast } = useToast();

  const isLeader = Boolean(
    isLead || (team && profile && team.leaderId === profile.id) || profile?.role === 'TEAM_LEAD'
  );

  const aiAssistantEnabled =
    isMentor && isMentorAiFeatureEnabled() && isFeatureEnabled('ai_chat', true);

  const getInitials = (name?: string) => {
    if (!name || !name.trim()) return 'U';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    }
    return parts[0][0].toUpperCase();
  };

  return (
    <>
      {/* Mobile Backdrop Overlay */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-950/45 z-40 md:hidden"
        />
      )}

      {/* Desktop Sticky Rail + Mobile Slide Drawer */}
      <aside
        className={`${
          collapsed ? 'md:w-[68px]' : 'md:w-[240px]'
        } w-[240px] h-[100dvh] sticky top-0 border-r border-[var(--border-subtle)] bg-[var(--surface-nav)] flex flex-col z-50 transition-transform duration-200 ease-out ${
          isOpen ? 'translate-x-0 shadow-[var(--shadow-modal)]' : '-translate-x-full md:translate-x-0'
        } fixed md:sticky left-0`}
      >
        {/* Brand Header (56px high aligned with Topbar) */}
        <div
          className={`h-14 border-b border-[var(--border-subtle)] flex items-center shrink-0 ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4 gap-2'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={bootstrap.branding.logoUrl || '/images/trackment_logo.png'}
              alt={bootstrap.name || 'TrackMent'}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/images/trackment_logo.png';
              }}
              className="w-8 h-8 rounded-[8px] object-cover shrink-0 border border-[var(--border-subtle)]"
            />
            {!collapsed && (
              <div className="min-w-0">
                <div className="text-[13.5px] font-medium text-[var(--text-primary)] tracking-tight leading-none truncate">
                  {bootstrap.name || 'TrackMent'}
                </div>
                <div className="text-[11px] text-[var(--text-muted)] mt-1 truncate leading-none">
                  {bootstrap.branding.portalSubtitle || 'Academic project workspace'}
                </div>
              </div>
            )}
          </div>

          {onToggleCollapse && (
            <button
              type="button"
              onClick={onToggleCollapse}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className="hidden md:inline-flex items-center justify-center w-7 h-7 rounded-[6px] text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition-colors shrink-0"
            >
              {collapsed ? (
                <PanelLeftOpen className="w-4 h-4" strokeWidth={1.6} />
              ) : (
                <PanelLeftClose className="w-4 h-4" strokeWidth={1.6} />
              )}
            </button>
          )}
        </div>

        {/* Navigation Groups */}
        <nav aria-label="Primary navigation" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-5">
          {isAdmin && (
            <div className="space-y-1">
              {!collapsed && (
                <div className="px-2 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                  Administration
                </div>
              )}
              <SidebarNavItem
                to="/admin"
                label="Admin console"
                icon={ShieldCheck}
                onClose={onClose}
                collapsed={collapsed}
              />
            </div>
          )}

          {isMentor && (
            <div className="space-y-1">
              {!collapsed && (
                <div className="px-2 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                  Faculty workspace
                </div>
              )}
              <SidebarNavItem
                to="/mentor/dashboard"
                label="Assigned teams"
                icon={LayoutDashboard}
                onClose={onClose}
                collapsed={collapsed}
              />
              <SidebarNavItem
                to="/mentor/queue-monitor"
                label="Appointment scheduler"
                icon={Calendar}
                onClose={onClose}
                collapsed={collapsed}
              />
              <SidebarNavItem
                to="/mentor/ledger"
                label="Official ledger"
                icon={Layers}
                onClose={onClose}
                collapsed={collapsed}
              />
              <SidebarNavItem
                to="/mentor/triage"
                label="Meeting requests"
                icon={Clock}
                onClose={onClose}
                collapsed={collapsed}
              />
              <SidebarNavItem
                to="/mentor/add-team"
                label="Browse & add teams"
                icon={UserPlus}
                onClose={onClose}
                collapsed={collapsed}
              />
              {aiAssistantEnabled && (
                <SidebarNavItem
                  to="/mentor/ai-assistant"
                  label="AI command bot"
                  icon={Sparkles}
                  onClose={onClose}
                  collapsed={collapsed}
                />
              )}
            </div>
          )}

          {!isMentor && !isAdmin && (
            <div className="space-y-4">
              <div className="space-y-1">
                {!collapsed && (
                  <div className="px-2 pb-1 text-[11px] font-medium text-[var(--text-muted)]">
                    Workspace
                  </div>
                )}
                <SidebarNavItem
                  to={isLeader ? '/lead/dashboard' : '/student/dashboard'}
                  label="Dashboard"
                  icon={LayoutDashboard}
                  onClose={onClose}
                  collapsed={collapsed}
                />
                <SidebarNavItem
                  to="/student/team-info"
                  label="Team workspace"
                  icon={Users}
                  onClose={onClose}
                  collapsed={collapsed}
                />
                <SidebarNavItem
                  to="/student/contributions"
                  label="Contributions & proof"
                  icon={CheckCircle2}
                  onClose={onClose}
                  collapsed={collapsed}
                />
                <SidebarNavItem
                  to="/student/meeting"
                  label="Consultations & schedule"
                  icon={Calendar}
                  onClose={onClose}
                  collapsed={collapsed}
                />
                <SidebarNavItem
                  to="/student/ledger"
                  label="Official entry ledger"
                  icon={Layers}
                  onClose={onClose}
                  collapsed={collapsed}
                />
                <SidebarNavItem
                  to="/student/leader-votes"
                  label="Peer reviews"
                  icon={Vote}
                  onClose={onClose}
                  collapsed={collapsed}
                />
              </div>

              {isLeader && (
                <div className="space-y-1 pt-3 border-t border-[var(--border-subtle)]">
                  {!collapsed && (
                    <div className="px-2 pb-1 text-[11px] font-medium text-[var(--status-pending-text)] flex items-center justify-between">
                      <span>Lead controls</span>
                      <span className="px-1.5 py-0.5 rounded-[4px] bg-[var(--status-pending-bg)] text-[var(--status-pending-text)] text-[10px] font-medium">
                        Lead
                      </span>
                    </div>
                  )}
                  <SidebarNavItem
                    to="/lead/review"
                    label="Review submissions"
                    icon={FileText}
                    onClose={onClose}
                    collapsed={collapsed}
                    tone="lead"
                  />
                  <SidebarNavItem
                    to="/lead/progress"
                    label="Progress tracking"
                    icon={TrendingUp}
                    onClose={onClose}
                    collapsed={collapsed}
                    tone="lead"
                  />
                  <SidebarNavItem
                    to="/lead/join-requests"
                    label="Join requests"
                    icon={Inbox}
                    onClose={onClose}
                    collapsed={collapsed}
                    tone="lead"
                  />
                  <SidebarNavItem
                    to="/team-formation/browse-students?isRecruitingMode=true"
                    label="Invite candidates"
                    icon={UserPlus}
                    onClose={onClose}
                    collapsed={collapsed}
                    tone="lead"
                  />
                  <SidebarNavItem
                    to="/lead/browse-mentors"
                    label="Find mentor"
                    icon={Award}
                    onClose={onClose}
                    collapsed={collapsed}
                    tone="lead"
                  />
                </div>
              )}
            </div>
          )}
        </nav>

        {/* Bottom User Card & Quick Profile */}
        <div
          className={`p-3 border-t border-[var(--border-subtle)] shrink-0 bg-[var(--surface-elevated)] flex items-center ${
            collapsed ? 'justify-center' : 'justify-between gap-2'
          }`}
        >
          {!collapsed && (
            <button
              type="button"
              onClick={() => {
                onClose();
                navigate('/profile/edit');
              }}
              className="flex items-center gap-2.5 min-w-0 flex-1 text-left rounded-[8px] p-1 -m-1 hover:bg-[var(--surface-subtle)] transition-colors"
            >
              <div className="w-8 h-8 rounded-[8px] bg-[var(--accent)] text-white flex items-center justify-center font-medium text-xs shrink-0">
                {getInitials(profile?.fullName)}
              </div>
              <div className="min-w-0">
                <div className="text-[12.5px] font-medium text-[var(--text-primary)] truncate">
                  {profile?.fullName || 'User'}
                </div>
                <div className="text-[11px] font-mono text-[var(--text-muted)] truncate">
                  {profile?.usn || profile?.facultyCode || (isMentor ? 'Faculty' : 'Member')}
                </div>
              </div>
            </button>
          )}

          <button
            type="button"
            onClick={async () => {
              onClose();
              await signOut();
              showToast('Logged out.', 'info');
              navigate('/login');
            }}
            title="Sign out"
            aria-label="Sign out"
            className="w-8 h-8 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--status-danger-bg)] hover:text-[var(--status-danger-text)] text-[var(--text-muted)] flex items-center justify-center transition-colors shrink-0 tap-target"
          >
            <LogOut className="w-3.5 h-3.5" strokeWidth={1.6} />
          </button>
        </div>
      </aside>
    </>
  );
};
