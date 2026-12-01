import { supabase } from './supabase';
import { fastCache } from '../utils/cache';
import { FeedbackModel, FeedbackType } from '../types';
import { filterTeamFeedback, selectActiveMeetMeSummons } from '../utils/feedbackFilter';

export class FeedbackService {
  static async submit(params: {
    teamId: number;
    mentorId: string;
    feedbackType: FeedbackType;
    content?: string | null;
    sendEmailNotification?: boolean;
  }): Promise<FeedbackModel> {
    fastCache.invalidate('feedback_');
    const trimmed = params.content?.trim();
    const cleanContent = trimmed && trimmed.length > 0 ? trimmed : null;

    const { data, error } = await supabase
      .from('feedback')
      .insert({
        team_id: params.teamId,
        mentor_id: params.mentorId,
        feedback_type: params.feedbackType,
        content: cleanContent,
      })
      .select('*, profiles:mentor_id(full_name)')
      .single();

    if (error) throw error;

    if (params.sendEmailNotification !== false) {
      this.sendFeedbackEmailToMentees({
        teamId: params.teamId,
        mentorId: params.mentorId,
        feedbackType: params.feedbackType,
        content: cleanContent,
      }).catch(() => {});
    }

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
    const fType = (params.feedbackType || (params.directiveType === 'MEET_ME' ? 'MEET_ME' : 'COMMENT')) as FeedbackType;
    return this.submit({
      teamId: params.teamId,
      mentorId: params.mentorId,
      feedbackType: fType,
      content: params.comment || params.content || null,
      sendEmailNotification: params.sendEmailNotification,
    });
  }

  static async toggleContributionThumbsUp(params: {
    teamId: number;
    mentorId: string;
    contributionId: number;
  }): Promise<boolean> {
    const { data: existing, error: findErr } = await supabase
      .from('feedback')
      .select('id')
      .eq('contribution_id', params.contributionId)
      .eq('mentor_id', params.mentorId)
      .eq('feedback_type', 'THUMBS_UP')
      .maybeSingle();

    if (findErr) throw findErr;

    if (existing) {
      const { error: delErr } = await supabase.from('feedback').delete().eq('id', existing.id);
      if (delErr) throw delErr;
      fastCache.invalidate(`feedback_${params.teamId}`);
      return false; // un-liked
    } else {
      const { error: insErr } = await supabase.from('feedback').insert({
        team_id: params.teamId,
        mentor_id: params.mentorId,
        contribution_id: params.contributionId,
        feedback_type: 'THUMBS_UP',
        content: 'Acknowledged contribution deliverable.',
      });
      if (insErr) throw insErr;
      fastCache.invalidate(`feedback_${params.teamId}`);
      return true; // liked
    }
  }

  static async submitBatch(params: {
    teamId: number;
    mentorId: string;
    entries: { feedbackType: FeedbackType; content?: string | null }[];
    sendEmailNotification?: boolean;
  }): Promise<void> {
    if (params.entries.length === 0) return;
    fastCache.invalidate('feedback_');
    const rows = params.entries.map((e) => ({
      team_id: params.teamId,
      mentor_id: params.mentorId,
      feedback_type: e.feedbackType,
      content: e.content?.trim() || null,
    }));

    const { error } = await supabase.from('feedback').insert(rows);
    if (error) throw error;

    if (params.sendEmailNotification !== false) {
      await Promise.allSettled(
        rows.map((row) =>
          this.sendFeedbackEmailToMentees({
            teamId: params.teamId,
            mentorId: params.mentorId,
            feedbackType: row.feedback_type,
            content: row.content,
          })
        )
      );
    }
  }

