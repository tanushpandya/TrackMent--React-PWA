import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  DndContext,
  DragEndEvent,
  DragOverlay,
  DragStartEvent,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  AlertTriangle,
  ArrowDownUp,
  Bell,
  Download,
  FileSpreadsheet,
  FolderArchive,
  GripVertical,
  History,
  Layers,
  LayoutGrid,
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Sliders,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { NoSearchResultsView, SkeletonDashboard } from '../../components/common/StateViews';
import { RollNumber, SearchExpandBar } from '../../components/common/MotionPrimitives';
import { AdminService } from '../../services/admin.service';
import {
  AdminFilterState,
  AdminMentorOption,
  AdminOverviewData,
  AdminProjectGroupModel,
  AdminSortField,
  AdminStatusFilter,
  AdminTeamRow,
  CohortPolicyModel,
} from '../../types/admin';
import { formatUserError } from '../../utils/errorSanitizer';
import {
  buildStandardAdminSheet,
  downloadAdminCsv,
  downloadAdminExcel,
} from '../../utils/adminExport';
import { ActivityLogDrawer } from './ActivityLogDrawer';
import { SendReminderDialog } from './SendReminderDialog';
import { ReassignMentorDialog } from './ReassignMentorDialog';
import { TeamOverviewDrawer } from './TeamOverviewDrawer';
import { AdminGroupingView } from './AdminGroupingView';
import { AdminGroupsDialog } from './AdminGroupsDialog';
import { AdminEvaluationConfigPanel } from './AdminEvaluationConfigPanel';
import { AdminPolicyRulesPanel } from './AdminPolicyRulesPanel';
import { IdeaClustersPanel } from '../../components/admin/IdeaClustersPanel';
import { AdminBulkImportDialog } from './AdminBulkImportDialog';
import { AdminCustomExportDialog } from './AdminCustomExportDialog';

type AdminTab = 'mentors_hub' | 'all_teams' | 'phases_rubrics' | 'policy_rules' | 'idea_clusters';

const UNASSIGNED_DROP_ID = 'mentor-drop::UNASSIGNED';

interface DraggableTeamCardProps {
  team: AdminTeamRow;
  onInspect: (team: AdminTeamRow) => void;
  onReassignClick: (team: AdminTeamRow) => void;
}

const DraggableTeamCard: React.FC<DraggableTeamCardProps> = ({
  team,
  onInspect,
  onReassignClick,
}) => {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `team::${team.teamId}`,
    data: { team },
  });

  const missingCount = [team.phase1Marks, team.phase2Marks, team.phase3Marks].filter(
    (m) => m === null
  ).length;

  return (
    <div
      ref={setNodeRef}
      onClick={() => onInspect(team)}
      className={`rounded-xl border p-3 bg-white dark:bg-[#132234] cursor-pointer transition-all space-y-2 ${
        isDragging
          ? 'opacity-40 border-[#0B4D88]'
          : 'border-[#D6E4EE] hover:border-[#0B4D88]'
      }`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-1.5 min-w-0">
          <button
            type="button"
            aria-label={`Drag ${team.teamName} to reassign mentor`}
            onClick={(e) => e.stopPropagation()}
            {...attributes}
            {...listeners}
            className="mt-0.5 p-0.5 rounded text-slate-400 hover:text-[#0B4D88] cursor-grab active:cursor-grabbing shrink-0"
          >
            <GripVertical className="w-3.5 h-3.5" />
          </button>
          <div className="min-w-0">
            <div className="text-xs font-bold text-[#0A2540] dark:text-[#E7F0F7] truncate">
              {team.teamName}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              {team.branch || 'Unassigned'}
              {team.semester != null ? ` · Sem ${team.semester}` : ''}
              {team.batch != null ? ` · ${team.batch}` : ''}
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReassignClick(team);
          }}
          className="px-2 py-0.5 rounded border border-[#D6E4EE] hover:border-[#0B4D88] text-[10.5px] font-semibold text-[#0B4D88] shrink-0"
        >
          Reassign
        </button>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px] font-mono">
        <span className="text-slate-500">
          {team.members.length} mem
          {missingCount > 0 ? ` · ${missingCount} missing` : ''}
        </span>
        <span className="font-bold text-[#0B4D88]">Total: {team.totalMarks}</span>
      </div>
    </div>
  );
};

