import { apiClient, ApiError } from '../lib/apiClient';
import { REPORTS_BUCKET } from '../config/constants';
import { fastCache } from '../utils/cache';
import { generateSecureTeamCode } from '../utils/auth-security';
import { AuthService, mapProfileRowToModel } from './auth.service';
import { StorageService, UploadPhase } from './storage.service';
import { TeamSyncBroadcaster } from './teamSyncBroadcaster';
import {
  JoinRequestModel,
  LeadTransferRequestModel,
  MentorRequestModel,
  ProfileModel,
  ProgressHistoryEntry,
  TeamDeparture,
  TeamDirectoryEntry,
  TeamEvaluation,
  TeamInvitationModel,
  TeamModel,
  TeamReportModel,
  TeamReportSlot,
} from '../types';

interface SyncRecordItem {
  entity_type: string;
  entity_id: string;
  sync_seq: number;
  version: number;
  deleted_at: string | null;
  data: Record<string, unknown>;
}

interface SyncSnapshot {
  recordsByType: Map<string, Record<string, unknown>[]>;
  profilesById: Map<string, Record<string, unknown>>;
  teamsById: Map<number, Record<string, unknown>>;
  marksVisibleByTeam: Map<number, boolean>;
}

const teamIdByInvitationCache = new Map<number, number>();
const teamIdByJoinRequestCache = new Map<number, number>();
const teamIdByLeadTransferCache = new Map<number, number>();
const teamIdByMentorRequestCache = new Map<number, number>();
const marksVisibilityCache = new Map<number, boolean>();

function invalidateTeamCaches(teamId?: number): void {
  fastCache.invalidate('sync_snapshot');
  if (teamId) {
    fastCache.invalidate(`team_${teamId}`);
    fastCache.invalidate(`eval_${teamId}`);
  } else {
    fastCache.invalidate('team_');
    fastCache.invalidate('eval_');
  }
  fastCache.invalidate('my_team_');
  fastCache.invalidate('mentor_teams_');
  fastCache.invalidate('all_teams_');
  fastCache.invalidate('team_directory');
}

export class TeamService {
  private static async fetchSyncSnapshot(): Promise<SyncSnapshot> {
    return fastCache.dedupe(
      'sync_snapshot',
      async () => {
        const recordsByType = new Map<string, Record<string, unknown>[]>();
        const profilesById = new Map<string, Record<string, unknown>>();
        const teamsById = new Map<number, Record<string, unknown>>();
        const marksVisibleByTeam = new Map<number, boolean>();

        try {
          let sinceSeq = 0;
          let pages = 0;
          let hasMore = true;

          while (hasMore && pages < 5) {
            pages += 1;
            const res = await apiClient.getJson<{
              teams?: Record<string, unknown>[];
              records?: SyncRecordItem[];
              marks_redacted_team_ids?: number[];
              next_seq?: number;
              has_more?: boolean;
            }>('/api/v1/sync/pull', {
              queryParameters: { since_seq: sinceSeq, limit: 500 },
            });

            if (Array.isArray(res?.teams)) {
              for (const t of res.teams) {
                const tid = Number(t.id ?? t.team_id);
                if (tid > 0) teamsById.set(tid, t);
              }
            }
            if (Array.isArray(res?.marks_redacted_team_ids)) {
              for (const tid of res.marks_redacted_team_ids) {
                marksVisibleByTeam.set(Number(tid), false);
              }
            }
            if (Array.isArray(res?.records)) {
              for (const rec of res.records) {
                if (rec.deleted_at) continue;
                const bucket = recordsByType.get(rec.entity_type) || [];
                bucket.push(rec.data);
                recordsByType.set(rec.entity_type, bucket);

                if (rec.entity_type === 'profiles' && rec.data?.id) {
                  profilesById.set(String(rec.data.id), rec.data);
                } else if (rec.entity_type === 'teams' && rec.data?.id) {
                  teamsById.set(Number(rec.data.id), rec.data);
                } else if (
                  rec.entity_type === 'team_evaluations' &&
                  rec.data?.phase_name === '__MARKS_VISIBILITY__'
                ) {
                  const tid = Number(rec.data.team_id);
                  marksVisibleByTeam.set(tid, Number(rec.data.total_marks ?? 0) >= 1);
                }
              }
            }

            hasMore = Boolean(res?.has_more);
            if (typeof res?.next_seq === 'number' && res.next_seq > sinceSeq) {
              sinceSeq = res.next_seq;
            } else {
              break;
            }
          }
        } catch (err) {
          // Admins or tenants with offline_sync disabled gracefully fall back to empty sync delta
          if (!(err instanceof ApiError && (err.isForbidden || err.isFeatureDisabled))) {
            throw err;
          }
        }

        return { recordsByType, profilesById, teamsById, marksVisibleByTeam };
      },
      4_000
    );
  }

  static async fetchMyTeam(userId: string): Promise<TeamModel | null> {
    return fastCache.dedupe(`my_team_${userId}`, async () => {
      const me = await AuthService.fetchMe();
      if (!me.teamId) return null;
      const team = await this.fetchTeamById(me.teamId);
      if (team?.mentorId) {
        await AuthService.loadProfile(team.mentorId).catch(() => null);
      }
      return team;
    });
  }