  static async fetchTeamMenteeEmails(teamId: number): Promise<string[]> {
    const emails = new Set<string>();
    try {
      const { data: roster } = await supabase.rpc('inspect_team_roster', { p_team_id: teamId });
      if (Array.isArray(roster)) {
        for (const r of roster as any[]) {
          const email = typeof r?.email === 'string' ? r.email.trim().toLowerCase() : '';
          if (email) emails.add(email);
        }
      }
    } catch (_) {}

    if (emails.size === 0) {
      try {
        const userIds = new Set<string>();
        const [{ data: tmRows }, { data: teamRow }] = await Promise.all([
          supabase.from('team_members').select('user_id').eq('team_id', teamId),
          supabase.from('teams').select('leader_id').eq('id', teamId).maybeSingle(),
        ]);
        for (const r of tmRows || []) {
          if (r.user_id) userIds.add(String(r.user_id));
        }
        if (teamRow?.leader_id) userIds.add(String(teamRow.leader_id));
        if (userIds.size > 0) {
          const { data: profRows } = await supabase
            .from('profiles')
            .select('email')
            .in('id', Array.from(userIds));
          for (const p of profRows || []) {
            const email = typeof p?.email === 'string' ? p.email.trim().toLowerCase() : '';
            if (email) emails.add(email);
          }
        }
      } catch (_) {}
    }

    return Array.from(emails);
  }

  static async fetchAllMenteesEmailsForTeams(teamIds: number[]): Promise<string[]> {
    if (teamIds.length === 0) return [];
    const emails = new Set<string>();
    const userIds = new Set<string>();

    const [{ data: tmRows }, { data: teamRows }] = await Promise.all([
      supabase.from('team_members').select('user_id').in('team_id', teamIds),
      supabase.from('teams').select('leader_id').in('id', teamIds),
    ]);
    for (const r of tmRows || []) {
      if (r.user_id) userIds.add(String(r.user_id));
    }
    for (const r of teamRows || []) {
      if (r.leader_id) userIds.add(String(r.leader_id));
    }
    if (userIds.size > 0) {
      const { data: profRows } = await supabase
        .from('profiles')
        .select('email')
        .in('id', Array.from(userIds));
      for (const p of profRows || []) {
        const email = typeof p?.email === 'string' ? p.email.trim().toLowerCase() : '';
        if (email) emails.add(email);
      }
    }
    return Array.from(emails);
  }

  static async sendFeedbackEmailToMentees(params: {
    teamId: number;
    mentorId: string;
    feedbackType: FeedbackType;
    content?: string | null;
  }): Promise<number> {
    const recipients = await this.fetchTeamMenteeEmails(params.teamId);
    if (recipients.length === 0) return 0;

    let mentorName = 'Faculty Mentor';
    let teamName = 'your team';
    try {
      const [{ data: mRow }, { data: tRow }] = await Promise.all([
        supabase.from('profiles').select('full_name').eq('id', params.mentorId).maybeSingle(),
        supabase.from('teams').select('team_name').eq('id', params.teamId).maybeSingle(),
      ]);
      if (mRow?.full_name) mentorName = mRow.full_name.trim();
      if (tRow?.team_name) teamName = tRow.team_name.trim();
    } catch (_) {}

    await supabase.functions.invoke('send-team-notification', {
      body: {
        teamId: params.teamId,
        recipients,
        template: 'MENTOR_FEEDBACK',
        feedbackType: params.feedbackType,
        mentorName,
        teamName,
        message: params.content || '',
      },
    });
    return recipients.length;
  }

