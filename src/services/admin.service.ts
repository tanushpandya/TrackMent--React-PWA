import { apiClient, ApiError } from '../lib/apiClient';
import { fastCache } from '../utils/cache';
import { TeamService } from './team.service';
import {
  AdminAuditLogEntry,
  AdminBulkImportResult,
  AdminBulkImportType,
  AdminFilterState,
  AdminMentorOption,
  AdminOverviewData,
  AdminProjectGroupModel,
  AdminSummaryStats,
  AdminTeamRow,
  CohortPolicyModel,
  IdeaClusterModel,
  IdeaClusterRunModel,
  ReminderDispatchResult,
} from '../types/admin';

const COHORT_POLICIES_KEY = 'trackment_admin_cohort_policies';
const PROJECT_GROUPS_KEY = 'trackment_admin_project_groups';
const GROUP_MEMBERS_KEY = 'trackment_admin_group_members';
const IDEA_CLUSTERS_KEY = 'trackment_admin_idea_clusters';
const COOLDOWN_CACHE_KEY = 'trackment_admin_reminder_cooldowns';

function readSessionJson<T>(key: string, fallback: T): T {
  if (typeof sessionStorage === 'undefined') return fallback;
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeSessionJson(key: string, value: unknown): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors
  }
}

function mapAdminTeamRow(raw: Record<string, unknown>): AdminTeamRow {
  const rawMembers = Array.isArray(raw.members) ? raw.members : [];
  const members = rawMembers
    .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
    .map((m) => ({
      id: String(m.id ?? ''),
      fullName: String(m.full_name ?? ''),
      usn: String(m.usn ?? ''),
      email: String(m.email ?? ''),
    }));

  const p1 = raw.phase1_marks != null ? Number(raw.phase1_marks) : null;
  const p2 = raw.phase2_marks != null ? Number(raw.phase2_marks) : null;
  const p3 = raw.phase3_marks != null ? Number(raw.phase3_marks) : null;

  const phaseMarks: Record<string, number> = {};
  if (raw.phase_marks && typeof raw.phase_marks === 'object' && !Array.isArray(raw.phase_marks)) {
    for (const [k, v] of Object.entries(raw.phase_marks as Record<string, unknown>)) {
      const n = Number(v);
      if (Number.isFinite(n)) phaseMarks[k] = n;
    }
  }

  const totalMarks =
    raw.total_marks != null && Number.isFinite(Number(raw.total_marks))
      ? Number(raw.total_marks)
      : (p1 ?? 0) + (p2 ?? 0) + (p3 ?? 0);

  const rawMentorDept =
    typeof raw.mentor_department === 'string' ? raw.mentor_department.trim() : '';
  const rawGroupIds = Array.isArray(raw.custom_group_ids) ? raw.custom_group_ids : [];
  const cachedGroupMembers = readSessionJson<Record<string, number[]>>(GROUP_MEMBERS_KEY, {});
  const teamId = Number(raw.team_id);

  const derivedGroups = new Set<string>(rawGroupIds.map((g) => String(g)).filter(Boolean));
  for (const [gid, tids] of Object.entries(cachedGroupMembers)) {
    if (Array.isArray(tids) && tids.includes(teamId)) {
      derivedGroups.add(gid);
    }
  }

  return {
    teamId,
    teamName: String(raw.team_name ?? ''),
    teamCode: raw.team_code ? String(raw.team_code) : undefined,
    branch: typeof raw.branch === 'string' && raw.branch.trim() ? raw.branch.trim() : null,
    batch: raw.batch != null && Number.isFinite(Number(raw.batch)) ? Number(raw.batch) : null,
    semester:
      raw.semester != null && Number.isFinite(Number(raw.semester)) ? Number(raw.semester) : null,
    theme: typeof raw.theme === 'string' ? raw.theme.trim() : '',
    projectCategory:
      typeof raw.project_category === 'string' && raw.project_category.trim()
        ? raw.project_category.trim()
        : null,
    customGroupIds: Array.from(derivedGroups),
    mentorId: raw.mentor_id ? String(raw.mentor_id) : null,
    mentorName: raw.mentor_name ? String(raw.mentor_name) : null,
    mentorEmail: raw.mentor_email ? String(raw.mentor_email) : null,
    mentorDepartment: rawMentorDept || null,
    members,
    abstractText: String(raw.abstract_text ?? ''),
    objectives: String(raw.objectives ?? ''),
    phase1Marks: p1 != null && Number.isFinite(p1) ? p1 : null,
    phase2Marks: p2 != null && Number.isFinite(p2) ? p2 : null,
    phase3Marks: p3 != null && Number.isFinite(p3) ? p3 : null,
    phaseMarks,
    totalMarks,
  };
}

