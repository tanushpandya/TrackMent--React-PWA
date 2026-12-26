import {
  PROOFS_BUCKET,
  REPORTS_BUCKET,
  MAX_FILE_SIZE_BYTES,
  MAX_REPORT_FILE_SIZE_BYTES,
} from '../config/constants';
import { apiClient } from '../lib/apiClient';
import { fastCache } from '../utils/cache';
import { ContributionFile, TeamReportModel, TeamReportSlot } from '../types';

export type UploadPhase = 'securingSlot' | 'uploading' | 'verifying' | 'completed';

const filesByContributionCache = new Map<number, ContributionFile[]>();
const teamIdByContributionCache = new Map<number, number>();
const teamIdByStoragePathCache = new Map<string, number>();

export class StorageService {
  // Canonical allowed file extensions strictly matching Supabase Storage RLS policies
  static readonly ALLOWED_PROOF_EXTS = new Set([
    'mp4', 'mov', 'mkv',
    'pdf', 'docx', 'doc', 'pptx', 'ppt',
    'jpg', 'jpeg', 'png',
  ]);

  static readonly MIME_TYPES: Record<string, string> = {
    pdf: 'application/pdf',
    doc: 'application/msword',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    ppt: 'application/vnd.ms-powerpoint',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    mp4: 'video/mp4',
    mov: 'video/quicktime',
    mkv: 'video/x-matroska',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
  };

  static fileExtension(fileName: string): string {
    const parts = fileName.split('.');
    if (parts.length < 2) return '';
    return parts.pop()?.toLowerCase() || '';
  }

  static fileTypeFor(fileName: string): 'VIDEO' | 'IMAGE' | 'DOCUMENT' | 'ARCHIVE' {
    const ext = this.fileExtension(fileName);
    if (['mp4', 'mov', 'mkv'].includes(ext)) return 'VIDEO';
    if (['jpg', 'jpeg', 'png'].includes(ext)) return 'IMAGE';
    if (['zip', 'rar', '7z'].includes(ext)) return 'ARCHIVE';
    return 'DOCUMENT';
  }

  static getMimeType(fileName: string): string {
    const ext = this.fileExtension(fileName);
    return this.MIME_TYPES[ext] || 'application/octet-stream';
  }

  static validateFile(file: File): { isValid: boolean; errorMessage?: string } {
    const ext = this.fileExtension(file.name);
    if (!ext || !this.ALLOWED_PROOF_EXTS.has(ext)) {
      return {
        isValid: false,
        errorMessage: `Unsupported file type ".${ext || 'unknown'}". Allowed: PDF, DOC, DOCX, PPT, PPTX, MP4, MOV, MKV, JPG, JPEG, PNG.`,
      };
    }

    if (file.size <= 0) {
      return {
        isValid: false,
        errorMessage: `File "${file.name}" is empty (0 bytes).`,
      };
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      return {
        isValid: false,
        errorMessage: `File "${file.name}" is ${(file.size / (1024 * 1024)).toFixed(1)}MB — max allowed is 35MB.`,
      };
    }

    return { isValid: true };
  }