interface MentorDropContainerProps {
  dropId: string;
  title: string;
  subtitle: string;
  badgeText: string;
  isUnassigned?: boolean;
  children: React.ReactNode;
}

const MentorDropContainer: React.FC<MentorDropContainerProps> = ({
  dropId,
  title,
  subtitle,
  badgeText,
  isUnassigned = false,
  children,
}) => {
  const { setNodeRef, isOver } = useDroppable({ id: dropId });

  return (
    <div
      ref={setNodeRef}
      className={`surface-card p-4 space-y-3 transition-colors border-2 ${
        isOver
          ? 'border-[#0B4D88] bg-[#EFF6FF]/60'
          : isUnassigned
          ? 'border-[#FECDD3] bg-[#FFF1F2]/30'
          : 'border-transparent'
      }`}
    >
      <div className="flex items-start justify-between gap-2 pb-2 border-b border-slate-100">
        <div className="min-w-0">
          <div className="text-xs font-bold text-[#0A2540] dark:text-[#E7F0F7] truncate">
            {title}
          </div>
          <div className="text-[11px] text-slate-500 truncate">{subtitle}</div>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10.5px] font-bold font-mono shrink-0 ${
            isUnassigned
              ? 'bg-[#FFF1F2] text-[#B34F5C] border border-[#FECDD3]'
              : 'bg-[#EAF4F7] text-[#0B4D88]'
          }`}
        >
          {badgeText}
        </span>
      </div>

      <div className="space-y-2">{children}</div>
    </div>
  );
};

export const AdminPortalScreen: React.FC = () => {
  const { profile, signOut } = useAuth();
  const { bootstrap, isFeatureEnabled } = useBootstrap();
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<AdminTab>('mentors_hub');
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<AdminFilterState>({
    branch: null,
    mentorBranch: null,
    mentorId: null,
    batch: null,
    semester: null,
    statusFilter: 'all',
    sortField: 'teamName',
    sortAscending: true,
  });

  const [overview, setOverview] = useState<AdminOverviewData>({
    summary: {
      totalMentors: 0,
      totalTeams: 0,
      totalMatchingTeams: 0,
      missingPhase1: 0,
      missingPhase2: 0,
      missingPhase3: 0,
    },
    rows: [],
  });
  const [mentors, setMentors] = useState<AdminMentorOption[]>([]);
  const [policies, setPolicies] = useState<CohortPolicyModel[]>([]);
  const [projectGroups, setProjectGroups] = useState<AdminProjectGroupModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Drawers & Modals
  const [isAuditLogOpen, setIsAuditLogOpen] = useState(false);
  const [isReminderOpen, setIsReminderOpen] = useState(false);
  const [isBulkImportOpen, setIsBulkImportOpen] = useState(false);
  const [isCustomExportOpen, setIsCustomExportOpen] = useState(false);
  const [isGroupsDialogOpen, setIsGroupsDialogOpen] = useState(false);
  const [inspectTeam, setInspectTeam] = useState<AdminTeamRow | null>(null);
  const [reassignTargetTeam, setReassignTargetTeam] = useState<AdminTeamRow | null>(null);
  const [draggingTeam, setDraggingTeam] = useState<AdminTeamRow | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    })
  );

  const loadAdminData = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const [ov, mentorList, policyList, groupList] = await Promise.all([
        AdminService.fetchOverview(filter, 1000),
        AdminService.fetchMentors(),
        AdminService.fetchCohortPolicies(),
        AdminService.fetchProjectGroups(),
      ]);
      setOverview(ov);
      setMentors(mentorList);
      setPolicies(policyList);
      setProjectGroups(groupList);
    } catch (err: unknown) {
      const msg = formatUserError(err, 'Could not load Admin Portal overview data.');
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    loadAdminData();
  }, [loadAdminData]);

  const distinctBranches = useMemo(
    () =>
      Array.from(
        new Set([
          ...overview.rows.map((r) => r.branch || '').filter(Boolean),
          ...mentors.map((m) => m.department).filter(Boolean),
        ])
      ).sort(),
    [overview.rows, mentors]
  );

  const distinctMentorBranches = useMemo(
    () => Array.from(new Set(mentors.map((m) => m.department).filter(Boolean))).sort(),
    [mentors]
  );

  const distinctBatches = useMemo(
    () =>
      Array.from(
        new Set(overview.rows.map((r) => r.batch).filter((b): b is number => b != null))
      ).sort((a, b) => b - a),
    [overview.rows]
  );

  const filteredAndSortedRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = overview.rows.filter((r) => {
      if (!q) return true;
      const memberMatch = r.members.some(
        (m) =>
          m.fullName.toLowerCase().includes(q) ||
          m.usn.toLowerCase().includes(q) ||
          m.email.toLowerCase().includes(q)
      );
      return (
        r.teamName.toLowerCase().includes(q) ||
        (r.branch || '').toLowerCase().includes(q) ||
        (r.theme || '').toLowerCase().includes(q) ||
        (r.mentorName || '').toLowerCase().includes(q) ||
        (r.mentorEmail || '').toLowerCase().includes(q) ||
        (r.mentorDepartment || '').toLowerCase().includes(q) ||
        memberMatch
      );
    });

    return [...list].sort((a, b) => {
      let cmp: number;
      switch (filter.sortField) {
        case 'mentorName':
          cmp = (a.mentorName || 'Unassigned').localeCompare(b.mentorName || 'Unassigned');
          break;
        case 'totalMarks':
          cmp = (a.totalMarks || 0) - (b.totalMarks || 0);
          break;
        case 'teamName':
        default:
          cmp = a.teamName.localeCompare(b.teamName);
          break;
      }
      return filter.sortAscending ? cmp : -cmp;
    });
  }, [overview.rows, searchQuery, filter.sortField, filter.sortAscending]);

  const unassignedTeams = useMemo(
    () => filteredAndSortedRows.filter((r) => !r.mentorId),
    [filteredAndSortedRows]
  );

  const visibleMentors = useMemo(() => {
    return mentors.filter((m) => {
      if (filter.mentorId && m.id !== filter.mentorId) return false;
      if (filter.mentorBranch === '__UNASSIGNED__' && m.department) return false;
      if (
        filter.mentorBranch &&
        filter.mentorBranch !== '__UNASSIGNED__' &&
        m.department !== filter.mentorBranch
      ) {
        return false;
      }
      return true;
    });
  }, [mentors, filter.mentorId, filter.mentorBranch]);

  const teamsByMentorId = useMemo(() => {
    const map = new Map<string, AdminTeamRow[]>();
    for (const r of filteredAndSortedRows) {
      if (r.mentorId) {
        const list = map.get(r.mentorId) || [];
        list.push(r);
        map.set(r.mentorId, list);
      }
    }
    return map;
  }, [filteredAndSortedRows]);

  const handleDragStart = (event: DragStartEvent) => {
    const t = event.active.data.current?.team as AdminTeamRow | undefined;
    setDraggingTeam(t || null);
  };

  const handleDragEnd = async (event: DragEndEvent) => {
    setDraggingTeam(null);
    const team = event.active.data.current?.team as AdminTeamRow | undefined;
    const overId = event.over?.id ? String(event.over.id) : '';
    if (!team || !overId.startsWith('mentor-drop::')) return;

    const targetRaw = overId.replace('mentor-drop::', '');
    const targetMentorId = targetRaw === 'UNASSIGNED' ? null : targetRaw;
    if ((team.mentorId ?? null) === targetMentorId) return;

    try {
      await AdminService.reassignMentor(team.teamId, targetMentorId);
      showToast(
        targetMentorId
          ? `Moved "${team.teamName}" to new mentor.`
          : `Unassigned mentor from "${team.teamName}".`,
        'success'
      );
      await loadAdminData();
    } catch (err: unknown) {
      showToast(formatUserError(err, 'Drag-and-drop reassignment blocked by policy.'), 'error');
    }
  };

  const handleQuickExcel = async () => {
    if (filteredAndSortedRows.length === 0) return;
    const sheet = buildStandardAdminSheet(filteredAndSortedRows);
    await downloadAdminExcel(sheet, 'TrackMent_Admin_Cohort');
    showToast(`Exported ${sheet.exportedCount} teams to Excel.`, 'success');
  };

  const handleQuickCsv = () => {
    if (filteredAndSortedRows.length === 0) return;
    const sheet = buildStandardAdminSheet(filteredAndSortedRows);
    downloadAdminCsv(sheet, 'TrackMent_Admin_Cohort');
    showToast(`Exported ${sheet.exportedCount} teams to CSV.`, 'success');
  };

  const hasActiveFilters =
    filter.branch !== null ||
    filter.mentorBranch !== null ||
    filter.mentorId !== null ||
    filter.batch !== null ||
    filter.semester !== null ||
    filter.statusFilter !== 'all' ||
    Boolean(searchQuery.trim());

  const clusteringEnabled = isFeatureEnabled('idea_clustering', true);
  const bulkExportEnabled = isFeatureEnabled('bulk_export', true);

  const TABS: Array<{ id: AdminTab; label: string; shortLabel: string; icon: React.ReactNode }> = [
    { id: 'mentors_hub', label: 'Mentors hub', shortLabel: 'Mentors', icon: <UserCheck className="w-4 h-4" strokeWidth={1.6} /> },
    { id: 'all_teams', label: 'All teams', shortLabel: 'Teams', icon: <LayoutGrid className="w-4 h-4" strokeWidth={1.6} /> },
    { id: 'phases_rubrics', label: 'Phases & rubrics', shortLabel: 'Rubrics', icon: <Sliders className="w-4 h-4" strokeWidth={1.6} /> },
    { id: 'policy_rules', label: 'Policy rules', shortLabel: 'Policy', icon: <ShieldCheck className="w-4 h-4" strokeWidth={1.6} /> },
    ...(clusteringEnabled
      ? [{ id: 'idea_clusters' as AdminTab, label: 'Idea clusters', shortLabel: 'Clusters', icon: <Layers className="w-4 h-4" strokeWidth={1.6} /> }]
      : []),
  ];

  const searchCandidates = useMemo(
    () =>
      overview.rows.flatMap((r) => [r.teamName, r.teamCode, r.mentorName || ''].filter(Boolean) as string[]),
    [overview.rows]
  );

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-canvas)] text-[var(--text-primary)] md:grid md:grid-cols-[240px_minmax(0,1fr)]">
      {/* Desktop 240px Sticky Admin Sidebar */}
      <aside className="hidden md:flex w-[240px] h-[100dvh] sticky top-0 border-r border-[var(--border-subtle)] bg-[var(--surface-nav)] flex-col z-40">
        <div className="h-14 px-4 border-b border-[var(--border-subtle)] flex items-center gap-2.5 shrink-0">
          <img
            src={bootstrap.branding.logoUrl || '/images/trackment_logo.png'}
            alt={bootstrap.name || 'TrackMent'}
            onError={(e) => {
              e.currentTarget.src = '/images/trackment_logo.png';
            }}
            className="w-8 h-8 rounded-[8px] object-cover border border-[var(--border-subtle)] shrink-0"
          />
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate leading-none">
              {bootstrap.name || 'TrackMent'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)] mt-1 truncate leading-none">
              Admin console
            </div>
          </div>
        </div>

        <nav aria-label="Admin workspace sections" className="flex-1 overflow-y-auto px-2.5 py-3 space-y-1">
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`w-full min-h-[38px] px-2.5 rounded-[8px] flex items-center gap-2.5 text-left text-[13px] transition-colors border ${
                  active
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-medium border-[var(--border-subtle)]'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] border-transparent'
                }`}
              >
                <span className={active ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'}>
                  {tab.icon}
                </span>
                <span className="truncate">{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--surface-elevated)] space-y-2">
          <div className="text-[11.5px] text-[var(--text-secondary)] truncate">
            {profile?.email || 'Institutional administrator'}
          </div>
          <button
            type="button"
            onClick={() => signOut()}
            className="btn btn-sm w-full justify-center text-[var(--status-danger-text)]"
          >
            <LogOut className="w-3.5 h-3.5" strokeWidth={1.6} />
            <span>Sign out</span>
          </button>
        </div>
      </aside>

      {/* Main Content Workspace */}
      <div className="min-w-0 flex flex-col min-h-[100dvh]">
        <header className="h-14 border-b border-[var(--border-subtle)] bg-[var(--surface-nav)]/95 backdrop-blur-md px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-2.5 min-w-0">
            <img
              src={bootstrap.branding.logoUrl || '/images/trackment_logo.png'}
              alt={bootstrap.name || 'TrackMent'}
              className="w-7 h-7 rounded-[6px] object-cover border border-[var(--border-subtle)] md:hidden shrink-0"
            />
            <div className="text-sm font-medium text-[var(--text-primary)] flex items-center gap-2 truncate">
              <span className="truncate">{bootstrap.name} admin portal</span>
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-[6px] text-[11px] font-medium bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--border-subtle)]">
                <Shield className="w-3 h-3" strokeWidth={1.6} />
                Admin
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setIsReminderOpen(true)}
              className="btn btn-sm bg-[var(--status-pending-bg)] text-[var(--status-pending-text)]"
            >
              <Bell className="w-3.5 h-3.5" strokeWidth={1.6} />
              <span className="hidden sm:inline">Remind mentors</span>
            </button>

            <button
              type="button"
              onClick={() => setIsAuditLogOpen(true)}
              className="btn btn-sm"
            >
              <History className="w-3.5 h-3.5 text-[var(--text-muted)]" strokeWidth={1.6} />
              <span className="hidden sm:inline">Activity log</span>
            </button>

            <ThemeToggle compact />

            <button
              type="button"
              onClick={() => signOut()}
              className="md:hidden btn btn-sm"
              aria-label="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" strokeWidth={1.6} />
            </button>
          </div>
        </header>

        <div className="max-w-[1440px] w-full mx-auto p-4 sm:p-6 pb-[88px] md:pb-8 space-y-4">
        {/* Action & Search Strip */}
        <div className="surface-card rounded-[14px] p-3.5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <SearchExpandBar
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search teams, mentors, students, IDs, emails, themes..."
            />

            <div className="flex flex-wrap items-center gap-2">
              {bulkExportEnabled && (
                <>
                  <button
                    type="button"
                    onClick={handleQuickExcel}
                    disabled={filteredAndSortedRows.length === 0}
                    className="btn btn-sm bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)] disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>.xlsx</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleQuickCsv}
                    disabled={filteredAndSortedRows.length === 0}
                    className="btn btn-sm text-[var(--accent)] disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>.csv</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setIsCustomExportOpen(true)}
                    className="btn btn-sm"
                  >
                    <FolderArchive className="w-3.5 h-3.5 text-[var(--accent)]" strokeWidth={1.6} />
                    <span>Custom marks sheet</span>
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={() => setIsBulkImportOpen(true)}
                className="btn btn-sm bg-[var(--accent-soft)] text-[var(--accent)]"
              >
                <Upload className="w-3.5 h-3.5" strokeWidth={1.6} />
                <span>Bulk import</span>
              </button>

              <button
                type="button"
                onClick={loadAdminData}
                className="btn btn-sm"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} strokeWidth={1.6} />
                <span>Refresh</span>
              </button>
            </div>
          </div>

          {/* Multi-Factor Filters */}
          <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 text-xs">
            <select
              value={filter.branch ?? ''}
              onChange={(e) =>
                setFilter((f) => ({ ...f, branch: e.target.value || null }))
              }
              aria-label="Filter by team branch"
              className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold"
            >
              <option value="">All Branches</option>
              <option value="__UNASSIGNED__">Unassigned Branch</option>
              {distinctBranches.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>

            <select
              value={filter.semester != null ? String(filter.semester) : ''}
              onChange={(e) =>
                setFilter((f) => ({
                  ...f,
                  semester: e.target.value ? Number(e.target.value) : null,
                }))
              }
              aria-label="Filter by semester"
              className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold"
            >
              <option value="">All Semesters</option>
              <option value="-1">Unassigned Sem</option>
              {[1, 2, 3, 4, 5, 6, 7, 8].map((s) => (
                <option key={s} value={String(s)}>
                  Sem {s}
                </option>
              ))}
            </select>

            <select
              value={filter.batch != null ? String(filter.batch) : ''}
              onChange={(e) =>
                setFilter((f) => ({
                  ...f,
                  batch: e.target.value ? Number(e.target.value) : null,
                }))
              }
              aria-label="Filter by batch"
              className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold"
            >
              <option value="">All Batches</option>
              <option value="-1">Unassigned Batch</option>
              {distinctBatches.map((b) => (
                <option key={b} value={String(b)}>
                  Batch {b}
                </option>
              ))}
            </select>

            <select
              value={filter.mentorBranch ?? ''}
              onChange={(e) =>
                setFilter((f) => ({ ...f, mentorBranch: e.target.value || null }))
              }
              aria-label="Filter by mentor department"
              className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold"
            >
              <option value="">All Mentor Depts</option>
              <option value="__UNASSIGNED__">No Dept Listed</option>
              {distinctMentorBranches.map((b) => (
                <option key={b} value={b}>
                  Mentor: {b}
                </option>
              ))}
            </select>

            <select
              value={filter.mentorId ?? ''}
              onChange={(e) =>
                setFilter((f) => ({ ...f, mentorId: e.target.value || null }))
              }
              aria-label="Filter by specific mentor"
              className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold max-w-[180px]"
            >
              <option value="">All Mentors</option>
              {mentors.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.fullName}
                </option>
              ))}
            </select>

            <select
              value={filter.statusFilter}
              onChange={(e) =>
                setFilter((f) => ({
                  ...f,
                  statusFilter: e.target.value as AdminStatusFilter,
                }))
              }
              aria-label="Filter by status"
              className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold"
            >
              <option value="all">All Statuses</option>
              <option value="missingMarks">Missing Marks</option>
              <option value="fullyGraded">Fully Graded</option>
              <option value="unassignedMentor">Unassigned Mentor</option>
            </select>

            <div className="flex items-center gap-1 ml-auto">
              <select
                value={filter.sortField}
                onChange={(e) =>
                  setFilter((f) => ({ ...f, sortField: e.target.value as AdminSortField }))
                }
                aria-label="Sort field"
                className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold"
              >
                <option value="teamName">Sort: Team Name</option>
                <option value="mentorName">Sort: Mentor Name</option>
                <option value="totalMarks">Sort: Total Marks</option>
              </select>

              <button
                type="button"
                onClick={() =>
                  setFilter((f) => ({ ...f, sortAscending: !f.sortAscending }))
                }
                title={filter.sortAscending ? 'Ascending' : 'Descending'}
                className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold inline-flex items-center gap-1"
              >
                <ArrowDownUp className="w-3.5 h-3.5" />
                <span>{filter.sortAscending ? 'Asc' : 'Desc'}</span>
              </button>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setFilter((f) => ({
                      branch: null,
                      mentorBranch: null,
                      mentorId: null,
                      batch: null,
                      semester: null,
                      statusFilter: 'all',
                      sortField: f.sortField,
                      sortAscending: f.sortAscending,
                    }));
                  }}
                  className="h-8 px-2.5 rounded-lg border border-rose-200 bg-rose-50 text-[#B34F5C] text-xs font-semibold"
                >
                  Clear
                </button>
              )}
            </div>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <div className="surface-card rounded-[12px] p-3.5">
            <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">Mentors</div>
            <RollNumber
              value={overview.summary.totalMentors || mentors.length}
              className="mt-1 block text-2xl font-medium font-mono text-[var(--text-primary)] tabular-nums"
            />
          </div>
          <div className="surface-card rounded-[12px] p-3.5">
            <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">
              Matching teams
            </div>
            <RollNumber
              value={filteredAndSortedRows.length}
              className="mt-1 block text-2xl font-medium font-mono text-[var(--accent)] tabular-nums"
            />
          </div>
          <div className="surface-card rounded-[12px] p-3.5">
            <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">Unassigned</div>
            <RollNumber
              value={unassignedTeams.length}
              className="mt-1 block text-2xl font-medium font-mono text-[var(--status-danger-text)] tabular-nums"
            />
          </div>
          <div className="surface-card rounded-[12px] p-3.5">
            <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">Missing P1</div>
            <div className="mt-1 text-2xl font-medium font-mono text-[var(--status-pending-text)] tabular-nums">
              {overview.summary.missingPhase1}
            </div>
          </div>
          <div className="surface-card rounded-[12px] p-3.5">
            <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">Missing P2</div>
            <div className="mt-1 text-2xl font-medium font-mono text-[var(--status-pending-text)] tabular-nums">
              {overview.summary.missingPhase2}
            </div>
          </div>
          <div className="surface-card rounded-[12px] p-3.5">
            <div className="text-[11.5px] font-medium text-[var(--text-secondary)]">Missing P3</div>
            <div className="mt-1 text-2xl font-medium font-mono text-[var(--status-pending-text)] tabular-nums">
              {overview.summary.missingPhase3}
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="rounded-[12px] border border-[var(--border-subtle)] bg-[var(--status-danger-bg)] px-4 py-3 text-xs text-[var(--status-danger-text)] flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" strokeWidth={1.6} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Active Tab Workspace */}
        {loading && overview.rows.length === 0 ? (
          <SkeletonDashboard />
        ) : filteredAndSortedRows.length === 0 && searchQuery.trim() ? (
          <NoSearchResultsView
            query={searchQuery}
            candidates={searchCandidates}
            onApplySuggestion={(s) => setSearchQuery(s)}
            onReset={() => setSearchQuery('')}
          />
        ) : activeTab === 'mentors_hub' ? (
          <DndContext
            sensors={sensors}
            onDragStart={handleDragStart}
            onDragEnd={handleDragEnd}
          >
            <div className="space-y-4">
              <div className="rounded-xl border border-[#D6E4EE] bg-[#EAF4F7]/50 px-4 py-2.5 text-xs text-[#102F48] flex items-center justify-between gap-2 flex-wrap">
                <span className="inline-flex items-center gap-2 font-medium">
                  <Users className="w-4 h-4 text-[#0B4D88]" />
                  Drag any team card handle onto a mentor column to reassign, or use the Reassign
                  button. Click a team card to inspect abstract, objectives, and member details.
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-start">
                <MentorDropContainer
                  dropId={UNASSIGNED_DROP_ID}
                  title="Unassigned Teams Pool"
                  subtitle="Drop a team here to unassign its current mentor"
                  badgeText={`${unassignedTeams.length} teams`}
                  isUnassigned
                >
                  {unassignedTeams.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                      No unassigned teams in current filter.
                    </div>
                  ) : (
                    unassignedTeams.map((team) => (
                      <DraggableTeamCard
                        key={team.teamId}
                        team={team}
                        onInspect={setInspectTeam}
                        onReassignClick={setReassignTargetTeam}
                      />
                    ))
                  )}
                </MentorDropContainer>

                {visibleMentors.map((mentor) => {
                  const mentorTeams = teamsByMentorId.get(mentor.id) || [];
                  return (
                    <MentorDropContainer
                      key={mentor.id}
                      dropId={`mentor-drop::${mentor.id}`}
                      title={mentor.fullName}
                      subtitle={`${mentor.department || 'No Dept'} · ${mentor.email}`}
                      badgeText={`${mentorTeams.length} shown (${mentor.teamCount} total)`}
                    >
                      {mentorTeams.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">
                          Drop team card here to assign to {mentor.fullName}
                        </div>
                      ) : (
                        mentorTeams.map((team) => (
                          <DraggableTeamCard
                            key={team.teamId}
                            team={team}
                            onInspect={setInspectTeam}
                            onReassignClick={setReassignTargetTeam}
                          />
                        ))
                      )}
                    </MentorDropContainer>
                  );
                })}
              </div>
            </div>

            <DragOverlay>
              {draggingTeam && (
                <div className="rounded-xl border-2 border-[#0B4D88] bg-white p-3 shadow-xl w-72">
                  <div className="text-xs font-bold text-[#0A2540]">{draggingTeam.teamName}</div>
                  <div className="text-[11px] text-slate-500">
                    {draggingTeam.branch || 'Unassigned'} · Moving mentor assignment
                  </div>
                </div>
              )}
            </DragOverlay>
          </DndContext>
        ) : activeTab === 'all_teams' ? (
          <AdminGroupingView
            rows={filteredAndSortedRows}
            projectGroups={projectGroups}
            onSelectTeam={setInspectTeam}
            onOpenGroupsDialog={() => setIsGroupsDialogOpen(true)}
          />
        ) : activeTab === 'phases_rubrics' ? (
          <AdminEvaluationConfigPanel />
        ) : activeTab === 'policy_rules' ? (
          <AdminPolicyRulesPanel
            policies={policies}
            availableBranches={distinctBranches}
            onSaved={loadAdminData}
          />
        ) : (
          <IdeaClustersPanel
            defaultSemester={filter.semester && filter.semester > 0 ? filter.semester : 6}
            defaultBranch={
              filter.branch && filter.branch !== '__UNASSIGNED__' ? filter.branch : null
            }
            defaultBatch={filter.batch && filter.batch > 0 ? filter.batch : null}
            availableBranches={distinctBranches}
            availableBatches={distinctBatches}
            onTeamClick={(tid) => {
              const found = overview.rows.find((r) => r.teamId === tid);
              if (found) {
                setInspectTeam(found);
              } else {
                showToast(`Team #${tid} is outside currently loaded filter scope.`, 'info');
              }
            }}
          />
        )}
      </div>

      {/* Drawers & Modals */}
      <ActivityLogDrawer isOpen={isAuditLogOpen} onClose={() => setIsAuditLogOpen(false)} />

      <TeamOverviewDrawer
        team={inspectTeam}
        onClose={() => setInspectTeam(null)}
        onReassignMentor={(t) => {
          setReassignTargetTeam(t);
        }}
      />

      {reassignTargetTeam && (
        <ReassignMentorDialog
          isOpen={Boolean(reassignTargetTeam)}
          onClose={() => setReassignTargetTeam(null)}
          teamId={reassignTargetTeam.teamId}
          teamName={reassignTargetTeam.teamName}
          currentMentorId={reassignTargetTeam.mentorId}
          mentors={mentors}
          onReassigned={async () => {
            await loadAdminData();
            if (inspectTeam?.teamId === reassignTargetTeam.teamId) {
              setInspectTeam(null);
            }
          }}
        />
      )}

      <SendReminderDialog
        isOpen={isReminderOpen}
        onClose={() => setIsReminderOpen(false)}
        mentors={mentors}
        rows={filteredAndSortedRows}
        filterJson={{
          branch: filter.branch,
          semester: filter.semester,
          batch: filter.batch,
          mentorBranch: filter.mentorBranch,
          mentorId: filter.mentorId,
        }}
        onSent={loadAdminData}
      />

      <AdminGroupsDialog
        isOpen={isGroupsDialogOpen}
        onClose={() => setIsGroupsDialogOpen(false)}
        groups={projectGroups}
        rows={overview.rows}
        onUpdated={loadAdminData}
      />

      <AdminBulkImportDialog
        isOpen={isBulkImportOpen}
        onClose={() => setIsBulkImportOpen(false)}
        onCommitted={loadAdminData}
      />

      <AdminCustomExportDialog
        isOpen={isCustomExportOpen}
        onClose={() => setIsCustomExportOpen(false)}
        rows={overview.rows}
        mentors={mentors}
        projectGroups={projectGroups}
      />

      {/* Mobile Fixed 5-Tab Navigation Bar (<768px) */}
        <nav
          aria-label="Admin mobile navigation"
          className="md:hidden fixed bottom-0 left-0 right-0 flex items-center justify-around px-1.5 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] bg-[var(--surface-nav)]/95 border-t border-[var(--border-subtle)] backdrop-blur-md z-40"
        >
          {TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[44px] min-w-[56px] flex flex-col items-center justify-center gap-0.5 px-2 py-1 rounded-[8px] text-[10.5px] font-medium transition-colors active:scale-[0.97] ${
                  active
                    ? 'text-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {tab.icon}
                <span>{tab.shortLabel}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
};