function mapCohortPolicy(raw: Record<string, unknown>): CohortPolicyModel {
  const rawBranch = typeof raw.branch === 'string' ? raw.branch.trim().toUpperCase() : '';
  const rawLock = typeof raw.team_lock_date === 'string' ? raw.team_lock_date : '';
  return {
    id: raw.id ? String(raw.id) : undefined,
    semester: raw.semester != null ? Number(raw.semester) : 6,
    branch: rawBranch || 'ALL',
    minTeamSize: raw.min_team_size != null ? Number(raw.min_team_size) : 1,
    maxTeamSize: raw.max_team_size != null ? Number(raw.max_team_size) : 4,
    minDistinctBranches:
      raw.min_distinct_branches != null ? Number(raw.min_distinct_branches) : 1,
    maxDistinctBranches:
      raw.max_distinct_branches != null ? Number(raw.max_distinct_branches) : null,
    maxMembersPerBranch:
      raw.max_members_per_branch != null ? Number(raw.max_members_per_branch) : null,
    allowCrossDeptMentorIfAllocated:
      raw.allow_cross_dept_mentor_if_allocated !== undefined
        ? Boolean(raw.allow_cross_dept_mentor_if_allocated)
        : true,
    maxTeamsPerMentor:
      raw.max_teams_per_mentor != null ? Number(raw.max_teams_per_mentor) : null,
    teamLockDate: rawLock || null,
    updatedAt: raw.updated_at ? String(raw.updated_at) : undefined,
  };
}

function mapIdeaClusterRun(raw: Record<string, unknown>): IdeaClusterRunModel {
  const rawClusters = Array.isArray(raw.clusters) ? raw.clusters : [];
  const clusters: IdeaClusterModel[] = rawClusters
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => {
      const rawMembers = Array.isArray(c.members) ? c.members : [];
      return {
        clusterTitle: String(c.cluster_title ?? c.clusterTitle ?? 'Similar Ideas'),
        sharedTheme: String(c.shared_theme ?? c.sharedTheme ?? ''),
        similarityNotes: String(c.similarity_notes ?? c.similarityNotes ?? ''),
        members: rawMembers
          .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === 'object'))
          .map((m) => ({
            teamId: Number(m.team_id ?? m.teamId ?? 0),
            teamName: String(m.team_name ?? m.teamName ?? ''),
            branch: String(m.branch ?? ''),
          })),
      };
    });

  return {
    runId: raw.run_id ? String(raw.run_id) : raw.runId ? String(raw.runId) : undefined,
    semester: raw.semester != null ? Number(raw.semester) : null,
    branch: raw.branch ? String(raw.branch) : null,
    batch: raw.batch != null ? Number(raw.batch) : null,
    createdAt: raw.created_at ? String(raw.created_at) : undefined,
    clusters,
  };
}

function extractFlatCriteriaScores(rawScores: unknown): Record<string, number> {
  const parsed: Record<string, number> = {};
  if (!rawScores || typeof rawScores !== 'object' || Array.isArray(rawScores)) return parsed;
  const obj = rawScores as Record<string, unknown>;
  const source =
    obj.criteria && typeof obj.criteria === 'object' && !Array.isArray(obj.criteria)
      ? (obj.criteria as Record<string, unknown>)
      : obj;

  for (const [k, v] of Object.entries(source)) {
    if (k === 'phase' || k === 'criteria' || k === 'members') continue;
    const n = Number(v);
    if (Number.isFinite(n)) parsed[k] = n;
  }
  return parsed;
}