  static async validateFileSignature(file: File): Promise<{ isValid: boolean; errorMessage?: string }> {
    const ext = this.fileExtension(file.name);
    try {
      const buf = await file.slice(0, 12).arrayBuffer();
      const b = new Uint8Array(buf);
      if (b.length < 4) return { isValid: true };
      const matches = (sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);
      if (ext === 'pdf' && !matches([0x25, 0x50, 0x44, 0x46])) {
        return { isValid: false, errorMessage: 'File content does not match PDF signature.' };
      }
      if (ext === 'png' && !matches([0x89, 0x50, 0x4e, 0x47])) {
        return { isValid: false, errorMessage: 'File content does not match PNG signature.' };
      }
      if ((ext === 'jpg' || ext === 'jpeg') && !matches([0xff, 0xd8, 0xff])) {
        return { isValid: false, errorMessage: 'File content does not match JPEG signature.' };
      }
      if ((ext === 'docx' || ext === 'pptx') && !matches([0x50, 0x4b, 0x03, 0x04])) {
        return { isValid: false, errorMessage: `File content does not match ${ext.toUpperCase()} archive.` };
      }
      if ((ext === 'doc' || ext === 'ppt') && !matches([0xd0, 0xcf, 0x11, 0xe0])) {
        return { isValid: false, errorMessage: `File content does not match ${ext.toUpperCase()} format.` };
      }
      if (ext === 'mkv' && !matches([0x1a, 0x45, 0xdf, 0xa3])) {
        return { isValid: false, errorMessage: 'File content does not match MKV container.' };
      }
      if (ext === 'mp4' || ext === 'mov') {
        const hasFtyp = b.length >= 8 && b[4] === 0x66 && b[5] === 0x74 && b[6] === 0x79 && b[7] === 0x70;
        const hasMoov = b.length >= 8 && b[4] === 0x6d && b[5] === 0x6f && b[6] === 0x6f && b[7] === 0x76;
        if (!hasFtyp && !hasMoov) {
          return { isValid: false, errorMessage: `File content does not match ${ext.toUpperCase()} container.` };
        }
      }
    } catch {
      // Allow upload if browser refuses File.slice read; Storage RLS enforces server-side MIME rules
    }
    return { isValid: true };
  }

  static validateReportFile(file: File): { isValid: boolean; errorMessage?: string } {
    const ext = this.fileExtension(file.name);
    if (ext !== 'pdf' || (file.type && file.type !== 'application/pdf')) {
      return {
        isValid: false,
        errorMessage: 'Institutional project reports must be in PDF format (.pdf / application/pdf).',
      };
    }

    if (file.size <= 0) {
      return {
        isValid: false,
        errorMessage: 'Report file cannot be empty (0 bytes).',
      };
    }

    if (file.size > MAX_REPORT_FILE_SIZE_BYTES) {
      return {
        isValid: false,
        errorMessage: `Report is ${(file.size / (1024 * 1024)).toFixed(1)}MB — max allowed is 10MB.`,
      };
    }

    return { isValid: true };
  }

  static formatBytes(bytes: number): string {
    if (bytes <= 0) return '0 B';
    if (bytes >= 1048576) {
      return `${(bytes / 1048576).toFixed(1)} MB`;
    }
    return `${(bytes / 1024).toFixed(0)} KB`;
  }

  static cacheContributionFiles(
    contributionId: number,
    teamId: number,
    files: ContributionFile[]
  ): void {
    teamIdByContributionCache.set(contributionId, teamId);
    filesByContributionCache.set(contributionId, files);
    for (const f of files) {
      if (f.storagePath) {
        teamIdByStoragePathCache.set(f.storagePath, teamId);
      }
    }
  }

  static registerPathTeamId(storagePath: string, teamId: number): void {
    if (storagePath && teamId > 0) {
      teamIdByStoragePathCache.set(storagePath, teamId);
    }
  }

  static getTeamIdForContribution(contributionId: number): number | undefined {
    return teamIdByContributionCache.get(contributionId);
  }