  static async fetchTeamById(teamId: number): Promise<TeamModel | null> {
    return fastCache.dedupe(`team_${teamId}`, async () => {
      try {
        const detail = await apiClient.getJson<{
          team?: Record<string, unknown>;
          roster?: Record<string, unknown>[];
        }>(`/api/v1/teams/${teamId}`);

        if (!detail?.team) return null;
        if (Array.isArray(detail.roster)) {
          const mappedRoster = detail.roster.map((r) => mapProfileRowToModel(r));
          fastCache.set(`roster_${teamId}`, mappedRoster, 30_000);
        }
        return this.mapTeam(detail.team);
      } catch (err) {
        if (err instanceof ApiError && err.statusCode === 404) {
          return null;
        }
        throw err;
      }
    });
  }

  static async fetchRoster(teamId: number): Promise<ProfileModel[]> {
    return fastCache.dedupe(`roster_${teamId}`, async () => {
      const detail = await apiClient.getJson<{
        team?: Record<string, unknown>;
        roster?: Record<string, unknown>[];
      }>(`/api/v1/teams/${teamId}`);

      const rawRoster = Array.isArray(detail?.roster) ? detail.roster : [];
      const mapped = rawRoster.map((r) => mapProfileRowToModel(r));
      const leaderId = detail?.team?.leader_id ? String(detail.team.leader_id) : '';
      return mapped.sort((a, b) => {
        if (a.id === leaderId) return -1;
        if (b.id === leaderId) return 1;
        return a.fullName.localeCompare(b.fullName);
      });
    });
  }

  static async fetchTeamMembers(teamId: number): Promise<ProfileModel[]> {
    return this.fetchRoster(teamId);
  }

  static async inspectTeamRoster(teamId: number): Promise<ProfileModel[]> {
    return this.fetchRoster(teamId);
  }

  static async fetchBatchRosters(teamIds: number[]): Promise<Record<number, ProfileModel[]>> {
    const result: Record<number, ProfileModel[]> = {};
    if (teamIds.length === 0) return result;
    const uniqueIds = Array.from(new Set(teamIds.filter((id) => id > 0)));

    // Bounded concurrency batch of 6 requests to avoid rate-limit bursts
    const CONCURRENCY = 6;
    for (let i = 0; i < uniqueIds.length; i += CONCURRENCY) {
      const chunk = uniqueIds.slice(i, i + CONCURRENCY);
      const settled = await Promise.all(
        chunk.map(async (tid) => {
          const roster = await this.fetchRoster(tid).catch(() => [] as ProfileModel[]);
          return [tid, roster] as const;
        })
      );
      for (const [tid, roster] of settled) {
        result[tid] = roster;
      }
    }
    return result;
  }

  static async findTeamByCode(code: string): Promise<TeamModel | null> {
    const upper = code.trim().toUpperCase();
    if (!upper) return null;

    const dir = await apiClient
      .getJson<{ items?: Record<string, unknown>[] }>('/api/v1/teams', {
        queryParameters: { mode: 'directory', limit: 100 },
      })
      .catch(() => ({ items: [] }));

    const match = (dir?.items || []).find(
      (item) => String(item.team_code ?? '').trim().toUpperCase() === upper
    );
    if (match) return this.mapTeam(match);

    const defRes = await apiClient
      .getJson<{ items?: Record<string, unknown>[] }>('/api/v1/teams', {
        queryParameters: { mode: 'default', limit: 100 },
      })
      .catch(() => ({ items: [] }));
    const defMatch = (defRes?.items || []).find(
      (item) => String(item.team_code ?? '').trim().toUpperCase() === upper
    );
    return defMatch ? this.mapTeam(defMatch) : null;
  }

  static async updateTeamName(_teamId: number, _newTeamName: string): Promise<void> {
    throw new Error('Team names are locked after formation under current workspace policy.');
  }

  static async fetchMentorTeams(mentorId: string): Promise<TeamModel[]> {
    return fastCache.dedupe(`mentor_teams_${mentorId}`, async () => {
      const res = await apiClient.getJson<{ items?: Record<string, unknown>[] }>('/api/v1/teams', {
        queryParameters: { mode: 'default', limit: 100 },
      });
      const items = Array.isArray(res?.items) ? res.items : [];
      return items.map((r) => this.mapTeam(r));
    });
  }

  static async fetchAllTeams(excludeTeamId?: number, limit = 50, offset = 0): Promise<TeamModel[]> {
    const cacheKey = `all_teams_${excludeTeamId ?? 'none'}_${limit}_${offset}`;
    return fastCache.dedupe(cacheKey, async () => {
      const res = await apiClient.getJson<{ items?: Record<string, unknown>[] }>('/api/v1/teams', {
        queryParameters: { mode: 'recruiting', limit, cursor: offset },
      });
      const items = Array.isArray(res?.items) ? res.items : [];
      const mapped = items.map((r) => this.mapTeam(r));
      return excludeTeamId ? mapped.filter((t) => t.id !== excludeTeamId) : mapped;
    });
  }

  static async fetchTeamDirectory(limit = 100, offset = 0): Promise<TeamDirectoryEntry[]> {
    return fastCache.dedupe(`team_directory_${limit}_${offset}`, async () => {
      const res = await apiClient.getJson<{ items?: Record<string, unknown>[] }>('/api/v1/teams', {
        queryParameters: { mode: 'directory', limit, cursor: offset },
      });
      const items = Array.isArray(res?.items) ? res.items : [];
      return items.map((r) => ({
        team: this.mapTeam(r),
        leaderName: r.leader_name ? String(r.leader_name) : undefined,
        leaderUsn: r.leader_usn ? String(r.leader_usn) : undefined,
        leaderEmail: r.leader_email ? String(r.leader_email) : undefined,
      }));
    });
  }