export class AdminService {
  static async fetchOverview(
    filter: AdminFilterState,
    limit = 1000
  ): Promise<AdminOverviewData> {
    const payload = await apiClient.getJson<Record<string, unknown>>('/api/v1/admin/overview', {
      queryParameters: {
        branch: filter.branch ?? undefined,
        batch: filter.batch ?? undefined,
        semester: filter.semester ?? undefined,
        mentor_branch: filter.mentorBranch ?? undefined,
        mentor_id: filter.mentorId ?? undefined,
        assignment_status: filter.statusFilter ?? 'all',
        limit,
      },
    });

    const rawSummary = (
      payload?.summary && typeof payload.summary === 'object' ? payload.summary : {}
    ) as Record<string, unknown>;

    const totalTeams = Number(rawSummary.total_teams ?? 0);
    const summary: AdminSummaryStats = {
      totalMentors: Number(rawSummary.total_mentors ?? 0),
      totalTeams,
      totalMatchingTeams: Number(rawSummary.total_matching_teams ?? totalTeams),
      missingPhase1: Number(rawSummary.missing_phase1 ?? 0),
      missingPhase2: Number(rawSummary.missing_phase2 ?? 0),
      missingPhase3: Number(rawSummary.missing_phase3 ?? 0),
    };

    const rawRows = Array.isArray(payload?.rows) ? payload.rows : [];
    const rows = rawRows
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map(mapAdminTeamRow);

    return { summary, rows };
  }

  static async fetchMentors(): Promise<AdminMentorOption[]> {
    const [mentorsRes, overviewRes] = await Promise.all([
      apiClient.getJson<Record<string, unknown>[]>('/api/v1/mentors'),
      apiClient
        .getJson<Record<string, unknown>>('/api/v1/admin/overview', {
          queryParameters: { limit: 5000 },
        })
        .catch(() => ({ rows: [] })),
    ]);

    const counts: Record<string, number> = {};
    const overviewRows = Array.isArray(overviewRes?.rows)
      ? (overviewRes.rows as Record<string, unknown>[])
      : [];
    for (const row of overviewRows) {
      const mId = row.mentor_id ? String(row.mentor_id) : '';
      if (mId) counts[mId] = (counts[mId] || 0) + 1;
    }

    const profiles = Array.isArray(mentorsRes) ? mentorsRes : [];
    return profiles
      .map((p) => {
        const id = String(p.id ?? '');
        return {
          id,
          fullName: String(p.full_name ?? 'Mentor').trim(),
          email: String(p.email ?? '').trim(),
          department: String(p.department ?? '').trim(),
          teamCount: counts[id] || 0,
        };
      })
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
  }

  static async reassignMentor(teamId: number, newMentorId: string | null): Promise<void> {
    if (!newMentorId || !newMentorId.trim()) {
      throw new Error(
        'Select a replacement faculty mentor; teams cannot be unassigned directly.'
      );
    }

    await apiClient.postJson('/api/v1/admin/teams/reassign-mentor', {
      team_id: teamId,
      new_mentor_id: newMentorId,
    });
    fastCache.invalidate('sync_snapshot');
  }

  static async fetchCohortPolicies(): Promise<CohortPolicyModel[]> {
    const cached = readSessionJson<CohortPolicyModel[]>(COHORT_POLICIES_KEY, []);
    try {
      const res = await apiClient.getJson<{
        records?: Array<{ entity_type: string; deleted_at?: string | null; data: Record<string, unknown> }>;
      }>('/api/v1/sync/pull', { queryParameters: { since_seq: 0, limit: 500 } });

      const fromSync = (res?.records || [])
        .filter((r) => r.entity_type === 'cohort_policy_rules' && !r.deleted_at)
        .map((r) => mapCohortPolicy(r.data));

      if (fromSync.length > 0) {
        writeSessionJson(COHORT_POLICIES_KEY, fromSync);
        return fromSync;
      }
    } catch (err) {
      if (!(err instanceof ApiError && (err.isForbidden || err.isFeatureDisabled))) {
        // Ignore network errors cleanly and use cached policies
      }
    }
    return cached;
  }

  static async upsertCohortPolicy(policy: CohortPolicyModel): Promise<CohortPolicyModel> {
    const res = await apiClient.putJson<Record<string, unknown>>('/api/v1/admin/cohort-policies', {
      semester: policy.semester,
      branch: policy.branch.trim().toUpperCase() || 'ALL',
      min_team_size: policy.minTeamSize,
      max_team_size: policy.maxTeamSize,
      min_distinct_branches: policy.minDistinctBranches,
      max_distinct_branches: policy.maxDistinctBranches,
      max_members_per_branch: policy.maxMembersPerBranch,
      allow_cross_dept_mentor_if_allocated: policy.allowCrossDeptMentorIfAllocated,
      max_teams_per_mentor: policy.maxTeamsPerMentor,
      team_lock_date: policy.teamLockDate,
    });

    const mapped = res && typeof res === 'object' ? mapCohortPolicy(res) : policy;
    const existing = readSessionJson<CohortPolicyModel[]>(COHORT_POLICIES_KEY, []);
    const next = existing.filter(
      (p) => !(p.semester === mapped.semester && p.branch === mapped.branch)
    );
    next.push(mapped);
    next.sort((a, b) => a.semester - b.semester || a.branch.localeCompare(b.branch));
    writeSessionJson(COHORT_POLICIES_KEY, next);
    return mapped;
  }

