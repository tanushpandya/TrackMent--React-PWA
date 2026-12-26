import { apiClient } from '../lib/apiClient';
import { fastCache } from '../utils/cache';
import {
  ContributionFile,
  ContributionModel,
  ContributionStatus,
  ContributionVote,
} from '../types';
import { sanitizeExternalUrlList } from '../utils/url';
import { StorageService } from './storage.service';
import { TeamSyncBroadcaster } from './teamSyncBroadcaster';

const votesByContributionCache = new Map<number, ContributionVote[]>();

export class ContributionService {
  static async fetchForTeam(teamId: number): Promise<ContributionModel[]> {
    return fastCache.dedupe(`contribs_${teamId}`, async () => {
      const rows = await apiClient.getJson<Record<string, unknown>[]>(
        `/api/v1/teams/${teamId}/contributions`
      );
      const list = Array.isArray(rows) ? rows : [];
      return list.map((raw) => this.mapContribution(raw));
    });
  }

  static async fetchTeamContributions(teamId: number): Promise<ContributionModel[]> {
    return this.fetchForTeam(teamId);
  }

  static async fetchPendingForTeam(teamId: number): Promise<ContributionModel[]> {
    return fastCache.dedupe(`contribs_pending_${teamId}`, async () => {
      const all = await this.fetchForTeam(teamId);
      return all.filter((c) => c.status === 'PENDING');
    });
  }

  static async submit(params: {
    teamId: number;
    authorId: string;
    title: string;
    description: string;
    parentContributionId?: number | null;
    links?: string[];
  }): Promise<ContributionModel> {
    const cleanLinks = sanitizeExternalUrlList(params.links || []);
    const data = await apiClient.postJson<Record<string, unknown>>(
      `/api/v1/teams/${params.teamId}/contributions`,
      {
        title: params.title.trim(),
        description: params.description.trim(),
        ...(params.parentContributionId
          ? { parent_contribution_id: params.parentContributionId }
          : {}),
        links: cleanLinks,
        files: [],
      }
    );

    fastCache.invalidate(`contribs_${params.teamId}`);
    fastCache.invalidate(`contribs_pending_${params.teamId}`);
    TeamSyncBroadcaster.emit(params.teamId, 'contributions');
    return this.mapContribution(data);
  }

  static async createContribution(params: {
    teamId: number;
    authorId?: string;
    studentId?: string;
    title: string;
    description: string;
    contributionType?: string;
    proofLinks?: string[];
    links?: string[];
  }): Promise<ContributionModel> {
    return this.submit({
      teamId: params.teamId,
      authorId: params.authorId || params.studentId || '',
      title: params.title,
      description: params.description,
      links: params.proofLinks || params.links || [],
    });
  }

  static async submitReview(params: {
    contributionId: number;
    teamId?: number;
    reviewerId: string;
    verdict: 'CONFIRMED' | 'REJECTED';
    rejectionReason?: string;
  }): Promise<void> {
    const teamId = params.teamId ?? StorageService.getTeamIdForContribution(params.contributionId);
    if (!teamId) {
      throw new Error('Team context missing for contribution review.');
    }

    await apiClient.postJson(
      `/api/v1/teams/${teamId}/contributions/${params.contributionId}/review`,
      {
        verdict: params.verdict,
        rejection_reason: params.rejectionReason?.trim() || null,
      }
    );

    fastCache.invalidate(`contribs_${teamId}`);
    fastCache.invalidate(`contribs_pending_${teamId}`);
    TeamSyncBroadcaster.emit(teamId, 'contributions');
  }

  static async fetchVotes(contributionIds: number[]): Promise<ContributionVote[]> {
    if (contributionIds.length === 0) return [];
    const collected: ContributionVote[] = [];
    const missingTeamLookup = new Set<number>();

    for (const cid of contributionIds) {
      const cachedVotes = votesByContributionCache.get(cid);
      if (cachedVotes) {
        collected.push(...cachedVotes);
      } else {
        const teamId = StorageService.getTeamIdForContribution(cid);
        if (teamId) missingTeamLookup.add(teamId);
      }
    }

    if (missingTeamLookup.size > 0) {
      await Promise.all(Array.from(missingTeamLookup).map((tid) => this.fetchForTeam(tid)));
      collected.length = 0;
      for (const cid of contributionIds) {
        collected.push(...(votesByContributionCache.get(cid) || []));
      }
    }

    return collected;
  }