  static async fetchForTeam(teamId: number): Promise<FeedbackModel[]> {
    return fastCache.dedupe(`feedback_${teamId}`, async () => {
      const [feedbackRes, ledgerRes] = await Promise.all([
        supabase
          .from('feedback')
          .select('*, profiles:mentor_id(full_name)')
          .eq('team_id', teamId)
          .order('created_at', { ascending: false }),
        supabase
          .from('meeting_ledger')
          .select('meeting_date')
          .eq('team_id', teamId),
      ]);

      if (feedbackRes.error) throw feedbackRes.error;
      const mapped = (feedbackRes.data || []).map(this.mapFeedback);
      const ledgerRows = ledgerRes.error ? [] : (ledgerRes.data || []);
      return filterTeamFeedback(mapped, ledgerRows);
    }, 15000);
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
  }): Promise<number> {
    if (params.teamIds.length === 0) return 0;
    const categoryTag = params.category ? `[${params.category.toUpperCase()}] ` : '';
    const formattedContent = `Broadcast Notice: ${categoryTag}${params.subject.trim()}\n\n${params.message.trim()}`;

    // QA-003 Fix: Use 'COMMENT' to satisfy SQL check constraint IN ('COMMENT', 'THUMBS_UP', 'MEET_ME')
    const rows = params.teamIds.map((teamId) => ({
      team_id: teamId,
      mentor_id: params.mentorId,
      feedback_type: 'COMMENT' as FeedbackType,
      content: formattedContent,
    }));

    const { data: inserted, error } = await supabase
      .from('feedback')
      .insert(rows)
      .select('id');

    if (error) throw error;
    fastCache.invalidate('feedback_');

    let emailedCount = 0;
    try {
      const [recipients, { data: mentorProf }] = await Promise.all([
        this.fetchAllMenteesEmailsForTeams(params.teamIds),
        supabase.from('profiles').select('full_name, email, department').eq('id', params.mentorId).maybeSingle(),
      ]);

      const mentorName = (mentorProf?.full_name as string | undefined) || 'Faculty Mentor';
      const mentorEmail = (mentorProf?.email as string | undefined) || '';
      const department = (mentorProf?.department as string | undefined) || '';

      for (let i = 0; i < recipients.length; i += 45) {
        const chunk = recipients.slice(i, i + 45);
        await supabase.functions.invoke('send-team-notification', {
          body: {
            teamIds: params.teamIds,
            recipients: chunk,
            template: 'FACULTY_BROADCAST',
            mentorName,
            mentorEmail,
            department,
            subject: params.subject.trim(),
            message: params.message.trim(),
          },
        });
      }
      emailedCount = recipients.length;
    } catch (_) {}

    return emailedCount || inserted?.length || rows.length;
  }

  /**
   * Broadcasts an immediate summons acknowledgement over the RLS-protected private
   * Realtime channel `meeting_ack_team_<teamId>` (`realtime.messages` policy)
   * and emails all team members via `SUMMONS_ACKNOWLEDGED`.
   */
  static async broadcastMeetMeAck(params: {
    teamId: number;
    acknowledgedBy: string;
    mentorName?: string;
    summonsText?: string;
    issuedAt?: string;
  }): Promise<number> {
    const channel = supabase.channel(`meeting_ack_team_${params.teamId}`, {
      config: { private: true },
    });
    try {
      await new Promise<void>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('Realtime channel timeout')), 4000);
        channel.subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            clearTimeout(timer);
            resolve();
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
            clearTimeout(timer);
            reject(new Error(`Realtime channel error: ${status}`));
          }
        });
      });

      await channel.send({
        type: 'broadcast',
        event: 'meeting_ack',
        payload: {
          acknowledged_by: params.acknowledgedBy,
          mentor_name: params.mentorName || 'your mentor',
          summons_text: params.summonsText || '',
          issued_at: params.issuedAt || new Date().toISOString(),
        },
      });
    } finally {
      await supabase.removeChannel(channel);
    }

    try {
      const [recipients, { data: teamRow }] = await Promise.all([
        this.fetchTeamMenteeEmails(params.teamId),
        supabase.from('teams').select('team_name').eq('id', params.teamId).maybeSingle(),
      ]);
      if (recipients.length === 0) return 0;
      const issued = params.issuedAt ? new Date(params.issuedAt) : new Date();
      const issuedText = `${issued.getDate()}/${issued.getMonth() + 1}/${issued.getFullYear()} ${String(issued.getHours()).padStart(2, '0')}:${String(issued.getMinutes()).padStart(2, '0')}`;

      await supabase.functions.invoke('send-team-notification', {
        body: {
          teamId: params.teamId,
          recipients,
          template: 'SUMMONS_ACKNOWLEDGED',
          acknowledgedByName: params.acknowledgedBy,
          mentorName: params.mentorName || 'Faculty Mentor',
          teamName: teamRow?.team_name?.trim() || 'your team',
          summonsText: params.summonsText || '',
          issuedText,
        },
      });
      return recipients.length;
    } catch {
      return -1;
    }
  }

  private static mapFeedback(raw: any): FeedbackModel {
    return {
      id: Number(raw.id),
      teamId: Number(raw.team_id),
      mentorId: raw.mentor_id,
      mentorName: raw.profiles?.full_name,
      contributionId: raw.contribution_id ? Number(raw.contribution_id) : null,
      appointmentId: raw.appointment_id ? Number(raw.appointment_id) : null,
      feedbackType: raw.feedback_type as FeedbackType,
      content: raw.content,
      createdAt: raw.created_at,
    };
  }
}
