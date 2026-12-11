import { supabase, PROOFS_BUCKET, REPORTS_BUCKET } from './supabase';
import { fastCache } from '../utils/cache';
import { StorageService } from './storage.service';
import { generateSecureTeamCode } from '../utils/auth-security';
import {
  TeamModel,
  ProfileModel,
  TeamDirectoryEntry,
  TeamDeparture,
  TeamInvitationModel,
  JoinRequestModel,
  LeadTransferRequestModel,
  MentorRequestModel,
  ProgressHistoryEntry,
  TeamEvaluation,
  TeamReportModel,
} from '../types';

export class TeamService {
  static async fetchMyTeam(userId: string): Promise<TeamModel | null> {
    return fastCache.dedupe(`my_team_${userId}`, async () => {
      // Parallelize checking team_members and teams.leader_id
      const [memberRes, leadRes] = await Promise.all([
        supabase
          .from('team_members')
          .select('team_id')
          .eq('user_id', userId)
          .maybeSingle(),
        supabase
          .from('teams')
          .select('*')
          .eq('leader_id', userId)
          .maybeSingle(),
      ]);

      // If backend network error or 500 occurred, check offline cache or throw
      if (memberRes.error || leadRes.error) {
        const error = memberRes.error || leadRes.error;
        try {
          const cached = sessionStorage.getItem(`trackment_cached_team_${userId}`);
          if (cached) return JSON.parse(cached);
        } catch (_) {}
        throw error;
      }

      if (leadRes.data) {
        return this.mapTeam(leadRes.data);
      }

      if (memberRes.data?.team_id) {
        const { data: teamData, error: teamErr } = await supabase
          .from('teams')
          .select('*')
          .eq('id', memberRes.data.team_id)
          .maybeSingle();

        if (teamErr) throw teamErr;
        if (teamData) return this.mapTeam(teamData);
      }

      return null;
    }, 25000);
  }

  static async fetchTeamById(teamId: number): Promise<TeamModel | null> {
    return fastCache.dedupe(`team_${teamId}`, async () => {
      const { data } = await supabase
        .from('teams')
        .select('*')
        .eq('id', teamId)
        .maybeSingle();

      if (data) return this.mapTeam(data);

      // Fallback to directory RPC
      try {
        const dir = await this.fetchTeamDirectory();
        const match = dir.find((d) => d.team.id === teamId);
        if (match) return match.team;
      } catch (_) {}

      return null;
    }, 30000);
  }

  static async fetchRoster(teamId: number): Promise<ProfileModel[]> {
    return fastCache.dedupe(`roster_${teamId}`, async () => {
      try {
        const { data, error } = await supabase
          .from('team_members')
          .select('profiles(*)')
          .eq('team_id', teamId);

        if (!error && data && data.length > 0) {
          return data
            .map((d: any) => d.profiles)
            .filter(Boolean)
            .map((p: any) => ({
              id: p.id,
              email: p.email || '',
              fullName: p.full_name || '',
              role: p.role,
              usn: p.usn,
              branch: p.branch,
              section: p.section,
              semester: p.semester,
              skills: p.skills || [],
              interests: p.interests || [],
              department: p.department,
              facultyCode: p.faculty_code,
            }));
        }
      } catch (_) {}

      // Fallback to RPC inspect_team_roster
      try {
        const { data: res } = await supabase.rpc('inspect_team_roster', {
          p_team_id: teamId,
        });
        if (Array.isArray(res)) {
          return res.map((r: any) => ({
            id: (r.id || r.user_id || '').toString(),
            email: r.email || '',
            fullName: r.full_name || '',
            role: r.is_lead ? 'TEAM_LEAD' : r.role || 'STUDENT',
            usn: r.usn,
            branch: r.branch,
            section: r.section,
            semester: r.semester,
            skills: r.skills || [],
            interests: r.interests || [],
            department: r.department,
            facultyCode: r.faculty_code,
          }));
        }
      } catch (_) {}

      return [];
    }, 30000);
  }

  static async fetchTeamMembers(teamId: number): Promise<ProfileModel[]> {
    return this.fetchRoster(teamId);
  }

  static async inspectTeamRoster(teamId: number): Promise<ProfileModel[]> {
    try {
      const { data: res, error } = await supabase.rpc('inspect_team_roster', {
        p_team_id: teamId,
      });
      if (!error && Array.isArray(res)) {
        return res.map((r: any) => ({
          id: (r.id || r.user_id || '').toString(),
          email: r.email || '',
          fullName: r.full_name || '',
          role: r.is_lead ? 'TEAM_LEAD' : r.role || 'STUDENT',
          usn: r.usn,
          branch: r.branch,
          section: r.section,
          semester: r.semester,
          skills: r.skills || [],
          interests: r.interests || [],
          department: r.department,
          facultyCode: r.faculty_code,
        }));
      }
    } catch (_) {}
    return this.fetchRoster(teamId);
  }

  static async fetchBatchRosters(teamIds: number[]): Promise<Record<number, ProfileModel[]>> {
    const out: Record<number, ProfileModel[]> = {};
    if (teamIds.length === 0) return out;
    for (const tid of teamIds) out[tid] = [];
    try {
      const { data, error } = await supabase
        .from('team_members')
        .select('team_id, profiles(*)')
        .in('team_id', teamIds);

      if (!error && Array.isArray(data)) {
        for (const row of data as any[]) {
          const tid = Number(row.team_id);
          const p = row.profiles;
          if (!p) continue;
          out[tid] = out[tid] || [];
          out[tid].push({
            id: p.id,
            email: p.email || '',
            fullName: p.full_name || '',
            role: p.role,
            usn: p.usn,
            branch: p.branch,
            section: p.section,
            semester: p.semester,
            skills: p.skills || [],
            interests: p.interests || [],
            department: p.department,
            facultyCode: p.faculty_code,
          });
        }
        return out;
      }
    } catch (_) {}

    await Promise.all(
      teamIds.map(async (tid) => {
        out[tid] = await this.inspectTeamRoster(tid);
      })
    );
    return out;
  }