  static async castVote(params: {
    contributionId: number;
    teamId?: number;
    verdict: 'CONFIRMED' | 'REJECTED';
    reason?: string;
  }): Promise<string> {
    const teamId = params.teamId ?? StorageService.getTeamIdForContribution(params.contributionId);
    if (!teamId) {
      throw new Error('Team context missing for vote submission.');
    }

    const res = await apiClient.postJson<{ status?: string; final_status?: string }>(
      `/api/v1/teams/${teamId}/contributions/${params.contributionId}/vote`,
      {
        verdict: params.verdict,
        reason: params.reason?.trim() || null,
      }
    );

    fastCache.invalidate(`contribs_${teamId}`);
    fastCache.invalidate(`contribs_pending_${teamId}`);
    TeamSyncBroadcaster.emit(teamId, 'contributions');
    return String(res?.final_status ?? res?.status ?? 'PENDING');
  }

  static async deleteContribution(_contributionId: number, _authorId: string): Promise<void> {
    // Audit integrity policy: confirmed or submitted deliverables are immutable once created.
    // Corrupted files can be quarantined individually by mentors/admins via StorageService.
    throw new Error(
      'Submitted deliverables are immutable for academic audit integrity and cannot be deleted.'
    );
  }

  private static mapContribution(raw: Record<string, unknown>): ContributionModel {
    const id = Number(raw.id);
    const teamId = Number(raw.team_id);

    const rawFiles = Array.isArray(raw.files ?? raw.contribution_files)
      ? ((raw.files ?? raw.contribution_files) as Record<string, unknown>[])
      : undefined;

    const mappedFiles: ContributionFile[] | undefined = rawFiles?.map((f) => ({
      id: Number(f.id ?? 0),
      contributionId: Number(f.contribution_id ?? id),
      storagePath: String(f.storage_path ?? ''),
      fileName: String(f.file_name ?? 'attachment'),
      fileType: String(f.file_type ?? 'DOCUMENT') as ContributionFile['fileType'],
      fileSizeBytes: Number(f.file_size_bytes ?? 0),
      createdAt: f.created_at ? String(f.created_at) : undefined,
    }));

    if (mappedFiles) {
      StorageService.cacheContributionFiles(id, teamId, mappedFiles);
    } else {
      StorageService.cacheContributionFiles(id, teamId, []);
    }

    const rawVotes = Array.isArray(raw.votes) ? (raw.votes as Record<string, unknown>[]) : [];
    votesByContributionCache.set(
      id,
      rawVotes.map((v) => ({
        contributionId: Number(v.contribution_id ?? id),
        voterId: String(v.voter_id ?? ''),
        verdict: String(v.verdict ?? 'CONFIRMED') as 'CONFIRMED' | 'REJECTED',
        reason: v.rejection_reason
          ? String(v.rejection_reason)
          : v.reason
            ? String(v.reason)
            : undefined,
      }))
    );

    const rawLinks = Array.isArray(raw.links) ? raw.links.map(String) : [];

    return {
      id,
      teamId,
      authorId: String(raw.author_id ?? ''),
      authorName: raw.author_name ? String(raw.author_name) : undefined,
      title: String(raw.title ?? ''),
      description: String(raw.description ?? ''),
      links: rawLinks,
      proofUrl: rawLinks[0],
      status: String(raw.status ?? 'PENDING') as ContributionStatus,
      rejectionReason: raw.rejection_reason ? String(raw.rejection_reason) : undefined,
      createdAt: raw.created_at ? String(raw.created_at) : undefined,
      updatedAt: raw.updated_at ? String(raw.updated_at) : undefined,
      files: mappedFiles,
    };
  }
}