  static inferTeamIdFromStoragePath(storagePath: string): number | undefined {
    const cached = teamIdByStoragePathCache.get(storagePath);
    if (cached) return cached;
    const match = storagePath.match(/team_(\d+)/);
    if (match?.[1]) {
      const parsed = Number.parseInt(match[1], 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
    return undefined;
  }

  static async uploadProof(params: {
    teamId: number;
    contributionId: number;
    file: File;
    onPhase?: (phase: UploadPhase) => void;
  }): Promise<ContributionFile> {
    const val = this.validateFile(params.file);
    if (!val.isValid) throw new Error(val.errorMessage);
    const sigVal = await this.validateFileSignature(params.file);
    if (!sigVal.isValid) throw new Error(sigVal.errorMessage);

    const contentType = this.getMimeType(params.file.name);

    params.onPhase?.('securingSlot');
    const intent = await apiClient.postJson<{
      intent_id: string;
      bucket_id: string;
      object_path: string;
      signed_url: string;
      sanitized_filename?: string;
    }>('/api/v1/storage/upload-intent', {
      team_id: params.teamId,
      bucket_id: PROOFS_BUCKET,
      file_name: params.file.name,
      mime_type: contentType,
      size_bytes: params.file.size,
      resource_type: 'contribution_proof',
    });

    params.onPhase?.('uploading');
    await apiClient.putBinaryToSignedUrl(intent.signed_url, params.file, contentType);

    params.onPhase?.('verifying');
    const confirmed = await apiClient.postJson<{
      status: string;
      intent_id: string;
      bucket_id: string;
      object_path: string;
      file_size_bytes: number;
      mime_type: string;
      contribution_file_id?: number | null;
    }>('/api/v1/storage/confirm', {
      intent_id: intent.intent_id,
      contribution_id: params.contributionId,
      file_name: intent.sanitized_filename || params.file.name,
    });

    params.onPhase?.('completed');

    const resultFile: ContributionFile = {
      id: Number(confirmed.contribution_file_id ?? 0),
      contributionId: params.contributionId,
      storagePath: confirmed.object_path || intent.object_path,
      fileName: intent.sanitized_filename || params.file.name,
      fileType: this.fileTypeFor(params.file.name),
      fileSizeBytes: Number(confirmed.file_size_bytes ?? params.file.size),
      createdAt: new Date().toISOString(),
    };

    const existing = filesByContributionCache.get(params.contributionId) || [];
    this.cacheContributionFiles(params.contributionId, params.teamId, [...existing, resultFile]);
    return resultFile;
  }

  static async uploadTeamReportSlot(params: {
    teamId: number;
    file: File;
    slot: TeamReportSlot;
    description: string;
    uploadedBy?: string;
    onPhase?: (phase: UploadPhase) => void;
  }): Promise<TeamReportModel> {
    const val = this.validateReportFile(params.file);
    if (!val.isValid) throw new Error(val.errorMessage);
    const sigVal = await this.validateFileSignature(params.file);
    if (!sigVal.isValid) throw new Error(sigVal.errorMessage);

    const resourceType =
      params.slot === 'supplementary'
        ? 'supplementary_poster'
        : params.slot === 'tertiary'
          ? 'tertiary_paper'
          : 'primary_report';

    params.onPhase?.('securingSlot');
    const intent = await apiClient.postJson<{
      intent_id: string;
      bucket_id: string;
      object_path: string;
      signed_url: string;
      sanitized_filename?: string;
    }>('/api/v1/storage/upload-intent', {
      team_id: params.teamId,
      bucket_id: REPORTS_BUCKET,
      file_name: params.file.name,
      mime_type: 'application/pdf',
      size_bytes: params.file.size,
      resource_type: resourceType,
    });

    params.onPhase?.('uploading');
    await apiClient.putBinaryToSignedUrl(intent.signed_url, params.file, 'application/pdf');

    params.onPhase?.('verifying');
    const confirmed = await apiClient.postJson<{
      status: string;
      object_path: string;
      file_size_bytes: number;
    }>('/api/v1/storage/confirm', {
      intent_id: intent.intent_id,
      file_name: intent.sanitized_filename || params.file.name,
      slot: params.slot,
      description: params.description.trim() || undefined,
    });

    params.onPhase?.('completed');
    const finalPath = confirmed.object_path || intent.object_path;
    this.registerPathTeamId(finalPath, params.teamId);

    return {
      slot: params.slot,
      fileName: intent.sanitized_filename || params.file.name,
      storagePath: finalPath,
      fileSizeBytes: Number(confirmed.file_size_bytes ?? params.file.size),
      description: params.description.trim(),
      uploadedAt: new Date().toISOString(),
      uploadedBy: params.uploadedBy || '',
    };
  }

  static async getSignedUrl(
    storagePath: string,
    _seconds = 300,
    opts?: { teamId?: number; resourceType?: string; filename?: string }
  ): Promise<string> {
    return fastCache.dedupeSignedUrl(`proof_${storagePath}`, async () => {
      const res = await apiClient.getJson<{ signed_url: string }>('/api/v1/storage/download-url', {
        queryParameters: {
          bucket_id: PROOFS_BUCKET,
          object_path: storagePath,
          team_id: opts?.teamId ?? this.inferTeamIdFromStoragePath(storagePath),
          resource_type: opts?.resourceType,
          filename: opts?.filename,
        },
      });
      if (!res?.signed_url) {
        throw new Error('Could not generate signed URL for document');
      }
      return res.signed_url;
    });
  }

  static async getProofSignedUrl(
    storagePath: string,
    seconds = 300,
    opts?: { teamId?: number; resourceType?: string; filename?: string }
  ): Promise<string> {
    return this.getSignedUrl(storagePath, seconds, opts);
  }

  static async getReportSignedUrl(
    storagePath: string,
    _seconds = 300,
    opts?: { teamId?: number; resourceType?: string; filename?: string }
  ): Promise<string> {
    return fastCache.dedupeSignedUrl(`report_${storagePath}`, async () => {
      const res = await apiClient.getJson<{ signed_url: string }>('/api/v1/storage/download-url', {
        queryParameters: {
          bucket_id: REPORTS_BUCKET,
          object_path: storagePath,
          team_id: opts?.teamId ?? this.inferTeamIdFromStoragePath(storagePath),
          resource_type: opts?.resourceType,
          filename: opts?.filename,
        },
      });
      if (!res?.signed_url) {
        throw new Error('Could not generate signed URL for team report');
      }
      return res.signed_url;
    });
  }

  static async deleteQuarantinedObject(
    bucketId: typeof PROOFS_BUCKET | typeof REPORTS_BUCKET,
    objectPath: string
  ): Promise<void> {
    await apiClient.deleteJson('/api/v1/storage/object', {
      queryParameters: {
        bucket_id: bucketId,
        object_path: objectPath,
      },
    });
  }

  static async removeProofs(paths: string[]): Promise<void> {
    for (const objectPath of paths) {
      try {
        await this.deleteQuarantinedObject(PROOFS_BUCKET, objectPath);
      } catch {
        // Mentors/admins only; ignore cleanly for students on rollback paths
      }
    }
  }

  static async removeReports(paths: string[]): Promise<void> {
    for (const objectPath of paths) {
      try {
        await this.deleteQuarantinedObject(REPORTS_BUCKET, objectPath);
      } catch {
        // Mentors/admins only
      }
    }
  }

  static async filesFor(contributionId: number, teamId?: number): Promise<ContributionFile[]> {
    const cached = filesByContributionCache.get(contributionId);
    if (cached) return cached;

    const resolvedTeamId = teamId ?? teamIdByContributionCache.get(contributionId);
    if (!resolvedTeamId) return [];

    const rows = await apiClient.getJson<Record<string, unknown>[]>(
      `/api/v1/teams/${resolvedTeamId}/contributions`
    );
    const list = Array.isArray(rows) ? rows : [];
    for (const r of list) {
      const cid = Number(r.id);
      const rawFiles = Array.isArray(r.files) ? (r.files as Record<string, unknown>[]) : [];
      const mapped: ContributionFile[] = rawFiles.map((f) => ({
        id: Number(f.id ?? 0),
        contributionId: Number(f.contribution_id ?? cid),
        storagePath: String(f.storage_path ?? ''),
        fileName: String(f.file_name ?? 'attachment'),
        fileType: (String(f.file_type ?? 'DOCUMENT') as ContributionFile['fileType']),
        fileSizeBytes: Number(f.file_size_bytes ?? 0),
        createdAt: f.created_at ? String(f.created_at) : undefined,
      }));
      this.cacheContributionFiles(cid, resolvedTeamId, mapped);
    }

    return filesByContributionCache.get(contributionId) || [];
  }
}