  static async findTeamByCode(code: string): Promise<TeamModel | null> {
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) return null;
    const dir = await this.fetchTeamDirectory(200, 0);
    return dir.find((d) => d.team.teamCode.toUpperCase() === cleanCode)?.team ?? null;
  }

  static async updateTeamName(teamId: number, newTeamName: string): Promise<void> {
    const clean = newTeamName.trim();
    if (!clean) throw new Error('Team name cannot be empty.');
    fastCache.invalidate(`team_${teamId}`);
    fastCache.invalidate('my_team_');
    fastCache.invalidate('team_directory');

    const { error: rpcErr } = await supabase.rpc('update_team_name', {
      p_team_id: teamId,
      p_new_name: clean,
    });
    if (!rpcErr) return;

    const isMissing =
      rpcErr.code === 'PGRST202' ||
      rpcErr.code === '42883' ||
      rpcErr.message?.includes('does not exist');
    if (!isMissing) throw rpcErr;

    const { error } = await supabase
      .from('teams')
      .update({ team_name: clean, updated_at: new Date().toISOString() })
      .eq('id', teamId);
    if (error) throw error;
  }

  static async fetchMentorTeams(mentorId: string): Promise<TeamModel[]> {
    const { data } = await supabase
      .from('teams')
      .select('*')
      .eq('mentor_id', mentorId)
      .order('team_name');
    return (data || []).map(this.mapTeam);
  }

  static async fetchAllTeams(excludeTeamId?: number, limit = 50, offset = 0): Promise<TeamModel[]> {
    return fastCache.dedupe(`all_teams_${excludeTeamId || 0}_${limit}_${offset}`, async () => {
      let { data, error } = await supabase.rpc('get_recruiting_teams', {
        p_limit: limit,
        p_offset: offset,
      });

      if (
        error &&
        (error.code === 'PGRST202' || error.code === '42883' || error.message?.includes('does not exist'))
      ) {
        const legacy = await supabase.rpc('get_recruiting_teams');
        data = legacy.data;
        error = legacy.error;
      }

      if (error) throw error;
      const teams = (Array.isArray(data) ? data : []).map(this.mapTeam);
      return excludeTeamId ? teams.filter((t) => t.id !== excludeTeamId) : teams;
    }, 20000);
  }

  static async fetchTeamDirectory(limit = 100, offset = 0): Promise<TeamDirectoryEntry[]> {
    return fastCache.dedupe(`team_directory_${limit}_${offset}`, async () => {
      let { data, error } = await supabase.rpc('get_team_directory', {
        p_limit: limit,
        p_offset: offset,
      });

      if (
        error &&
        (error.code === 'PGRST202' || error.code === '42883' || error.message?.includes('does not exist'))
      ) {
        const legacy = await supabase.rpc('get_team_directory');
        data = legacy.data;
        error = legacy.error;
      }

      if (error) throw error;
      return (Array.isArray(data) ? data : []).map((d: any) => ({
        team: this.mapTeam(d),
        leaderName: d.leader_name || d.leader?.full_name,
        leaderUsn: d.leader_usn || d.leader?.usn,
        leaderEmail: d.leader_email || d.leader?.email,
      }));
    }, 20000);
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
    invitees?: ProfileModel[];
    onInviteWarning?: (msg: string) => void;
  }): Promise<TeamModel> {
    const leaderId = data.leaderId || (await supabase.auth.getUser()).data.user?.id;
    if (!leaderId) throw new Error('Not signed in');

    const teamCode = generateSecureTeamCode();

    const insertPayload: Record<string, unknown> = {
      team_code: teamCode,
      team_name: data.teamName,
      project_title: data.projectTitle,
      project_gist: data.projectGist,
      theme: data.theme,
      branch: data.branch,
      leader_id: leaderId,
    };
    if (data.abstractText !== undefined && data.abstractText.trim()) {
      insertPayload.abstract = data.abstractText.trim();
    }
    if (data.objectives !== undefined && data.objectives.trim()) {
      insertPayload.objectives = data.objectives.trim();
    }
    if (data.projectCategory !== undefined && data.projectCategory.trim()) {
      insertPayload.project_category = data.projectCategory.trim();
    }

    const { data: created, error } = await supabase
      .from('teams')
      .insert(insertPayload)
      .select()
      .single();

    if (error) throw error;
    const team = this.mapTeam(created);
    fastCache.invalidate('my_team_');
    fastCache.invalidate('all_teams_');
    fastCache.invalidate('team_directory');

    if (data.invitees && data.invitees.length > 0) {
      for (const inv of data.invitees) {
        try {
          await this.sendInvitation(team.id, inv.id);
        } catch (invErr: unknown) {
          const msg =
            (invErr as { message?: string } | null)?.message ||
            `Could not invite ${inv.fullName}.`;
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
    fastCache.invalidate(`team_${data.teamId}`);
    fastCache.invalidate('my_team_');
    fastCache.invalidate('team_directory');

    const { error: rpcError } = await supabase.rpc('update_team_project_info', {
      p_team_id: data.teamId,
      p_project_title: data.projectTitle,
      p_abstract: data.abstractText ?? data.projectGist ?? '',
      p_objectives: data.objectives ?? '',
      p_theme: data.theme || null,
    });

    if (!rpcError) {
      if (data.projectCategory) {
        await supabase
          .from('teams')
          .update({ project_category: data.projectCategory })
          .eq('id', data.teamId);
      }
      return;
    }

    if (
      rpcError.code === 'PGRST202' ||
      rpcError.code === '42883' ||
      rpcError.message?.includes('function') ||
      rpcError.message?.includes('does not exist')
    ) {
      const { data: updatedRows, error: updateErr } = await supabase
        .from('teams')
        .update({
          project_title: data.projectTitle,
          project_gist: data.projectGist,
          theme: data.theme,
          branch: data.branch,
          abstract: data.abstractText || null,
          objectives: data.objectives || null,
          ...(data.projectCategory ? { project_category: data.projectCategory } : {}),
          updated_at: new Date().toISOString(),
        })
        .eq('id', data.teamId)
        .select('id');

      if (updateErr) throw updateErr;
      if (!updatedRows || updatedRows.length === 0) {
        throw new Error('Project info update failed: team not found or permission denied.');
      }
      return;
    }

    throw rpcError;
  }

  static async updateProgress(data: {
    teamId: number;
    progressPct: number;
    milestoneNote: string;
  }): Promise<void> {
    fastCache.invalidate(`team_${data.teamId}`);
    fastCache.invalidate('my_team_');

    const { error: rpcError } = await supabase.rpc('update_team_progress', {
      p_team_id: data.teamId,
      p_progress_pct: data.progressPct,
      p_milestone_note: data.milestoneNote,
    });

    if (!rpcError) return;

    if (
      rpcError.code === 'PGRST202' ||
      rpcError.code === '42883' ||
      rpcError.message?.includes('function') ||
      rpcError.message?.includes('does not exist')
    ) {
      const { data: updated, error: updateErr } = await supabase
        .from('teams')
        .update({ current_progress_pct: data.progressPct, updated_at: new Date().toISOString() })
        .eq('id', data.teamId)
        .select('id');

      if (updateErr) throw updateErr;
      if (!updated || updated.length === 0) {
        throw new Error('Failed to update progress: team not found or unauthorized.');
      }

      const user = (await supabase.auth.getUser()).data.user;
      if (user) {
        const { error: histErr } = await supabase.from('progress_history').insert({
          team_id: data.teamId,
          updated_by: user.id,
          progress_pct: data.progressPct,
          milestone_note: data.milestoneNote,
        });
        if (histErr) throw histErr;
      }
      return;
    }

    throw rpcError;
  }

  static async fetchProgressHistory(teamId: number): Promise<ProgressHistoryEntry[]> {
    const { data } = await supabase
      .from('progress_history')
      .select('*')
      .eq('team_id', teamId)
      .order('recorded_at', { ascending: false });

    return (data || []).map((d: any) => ({
      id: d.id,
      teamId: d.team_id,
      updatedBy: d.updated_by,
      progressPct: d.progress_pct,
      milestoneNote: d.milestone_note,
      recordedAt: d.recorded_at,
    }));
  }

  static async leaveTeam(): Promise<number> {
    fastCache.invalidate('my_team_');
    fastCache.invalidate('roster_');
    fastCache.invalidate('team_');

    const { data: res, error } = await supabase.rpc('leave_team');
    if (error) throw error;

    let removed = 0;
    let paths: string[] = [];
    if (res && typeof res === 'object') {
      removed = res.contributions_removed || 0;
      paths = Array.isArray(res.storage_paths) ? res.storage_paths : [];
    }
    if (paths.length > 0) {
      try {
        await supabase.storage.from(PROOFS_BUCKET).remove(paths);
      } catch (_) {}
    }
    return removed;
  }

  static async removeTeamMember(teamId: number, memberId: string): Promise<void> {
    fastCache.invalidate(`roster_${teamId}`);
    fastCache.invalidate(`team_${teamId}`);
    fastCache.invalidate(`my_team_${memberId}`);

    const { data: res, error: rpcError } = await supabase.rpc('remove_team_member', {
      p_team_id: teamId,
      p_member_id: memberId,
    });

    if (rpcError) throw rpcError;

    if (res && res.storage_paths && Array.isArray(res.storage_paths) && res.storage_paths.length > 0) {
      await supabase.storage.from(PROOFS_BUCKET).remove(res.storage_paths).catch(() => {});
    }
  }

  static async fetchDepartures(teamId: number): Promise<TeamDeparture[]> {
    const { data } = await supabase
      .from('team_departures')
      .select('*')
      .eq('team_id', teamId)
      .order('left_at', { ascending: false });

    return (data || []).map((d: any) => ({
      id: d.id,
      teamId: d.team_id,
      userId: d.user_id,
      fullName: d.full_name,
      usn: d.usn,
      contributionsRemoved: d.contributions_removed || 0,
      joinedAt: d.joined_at,
      leftAt: d.left_at,
    }));
  }

  static async claimTeam(params: {
    teamId: number;
    mentorId: string;
    teamCode?: string;
  }): Promise<TeamModel | null> {
    fastCache.invalidate('my_teams_mentor_');
    fastCache.invalidate(`team_${params.teamId}`);

    if (params.teamCode) {
      const cleanCode = params.teamCode.trim().toUpperCase();
      const { data: codeRes, error: codeErr } = await supabase.rpc('claim_team_by_code', {
        p_code: cleanCode,
      });
      if (!codeErr) {
        if (codeRes) {
          const claimedId = typeof codeRes === 'number' ? codeRes : parseInt(String(codeRes), 10);
          return await this.fetchTeamById(claimedId);
        }
        return null;
      }

      const isMissingCodeRpc =
        codeErr.code === 'PGRST202' ||
        codeErr.code === '42883' ||
        codeErr.message?.includes('does not exist');
      if (!isMissingCodeRpc) throw codeErr;

      const { data: idWithCodeRes, error: idWithCodeErr } = await supabase.rpc('claim_team_by_id', {
        p_team_id: params.teamId,
        p_team_code: cleanCode,
      });
      if (idWithCodeErr) throw idWithCodeErr;
      return idWithCodeRes ? await this.fetchTeamById(params.teamId) : null;
    }

    const { data: res, error: idErr } = await supabase.rpc('claim_team_by_id', {
      p_team_id: params.teamId,
    });
    if (idErr) throw idErr;

    return res ? await this.fetchTeamById(params.teamId) : null;
  }

  static async abandonTeam(teamId: number): Promise<void> {
    fastCache.invalidate('my_teams_mentor_');
    fastCache.invalidate(`team_${teamId}`);

    const { error: rpcError } = await supabase.rpc('abandon_team', { p_team_id: teamId });
    if (!rpcError) return;

    if (
      rpcError.code === 'PGRST202' ||
      rpcError.code === '42883' ||
      rpcError.message?.includes('function') ||
      rpcError.message?.includes('does not exist')
    ) {
      const { data: updated, error } = await supabase
        .from('teams')
        .update({ mentor_id: null, updated_at: new Date().toISOString() })
        .eq('id', teamId)
        .select('id');
      if (error) throw error;
      if (!updated || updated.length === 0) {
        throw new Error('Could not release team: team not found or permission denied.');
      }
      return;
    }

    throw rpcError;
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
    return fastCache.dedupe(cacheKey, async () => {
      let { data, error } = await supabase.rpc('search_available_students', {
        p_query: query || null,
        p_branch: branch || null,
        p_section: section || null,
        p_semester: semester ?? null,
        p_limit: limit,
        p_offset: offset,
      });

      if (
        error &&
        (error.code === 'PGRST202' || error.code === '42883' || error.message?.includes('does not exist'))
      ) {
        const legacy = await supabase.rpc('search_available_students', {
          p_query: query,
          p_branch: branch || null,
        });
        data = legacy.data;
        error = legacy.error;
      }

      if (error) throw error;
      return (Array.isArray(data) ? data : []).map((p: any) => ({
        id: p.id,
        email: p.email || '',
        fullName: p.full_name || '',
        role: 'STUDENT',
        usn: p.usn,
        branch: p.branch,
        section: p.section,
        semester: p.semester,
        skills: p.skills || [],
        interests: p.interests || [],
      }));
    }, 15000);
  }

  static async fetchSentInvitations(teamId: number): Promise<TeamInvitationModel[]> {
    const { data } = await supabase
      .from('team_invitations')
      .select('*, teams(team_name)')
      .eq('team_id', teamId)
      .order('created_at', { ascending: false });

    return (data || []).map((d: any) => ({
      id: d.id,
      teamId: d.team_id,
      teamName: d.teams?.team_name,
      studentId: d.student_id,
      status: d.status,
      createdAt: d.created_at,
    }));
  }

  static async fetchTeamSentInvitations(teamId: number): Promise<TeamInvitationModel[]> {
    return this.fetchSentInvitations(teamId);
  }

  static async fetchStudentInvitations(studentId: string): Promise<TeamInvitationModel[]> {
    return this.fetchTeamInvitations(studentId);
  }

  static async fetchTeamInvitations(studentId: string): Promise<TeamInvitationModel[]> {
    const { data } = await supabase
      .from('team_invitations')
      .select('*, teams(team_name, project_title, branch, leader:profiles!leader_id(full_name, branch))')
      .eq('student_id', studentId)
      .eq('status', 'PENDING')
      .order('created_at', { ascending: false });

    return (data || []).map((d: any) => ({
      id: d.id,
      teamId: d.team_id,
      teamName: d.teams?.team_name,
      projectTitle: d.teams?.project_title,
      leaderName: d.teams?.leader?.full_name,
      leaderBranch: d.teams?.leader?.branch || d.teams?.branch,
      studentId: d.student_id,
      status: d.status,
      createdAt: d.created_at,
    }));
  }

  static async cancelInvitation(teamIdOrId: number, studentId?: string): Promise<void> {
    if (studentId !== undefined) {
      const { error } = await supabase
        .from('team_invitations')
        .update({ status: 'CANCELLED' })
        .eq('team_id', teamIdOrId)
        .eq('student_id', studentId)
        .eq('status', 'PENDING');
      if (error) throw error;
    } else {
      const { error } = await supabase
        .from('team_invitations')
        .update({ status: 'CANCELLED' })
        .eq('id', teamIdOrId)
        .eq('status', 'PENDING');
      if (error) throw error;
    }
  }

  static async cancelTeamInvitation(teamIdOrId: number, studentId?: string): Promise<void> {
    return this.cancelInvitation(teamIdOrId, studentId);
  }

  static async sendInvitation(teamId: number, studentId: string): Promise<void> {
    const { data: existing } = await supabase
      .from('team_invitations')
      .select('id, status')
      .eq('team_id', teamId)
      .eq('student_id', studentId)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (existing) {
      if (existing.status === 'PENDING') return;
      if (existing.status === 'REJECTED' || existing.status === 'CANCELLED' || existing.status === 'EXPIRED') {
        const { error: updErr } = await supabase
          .from('team_invitations')
          .update({ status: 'PENDING' })
          .eq('id', existing.id);
        if (!updErr) return;
      }
    }

    const { error } = await supabase.from('team_invitations').insert({
      team_id: teamId,
      student_id: studentId,
      status: 'PENDING',
    });
    if (error) throw error;
  }

  static async sendTeamInvitation(teamId: number, studentId: string): Promise<void> {
    return this.sendInvitation(teamId, studentId);
  }

  static async respondToInvitation(invitationId: number, accept: boolean): Promise<void> {
    const status = accept ? 'ACCEPTED' : 'REJECTED';
    // Only update status because REVOKE UPDATE / GRANT UPDATE (status) applies to team_invitations
    const { error } = await supabase
      .from('team_invitations')
      .update({ status })
      .eq('id', invitationId)
      .eq('status', 'PENDING');
    if (error) throw error;
    fastCache.invalidate('my_team_');
    fastCache.invalidate('roster_');
    fastCache.invalidate('team_');
  }

  static async fetchJoinRequests(teamId: number, pendingOnly = false): Promise<JoinRequestModel[]> {
    // 1. Fetch current team member user IDs + team leader ID so we know all current teammates
    const [membersRes, teamRes] = await Promise.all([
      supabase.from('team_members').select('user_id').eq('team_id', teamId),
      supabase.from('teams').select('leader_id').eq('id', teamId).maybeSingle(),
    ]);

    const activeMemberIds = new Set<string>();
    if (teamRes.data?.leader_id) {
      activeMemberIds.add(teamRes.data.leader_id);
    }
    (membersRes.data || []).forEach((m: any) => {
      if (m.user_id) activeMemberIds.add(m.user_id);
    });

    let query = supabase
      .from('join_requests')
      .select('*, profiles:student_id(full_name, usn, branch, skills)')
      .eq('team_id', teamId);

    if (pendingOnly) {
      query = query.eq('status', 'PENDING');
    }

    const { data } = await query.order('created_at', { ascending: false });

    const staleRequestIdsToResolve: number[] = [];

    const mapped = (data || [])
      .map((d: any) => {
        const isAlreadyTeammate = activeMemberIds.has(d.student_id);
        if (isAlreadyTeammate && d.status === 'PENDING') {
          staleRequestIdsToResolve.push(d.id);
        }
        return {
          id: d.id,
          teamId: d.team_id,
          studentId: d.student_id,
          studentName: d.profiles?.full_name,
          studentUsn: d.profiles?.usn,
          studentBranch: d.profiles?.branch,
          skills: d.profiles?.skills || [],
          message: d.message,
          status: isAlreadyTeammate ? 'ACCEPTED' : d.status,
          createdAt: d.created_at,
          isAlreadyTeammate,
        };
      })
      // If student is already a teammate, they must not show up under pending requests
      .filter((r: any) => {
        if (pendingOnly) {
          return !r.isAlreadyTeammate && r.status === 'PENDING';
        }
        return true;
      });

    // Auto-resolve stale pending requests in database so they don't linger
    if (staleRequestIdsToResolve.length > 0) {
      supabase
        .from('join_requests')
        .update({ status: 'ACCEPTED', updated_at: new Date().toISOString() })
        .in('id', staleRequestIdsToResolve)
        .then(() => {});
    }

    return mapped;
  }

  static async sendJoinRequest(teamId: number, studentId: string, message = ''): Promise<void> {
    const { error } = await supabase.from('join_requests').insert({
      team_id: teamId,
      student_id: studentId,
      message: message.trim() || null,
      status: 'PENDING',
    });
    if (error) throw error;
  }

  static async respondToJoinRequest(requestId: number, accept: boolean): Promise<void> {
    const { data: req } = await supabase
      .from('join_requests')
      .select('student_id, team_id')
      .eq('id', requestId)
      .maybeSingle();

    if (accept) {
      const { error: rpcError } = await supabase.rpc('accept_join_request', { p_request_id: requestId });
      if (rpcError) throw rpcError;

      if (req) {
        fastCache.invalidate(`roster_${req.team_id}`);
        fastCache.invalidate(`my_team_${req.student_id}`);
        fastCache.invalidate(`team_${req.team_id}`);
      }
      return;
    }

    const { error } = await supabase
      .from('join_requests')
      .update({ status: 'REJECTED' })
      .eq('id', requestId)
      .eq('status', 'PENDING');
    if (error) throw error;
  }

  static async fetchStudentJoinRequests(studentId: string): Promise<JoinRequestModel[]> {
    const { data } = await supabase
      .from('join_requests')
      .select('*, teams(team_name)')
      .eq('student_id', studentId)
      .order('created_at', { ascending: false });

    return (data || []).map((d: any) => ({
      id: d.id,
      teamId: d.team_id,
      studentId: d.student_id,
      studentName: d.teams?.team_name,
      message: d.message,
      status: d.status,
      createdAt: d.created_at,
    }));
  }

  static async listFacultyMentors(query = '', department = ''): Promise<ProfileModel[]> {
    const cacheKey = `faculty_mentors_${query.trim().toLowerCase()}_${department.trim().toLowerCase()}`;
    return fastCache.dedupe(cacheKey, async () => {
      const { data, error } = await supabase.rpc('list_faculty_mentors', {
        p_query: query || null,
        p_department: department || null,
      });
      if (error) throw error;
      return (Array.isArray(data) ? data : []).map((p: any) => ({
        id: p.id,
        email: p.email || '',
        fullName: p.full_name || '',
        role: 'MENTOR',
        department: p.department,
        facultyCode: p.faculty_code,
        skills: [],
        interests: [],
      }));
    }, 60000);
  }

  static async sendMentorRequest(teamId: number, mentorId: string, message = ''): Promise<void> {
    fastCache.invalidate(`mentor_requests_${teamId}`);
    fastCache.invalidate(`incoming_mentor_requests_${mentorId}`);

    const { error: rpcError } = await supabase.rpc('send_mentor_request', {
      p_team_id: teamId,
      p_mentor_id: mentorId,
      p_message: message || null,
    });

    if (!rpcError) return;

    if (
      rpcError.code === 'PGRST202' ||
      rpcError.code === '42883' ||
      rpcError.message?.includes('function') ||
      rpcError.message?.includes('does not exist')
    ) {
      const { error } = await supabase.from('mentor_requests').insert({
        team_id: teamId,
        mentor_id: mentorId,
        message: message.trim() || null,
        status: 'PENDING',
      });
      if (error) throw error;
      return;
    }

    throw rpcError;
  }

  static async fetchTeamSentMentorRequests(teamId: number): Promise<MentorRequestModel[]> {
    const { data } = await supabase
      .from('mentor_requests')
      .select('*, profiles:mentor_id(full_name, department, faculty_code, email)')
      .eq('team_id', teamId)
      .order('created_at', { ascending: false });

    return (data || []).map((d: any) => ({
      id: d.id,
      teamId: d.team_id,
      mentorId: d.mentor_id,
      requestedBy: d.requested_by,
      mentorName: d.profiles?.full_name,
      mentorDepartment: d.profiles?.department,
      mentorFacultyCode: d.profiles?.faculty_code,
      mentorEmail: d.profiles?.email,
      status: d.status,
      message: d.message,
      createdAt: d.created_at,
    }));
  }

  static async fetchIncomingMentorRequests(mentorId: string): Promise<MentorRequestModel[]> {
    const { data } = await supabase
      .from('mentor_requests')
      .select('*, teams(team_name, team_code, project_title, project_gist, theme, branch, mentor_id)')
      .eq('mentor_id', mentorId)
      .eq('status', 'PENDING')
      .order('created_at', { ascending: false });

    const pendingRows = (data || []).filter((d: any) => !d.teams?.mentor_id);
    const teamIds = pendingRows.map((d: any) => Number(d.team_id)).filter(Boolean);

    let dirEntries: TeamDirectoryEntry[] = [];
    let rosters: Record<number, ProfileModel[]> = {};
    if (teamIds.length > 0) {
      [dirEntries, rosters] = await Promise.all([
        this.fetchTeamDirectory(200, 0).catch(() => []),
        this.fetchBatchRosters(teamIds).catch(() => ({})),
      ]);
    }
    const dirMap = new Map<number, TeamDirectoryEntry>();
    for (const entry of dirEntries) dirMap.set(entry.team.id, entry);

    return pendingRows.map((d: any) => {
      const tid = Number(d.team_id);
      const dir = dirMap.get(tid);
      const roster = rosters[tid] || [];
      return {
        id: d.id,
        teamId: tid,
        mentorId: d.mentor_id,
        requestedBy: d.requested_by,
        teamName: d.teams?.team_name || dir?.team.teamName,
        teamCode: d.teams?.team_code || dir?.team.teamCode,
        projectTitle: d.teams?.project_title || dir?.team.projectTitle,
        projectGist: d.teams?.project_gist || dir?.team.projectGist,
        theme: d.teams?.theme || dir?.team.theme,
        branch: d.teams?.branch || dir?.team.branch,
        leaderName: dir?.leaderName,
        leaderUsn: dir?.leaderUsn,
        memberNames: roster.map((m) => m.fullName).filter(Boolean),
        status: d.status,
        message: d.message,
        createdAt: d.created_at,
      };
    });
  }

  static async respondToMentorRequest(requestId: number, accept: boolean): Promise<void> {
    fastCache.invalidate('mentor_requests_');
    fastCache.invalidate('incoming_mentor_requests_');
    fastCache.invalidate('my_teams_mentor_');

    const { error: rpcError } = await supabase.rpc('respond_to_mentor_request', {
      p_request_id: requestId,
      p_accept: accept,
    });

    if (!rpcError) return;

    const isMissing =
      rpcError.code === 'PGRST202' ||
      rpcError.code === '42883' ||
      rpcError.message?.includes('does not exist');
    if (!isMissing) throw rpcError;

    const { data: reqRow } = await supabase
      .from('mentor_requests')
      .select('team_id, mentor_id')
      .eq('id', requestId)
      .maybeSingle();

    if (accept && reqRow?.team_id && reqRow?.mentor_id) {
      await this.claimTeam({ teamId: reqRow.team_id, mentorId: reqRow.mentor_id });
    }
    const { error } = await supabase
      .from('mentor_requests')
      .update({ status: accept ? 'ACCEPTED' : 'REJECTED', updated_at: new Date().toISOString() })
      .eq('id', requestId);
    if (error) throw error;
  }

  static async cancelMentorRequest(teamId: number, mentorId: string): Promise<void> {
    fastCache.invalidate(`mentor_requests_${teamId}`);
    fastCache.invalidate(`incoming_mentor_requests_${mentorId}`);
    const { error } = await supabase
      .from('mentor_requests')
      .update({ status: 'CANCELLED', updated_at: new Date().toISOString() })
      .eq('team_id', teamId)
      .eq('mentor_id', mentorId)
      .eq('status', 'PENDING');
    if (error) throw error;
  }

  static async fetchIncomingLeadTransfers(userId: string): Promise<LeadTransferRequestModel[]> {
    const { data } = await supabase
      .from('lead_transfer_requests')
      .select('*, teams(team_name), from_user:profiles!from_user_id(full_name)')
      .eq('to_user_id', userId)
      .eq('status', 'PENDING');

    return (data || []).map((d: any) => ({
      id: d.id,
      teamId: d.team_id,
      teamName: d.teams?.team_name,
      fromUserId: d.from_user_id,
      fromUserName: d.from_user?.full_name,
      toUserId: d.to_user_id,
      status: d.status,
      createdAt: d.created_at,
    }));
  }

  static async fetchOutgoingLeadTransfer(teamId: number): Promise<LeadTransferRequestModel | null> {
    const { data } = await supabase
      .from('lead_transfer_requests')
      .select('*, profiles:to_user_id(full_name)')
      .eq('team_id', teamId)
      .eq('status', 'PENDING')
      .maybeSingle();

    if (!data) return null;
    return {
      id: data.id,
      teamId: data.team_id,
      fromUserId: data.from_user_id,
      toUserId: data.to_user_id,
      toUserName: data.profiles?.full_name,
      status: data.status,
      createdAt: data.created_at,
    };
  }

  static async requestLeadTransfer(teamId: number, fromUserId: string, toUserId: string): Promise<void> {
    const { error } = await supabase.from('lead_transfer_requests').insert({
      team_id: teamId,
      from_user_id: fromUserId,
      to_user_id: toUserId,
      status: 'PENDING',
    });
    if (error) throw error;
  }

  static async respondToLeadTransfer(requestId: number, accept: boolean): Promise<void> {
    const { error } = await supabase.rpc('respond_lead_transfer', {
      p_request_id: requestId,
      p_accept: accept,
    });
    if (error) throw error;
    fastCache.invalidate('my_team_');
    fastCache.invalidate('roster_');
    fastCache.invalidate('team_');
  }

  static async cancelLeadTransfer(requestId: number): Promise<void> {
    const { error } = await supabase
      .from('lead_transfer_requests')
      .update({ status: 'CANCELLED' })
      .eq('id', requestId)
      .eq('status', 'PENDING');
    if (error) throw error;
  }

  static async revertLeadToMember(): Promise<void> {
    fastCache.invalidate('my_team_');
    fastCache.invalidate('roster_');
    fastCache.invalidate('team_');
    const { error } = await supabase.rpc('revert_lead_to_member');
    if (error) throw error;
  }

  static async fetchBatchTeamEvaluations(teamIds: number[]): Promise<Record<number, TeamEvaluation[]>> {
    const out: Record<number, TeamEvaluation[]> = {};
    if (teamIds.length === 0) return out;
    for (const tid of teamIds) out[tid] = [];

    const { data, error } = await supabase
      .from('team_evaluations')
      .select('*, evaluator:profiles!evaluator_id(full_name)')
      .in('team_id', teamIds)
      .order('created_at', { ascending: false });

    if (error || !data) return out;

    for (const d of data as any[]) {
      const tid = Number(d.team_id);
      const name = String(d.phase_name || '').trim();
      if (!name || name.startsWith('__')) continue;
      const defaultMax = name.includes('Phase 1') ? 40 : name.includes('Phase 2') ? 60 : name.includes('Phase 3') ? 100 : 50;
      out[tid] = out[tid] || [];
      out[tid].push({
        id: d.id,
        teamId: tid,
        evaluatorId: d.evaluator_id,
        evaluatorName: d.evaluator?.full_name,
        phaseName: d.phase_name,
        totalMarks: Number(d.total_marks || 0),
        maxMarks: Number(d.max_marks || defaultMax),
        memberMarks: d.member_marks || {},
        rubricScores: d.rubric_scores || null,
        remarks: d.remarks,
        createdAt: d.created_at,
      });
    }
    return out;
  }

  static async fetchTeamEvaluations(teamId: number): Promise<TeamEvaluation[]> {
    return fastCache.dedupe(`evaluations_${teamId}`, async () => {
      const { data, error } = await supabase
        .from('team_evaluations')
        .select('*, evaluator:profiles!evaluator_id(full_name)')
        .eq('team_id', teamId)
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching team evaluations:', error);
        return [];
      }

      // Check for visibility flag in the returned rows and prime the cache
      const visRow = (data || []).find((d: any) => (d.phase_name || '').trim() === '__MARKS_VISIBILITY__');
      if (visRow) {
        const isVis = !(visRow.total_marks === 0.0 || visRow.remarks === 'HIDDEN');
        fastCache.set(`marks_vis_${teamId}`, isVis, 25000);
      } else {
        fastCache.set(`marks_vis_${teamId}`, true, 25000);
      }

      return (data || [])
        .filter((d: any) => {
          const name = (d.phase_name || '').trim();
          // Exclude internal system flags like __MARKS_VISIBILITY__
          if (!name || name.startsWith('__')) return false;
          return true;
        })
        .map((d: any) => {
          const phase = String(d.phase_name || '');
          const defaultMax = phase.includes('Phase 1')
            ? 40
            : phase.includes('Phase 2')
              ? 60
              : phase.includes('Phase 3')
                ? 100
                : 50;
          return {
            id: d.id,
            teamId: d.team_id,
            evaluatorId: d.evaluator_id,
            evaluatorName: d.evaluator?.full_name,
            phaseName: d.phase_name,
            totalMarks: Number(d.total_marks || 0),
            maxMarks: Number(d.max_marks || defaultMax),
            memberMarks: d.member_marks || {},
            rubricScores: d.rubric_scores || null,
            remarks: d.remarks,
            createdAt: d.created_at,
          };
        });
    }, 20000);
  }

  static async recordTeamEvaluation(data: {
    teamId: number;
    phaseName: string;
    totalMarks: number;
    maxMarks?: number;
    memberMarks: Record<string, number>;
    remarks?: string;
    rubricScores?: Record<string, any>;
  }): Promise<void> {
    fastCache.invalidate(`evaluations_${data.teamId}`);
    const defaultMax = data.phaseName.includes('Phase 1') ? 40 : data.phaseName.includes('Phase 2') ? 60 : data.phaseName.includes('Phase 3') ? 100 : 50;

    const { error: rpcError } = await supabase.rpc('record_team_evaluation', {
      p_team_id: data.teamId,
      p_phase_name: data.phaseName,
      p_total_marks: data.totalMarks,
      p_max_marks: data.maxMarks || defaultMax,
      p_member_marks: data.memberMarks,
      p_remarks: data.remarks || null,
      p_rubric_scores: data.rubricScores || {},
    });

    if (!rpcError) return;

    if (
      rpcError.code === 'PGRST202' ||
      rpcError.code === '42883' ||
      rpcError.message?.includes('function') ||
      rpcError.message?.includes('does not exist')
    ) {
      const user = (await supabase.auth.getUser()).data.user;
      if (!user) throw new Error('Not authenticated');

      const { error } = await supabase.from('team_evaluations').insert({
        team_id: data.teamId,
        evaluator_id: user.id,
        phase_name: data.phaseName,
        total_marks: data.totalMarks,
        max_marks: data.maxMarks || defaultMax,
        member_marks: data.memberMarks,
        remarks: data.remarks || null,
        rubric_scores: data.rubricScores || {},
      });
      if (error) throw error;
      return;
    }

    throw rpcError;
  }

  static async setMarksVisibility(teamId: number, isVisible: boolean): Promise<void> {
    fastCache.invalidate(`evaluations_${teamId}`);
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) throw new Error('Not signed in');

    const { data: existing, error: findErr } = await supabase
      .from('team_evaluations')
      .select('id')
      .eq('team_id', teamId)
      .eq('phase_name', '__MARKS_VISIBILITY__')
      .maybeSingle();

    if (findErr) throw findErr;

    if (existing) {
      const { data: updated, error: updateErr } = await supabase
        .from('team_evaluations')
        .update({
          total_marks: isVisible ? 1.0 : 0.0,
          remarks: isVisible ? 'VISIBLE' : 'HIDDEN',
          updated_at: new Date().toISOString(),
        })
        .eq('id', (existing as any).id)
        .select('id');

      if (updateErr) throw updateErr;
      if (!updated || updated.length === 0) {
        throw new Error('Failed to update marks visibility flag.');
      }
    } else {
      const { error: insertErr } = await supabase.from('team_evaluations').insert({
        team_id: teamId,
        evaluator_id: user.id,
        phase_name: '__MARKS_VISIBILITY__',
        total_marks: isVisible ? 1.0 : 0.0,
        max_marks: 1.0,
        remarks: isVisible ? 'VISIBLE' : 'HIDDEN',
      });
      if (insertErr) throw insertErr;
    }

    // QA-001 & QA-015 Fix: Only update cache AFTER database write succeeds
    fastCache.set(`marks_vis_${teamId}`, isVisible, 25000);
  }

  static async setMarksVisibilityForTeams(teamIds: number[], isVisible: boolean): Promise<void> {
    if (teamIds.length === 0) return;
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) throw new Error('Not signed in');

    const { data: existingRows, error: findErr } = await supabase
      .from('team_evaluations')
      .select('id, team_id')
      .in('team_id', teamIds)
      .eq('phase_name', '__MARKS_VISIBILITY__');

    if (findErr) throw findErr;

    const existingTeamIds = new Set((existingRows || []).map((r: any) => Number(r.team_id)));
    const existingIds = (existingRows || []).map((r: any) => r.id);

    if (existingIds.length > 0) {
      const { error: updErr } = await supabase
        .from('team_evaluations')
        .update({
          total_marks: isVisible ? 1.0 : 0.0,
          remarks: isVisible ? 'VISIBLE' : 'HIDDEN',
          updated_at: new Date().toISOString(),
        })
        .in('id', existingIds);
      if (updErr) throw updErr;
    }

    const missingTeamIds = teamIds.filter((tid) => !existingTeamIds.has(tid));
    if (missingTeamIds.length > 0) {
      const { error: insErr } = await supabase.from('team_evaluations').insert(
        missingTeamIds.map((tid) => ({
          team_id: tid,
          evaluator_id: user.id,
          phase_name: '__MARKS_VISIBILITY__',
          total_marks: isVisible ? 1.0 : 0.0,
          max_marks: 1.0,
          remarks: isVisible ? 'VISIBLE' : 'HIDDEN',
        }))
      );
      if (insErr) throw insErr;
    }

    for (const tid of teamIds) {
      fastCache.invalidate(`evaluations_${tid}`);
      fastCache.set(`marks_vis_${tid}`, isVisible, 25000);
    }
  }

  static async fetchMarksVisibility(teamId: number): Promise<boolean> {
    const cached = fastCache.get<boolean>(`marks_vis_${teamId}`);
    if (cached !== null) return cached;

    return fastCache.dedupe(`marks_vis_${teamId}`, async () => {
      try {
        const { data, error } = await supabase
          .from('team_evaluations')
          .select('total_marks, remarks')
          .eq('team_id', teamId)
          .eq('phase_name', '__MARKS_VISIBILITY__')
          .maybeSingle();

        if (error || !data) {
          // QA-015 Fix: Default to HIDDEN (false) when flag row is absent or on read errors
          return false;
        }

        // Only return true if explicitly marked VISIBLE
        return Boolean((data as any).total_marks === 1.0 || (data as any).remarks === 'VISIBLE');
      } catch (_) {
        return false;
      }
    }, 20000);
  }

  private static serializeTeamReportsPayload(reports: TeamReportModel[]): Array<{
    slot: 'primary' | 'supplementary';
    file_name: string;
    storage_path: string;
    file_size_bytes: number;
    description: string;
    uploaded_at: string;
    uploaded_by: string;
  }> {
    return reports.map((r) => ({
      slot: r.slot === 'supplementary' ? 'supplementary' : 'primary',
      file_name: r.fileName,
      storage_path: r.storagePath,
      file_size_bytes: r.fileSizeBytes,
      description: r.description,
      uploaded_at: r.uploadedAt,
      uploaded_by: r.uploadedBy,
    }));
  }

  static async uploadTeamReport(params: {
    teamId: number;
    slot: 'primary' | 'supplementary' | 'tertiary';
    file: File;
    description: string;
  }): Promise<TeamReportModel> {
    const { teamId, slot, file, description } = params;
    if (slot !== 'primary' && slot !== 'supplementary') {
      throw new Error('Invalid report slot.');
    }
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) throw new Error('Not authenticated');

    // QA-007 Fix: Validate report file format and size in the service
    const validation = StorageService.validateReportFile(file);
    if (!validation.isValid) {
      throw new Error(validation.errorMessage || 'Invalid report file format or size.');
    }

    if (!description.trim()) {
      throw new Error('Please enter a descriptive note for the report.');
    }

    // 1. Fetch current reports to detect replacement
    const { data: teamRow, error: fetchErr } = await supabase
      .from('teams')
      .select('reports')
      .eq('id', teamId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;

    const currentReports: TeamReportModel[] = Array.isArray(teamRow?.reports)
      ? teamRow.reports.map((r: any) => ({
          slot: r.slot || 'primary',
          fileName: r.file_name || r.fileName || 'report.pdf',
          storagePath: r.storage_path || r.storagePath || '',
          fileSizeBytes: Number(r.file_size_bytes || r.fileSizeBytes || 0),
          description: r.description || '',
          uploadedAt: r.uploaded_at || r.uploadedAt || new Date().toISOString(),
          uploadedBy: r.uploaded_by || r.uploadedBy || '',
        }))
      : [];

    const oldReport = currentReports.find((r) => r.slot === slot);

    // QA-006 Fix: Upload new binary FIRST before deleting old file or updating DB
    const baseName = file.name.replace(/\.pdf$/i, '').replace(/[^A-Za-z0-9_-]/g, '_');
    const safeFileName = `${baseName || 'report'}.pdf`;
    const storagePath = `reports/team_${teamId}/${slot}_${Date.now()}_${safeFileName}`;

    const { error: uploadErr } = await supabase.storage.from(REPORTS_BUCKET).upload(storagePath, file, {
      upsert: true,
      contentType: 'application/pdf',
    });
    if (uploadErr) throw uploadErr;

    const newReport: TeamReportModel = {
      slot,
      fileName: file.name,
      storagePath,
      fileSizeBytes: file.size,
      description: description.trim(),
      uploadedAt: new Date().toISOString(),
      uploadedBy: user.id,
    };

    const updatedReports = [
      ...currentReports.filter((r) => r.slot !== slot),
      newReport,
    ];

    try {
      const { error: rpcErr } = await supabase.rpc('update_team_reports', {
        p_team_id: teamId,
        p_reports: this.serializeTeamReportsPayload(updatedReports),
      });
      if (rpcErr) throw rpcErr;
    } catch (dbErr) {
      // Rollback: delete newly uploaded file to avoid orphaned storage if DB update failed
      await supabase.storage.from(REPORTS_BUCKET).remove([storagePath]).catch(() => {});
      throw dbErr;
    }

    // QA-006 Fix: Only purge old binary AFTER database update is safely confirmed
    if (oldReport && oldReport.storagePath && oldReport.storagePath !== storagePath) {
      try {
        await supabase.storage.from(REPORTS_BUCKET).remove([oldReport.storagePath]);
      } catch (e) {
        console.warn('[TeamService] Warning: Could not purge replaced report binary:', e);
      }
    }

    fastCache.invalidate(`team_${teamId}`);
    fastCache.invalidate(`my_team_${user.id}`);
    return newReport;
  }

  static async deleteTeamReport(teamId: number, slot: 'primary' | 'supplementary' | 'tertiary'): Promise<void> {
    const user = (await supabase.auth.getUser()).data.user;
    if (!user) throw new Error('Not authenticated');

    const { data: teamRow, error: fetchErr } = await supabase
      .from('teams')
      .select('reports')
      .eq('id', teamId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;

    const currentReports: TeamReportModel[] = Array.isArray(teamRow?.reports)
      ? teamRow.reports.map((r: any) => ({
          slot: r.slot || 'primary',
          fileName: r.file_name || r.fileName || 'report.pdf',
          storagePath: r.storage_path || r.storagePath || '',
          fileSizeBytes: Number(r.file_size_bytes || r.fileSizeBytes || 0),
          description: r.description || '',
          uploadedAt: r.uploaded_at || r.uploadedAt || new Date().toISOString(),
          uploadedBy: r.uploaded_by || r.uploadedBy || '',
        }))
      : [];

    const target = currentReports.find((r) => r.slot === slot);
    if (!target) return;

    const updatedReports = currentReports.filter((r) => r.slot !== slot);

    // QA-006 Fix: Update database FIRST via validated RPC before deleting storage binary
    const { error: rpcErr } = await supabase.rpc('update_team_reports', {
      p_team_id: teamId,
      p_reports: this.serializeTeamReportsPayload(updatedReports),
    });
    if (rpcErr) throw rpcErr;

    // Only delete storage blob after database record update succeeded
    if (target.storagePath) {
      try {
        await supabase.storage.from(REPORTS_BUCKET).remove([target.storagePath]);
      } catch (e) {
        console.warn('[TeamService] Error deleting storage blob for report:', e);
      }
    }

    fastCache.invalidate(`team_${teamId}`);
    fastCache.invalidate(`my_team_${user.id}`);
  }

  static async getReportSignedUrl(storagePath: string, seconds: number = 120): Promise<string> {
    return StorageService.getReportSignedUrl(storagePath, seconds);
  }

  private static mapTeam(raw: any): TeamModel {
    let reports: TeamReportModel[] = [];
    if (Array.isArray(raw.reports)) {
      reports = raw.reports.map((r: any) => ({
        slot: r.slot || 'primary',
        fileName: r.file_name || r.fileName || 'report.pdf',
        storagePath: r.storage_path || r.storagePath || '',
        fileSizeBytes: Number(r.file_size_bytes || r.fileSizeBytes || 0),
        description: r.description || '',
        uploadedAt: r.uploaded_at || r.uploadedAt || new Date().toISOString(),
        uploadedBy: r.uploaded_by || r.uploadedBy || '',
      }));
    }

    return {
      id: Number(raw.id),
      teamCode: raw.team_code || '',
      teamName: raw.team_name || '',
      projectTitle: raw.project_title || '',
      projectGist: raw.project_gist || '',
      abstractText: raw.abstract || raw.project_abstract,
      objectives: raw.objectives || raw.project_objectives,
      theme: raw.theme || '',
      projectCategory: raw.project_category || raw.projectCategory,
      branch: raw.branch || '',
      batch: raw.batch != null ? String(raw.batch) : undefined,
      semester: raw.semester != null ? Number(raw.semester) : undefined,
      isRecruiting: raw.is_recruiting ?? raw.isRecruiting,
      maxSize: raw.max_size != null ? Number(raw.max_size) : undefined,
      leaderId: raw.leader_id || '',
      mentorId: raw.mentor_id,
      currentProgressPct: Number(raw.current_progress_pct || 0),
      reports,
      createdAt: raw.created_at,
      updatedAt: raw.updated_at,
    };
  }
}
