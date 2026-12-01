import { supabase } from './supabase';
import { ContentReportPayload } from '../types';

export class ContentReportService {
  static async submitReport(payload: ContentReportPayload): Promise<void> {
    const { data: userData } = await supabase.auth.getUser();
    const userId = userData.user?.id;
    if (!userId) throw new Error('You must be signed in to report content.');

    const { error } = await supabase.from('content_reports').insert({
      reporter_id: userId,
      team_id: payload.teamId ?? null,
      target_type: payload.targetType,
      target_ref: payload.targetRef,
      reason: payload.reason,
      details: payload.details?.trim() || null,
    });
    if (error) throw error;
  }
}
