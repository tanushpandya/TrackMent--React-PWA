import { supabase } from './supabase';
import { ENV } from '../config/env';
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

  const rawMentorDept = typeof raw.mentor_department === 'string' ? raw.mentor_department.trim() : '';
  const rawGroupIds = Array.isArray(raw.custom_group_ids) ? raw.custom_group_ids : [];

  return {
    teamId: Number(raw.team_id),
    teamName: String(raw.team_name ?? ''),
    teamCode: raw.team_code ? String(raw.team_code) : undefined,
    branch: typeof raw.branch === 'string' && raw.branch.trim() ? raw.branch.trim() : null,
    batch: raw.batch != null && Number.isFinite(Number(raw.batch)) ? Number(raw.batch) : null,
    semester: raw.semester != null && Number.isFinite(Number(raw.semester)) ? Number(raw.semester) : null,
    theme: typeof raw.theme === 'string' ? raw.theme.trim() : '',
    projectCategory:
      typeof raw.project_category === 'string' && raw.project_category.trim()
        ? raw.project_category.trim()
        : null,
    customGroupIds: rawGroupIds.map((g) => String(g)).filter(Boolean),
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
    minDistinctBranches: raw.min_distinct_branches != null ? Number(raw.min_distinct_branches) : 1,
    maxDistinctBranches: raw.max_distinct_branches != null ? Number(raw.max_distinct_branches) : null,
    maxMembersPerBranch: raw.max_members_per_branch != null ? Number(raw.max_members_per_branch) : null,
    allowCrossDeptMentorIfAllocated:
      raw.allow_cross_dept_mentor_if_allocated !== undefined
        ? Boolean(raw.allow_cross_dept_mentor_if_allocated)
        : true,
    maxTeamsPerMentor: raw.max_teams_per_mentor != null ? Number(raw.max_teams_per_mentor) : null,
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
    filter: Partial<AdminFilterState> = {},
    limit = 1000
  ): Promise<AdminOverviewData> {
    const rpcParams = {
      p_branch: filter.branch ?? null,
      p_batch: filter.batch ?? null,
      p_semester: filter.semester ?? null,
      p_mentor_branch: filter.mentorBranch ?? null,
      p_mentor_id: filter.mentorId ?? null,
      p_assignment_status: filter.statusFilter ?? 'all',
      p_limit: limit,
    };

    const { data, error } = await supabase.rpc('admin_team_overview_rpc', rpcParams);
    if (error) throw error;

    const payload = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const rawSummary = (
      payload.summary && typeof payload.summary === 'object' ? payload.summary : {}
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

    const rawRows = Array.isArray(payload.rows) ? payload.rows : [];
    const rows = rawRows
      .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
      .map(mapAdminTeamRow);

    return { summary, rows };
  }

  static async fetchMentors(): Promise<AdminMentorOption[]> {
    const [{ data: profiles, error: profErr }, { data: teams, error: teamErr }] = await Promise.all([
      supabase
        .from('profiles')
        .select('id, full_name, email, department')
        .eq('role', 'MENTOR')
        .order('full_name', { ascending: true }),
      supabase.from('teams').select('mentor_id').not('mentor_id', 'is', null),
    ]);

    if (profErr) throw profErr;
    if (teamErr) throw teamErr;

    const counts: Record<string, number> = {};
    for (const row of teams || []) {
      const mId = (row as { mentor_id?: string | null }).mentor_id;
      if (mId) counts[mId] = (counts[mId] || 0) + 1;
    }

    return (profiles || []).map((p) => {
      const rec = p as {
        id: string;
        full_name?: string | null;
        email?: string | null;
        department?: string | null;
      };
      return {
        id: rec.id,
        fullName: rec.full_name?.trim() || 'Mentor',
        email: rec.email?.trim() || '',
        department: rec.department?.trim() || '',
        teamCount: counts[rec.id] || 0,
      };
    });
  }

  static async reassignMentor(teamId: number, newMentorId: string | null): Promise<void> {
    const { error } = await supabase.rpc('admin_reassign_mentor_rpc', {
      p_team_id: teamId,
      p_new_mentor_id: newMentorId,
    });
    if (error) throw error;
  }

  static async fetchCohortPolicies(): Promise<CohortPolicyModel[]> {
    const { data, error } = await supabase
      .from('cohort_policy_rules')
      .select('*')
      .order('semester', { ascending: true })
      .order('branch', { ascending: true });
    if (error) return [];
    return (data || []).map((r) => mapCohortPolicy(r as Record<string, unknown>));
  }

  static async upsertCohortPolicy(policy: CohortPolicyModel): Promise<CohortPolicyModel> {
    const { data, error } = await supabase.rpc('admin_upsert_cohort_policy_rpc', {
      p_semester: policy.semester,
      p_branch: policy.branch.trim().toUpperCase() || 'ALL',
      p_min_team_size: policy.minTeamSize,
      p_max_team_size: policy.maxTeamSize,
      p_min_distinct_branches: policy.minDistinctBranches,
      p_max_distinct_branches: policy.maxDistinctBranches,
      p_max_members_per_branch: policy.maxMembersPerBranch,
      p_allow_cross_dept_mentor_if_allocated: policy.allowCrossDeptMentorIfAllocated,
      p_max_teams_per_mentor: policy.maxTeamsPerMentor,
      p_team_lock_date: policy.teamLockDate,
    });
    if (error) throw error;
    if (data && typeof data === 'object') {
      return mapCohortPolicy(data as Record<string, unknown>);
    }
    return policy;
  }

  static async fetchProjectGroups(): Promise<AdminProjectGroupModel[]> {
    const { data, error } = await supabase
      .from('admin_project_groups')
      .select('id, name, description, semester, created_at')
      .order('created_at', { ascending: false });
    if (error) return [];
    return (data || []).map((g) => {
      const rec = g as Record<string, unknown>;
      return {
        id: String(rec.id ?? ''),
        name: String(rec.name ?? ''),
        description: String(rec.description ?? ''),
        semester: rec.semester != null ? Number(rec.semester) : null,
        createdAt: rec.created_at ? String(rec.created_at) : undefined,
      };
    });
  }

  static async manageProjectGroup(params: {
    action: 'create' | 'rename' | 'delete' | 'set_members';
    groupId?: string | null;
    name?: string | null;
    description?: string | null;
    semester?: number | null;
    teamIds?: number[] | null;
  }): Promise<Record<string, unknown>> {
    const { data, error } = await supabase.rpc('admin_manage_project_group_rpc', {
      p_action: params.action,
      p_group_id: params.groupId ?? null,
      p_name: params.name ?? null,
      p_description: params.description ?? null,
      p_semester: params.semester ?? null,
      p_team_ids: params.teamIds ?? null,
    });
    if (error) throw error;
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : {};
  }

  static async fetchIdeaClusters(params: {
    semester: number;
    branch?: string | null;
    batch?: number | null;
  }): Promise<IdeaClusterRunModel> {
    const { data, error } = await supabase.rpc('get_idea_clusters_rpc', {
      p_semester: params.semester,
      p_branch: params.branch?.trim() || null,
      p_batch: params.batch ?? null,
    });
    if (error) return { clusters: [] };
    if (data && typeof data === 'object') {
      return mapIdeaClusterRun(data as Record<string, unknown>);
    }
    return { clusters: [] };
  }

  static async triggerIdeaClustering(params: {
    semester: number;
    branch?: string | null;
    batch?: number | null;
  }): Promise<IdeaClusterRunModel> {
    let {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) {
      const refreshed = await supabase.auth.refreshSession();
      session = refreshed.data.session;
    }
    if (!session?.access_token) {
      throw new Error('Authentication session expired. Please sign in again.');
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 65_000);
    try {
      const response = await fetch(`${ENV.mentorAiBaseUrl}/api/admin/projects/cluster`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          semester: params.semester,
          ...(params.branch?.trim() ? { branch: params.branch.trim() } : {}),
          ...(params.batch != null ? { batch: params.batch } : {}),
        }),
        signal: controller.signal,
      });

      const text = await response.text();
      let decoded: unknown = null;
      if (text.trim()) {
        try {
          decoded = JSON.parse(text);
        } catch {
          decoded = null;
        }
      }

      if (!response.ok) {
        const errField =
          decoded && typeof decoded === 'object' && 'error' in decoded
            ? String((decoded as { error: unknown }).error)
            : '';
        if (errField.trim()) throw new Error(errField.trim());
        if (response.status === 404) {
          throw new Error(
            'AI clustering service endpoint was not found (HTTP 404). Please ensure Mentor AI backend is running.'
          );
        }
        throw new Error(`AI clustering service returned HTTP ${response.status}.`);
      }

      if (decoded && typeof decoded === 'object') {
        return mapIdeaClusterRun(decoded as Record<string, unknown>);
      }
      throw new Error('Unexpected response from AI clustering endpoint.');
    } finally {
      window.clearTimeout(timer);
    }
  }

  static async bulkImportRows(params: {
    importType: AdminBulkImportType;
    rows: Array<Record<string, unknown>>;
    updateExisting: boolean;
    dryRun: boolean;
    bypassPolicy?: boolean;
  }): Promise<AdminBulkImportResult> {
    const { data, error } = await supabase.rpc('admin_bulk_import_rpc', {
      p_import_type: params.importType,
      p_rows: params.rows,
      p_update_existing: params.updateExisting,
      p_dry_run: params.dryRun,
      p_bypass_policy: Boolean(params.bypassPolicy),
    });
    if (error) throw error;

    const rec = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const rawErrors = Array.isArray(rec.errors) ? rec.errors : [];

    return {
      dryRun: Boolean(rec.dry_run ?? params.dryRun),
      insertedCount: Number(rec.inserted_count ?? rec.inserted ?? 0),
      updatedCount: Number(rec.updated_count ?? rec.updated ?? 0),
      skippedCount: Number(rec.skipped_count ?? rec.skipped ?? 0),
      errorCount: Number(rec.error_count ?? rawErrors.length ?? 0),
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
      summary: rec.summary ? String(rec.summary) : undefined,
    };
  }

  static async fetchTeamRubricScores(
    teamIds: number[]
  ): Promise<Record<number, Record<string, Record<string, number>>>> {
    const result: Record<number, Record<string, Record<string, number>>> = {};
    if (teamIds.length === 0) return result;

    const batchSize = 200;
    const seenTeamPhase = new Set<string>();

    for (let i = 0; i < teamIds.length; i += batchSize) {
      const batch = teamIds.slice(i, i + batchSize);
      const { data, error } = await supabase
        .from('team_evaluations')
        .select('id, team_id, phase_name, rubric_scores, updated_at')
        .in('team_id', batch)
        .neq('phase_name', '__MARKS_VISIBILITY__')
        .order('updated_at', { ascending: false })
        .order('id', { ascending: false });

      if (error || !data) continue;

      for (const row of data) {
        const rec = row as {
          team_id?: number | null;
          phase_name?: string | null;
          rubric_scores?: unknown;
        };
        const teamId = rec.team_id;
        const phaseName = rec.phase_name || '';
        if (!teamId || !phaseName) continue;

        const key = `${teamId}::${phaseName}`;
        if (seenTeamPhase.has(key)) continue;
        seenTeamPhase.add(key);

        const parsed = extractFlatCriteriaScores(rec.rubric_scores);
        if (!result[teamId]) result[teamId] = {};
        result[teamId][phaseName] = parsed;
      }
    }

    return result;
  }

  static async fetchCooldownMentorIds(hours = 24): Promise<Set<string>> {
    const cutoffIso = new Date(Date.now() - hours * 3600 * 1000).toISOString();
    const { data, error } = await supabase
      .from('reminder_cooldowns')
      .select('mentor_id, last_sent_at')
      .gte('last_sent_at', cutoffIso);
    if (error || !data) return new Set();
    return new Set(
      data
        .map((r) => (r as { mentor_id?: string | null }).mentor_id || '')
        .filter(Boolean)
    );
  }

  static async sendFacultyReminder(params: {
    mentorIds: string[];
    subject: string;
    message: string;
    phaseLabel: string;
    filterJson: Record<string, unknown>;
  }): Promise<ReminderDispatchResult> {
    const { data, error } = await supabase.functions.invoke('send-team-notification', {
      body: {
        template: 'ADMIN_FACULTY_REMINDER',
        mentorIds: params.mentorIds,
        subject: params.subject,
        message: params.message,
        phaseLabel: params.phaseLabel,
        filterJson: params.filterJson,
      },
    });

    if (error) throw error;
    const rec = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    return {
      campaignId: String(rec.campaignId ?? ''),
      recipientCount: Number(rec.recipientCount ?? 0),
      succeededCount: Number(rec.succeededCount ?? 0),
      failedCount: Number(rec.failedCount ?? 0),
      skippedCooldownCount: Number(rec.skippedCooldownCount ?? 0),
      errors: Array.isArray(rec.errors) ? rec.errors.map(String) : [],
    };
  }

  static async fetchAuditLogs(limit = 50): Promise<AdminAuditLogEntry[]> {
    const { data, error } = await supabase
      .from('admin_audit_logs')
      .select('id, action, target_type, target_id, diff_json, created_at')
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error || !data) return [];
    return data.map((r) => {
      const rec = r as Record<string, unknown>;
      return {
        id: String(rec.id ?? ''),
        action: String(rec.action ?? ''),
        targetType: String(rec.target_type ?? ''),
        targetId: String(rec.target_id ?? ''),
        diffJson:
          rec.diff_json && typeof rec.diff_json === 'object' && !Array.isArray(rec.diff_json)
            ? (rec.diff_json as Record<string, unknown>)
            : {},
        createdAt: String(rec.created_at ?? ''),
      };
    });
  }
}