  static async createTeam(data: {
    leaderId?: string;
    teamName: string;
    projectTitle: string;
    projectGist: string;
    abstractText?: string;
    objectives?: string;
    theme: string;
    projectCategory?: string;
    branch: string;
    maxSize?: number;
    isRecruiting?: boolean;
    invitees?: ProfileModel[];
    onInviteWarning?: (msg: string) => void;
  }): Promise<TeamModel> {
    const created = await apiClient.postJson<Record<string, unknown>>('/api/v1/teams', {
      team_code: generateSecureTeamCode(),
      team_name: data.teamName.trim(),
      project_title: data.projectTitle.trim(),
      project_gist: data.projectGist.trim(),
      abstract: data.abstractText?.trim() || data.projectGist.trim() || null,
      objectives: data.objectives?.trim() || null,
      theme: data.theme.trim(),
      branch: data.branch.trim() || 'CSE',
      max_size: data.maxSize ?? 4,
      is_recruiting: data.isRecruiting ?? true,
    });

    const team = this.mapTeam(created);
    invalidateTeamCaches();
    TeamSyncBroadcaster.emit(team.id, 'team');

    if (data.invitees && data.invitees.length > 0) {
      for (const inv of data.invitees) {
        try {
          await this.sendInvitation(team.id, inv.id);
        } catch (invErr: unknown) {
          const msg =
            invErr instanceof Error ? invErr.message : `Could not invite ${inv.fullName}.`;
          data.onInviteWarning?.(`${inv.fullName}: ${msg}`);
        }
      }
    }

    return team;
  }

  static async updateProjectInfo(data: {
    teamId: number;
    projectTitle: string;
    projectGist: string;
    theme: string;
    branch: string;
    abstractText?: string;
    objectives?: string;
    projectCategory?: string;
  }): Promise<void> {
    await apiClient.patchJson(`/api/v1/teams/${data.teamId}/project`, {
      project_title: data.projectTitle.trim(),
      abstract: (data.abstractText ?? data.projectGist ?? '').trim(),
      objectives: (data.objectives ?? '').trim(),
      theme: data.theme.trim() || null,
    });

    invalidateTeamCaches(data.teamId);
    TeamSyncBroadcaster.emit(data.teamId, 'team');
  }

  static async updateProgress(data: {
    teamId: number;
    progressPct: number;
    milestoneNote: string;
    updatedBy?: string;
  }): Promise<void> {
    await apiClient.patchJson(`/api/v1/teams/${data.teamId}/progress`, {
      progress_pct: Math.max(0, Math.min(100, Math.round(data.progressPct))),
      milestone_note: data.milestoneNote.trim(),
    });

    invalidateTeamCaches(data.teamId);
    TeamSyncBroadcaster.emit(data.teamId, 'team');
  }

