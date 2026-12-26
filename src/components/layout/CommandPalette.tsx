import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Award,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  Inbox,
  Layers,
  LayoutDashboard,
  LogOut,
  LucideIcon,
  Moon,
  Search,
  ShieldCheck,
  Sparkles,
  Sun,
  TrendingUp,
  User,
  UserPlus,
  Users,
  Vote,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useTheme } from '../../theme/ThemeProvider';
import { isMentorAiFeatureEnabled } from '../../services/mentor-ai.service';
import { NoSearchResultsView } from '../common/StateViews';

interface CommandAction {
  id: string;
  label: string;
  section: string;
  keywords: string;
  icon: LucideIcon;
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({ open, onClose }) => {
  const navigate = useNavigate();
  const { profile, isMentor, isLead, isAdmin, signOut } = useAuth();
  const { team } = useTeam();
  const { bootstrap, isFeatureEnabled } = useBootstrap();
  const { resolvedTheme, toggleTheme } = useTheme();

  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const isLeader = Boolean(
    isLead || (team && profile && team.leaderId === profile.id) || profile?.role === 'TEAM_LEAD'
  );

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setActiveIndex(0);
    // Focus immediately with zero synthetic delay (Cystron Motion #6)
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  const actions = useMemo<CommandAction[]>(() => {
    const go = (path: string) => {
      onClose();
      navigate(path);
    };

    const items: CommandAction[] = [];

    if (isAdmin) {
      items.push({
        id: 'admin-portal',
        label: 'Admin console',
        section: 'Administration',
        keywords: 'admin console mentors teams rubrics policy clusters',
        icon: ShieldCheck,
        onSelect: () => go('/admin'),
      });
    }

    if (isMentor) {
      items.push(
        {
          id: 'mentor-dashboard',
          label: 'Assigned teams',
          section: 'Faculty workspace',
          keywords: 'teams dashboard mentor assigned gantt',
          icon: LayoutDashboard,
          onSelect: () => go('/mentor/dashboard'),
        },
        {
          id: 'mentor-schedule',
          label: 'Appointment scheduler',
          section: 'Faculty workspace',
          keywords: 'schedule queue slots calendar',
          icon: Calendar,
          onSelect: () => go('/mentor/queue-monitor'),
        },
        {
          id: 'mentor-ledger',
          label: 'Official ledger',
          section: 'Faculty workspace',
          keywords: 'ledger attendance records logbook',
          icon: Layers,
          onSelect: () => go('/mentor/ledger'),
        },
        {
          id: 'mentor-triage',
          label: 'Meeting requests',
          section: 'Faculty workspace',
          keywords: 'requests triage appointments reschedule',
          icon: Clock,
          onSelect: () => go('/mentor/triage'),
        },
        {
          id: 'mentor-add-team',
          label: 'Browse & add teams',
          section: 'Faculty workspace',
          keywords: 'add team claim code search',
          icon: UserPlus,
          onSelect: () => go('/mentor/add-team'),
        }
      );

      if (isMentorAiFeatureEnabled() && isFeatureEnabled('ai_chat', true)) {
        items.push({
          id: 'mentor-ai',
          label: 'AI command assistant',
          section: 'Faculty workspace',
          keywords: 'ai assistant chat export marks summary',
          icon: Sparkles,
          onSelect: () => go('/mentor/ai-assistant'),
        });
      }
    } else if (!isAdmin) {
      items.push(
        {
          id: 'student-dashboard',
          label: 'Dashboard overview',
          section: 'Workspace',
          keywords: 'dashboard home overview progress',
          icon: LayoutDashboard,
          onSelect: () => go(isLeader ? '/lead/dashboard' : '/student/dashboard'),
        },
        {
          id: 'student-team',
          label: 'Team workspace',
          section: 'Workspace',
          keywords: 'team members mentor code',
          icon: Users,
          onSelect: () => go('/student/team-info'),
        },
        {
          id: 'student-contributions',
          label: 'Contributions & proof',
          section: 'Workspace',
          keywords: 'contributions proof deliverable upload',
          icon: CheckCircle2,
          onSelect: () => go('/student/contributions'),
        },
        {
          id: 'student-meeting',
          label: 'Consultations & schedule',
          section: 'Workspace',
          keywords: 'meetings consultations book slot',
          icon: Calendar,
          onSelect: () => go('/student/meeting'),
        },
        {
          id: 'student-ledger',
          label: 'Official entry ledger',
          section: 'Workspace',
          keywords: 'ledger attendance notes',
          icon: Layers,
          onSelect: () => go('/student/ledger'),
        },
        {
          id: 'student-votes',
          label: 'Peer reviews',
          section: 'Workspace',
          keywords: 'peer vote review leader',
          icon: Vote,
          onSelect: () => go('/student/leader-votes'),
        }
      );

      if (isLeader) {
        items.push(
          {
            id: 'lead-review',
            label: 'Review submissions',
            section: 'Lead actions',
            keywords: 'approve reject verify deliverable',
            icon: FileText,
            onSelect: () => go('/lead/review'),
          },
          {
            id: 'lead-progress',
            label: 'Progress tracking',
            section: 'Lead actions',
            keywords: 'progress milestone status project',
            icon: TrendingUp,
            onSelect: () => go('/lead/progress'),
          },
          {
            id: 'lead-requests',
            label: 'Join requests',
            section: 'Lead actions',
            keywords: 'join requests accept student',
            icon: Inbox,
            onSelect: () => go('/lead/join-requests'),
          },
          {
            id: 'lead-invite',
            label: 'Invite candidates',
            section: 'Lead actions',
            keywords: 'invite recruit student browse',
            icon: UserPlus,
            onSelect: () => go('/team-formation/browse-students?isRecruitingMode=true'),
          },
          {
            id: 'lead-mentor',
            label: 'Find mentor',
            section: 'Lead actions',
            keywords: 'find mentor department request faculty',
            icon: Award,
            onSelect: () => go('/lead/browse-mentors'),
          }
        );
      }
    }

    items.push(
      {
        id: 'profile',
        label: 'Profile settings',
        section: 'Account',
        keywords: 'profile settings account password export delete',
        icon: User,
        onSelect: () => go('/profile/edit'),
      },
      {
        id: 'theme-toggle',
        label: resolvedTheme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        section: 'Account',
        keywords: 'theme dark light appearance mode',
        icon: resolvedTheme === 'dark' ? Sun : Moon,
        onSelect: () => {
          toggleTheme();
          onClose();
        },
      },
      {
        id: 'manual',
        label: 'User manual',
        section: 'Help',
        keywords: 'manual guide help docs',
        icon: BookOpen,
        onSelect: () => go('/manual'),
      },
      {
        id: 'privacy',
        label: 'Privacy policy',
        section: 'Help',
        keywords: 'privacy policy data',
        icon: ShieldCheck,
        onSelect: () => go('/privacy'),
      },
      {
        id: 'sign-out',
        label: 'Sign out',
        section: 'Account',
        keywords: 'logout sign out',
        icon: LogOut,
        onSelect: async () => {
          onClose();
          await signOut();
          navigate('/login');
        },
      }
    );

    return items;
  }, [
    isAdmin,
    isMentor,
    isLeader,
    isFeatureEnabled,
    resolvedTheme,
    toggleTheme,
    navigate,
    onClose,
    signOut,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return actions;
    return actions.filter(
      (a) =>
        a.label.toLowerCase().includes(q) ||
        a.section.toLowerCase().includes(q) ||
        a.keywords.toLowerCase().includes(q)
    );
  }, [actions, query]);

  const actionCandidates = useMemo(() => actions.map((a) => a.label), [actions]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((prev) =>
          filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter' && filtered[activeIndex]) {
        e.preventDefault();
        filtered[activeIndex].onSelect();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, filtered, activeIndex, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[12vh] px-4 bg-slate-950/45"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Quick navigation command palette"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[540px] rounded-[14px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] shadow-[var(--shadow-modal)] overflow-hidden"
      >
        <div className="flex items-center gap-3 px-4 h-12 border-b border-[var(--border-subtle)]">
          <Search className="w-4 h-4 text-[var(--text-muted)] shrink-0" strokeWidth={1.6} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={`Search ${bootstrap.name || 'TrackMent'} routes and actions...`}
            className="flex-1 bg-transparent text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-placeholder)] focus:outline-none"
          />
          <kbd className="hidden sm:inline-flex items-center px-1.5 py-0.5 text-[11px] font-mono rounded-[6px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-[var(--text-muted)]">
            Esc
          </kbd>
        </div>

        <div className="max-h-[340px] overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <NoSearchResultsView
              query={query}
              candidates={actionCandidates}
              onApplySuggestion={(s) => setQuery(s)}
              onReset={() => setQuery('')}
            />
          ) : (
            <div className="space-y-0.5">
              {filtered.map((item, idx) => {
                const Icon = item.icon;
                const active = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={item.onSelect}
                    className={`w-full px-3 py-2 rounded-[8px] flex items-center justify-between gap-3 text-left transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-primary)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                        }`}
                        strokeWidth={1.6}
                      />
                      <span className="text-[13.5px] font-medium truncate">{item.label}</span>
                    </span>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                      {item.section}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