  static async fetchProjectGroups(): Promise<AdminProjectGroupModel[]> {
    return readSessionJson<AdminProjectGroupModel[]>(PROJECT_GROUPS_KEY, []);
  }

  static async manageProjectGroup(params: {
    action: 'create' | 'rename' | 'update' | 'delete' | 'set_members';
    groupId?: string | null;
    name?: string | null;
    description?: string | null;
    semester?: number | null;
    teamIds?: number[] | null;
  }): Promise<Record<string, unknown>> {
    const apiAction = params.action === 'rename' ? 'update' : params.action;
    const data = await apiClient.postJson<Record<string, unknown>>('/api/v1/admin/groups', {
      action: apiAction,
      group_id: params.groupId ?? null,
      name: params.name ?? null,
      description: params.description ?? null,
      semester: params.semester ?? null,
      team_ids: params.teamIds ?? null,
    });

    const groups = readSessionJson<AdminProjectGroupModel[]>(PROJECT_GROUPS_KEY, []);
    const memberMap = readSessionJson<Record<string, number[]>>(GROUP_MEMBERS_KEY, {});
    const resolvedId = String(data?.id ?? params.groupId ?? '');

    if (apiAction === 'create' && resolvedId) {
      groups.unshift({
        id: resolvedId,
        name: String(data?.name ?? params.name ?? 'Group'),
        description: String(data?.description ?? params.description ?? ''),
        semester: data?.semester != null ? Number(data.semester) : (params.semester ?? null),
        createdAt: data?.created_at ? String(data.created_at) : new Date().toISOString(),
      });
      writeSessionJson(PROJECT_GROUPS_KEY, groups);
    } else if (apiAction === 'update' && resolvedId) {
      const updated = groups.map((g) =>
        g.id === resolvedId ? { ...g, name: params.name ?? g.name } : g
      );
      writeSessionJson(PROJECT_GROUPS_KEY, updated);
    } else if (apiAction === 'delete' && resolvedId) {
      writeSessionJson(
        PROJECT_GROUPS_KEY,
        groups.filter((g) => g.id !== resolvedId)
      );
      delete memberMap[resolvedId];
      writeSessionJson(GROUP_MEMBERS_KEY, memberMap);
    } else if (apiAction === 'set_members' && resolvedId) {
      memberMap[resolvedId] = Array.isArray(params.teamIds) ? params.teamIds : [];
      writeSessionJson(GROUP_MEMBERS_KEY, memberMap);
    }

    return data && typeof data === 'object' ? data : {};
  }

  static async fetchIdeaClusters(params: {
    semester: number;
    branch?: string | null;
    batch?: number | null;
  }): Promise<IdeaClusterRunModel> {
    const key = `${IDEA_CLUSTERS_KEY}_${params.semester}_${params.branch ?? 'all'}_${params.batch ?? 'all'}`;
    return readSessionJson<IdeaClusterRunModel>(key, { clusters: [] });
  }

  static async triggerIdeaClustering(params: {
    semester: number;
    branch?: string | null;
    batch?: number | null;
  }): Promise<IdeaClusterRunModel> {
    const data = await apiClient.postJson<Record<string, unknown>>('/api/v1/ai/projects/cluster', {
      semester: params.semester,
      branch: params.branch?.trim() || null,
      batch: params.batch ?? null,
      async_mode: false,
    });

    const mapped = mapIdeaClusterRun(data || {});
    const key = `${IDEA_CLUSTERS_KEY}_${params.semester}_${params.branch ?? 'all'}_${params.batch ?? 'all'}`;
    writeSessionJson(key, mapped);
    return mapped;
  }

