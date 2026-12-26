import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Layers,
  LayoutDashboard,
  User,
  Users,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';

export const MobileTabs: React.FC = () => {
  const { profile, isMentor, isLead, isAdmin } = useAuth();
  const { team } = useTeam();

  if (isAdmin) return null;

  const isLeader = Boolean(
    isLead || (team && profile && team.leaderId === profile.id) || profile?.role === 'TEAM_LEAD'
  );

  // Strictly capped at 5 primary mobile tabs (Flutter ScaffoldWithNavBar parity & Fitts 44px targets)
  const getTabs = () => {
    if (isMentor) {
      return [
        { label: 'Teams', to: '/mentor/dashboard', icon: LayoutDashboard },
        { label: 'Schedule', to: '/mentor/queue-monitor', icon: Calendar },
        { label: 'Requests', to: '/mentor/triage', icon: Clock },
        { label: 'Ledger', to: '/mentor/ledger', icon: Layers },
        { label: 'Profile', to: '/profile/edit', icon: User },
      ];
    }
    if (isLeader) {
      return [
        { label: 'Dashboard', to: '/lead/dashboard', icon: LayoutDashboard },
        { label: 'Review', to: '/lead/review', icon: FileText },
        { label: 'Team', to: '/student/team-info', icon: Users },
        { label: 'Schedule', to: '/student/meeting', icon: Calendar },
        { label: 'Profile', to: '/profile/edit', icon: User },
      ];
    }
    return [
      { label: 'Dashboard', to: '/student/dashboard', icon: LayoutDashboard },
      { label: 'Proof', to: '/student/contributions', icon: CheckCircle2 },
      { label: 'Schedule', to: '/student/meeting', icon: Calendar },
      { label: 'Team', to: '/student/team-info', icon: Users },
      { label: 'Profile', to: '/profile/edit', icon: User },
    ];
  };

  const tabs = getTabs();

  return (
    <nav
      aria-label="Mobile navigation"
      className="md:hidden fixed bottom-0 left-0 right-0 flex items-center justify-around px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-[var(--surface-nav)]/95 border-t border-[var(--border-subtle)] backdrop-blur-md z-40"
    >
      {tabs.map((tab) => {
        const Icon = tab.icon;
        return (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              `min-h-[44px] min-w-[56px] flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-[8px] text-[10.5px] font-medium transition-colors active:scale-[0.97] ${
                isActive
                  ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                  : 'text-[var(--text-secondary)]'
              }`
            }
          >
            <Icon className="w-[18px] h-[18px]" strokeWidth={1.6} />
            <span>{tab.label}</span>
          </NavLink>
        );
      })}
    </nav>
  );
};
