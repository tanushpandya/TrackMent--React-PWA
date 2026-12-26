import { apiClient } from '../lib/apiClient';
import { fastCache } from '../utils/cache';
import { FeedbackModel, FeedbackType } from '../types';
import { filterTeamFeedback, selectActiveMeetMeSummons } from '../utils/feedbackFilter';
import { TeamSyncBroadcaster } from './teamSyncBroadcaster';

export class FeedbackService {
  static async submit(params: {
    teamId: number;
    mentorId: string;
    feedbackType: FeedbackType;
    content?: string | null;
    contributionId?: number | null;
    appointmentId?: number | null;
    sendEmailNotification?: boolean;
  }): Promise<FeedbackModel> {
    const trimmed = params.content?.trim();
    const cleanContent = trimmed && trimmed.length > 0 ? trimmed : null;

    const template =
      params.feedbackType === 'MEET_ME' ? 'MEET_ME' : 'MENTOR_FEEDBACK';

    const data = await apiClient.postJson<Record<string, unknown>>(
      `/api/v1/teams/${params.teamId}/feedback`,
      {
        action: 'create',
        feedback_type: params.feedbackType,
        template,
        content: cleanContent,
        ...(params.contributionId ? { contribution_id: params.contributionId } : {}),
        ...(params.appointmentId ? { appointment_id: params.appointmentId } : {}),
      }
    );

    fastCache.invalidate(`feedback_${params.teamId}`);
    TeamSyncBroadcaster.emit(params.teamId, 'feedback');
    return this.mapFeedback(data);
  }

  static async submitFeedback(params: {
    teamId: number;
    mentorId: string;
    feedbackType: FeedbackType;
    content?: string | null;
    sendEmailNotification?: boolean;
  }): Promise<FeedbackModel> {
    return this.submit(params);
  }

  static async createFeedback(params: {
    teamId: number;
    mentorId: string;
    comment?: string;
    content?: string | null;
    directiveType?: string;
    feedbackType?: FeedbackType;
    sendEmailNotification?: boolean;
  }): Promise<FeedbackModel> {
    const fType = (params.feedbackType ||
      (params.directiveType === 'MEET_ME' ? 'MEET_ME' : 'COMMENT')) as FeedbackType;
    return this.submit({
      teamId: params.teamId,
      mentorId: params.mentorId,
      feedbackType: fType,
      content: params.content ?? params.comment ?? null,
      sendEmailNotification: params.sendEmailNotification,
    });
  }

  static async toggleContributionThumbsUp(params: {
    teamId: number;
    mentorId: string;
    contributionId: number;
  }): Promise<boolean> {
    await apiClient.postJson(`/api/v1/teams/${params.teamId}/feedback`, {
      action: 'create',
      feedback_type: 'THUMBS_UP',
      contribution_id: params.contributionId,
      content: null,
    });
    fastCache.invalidate(`feedback_${params.teamId}`);
    TeamSyncBroadcaster.emit(params.teamId, 'feedback');
    return true;
  }

  static async submitBatch(params: {
    teamId: number;
    mentorId: string;
    entries: { feedbackType: FeedbackType; content?: string | null }[];
    sendEmailNotification?: boolean;
  }): Promise<void> {
    if (params.entries.length === 0) return;
    for (const entry of params.entries) {
      await this.submit({
        teamId: params.teamId,
        mentorId: params.mentorId,
        feedbackType: entry.feedbackType,
        content: entry.content,
        sendEmailNotification: params.sendEmailNotification,
      });
    }
  }

  static async fetchTeamMenteeEmails(teamId: number): Promise<string[]> {
    const detail = await apiClient
      .getJson<{ roster?: Record<string, unknown>[] }>(`/api/v1/teams/${teamId}`)
      .catch(() => ({ roster: [] }));

    const emails = new Set<string>();
    const roster = Array.isArray(detail?.roster) ? detail.roster : [];
    for (const r of roster) {
      if (String(r.role ?? '').toUpperCase() === 'MENTOR') continue;
      const em = typeof r.email === 'string' ? r.email.trim().toLowerCase() : '';
      if (em) emails.add(em);
    }
    return Array.from(emails);
  }

  static async fetchAllMenteesEmailsForTeams(teamIds: number[]): Promise<string[]> {
    if (teamIds.length === 0) return [];
    const results = await Promise.all(
      teamIds.map((tid) => this.fetchTeamMenteeEmails(tid).catch(() => [] as string[]))
    );
    return Array.from(new Set(results.flat()));
  }