  static async bulkImportRows(params: {
    importType: AdminBulkImportType;
    rows: Array<Record<string, unknown>>;
    updateExisting: boolean;
    dryRun: boolean;
    bypassPolicy?: boolean;
  }): Promise<AdminBulkImportResult> {
    const rec = await apiClient.postJson<Record<string, unknown>>('/api/v1/admin/import/roster', {
      import_type: params.importType,
      rows: params.rows,
      update_existing: params.updateExisting,
      dry_run: params.dryRun,
      bypass_policy: Boolean(params.bypassPolicy),
    });

    const rawErrors = Array.isArray(rec?.errors) ? rec.errors : [];
    return {
      dryRun: Boolean(rec?.dry_run ?? params.dryRun),
      insertedCount: Number(rec?.inserted_count ?? rec?.inserted ?? rec?.valid_count ?? 0),
      updatedCount: Number(rec?.updated_count ?? rec?.updated ?? 0),
      skippedCount: Number(rec?.skipped_count ?? rec?.skipped ?? 0),
      errorCount: Number(rec?.error_count ?? rawErrors.length ?? 0),
      errors: rawErrors.map((e, idx) => {
        if (e && typeof e === 'object') {
          const item = e as Record<string, unknown>;
          return {
            row: Number(item.row ?? item.row_index ?? idx + 1),
            message: String(item.message ?? item.error ?? JSON.stringify(item)),
          };
        }
        return { row: idx + 1, message: String(e) };
      }),
      summary: rec?.summary ? String(rec.summary) : undefined,
    };
  }

  static async fetchTeamRubricScores(
    teamIds: number[]
  ): Promise<Record<number, Record<string, Record<string, number>>>> {
    const result: Record<number, Record<string, Record<string, number>>> = {};
    if (teamIds.length === 0) return result;

    const batchMap = await TeamService.fetchBatchTeamEvaluations(teamIds);
    for (const [tidStr, evals] of Object.entries(batchMap)) {
      const tid = Number(tidStr);
      for (const ev of evals) {
        if (!ev.phaseName) continue;
        if (!result[tid]) result[tid] = {};
        if (!result[tid][ev.phaseName]) {
          result[tid][ev.phaseName] = extractFlatCriteriaScores(ev.rubricScores);
        }
      }
    }
    return result;
  }

  static async fetchCooldownMentorIds(hours = 24): Promise<Set<string>> {
    const cutoffMs = Date.now() - hours * 3600 * 1000;
    const stored = readSessionJson<Record<string, number>>(COOLDOWN_CACHE_KEY, {});
    const ids = new Set<string>();
    for (const [mentorId, ts] of Object.entries(stored)) {
      if (Number.isFinite(ts) && ts >= cutoffMs) {
        ids.add(mentorId);
      }
    }
    return ids;
  }

  static async sendFacultyReminder(params: {
    mentorIds: string[];
    subject: string;
    message: string;
    phaseLabel: string;
    filterJson: Record<string, unknown>;
  }): Promise<ReminderDispatchResult> {
    const rec = await apiClient.postJson<Record<string, unknown>>(
      '/api/v1/admin/reminders/mentors',
      {
        mentor_ids: params.mentorIds,
        subject: params.subject.trim() || 'TrackMent Marks Reminder',
        message: params.message.trim(),
        phase_label: params.phaseLabel.trim() || 'General',
        filter_json: params.filterJson || {},
        channels: ['email', 'fcm'],
      }
    );

    const existing = readSessionJson<Record<string, number>>(COOLDOWN_CACHE_KEY, {});
    const now = Date.now();
    for (const mid of params.mentorIds) {
      existing[mid] = now;
    }
    writeSessionJson(COOLDOWN_CACHE_KEY, existing);

    const eligible = Number(rec?.eligible_count ?? 0);
    return {
      campaignId: String(rec?.job_id ?? ''),
      recipientCount: eligible,
      succeededCount: eligible,
      failedCount: 0,
      skippedCooldownCount: Number(rec?.skipped_cooldown_count ?? 0),
      errors: [],
    };
  }

  static async fetchAuditLogs(limit = 50): Promise<AdminAuditLogEntry[]> {
    try {
      const res = await apiClient.getJson<{ logs?: Record<string, unknown>[] }>(
        '/api/v1/admin/audit-logs',
        { queryParameters: { source: 'all', limit } }
      );
      const logs = Array.isArray(res?.logs) ? res.logs : [];
      return logs.map((r) => ({
        id: String(r.id ?? ''),
        action: String(r.action ?? ''),
        targetType: String(r.target_type ?? r.source ?? ''),
        targetId: String(r.target_id ?? r.task_id ?? ''),
        diffJson:
          r.diff_json && typeof r.diff_json === 'object' && !Array.isArray(r.diff_json)
            ? (r.diff_json as Record<string, unknown>)
            : r.metadata && typeof r.metadata === 'object' && !Array.isArray(r.metadata)
              ? (r.metadata as Record<string, unknown>)
              : {},
        createdAt: String(r.created_at ?? ''),
      }));
    } catch {
      return [];
    }
  }
}
