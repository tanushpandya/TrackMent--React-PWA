import { apiClient } from '../lib/apiClient';
import { ContentReportPayload } from '../types';

export class ContentReportService {
  static async submitReport(payload: ContentReportPayload): Promise<void> {
    const mappedTargetType =
      payload.targetType === 'LINK' ? 'EXTERNAL_LINK' : payload.targetType;

    await apiClient.postJson('/api/v1/reports', {
      team_id: payload.teamId ?? null,
      target_type: mappedTargetType,
      target_ref: payload.targetRef,
      reason: payload.reason,
      details: payload.details?.trim() || null,
    });
  }
}