  static async sendFeedbackEmailToMentees(params: {
    teamId: number;
    mentorId: string;
    subject?: string;
    message: string;
  }): Promise<number> {
    const emails = await this.fetchTeamMenteeEmails(params.teamId);
    await apiClient.postJson(`/api/v1/teams/${params.teamId}/feedback`, {
      action: 'create',
      feedback_type: 'FACULTY_BROADCAST',
      template: 'FACULTY_BROADCAST',
      subject: params.subject?.trim() || 'Mentor Notification',
      content: params.message.trim(),
      team_ids: [params.teamId],
    });
    fastCache.invalidate(`feedback_${params.teamId}`);
    TeamSyncBroadcaster.emit(params.teamId, 'feedback');
    return emails.length;
  }

  static async fetchForTeam(teamId: number): Promise<FeedbackModel[]> {
    return fastCache.dedupe(`feedback_${teamId}`, async () => {
      const [feedbackRows, meetingRows] = await Promise.all([
        apiClient.getJson<Record<string, unknown>[]>(`/api/v1/teams/${teamId}/feedback`),
        apiClient
          .getJson<Record<string, unknown>[]>(`/api/v1/teams/${teamId}/meetings`)
          .catch(() => [] as Record<string, unknown>[]),
      ]);

      const mapped = (Array.isArray(feedbackRows) ? feedbackRows : []).map((r) =>
        this.mapFeedback(r)
      );
      const ledgerEntries = (Array.isArray(meetingRows) ? meetingRows : []).map((m) => ({
        meeting_date: m.meeting_date ? String(m.meeting_date) : null,
      }));

      return filterTeamFeedback(mapped, ledgerEntries);
    });
  }

  static async fetchTeamFeedback(teamId: number): Promise<FeedbackModel[]> {
    return this.fetchForTeam(teamId);
  }

  static async fetchActiveMeetMe(teamId: number): Promise<FeedbackModel | null> {
    const filtered = await this.fetchForTeam(teamId);
    return selectActiveMeetMeSummons(filtered);
  }

  static async sendBroadcastNotice(params: {
    teamIds: number[];
    mentorId: string;
    subject: string;
    message: string;
    category?: string;
    aiAssisted?: boolean;
  }): Promise<number> {
    if (params.teamIds.length === 0) return 0;
    const categoryTag = params.category ? `[${params.category.toUpperCase()}] ` : '';
    const formattedContent = `Broadcast Notice: ${categoryTag}${params.subject.trim()}\n\n${params.message.trim()}`;

    const primaryTeamId = params.teamIds[0];
    const res = await apiClient.postJson<{ recipient_count?: number }>(
      `/api/v1/teams/${primaryTeamId}/feedback`,
      {
        action: 'create',
        feedback_type: 'FACULTY_BROADCAST',
        template: 'FACULTY_BROADCAST',
        subject: params.subject.trim(),
        content: formattedContent,
        team_ids: params.teamIds,
        ai_assisted: Boolean(params.aiAssisted),
      }
    );

    for (const tid of params.teamIds) {
      fastCache.invalidate(`feedback_${tid}`);
      TeamSyncBroadcaster.emit(tid, 'feedback');
    }
    return Number(res?.recipient_count ?? params.teamIds.length);
  }

  static async broadcastMeetMeAck(params: {
    teamId: number;
    acknowledgedBy: string;
    feedbackId?: number;
    mentorName?: string;
    summonsText?: string;
    issuedAt?: string;
  }): Promise<number> {
    let targetFeedbackId = params.feedbackId;
    if (!targetFeedbackId) {
      const activeSummons = await this.fetchActiveMeetMe(params.teamId);
      targetFeedbackId = activeSummons?.id;
    }
    if (!targetFeedbackId) return 0;

    await apiClient.postJson(`/api/v1/teams/${params.teamId}/feedback`, {
      action: 'ack_summons',
      feedback_id: targetFeedbackId,
    });
    fastCache.invalidate(`feedback_${params.teamId}`);
    TeamSyncBroadcaster.emit(params.teamId, 'feedback');
    return 1;
  }

  private static mapFeedback(raw: Record<string, unknown>): FeedbackModel {
    const nestedMentor = raw.profiles as { full_name?: string } | null | undefined;
    return {
      id: Number(raw.id),
      teamId: Number(raw.team_id),
      mentorId: String(raw.mentor_id ?? ''),
      mentorName: raw.mentor_name
        ? String(raw.mentor_name)
        : nestedMentor?.full_name || 'Faculty Mentor',
      contributionId: raw.contribution_id != null ? Number(raw.contribution_id) : null,
      appointmentId: raw.appointment_id != null ? Number(raw.appointment_id) : null,
      feedbackType: String(raw.feedback_type ?? 'COMMENT') as FeedbackType,
      content: raw.content ? String(raw.content) : null,
      createdAt: String(raw.created_at ?? new Date().toISOString()),
    };
  }
}