  static async fetchProgressHistory(teamId: number): Promise<ProgressHistoryEntry[]> {
    const snapshot = await this.fetchSyncSnapshot();
    const rawList = snapshot.recordsByType.get('progress_history') || [];
    return rawList
      .filter((r) => Number(r.team_id) === teamId)
      .map((r) => ({
        id: Number(r.id),
        teamId: Number(r.team_id),
        updatedBy: String(r.updated_by ?? ''),
        progressPct: Number(r.progress_pct ?? 0),
        milestoneNote: String(r.milestone_note ?? ''),
        recordedAt: String(r.recorded_at ?? r.created_at ?? new Date().toISOString()),
      }))
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime());
  }

  static async leaveTeam(teamIdOverride?: number): Promise<number> {
    let resolvedTeamId = teamIdOverride;
    if (!resolvedTeamId) {
      const me = await AuthService.fetchMe();
      if (!me.teamId) {
        throw new Error('You are not currently in an active team.');
      }
      resolvedTeamId = me.teamId;
    }

    const res = await apiClient.postJson<{ team_id?: number; removed_contributions?: number }>(
      `/api/v1/teams/${resolvedTeamId}/leave`,
      {}
    );
    invalidateTeamCaches(resolvedTeamId);
    TeamSyncBroadcaster.emit(resolvedTeamId, 'members');
    return Number(res?.removed_contributions ?? 0);
  }

  static async removeTeamMember(_teamId: number, _memberId: string): Promise<void> {
    throw new Error(
      'Team leads cannot forcibly remove teammates; the member must leave using the Leave Team action or contact an administrator.'
    );
  }

  static async fetchDepartures(_teamId: number): Promise<TeamDeparture[]> {
    // Departure audit records are privileged and no longer exposed via client-side PostgREST reads
    return [];
  }

  static async claimTeam(params: {
    teamId: number;
    mentorId: string;
    teamCode?: string;
  }): Promise<TeamModel | null> {
    let resolvedTeamId = params.teamId;
    const cleanCode = params.teamCode?.trim().toUpperCase();

    if ((!resolvedTeamId || resolvedTeamId <= 0) && cleanCode) {
      const found = await this.findTeamByCode(cleanCode);
      if (!found) return null;
      resolvedTeamId = found.id;
    }
    if (!resolvedTeamId || resolvedTeamId <= 0) return null;

    const claimRes = await apiClient.postJson<{ claimed?: boolean }>(
      `/api/v1/teams/${resolvedTeamId}/claim`,
      cleanCode ? { team_code: cleanCode } : {}
    );
    if (!claimRes?.claimed) return null;

    invalidateTeamCaches(resolvedTeamId);
    TeamSyncBroadcaster.emit(resolvedTeamId, 'team');
    return this.fetchTeamById(resolvedTeamId);
  }

  static async abandonTeam(teamId: number): Promise<void> {
    await apiClient.postJson(`/api/v1/teams/${teamId}/abandon`, {});
    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'team');
  }

  static async searchAvailableStudents(
    query = '',
    branch = '',
    section = '',
    semester?: number,
    limit = 50,
    offset = 0
  ): Promise<ProfileModel[]> {
    const cacheKey = `avail_students_${query.trim().toLowerCase()}_${branch.trim().toLowerCase()}_${section}_${semester ?? 'all'}_${limit}_${offset}`;
    return fastCache.dedupe(
      cacheKey,
      async () => {
        const rows = await apiClient.getJson<Record<string, unknown>[]>(
          '/api/v1/teams/available-students',
          {
            queryParameters: {
              query: query.trim() || undefined,
              branch: branch.trim() || undefined,
              section: section.trim() || undefined,
              semester: semester ?? undefined,
              limit,
              offset,
            },
          }
        );
        const list = Array.isArray(rows) ? rows : [];
        return list.map((p) => mapProfileRowToModel(p, 'STUDENT'));
      },
      15_000
    );
  }

  static async fetchSentInvitations(teamId: number): Promise<TeamInvitationModel[]> {
    const snapshot = await this.fetchSyncSnapshot();
    const rawList = snapshot.recordsByType.get('team_invitations') || [];
    return rawList
      .filter((r) => Number(r.team_id) === teamId)
      .map((r) => {
        const id = Number(r.id);
        teamIdByInvitationCache.set(id, teamId);
        return {
          id,
          teamId,
          studentId: String(r.student_id ?? ''),
          inviteeId: String(r.student_id ?? ''),
          status: String(r.status ?? 'PENDING') as TeamInvitationModel['status'],
          createdAt: String(r.created_at ?? new Date().toISOString()),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  static async fetchTeamSentInvitations(teamId: number): Promise<TeamInvitationModel[]> {
    return this.fetchSentInvitations(teamId);
  }

  static async fetchStudentInvitations(studentId: string): Promise<TeamInvitationModel[]> {
    const snapshot = await this.fetchSyncSnapshot();
    const rawList = snapshot.recordsByType.get('team_invitations') || [];
    return rawList
      .filter((r) => String(r.student_id ?? '') === studentId && r.status === 'PENDING')
      .map((r) => {
        const id = Number(r.id);
        const tid = Number(r.team_id);
        teamIdByInvitationCache.set(id, tid);
        const tRaw = snapshot.teamsById.get(tid);
        const leaderProf = tRaw?.leader_id
          ? snapshot.profilesById.get(String(tRaw.leader_id))
          : undefined;
        return {
          id,
          teamId: tid,
          teamName: tRaw?.team_name ? String(tRaw.team_name) : `Team #${tid}`,
          projectTitle: tRaw?.project_title ? String(tRaw.project_title) : undefined,
          leaderName: leaderProf?.full_name ? String(leaderProf.full_name) : undefined,
          leaderBranch: tRaw?.branch ? String(tRaw.branch) : undefined,
          studentId: String(r.student_id ?? ''),
          inviteeId: String(r.student_id ?? ''),
          status: String(r.status ?? 'PENDING') as TeamInvitationModel['status'],
          createdAt: String(r.created_at ?? new Date().toISOString()),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  static async fetchTeamInvitations(studentId: string): Promise<TeamInvitationModel[]> {
    return this.fetchStudentInvitations(studentId);
  }

  private static async resolveInvitationTeamId(invitationId: number): Promise<number> {
    const cached = teamIdByInvitationCache.get(invitationId);
    if (cached) return cached;
    const snapshot = await this.fetchSyncSnapshot();
    const match = (snapshot.recordsByType.get('team_invitations') || []).find(
      (r) => Number(r.id) === invitationId
    );
    if (match) return Number(match.team_id);
    throw new Error('Invitation team context could not be resolved.');
  }

  static async cancelInvitation(teamIdOrId: number, studentId?: string): Promise<void> {
    let targetTeamId: number;
    let invitationId = teamIdOrId;

    if (studentId) {
      const sent = await this.fetchSentInvitations(teamIdOrId);
      const pending = sent.find(
        (inv) => inv.studentId === studentId && inv.status === 'PENDING'
      );
      if (!pending) return;
      invitationId = pending.id;
      targetTeamId = teamIdOrId;
    } else {
      targetTeamId = await this.resolveInvitationTeamId(invitationId);
    }

    await apiClient.postJson(`/api/v1/teams/${targetTeamId}/invitations`, {
      action: 'cancel',
      invitation_id: invitationId,
    });
    invalidateTeamCaches(targetTeamId);
    TeamSyncBroadcaster.emit(targetTeamId, 'members');
  }

  static async cancelTeamInvitation(teamIdOrId: number, studentId?: string): Promise<void> {
    return this.cancelInvitation(teamIdOrId, studentId);
  }

  static async sendInvitation(teamId: number, studentId: string): Promise<void> {
    await apiClient.postJson(`/api/v1/teams/${teamId}/invitations`, {
      action: 'create',
      student_id: studentId,
    });
    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'members');
  }

  static async sendTeamInvitation(teamId: number, studentId: string): Promise<void> {
    return this.sendInvitation(teamId, studentId);
  }

  static async respondToInvitation(
    invitationId: number,
    accept: boolean,
    teamIdOverride?: number
  ): Promise<void> {
    const teamId = teamIdOverride ?? (await this.resolveInvitationTeamId(invitationId));
    await apiClient.postJson(`/api/v1/teams/${teamId}/invitations`, {
      action: accept ? 'accept' : 'reject',
      invitation_id: invitationId,
    });
    invalidateTeamCaches();
    TeamSyncBroadcaster.emit(teamId, 'members');
  }

  static async fetchJoinRequests(
    teamId: number,
    pendingOnly = false
  ): Promise<JoinRequestModel[]> {
    const snapshot = await this.fetchSyncSnapshot();
    const rawList = (snapshot.recordsByType.get('join_requests') || []).filter(
      (r) => Number(r.team_id) === teamId && (!pendingOnly || r.status === 'PENDING')
    );

    let studentLookup = snapshot.profilesById;
    if (rawList.some((r) => !studentLookup.has(String(r.student_id)))) {
      const avail = await this.searchAvailableStudents('', '', '', undefined, 100, 0).catch(
        () => [] as ProfileModel[]
      );
      if (avail.length > 0) {
        const merged = new Map(studentLookup);
        for (const p of avail) {
          merged.set(p.id, {
            id: p.id,
            full_name: p.fullName,
            usn: p.usn,
            branch: p.branch,
            skills: p.skills,
          });
        }
        studentLookup = merged;
      }
    }

    return rawList
      .map((r) => {
        const id = Number(r.id);
        const sid = String(r.student_id ?? '');
        teamIdByJoinRequestCache.set(id, teamId);
        const prof = studentLookup.get(sid);
        return {
          id,
          teamId,
          studentId: sid,
          studentName: prof?.full_name ? String(prof.full_name) : undefined,
          studentUsn: prof?.usn ? String(prof.usn) : undefined,
          studentBranch: prof?.branch ? String(prof.branch) : undefined,
          skills: Array.isArray(prof?.skills) ? prof.skills.map(String) : undefined,
          message: r.message ? String(r.message) : undefined,
          note: r.message ? String(r.message) : undefined,
          status: String(r.status ?? 'PENDING') as JoinRequestModel['status'],
          createdAt: String(r.created_at ?? new Date().toISOString()),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  static async sendJoinRequest(teamId: number, _studentId: string, message = ''): Promise<void> {
    await apiClient.postJson(`/api/v1/teams/${teamId}/join-requests`, {
      action: 'create',
      message: message.trim() || null,
    });
    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'members');
  }

  static async respondToJoinRequest(
    requestId: number,
    accept: boolean,
    teamIdOverride?: number
  ): Promise<void> {
    let teamId = teamIdOverride ?? teamIdByJoinRequestCache.get(requestId);
    if (!teamId) {
      const snapshot = await this.fetchSyncSnapshot();
      const found = (snapshot.recordsByType.get('join_requests') || []).find(
        (r) => Number(r.id) === requestId
      );
      if (found) teamId = Number(found.team_id);
    }
    if (!teamId) {
      throw new Error('Team context missing for join request response.');
    }

    await apiClient.postJson(`/api/v1/teams/${teamId}/join-requests`, {
      action: accept ? 'accept' : 'reject',
      request_id: requestId,
    });
    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'members');
  }

  static async fetchStudentJoinRequests(studentId: string): Promise<JoinRequestModel[]> {
    const snapshot = await this.fetchSyncSnapshot();
    return (snapshot.recordsByType.get('join_requests') || [])
      .filter((r) => String(r.student_id ?? '') === studentId)
      .map((r) => {
        const id = Number(r.id);
        const tid = Number(r.team_id);
        teamIdByJoinRequestCache.set(id, tid);
        return {
          id,
          teamId: tid,
          studentId,
          message: r.message ? String(r.message) : undefined,
          status: String(r.status ?? 'PENDING') as JoinRequestModel['status'],
          createdAt: String(r.created_at ?? new Date().toISOString()),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  static async listFacultyMentors(query = '', department = ''): Promise<ProfileModel[]> {
    const rows = await apiClient.getJson<Record<string, unknown>[]>('/api/v1/mentors', {
      queryParameters: {
        query: query.trim() || undefined,
        department: department.trim() || undefined,
      },
    });
    const list = Array.isArray(rows) ? rows : [];
    return list.map((m) => mapProfileRowToModel(m, 'MENTOR'));
  }

  static async sendMentorRequest(
    teamId: number,
    mentorId: string,
    _message = ''
  ): Promise<void> {
    await apiClient.postJson(`/api/v1/teams/${teamId}/mentor-requests`, {
      action: 'create',
      mentor_id: mentorId,
    });
    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'team');
  }

  static async fetchTeamSentMentorRequests(teamId: number): Promise<MentorRequestModel[]> {
    const [snapshot, mentors] = await Promise.all([
      this.fetchSyncSnapshot(),
      this.listFacultyMentors().catch(() => [] as ProfileModel[]),
    ]);
    const mentorById = new Map(mentors.map((m) => [m.id, m]));

    return (snapshot.recordsByType.get('mentor_requests') || [])
      .filter((r) => Number(r.team_id) === teamId)
      .map((r) => {
        const id = Number(r.id);
        const mid = String(r.mentor_id ?? '');
        teamIdByMentorRequestCache.set(id, teamId);
        const mProf = mentorById.get(mid);
        return {
          id,
          teamId,
          mentorId: mid,
          requestedBy: r.requested_by ? String(r.requested_by) : undefined,
          mentorName: mProf?.fullName,
          mentorDepartment: mProf?.department,
          mentorFacultyCode: mProf?.facultyCode,
          mentorEmail: mProf?.email,
          status: String(r.status ?? 'PENDING') as MentorRequestModel['status'],
          createdAt: String(r.created_at ?? new Date().toISOString()),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  static async fetchIncomingMentorRequests(mentorId: string): Promise<MentorRequestModel[]> {
    const [snapshot, dir] = await Promise.all([
      this.fetchSyncSnapshot(),
      this.fetchTeamDirectory(100, 0).catch(() => [] as TeamDirectoryEntry[]),
    ]);
    const dirById = new Map(dir.map((d) => [d.team.id, d]));

    return (snapshot.recordsByType.get('mentor_requests') || [])
      .filter((r) => String(r.mentor_id ?? '') === mentorId && r.status === 'PENDING')
      .map((r) => {
        const id = Number(r.id);
        const tid = Number(r.team_id);
        teamIdByMentorRequestCache.set(id, tid);
        const dEntry = dirById.get(tid);
        const tRaw = snapshot.teamsById.get(tid);
        return {
          id,
          teamId: tid,
          mentorId,
          requestedBy: r.requested_by ? String(r.requested_by) : undefined,
          teamName: dEntry?.team.teamName || (tRaw?.team_name ? String(tRaw.team_name) : `Team #${tid}`),
          teamCode: dEntry?.team.teamCode || (tRaw?.team_code ? String(tRaw.team_code) : undefined),
          projectTitle: dEntry?.team.projectTitle || (tRaw?.project_title ? String(tRaw.project_title) : undefined),
          projectGist: dEntry?.team.projectGist || (tRaw?.project_gist ? String(tRaw.project_gist) : undefined),
          theme: dEntry?.team.theme || (tRaw?.theme ? String(tRaw.theme) : undefined),
          branch: dEntry?.team.branch || (tRaw?.branch ? String(tRaw.branch) : undefined),
          leaderName: dEntry?.leaderName,
          leaderUsn: dEntry?.leaderUsn,
          status: String(r.status ?? 'PENDING') as MentorRequestModel['status'],
          createdAt: String(r.created_at ?? new Date().toISOString()),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  static async respondToMentorRequest(
    requestId: number,
    accept: boolean,
    teamIdOverride?: number
  ): Promise<void> {
    let teamId = teamIdOverride ?? teamIdByMentorRequestCache.get(requestId);
    if (!teamId) {
      const snapshot = await this.fetchSyncSnapshot();
      const found = (snapshot.recordsByType.get('mentor_requests') || []).find(
        (r) => Number(r.id) === requestId
      );
      if (found) teamId = Number(found.team_id);
    }
    if (!teamId) {
      throw new Error('Team context missing for mentor request response.');
    }

    await apiClient.postJson(`/api/v1/teams/${teamId}/mentor-requests`, {
      action: accept ? 'accept' : 'reject',
      request_id: requestId,
    });
    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'team');
  }

  static async cancelMentorRequest(teamId: number, mentorId: string): Promise<void> {
    const sent = await this.fetchTeamSentMentorRequests(teamId);
    const pending = sent.find((r) => r.mentorId === mentorId && r.status === 'PENDING');
    if (!pending) return;

    await apiClient.postJson(`/api/v1/teams/${teamId}/mentor-requests`, {
      action: 'reject',
      request_id: pending.id,
    });
    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'team');
  }

  static async fetchIncomingLeadTransfers(
    userId: string
  ): Promise<LeadTransferRequestModel[]> {
    const snapshot = await this.fetchSyncSnapshot();
    return (snapshot.recordsByType.get('lead_transfer_requests') || [])
      .filter((r) => String(r.to_user_id ?? '') === userId && r.status === 'PENDING')
      .map((r) => {
        const id = Number(r.id);
        const tid = Number(r.team_id);
        teamIdByLeadTransferCache.set(id, tid);
        const tRaw = snapshot.teamsById.get(tid);
        const fromProf = snapshot.profilesById.get(String(r.from_user_id ?? ''));
        const toProf = snapshot.profilesById.get(String(r.to_user_id ?? ''));
        return {
          id,
          teamId: tid,
          teamName: tRaw?.team_name ? String(tRaw.team_name) : `Team #${tid}`,
          fromUserId: String(r.from_user_id ?? ''),
          fromUserName: fromProf?.full_name ? String(fromProf.full_name) : undefined,
          toUserId: String(r.to_user_id ?? ''),
          toUserName: toProf?.full_name ? String(toProf.full_name) : undefined,
          status: String(r.status ?? 'PENDING') as LeadTransferRequestModel['status'],
          createdAt: String(r.created_at ?? new Date().toISOString()),
        };
      });
  }

  static async fetchOutgoingLeadTransfer(
    teamId: number
  ): Promise<LeadTransferRequestModel | null> {
    const snapshot = await this.fetchSyncSnapshot();
    const match = (snapshot.recordsByType.get('lead_transfer_requests') || []).find(
      (r) => Number(r.team_id) === teamId && r.status === 'PENDING'
    );
    if (!match) return null;

    const id = Number(match.id);
    teamIdByLeadTransferCache.set(id, teamId);
    const toProf = snapshot.profilesById.get(String(match.to_user_id ?? ''));
    return {
      id,
      teamId,
      fromUserId: String(match.from_user_id ?? ''),
      toUserId: String(match.to_user_id ?? ''),
      toUserName: toProf?.full_name ? String(toProf.full_name) : undefined,
      status: 'PENDING',
      createdAt: String(match.created_at ?? new Date().toISOString()),
    };
  }

  static async requestLeadTransfer(
    teamId: number,
    _fromUserId: string,
    toUserId: string
  ): Promise<void> {
    await apiClient.postJson(`/api/v1/teams/${teamId}/lead-transfer`, {
      action: 'create',
      to_user_id: toUserId,
    });
    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'members');
  }

  static async respondToLeadTransfer(
    requestId: number,
    accept: boolean,
    teamIdOverride?: number
  ): Promise<void> {
    let teamId = teamIdOverride ?? teamIdByLeadTransferCache.get(requestId);
    if (!teamId) {
      const snapshot = await this.fetchSyncSnapshot();
      const found = (snapshot.recordsByType.get('lead_transfer_requests') || []).find(
        (r) => Number(r.id) === requestId
      );
      if (found) teamId = Number(found.team_id);
    }
    if (!teamId) {
      throw new Error('Team context missing for lead transfer response.');
    }

    await apiClient.postJson(`/api/v1/teams/${teamId}/lead-transfer`, {
      action: accept ? 'accept' : 'reject',
      request_id: requestId,
    });
    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'members');
  }

  static async cancelLeadTransfer(
    requestId: number,
    teamIdOverride?: number
  ): Promise<void> {
    return this.respondToLeadTransfer(requestId, false, teamIdOverride);
  }

  static async revertLeadToMember(teamIdOverride?: number): Promise<void> {
    let resolvedTeamId = teamIdOverride;
    if (!resolvedTeamId) {
      const me = await AuthService.fetchMe();
      if (!me.teamId) {
        throw new Error('No active team found.');
      }
      resolvedTeamId = me.teamId;
    }

    await apiClient.postJson(`/api/v1/teams/${resolvedTeamId}/lead-transfer`, {
      action: 'revert',
    });
    invalidateTeamCaches(resolvedTeamId);
    TeamSyncBroadcaster.emit(resolvedTeamId, 'members');
  }

  static async fetchBatchTeamEvaluations(
    teamIds: number[]
  ): Promise<Record<number, TeamEvaluation[]>> {
    const out: Record<number, TeamEvaluation[]> = {};
    if (teamIds.length === 0) return out;
    const uniqueIds = Array.from(new Set(teamIds.filter((id) => id > 0)));

    const CONCURRENCY = 8;
    for (let i = 0; i < uniqueIds.length; i += CONCURRENCY) {
      const chunk = uniqueIds.slice(i, i + CONCURRENCY);
      const settled = await Promise.all(
        chunk.map(async (tid) => {
          const evals = await this.fetchTeamEvaluations(tid).catch(() => [] as TeamEvaluation[]);
          return [tid, evals] as const;
        })
      );
      for (const [tid, evals] of settled) {
        out[tid] = evals;
      }
    }
    return out;
  }

  static async fetchTeamEvaluations(teamId: number): Promise<TeamEvaluation[]> {
    return fastCache.dedupe(`eval_${teamId}`, async () => {
      const res = await apiClient.getJson<{
        team_id?: number;
        marks_visible?: boolean;
        evaluations?: Record<string, unknown>[];
      }>(`/api/v1/teams/${teamId}/evaluations`);

      if (typeof res?.marks_visible === 'boolean') {
        marksVisibilityCache.set(teamId, res.marks_visible);
      }

      const evals = Array.isArray(res?.evaluations) ? res.evaluations : [];
      return evals.map((e) => ({
        id: Number(e.id),
        teamId: Number(e.team_id ?? teamId),
        evaluatorId: String(e.evaluator_id ?? ''),
        phaseName: String(e.phase_name ?? ''),
        totalMarks: Number(e.total_marks ?? 0),
        maxMarks: Number(e.max_marks ?? 100),
        memberMarks:
          e.member_marks && typeof e.member_marks === 'object'
            ? (e.member_marks as Record<string, number>)
            : {},
        rubricScores:
          e.rubric_scores && typeof e.rubric_scores === 'object'
            ? (e.rubric_scores as Record<string, unknown>)
            : undefined,
        remarks: e.remarks ? String(e.remarks) : null,
        createdAt: String(e.created_at ?? new Date().toISOString()),
      }));
    });
  }

  static async recordTeamEvaluation(data: {
    teamId: number;
    evaluatorId?: string;
    phaseName: string;
    totalMarks: number;
    maxMarks: number;
    memberMarks: Record<string, number>;
    remarks?: string;
    rubricScores?: Record<string, unknown>;
  }): Promise<void> {
    await apiClient.postJson(`/api/v1/teams/${data.teamId}/evaluations`, {
      phase_name: data.phaseName,
      total_marks: data.totalMarks,
      max_marks: data.maxMarks,
      member_marks: data.memberMarks,
      remarks: data.remarks?.trim() || null,
      rubric_scores: data.rubricScores || {},
    });

    fastCache.invalidate(`eval_${data.teamId}`);
    TeamSyncBroadcaster.emit(data.teamId, 'evaluations');
  }

  static async setMarksVisibility(teamId: number, isVisible: boolean): Promise<void> {
    await apiClient.patchJson(`/api/v1/teams/${teamId}/evaluations/visibility`, {
      visible: isVisible,
    });
    marksVisibilityCache.set(teamId, isVisible);
    fastCache.invalidate(`eval_${teamId}`);
    TeamSyncBroadcaster.emit(teamId, 'evaluations');
  }

  static async setMarksVisibilityForTeams(
    teamIds: number[],
    isVisible: boolean
  ): Promise<void> {
    if (teamIds.length === 0) return;
    const uniqueIds = Array.from(new Set(teamIds.filter((id) => id > 0)));
    const CONCURRENCY = 6;
    for (let i = 0; i < uniqueIds.length; i += CONCURRENCY) {
      await Promise.all(
        uniqueIds.slice(i, i + CONCURRENCY).map((tid) => this.setMarksVisibility(tid, isVisible))
      );
    }
  }

  static async fetchMarksVisibility(teamId: number): Promise<boolean> {
    const cached = marksVisibilityCache.get(teamId);
    if (typeof cached === 'boolean') return cached;

    try {
      const res = await apiClient.getJson<{ marks_visible?: boolean }>(
        `/api/v1/teams/${teamId}/evaluations`
      );
      const visible = Boolean(res?.marks_visible);
      marksVisibilityCache.set(teamId, visible);
      return visible;
    } catch {
      return false;
    }
  }

  static async uploadTeamReport(params: {
    teamId: number;
    file: File;
    slot: TeamReportSlot;
    description: string;
    uploadedBy?: string;
    onPhase?: (phase: UploadPhase) => void;
  }): Promise<TeamReportModel> {
    const uploaded = await StorageService.uploadTeamReportSlot(params);
    invalidateTeamCaches(params.teamId);
    TeamSyncBroadcaster.emit(params.teamId, 'team');
    return uploaded;
  }

  static async deleteTeamReport(
    teamId: number,
    slot: TeamReportSlot
  ): Promise<void> {
    const team = await this.fetchTeamById(teamId);
    const target = team?.reports?.find((r) => r.slot === slot);
    if (!target?.storagePath) {
      throw new Error('No uploaded report found for this slot.');
    }

    try {
      await StorageService.deleteQuarantinedObject(REPORTS_BUCKET, target.storagePath);
    } catch (err) {
      if (err instanceof ApiError && err.isForbidden) {
        throw new Error(
          'Only your assigned mentor or administrator can delete a submitted report; upload a new PDF into this slot to replace it.'
        );
      }
      throw err;
    }

    invalidateTeamCaches(teamId);
    TeamSyncBroadcaster.emit(teamId, 'team');
  }

  static async getReportSignedUrl(storagePath: string, seconds = 300): Promise<string> {
    return StorageService.getReportSignedUrl(storagePath, seconds);
  }

  private static mapTeam(raw: Record<string, unknown>): TeamModel {
    let reports: TeamReportModel[] = [];
    if (Array.isArray(raw.reports)) {
      reports = raw.reports.map((item) => {
        const r = item as Record<string, unknown>;
        return {
          slot: (String(r.slot || 'primary') as TeamReportSlot),
          fileName: String(r.file_name || r.fileName || 'report.pdf'),
          storagePath: String(r.storage_path || r.storagePath || ''),
          fileSizeBytes: Number(r.file_size_bytes || r.fileSizeBytes || 0),
          description: String(r.description || ''),
          uploadedAt: String(r.uploaded_at || r.uploadedAt || new Date().toISOString()),
          uploadedBy: String(r.uploaded_by || r.uploadedBy || ''),
        };
      });
    }

    return {
      id: Number(raw.id ?? raw.team_id ?? 0),
      teamCode: String(raw.team_code ?? ''),
      teamName: String(raw.team_name ?? ''),
      projectTitle: String(raw.project_title ?? ''),
      projectGist: String(raw.project_gist ?? ''),
      abstractText: raw.abstract
        ? String(raw.abstract)
        : raw.project_abstract
          ? String(raw.project_abstract)
          : undefined,
      objectives: raw.objectives
        ? String(raw.objectives)
        : raw.project_objectives
          ? String(raw.project_objectives)
          : undefined,
      theme: String(raw.theme ?? ''),
      projectCategory: raw.project_category
        ? String(raw.project_category)
        : raw.projectCategory
          ? String(raw.projectCategory)
          : undefined,
      branch: String(raw.branch ?? ''),
      batch: raw.batch != null ? String(raw.batch) : undefined,
      semester: raw.semester != null ? Number(raw.semester) : undefined,
      isRecruiting:
        raw.is_recruiting !== undefined
          ? Boolean(raw.is_recruiting)
          : raw.isRecruiting !== undefined
            ? Boolean(raw.isRecruiting)
            : undefined,
      maxSize:
        raw.max_size != null
          ? Number(raw.max_size)
          : raw.maxSize != null
            ? Number(raw.maxSize)
            : undefined,
      leaderId: String(raw.leader_id ?? ''),
      mentorId: raw.mentor_id ? String(raw.mentor_id) : null,
      currentProgressPct: Number(raw.current_progress_pct ?? 0),
      reports,
      createdAt: raw.created_at ? String(raw.created_at) : undefined,
      updatedAt: raw.updated_at ? String(raw.updated_at) : undefined,
    };
  }
}
