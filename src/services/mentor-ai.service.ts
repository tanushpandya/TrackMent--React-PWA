import { apiClient as defaultApiClient, ApiClient, ApiError } from '../lib/apiClient';
import { sanitizeSpreadsheetText } from '../utils/spreadsheet';
import {
  MENTOR_AI_TIMEOUT_MS,
  MentorAiEnvConfig,
  assertMentorAiAccess,
  classifyAiHttpError,
  isActionCardExpired,
  isMentorAiEnabled,
  resolveActionCardNextStatus,
  sanitizeOutboundMessages,
} from '../utils/mentor-ai-security';
import {
  MentorAiActionCard,
  MentorAiChatMessage,
  MentorAiExecuteResult,
  MentorAiSendResult,
  MentorAiStructuredTable,
} from '../types';

export interface MentorAiClientDeps {
  apiClient?: Pick<ApiClient, 'getJson' | 'postJson'>;
  env?: MentorAiEnvConfig & Record<string, unknown>;
  isOnline?: () => boolean;
  timeoutMs?: number;
  nowMs?: () => number;
}

export interface MentorAiServiceError extends Error {
  code: string;
  httpStatus?: number;
  retryable?: boolean;
  cardStatus?: 'FAILED' | 'EXPIRED';
}

function createServiceError(
  code: string,
  message: string,
  extra?: { httpStatus?: number; retryable?: boolean; cardStatus?: 'FAILED' | 'EXPIRED' }
): MentorAiServiceError {
  const err = new Error(message) as MentorAiServiceError;
  err.code = code;
  if (extra?.httpStatus !== undefined) err.httpStatus = extra.httpStatus;
  if (extra?.retryable !== undefined) err.retryable = extra.retryable;
  if (extra?.cardStatus !== undefined) err.cardStatus = extra.cardStatus;
  return err;
}

function getRuntimeEnv(): MentorAiEnvConfig {
  const metaEnv =
    typeof import.meta !== 'undefined'
      ? (import.meta as { env?: MentorAiEnvConfig }).env
      : undefined;
  return metaEnv ?? {};
}

export function isMentorAiFeatureEnabled(): boolean {
  return isMentorAiEnabled(getRuntimeEnv());
}

function formatCellForSpreadsheet(value: unknown): string | number {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function sanitizeSheetName(rawTitle?: string): string {
  const cleaned = (rawTitle || 'AI Report').replace(/[:\\/?*[\]]/g, ' ').trim();
  return (cleaned || 'AI Report').slice(0, 31);
}

function sanitizeFileName(rawName?: string): string {
  const base = (rawName || `TrackMent_AI_Report_${new Date().toISOString().split('T')[0]}`)
    .replace(/[<>:"/\\|?*]+/g, '_')
    .trim();
  const safeBase = base || 'TrackMent_AI_Report';
  return safeBase.toLowerCase().endsWith('.xlsx') ? safeBase : `${safeBase}.xlsx`;
}

/**
 * Exports a structured AI report table directly to the user's browser as an `.xlsx` file.
 * Every header and cell is passed through `sanitizeSpreadsheetText` to neutralize
 * Excel/CSV formula injection (CWE-1236). Never uploads generated exports to cloud storage.
 */
export async function exportStructuredTableToXlsx(table: MentorAiStructuredTable): Promise<void> {
  const XLSX = await import('xlsx');
  const columns = Array.isArray(table.columns) ? table.columns : [];
  const rows = Array.isArray(table.rows) ? table.rows : [];

  const safeHeaders = columns.map((col) => sanitizeSpreadsheetText(col));
  const safeRows = rows.map((row) => {
    if (Array.isArray(row)) {
      return columns.map((_, idx) =>
        sanitizeSpreadsheetText(formatCellForSpreadsheet(row[idx]))
      );
    }
    const record = row && typeof row === 'object' ? (row as Record<string, unknown>) : {};
    return columns.map((col) =>
      sanitizeSpreadsheetText(formatCellForSpreadsheet(record[col]))
    );
  });

  const worksheet = XLSX.utils.aoa_to_sheet([safeHeaders, ...safeRows]);
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, worksheet, sanitizeSheetName(table.title));
  XLSX.writeFile(workbook, sanitizeFileName(table.fileName ?? table.title));
}

function extractStructuredTable(
  rawMsg: Record<string, unknown>,
  structuredData: Record<string, unknown> | null
): MentorAiStructuredTable | null {
  const candidates = [
    rawMsg.tableReport,
    rawMsg.table_report,
    structuredData?.tableReport,
    structuredData?.table_report,
    structuredData?.table,
    structuredData,
  ];

  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object') continue;
    const obj = candidate as Record<string, unknown>;
    const columns = Array.isArray(obj.columns)
      ? obj.columns.filter((c): c is string => typeof c === 'string')
      : null;
    const rawRows = Array.isArray(obj.rows)
      ? obj.rows
      : Array.isArray(obj.preview_rows)
        ? obj.preview_rows
        : null;

    if (columns && columns.length > 0 && rawRows) {
      return {
        title: typeof obj.title === 'string' ? obj.title : undefined,
        fileName:
          typeof obj.fileName === 'string'
            ? obj.fileName
            : typeof obj.file_name === 'string'
              ? obj.file_name
              : undefined,
        columns,
        rows: rawRows as MentorAiStructuredTable['rows'],
      };
    }
  }

  return null;
}

function normalizeActionCard(rawCard: unknown): MentorAiActionCard | null {
  if (!rawCard || typeof rawCard !== 'object') return null;
  const c = rawCard as Record<string, unknown>;
  const details =
    c.details && typeof c.details === 'object' && !Array.isArray(c.details)
      ? (c.details as Record<string, unknown>)
      : {};
  const taskId =
    typeof c.taskId === 'string'
      ? c.taskId
      : typeof c.task_id === 'string'
        ? c.task_id
        : typeof details.task_id === 'string'
          ? details.task_id
          : '';
  const payloadHash =
    typeof c.payloadHash === 'string'
      ? c.payloadHash
      : typeof c.payload_hash === 'string'
        ? c.payload_hash
        : typeof details.payload_hash === 'string'
          ? details.payload_hash
          : '';
  const capabilityId =
    typeof c.capabilityId === 'string'
      ? c.capabilityId
      : typeof c.capability_id === 'string'
        ? c.capability_id
        : typeof c.actionType === 'string'
          ? c.actionType
          : typeof c.action_type === 'string'
            ? c.action_type
            : '';
  const teamIdRaw = c.teamId ?? c.team_id;
  const teamId = typeof teamIdRaw === 'number' ? teamIdRaw : Number(teamIdRaw);
  const rawExpiresAt =
    typeof c.expiresAt === 'string'
      ? c.expiresAt
      : typeof c.expires_at === 'string'
        ? c.expires_at
        : typeof details.expires_at === 'string'
          ? details.expires_at
          : '';
  const expiresAt = rawExpiresAt || new Date(Date.now() + 10 * 60_000).toISOString();

  if (!taskId || !capabilityId || !Number.isFinite(teamId) || !expiresAt) {
    return null;
  }

  const riskRaw =
    typeof c.riskLevel === 'string'
      ? c.riskLevel
      : typeof c.risk_level === 'string'
        ? c.risk_level
        : typeof details.risk_level === 'string'
          ? details.risk_level
          : undefined;
  const riskLevel =
    riskRaw === 'LOW' || riskRaw === 'MEDIUM' || riskRaw === 'HIGH' || riskRaw === 'CRITICAL'
      ? riskRaw
      : undefined;

  return {
    taskId,
    payloadHash,
    capabilityId,
    title: typeof c.title === 'string' ? c.title : capabilityId,
    subtitle: typeof c.subtitle === 'string' ? c.subtitle : undefined,
    teamId,
    teamName:
      typeof c.teamName === 'string'
        ? c.teamName
        : typeof c.team_name === 'string'
          ? c.team_name
          : undefined,
    teamCode:
      typeof c.teamCode === 'string'
        ? c.teamCode
        : typeof c.team_code === 'string'
          ? c.team_code
          : undefined,
    parameters:
      c.parameters && typeof c.parameters === 'object' && !Array.isArray(c.parameters)
        ? (c.parameters as Record<string, unknown>)
        : {},
    status: 'PENDING_APPROVAL',
    expiresAt,
    riskLevel,
    errorMessage:
      typeof c.errorMessage === 'string'
        ? c.errorMessage
        : typeof c.error_message === 'string'
          ? c.error_message
          : undefined,
  };
}

function normalizeChatResponse(payload: unknown): MentorAiChatMessage {
  const root = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  const rawMsg =
    root.message && typeof root.message === 'object'
      ? (root.message as Record<string, unknown>)
      : root;

  const contentCandidate =
    rawMsg.content ?? rawMsg.reply ?? rawMsg.text ?? rawMsg.answer ?? '';
  const content =
    typeof contentCandidate === 'string' ? contentCandidate : String(contentCandidate ?? '');

  const structuredCandidate = rawMsg.structuredData ?? rawMsg.structured_data ?? null;
  const structuredData =
    structuredCandidate && typeof structuredCandidate === 'object' && !Array.isArray(structuredCandidate)
      ? (structuredCandidate as Record<string, unknown>)
      : null;

  const tableReport = extractStructuredTable(rawMsg, structuredData);
  const actionCard = normalizeActionCard(
    rawMsg.actionCard ??
      rawMsg.action_card ??
      rawMsg.action_preview ??
      root.actionCard ??
      root.action_card ??
      root.action_preview
  );

  const id =
    typeof rawMsg.id === 'string' && rawMsg.id
      ? rawMsg.id
      : typeof globalThis.crypto?.randomUUID === 'function'
        ? globalThis.crypto.randomUUID()
        : `ai-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const groqPowered =
    typeof rawMsg.groqPowered === 'boolean'
      ? rawMsg.groqPowered
      : typeof rawMsg.groq_powered === 'boolean'
        ? rawMsg.groq_powered
        : undefined;

  return {
    id,
    role: 'assistant',
    content,
    timestamp:
      typeof rawMsg.timestamp === 'string' && rawMsg.timestamp
        ? rawMsg.timestamp
        : new Date().toISOString(),
    toolName:
      typeof rawMsg.toolName === 'string'
        ? rawMsg.toolName
        : typeof rawMsg.tool_name === 'string'
          ? rawMsg.tool_name
          : undefined,
    structuredData,
    tableReport,
    actionCard,
    groqPowered,
    error: typeof rawMsg.error === 'string' ? rawMsg.error : undefined,
  };
}

function mapApiErrorToServiceError(err: unknown): MentorAiServiceError {
  if (err instanceof ApiError) {
    if (err.isOffline) {
      return createServiceError('OFFLINE', err.userMessage, { retryable: true, cardStatus: 'FAILED' });
    }
    const classified = classifyAiHttpError(err.statusCode, err.detailText);
    return createServiceError(classified.code, classified.message, {
      httpStatus: err.statusCode,
      retryable: classified.retryable,
      cardStatus: classified.cardStatus,
    });
  }
  if (err && typeof err === 'object' && 'code' in err && err instanceof Error) {
    return err as MentorAiServiceError;
  }
  return createServiceError(
    'NETWORK_ERROR',
    err instanceof Error ? err.message : 'Unable to reach Mentor AI service.',
    { retryable: true, cardStatus: 'FAILED' }
  );
}

export function createMentorAiClient(deps: MentorAiClientDeps = {}) {
  const getEnv = (): MentorAiEnvConfig => deps.env ?? getRuntimeEnv();
  const getClient = (): Pick<ApiClient, 'getJson' | 'postJson'> =>
    deps.apiClient ?? defaultApiClient;
  const checkOnline = (): boolean =>
    deps.isOnline ? deps.isOnline() : typeof navigator !== 'undefined' ? navigator.onLine : true;
  const getTimeoutMs = (): number => deps.timeoutMs ?? MENTOR_AI_TIMEOUT_MS;
  const getNowMs = (): number => (deps.nowMs ? deps.nowMs() : Date.now());

  return {
    async sendChat(params: {
      messages: unknown;
      activeTeamId?: number | null;
      conversationId?: string;
      role?: string | null;
      signal?: AbortSignal;
    }): Promise<MentorAiSendResult> {
      assertMentorAiAccess({ env: getEnv(), role: params.role });

      if (!checkOnline()) {
        throw createServiceError('OFFLINE', 'You are offline. Reconnect to chat with Mentor AI.', {
          retryable: true,
        });
      }

      const sanitizedMessages = sanitizeOutboundMessages(params.messages);
      if (sanitizedMessages.length === 0) {
        throw createServiceError('EMPTY_MESSAGE', 'Please enter a message before sending.', {
          retryable: false,
        });
      }

      const requestBody: Record<string, unknown> = {
        messages: sanitizedMessages,
      };
      if (typeof params.activeTeamId === 'number' && Number.isFinite(params.activeTeamId)) {
        requestBody.active_team_id = params.activeTeamId;
      }
      if (params.conversationId) {
        requestBody.conversation_id = params.conversationId;
      }

      try {
        const body = await getClient().postJson<Record<string, unknown>>(
          '/api/v1/ai/chat',
          requestBody,
          { timeoutMs: getTimeoutMs(), signal: params.signal }
        );
        return { message: normalizeChatResponse(body) };
      } catch (err) {
        throw mapApiErrorToServiceError(err);
      }
    },

    async checkHealth(): Promise<{ online: boolean; mode: 'express' | 'edge'; label: string }> {
      try {
        const data = await getClient().getJson<Record<string, unknown>>('/health', {
          skipAuth: true,
          skipTenantHeader: true,
          timeoutMs: 3500,
        });
        const ok = data?.status === 'ok' || data?.status === 'healthy';
        return {
          online: ok,
          mode: 'express',
          label: ok ? 'TrackMent FastAPI Online' : 'TrackMent API Degraded',
        };
      } catch {
        return { online: false, mode: 'express', label: 'TrackMent API Offline' };
      }
    },

    async listTasks(params?: {
      status?: string;
      teamId?: number;
      role?: string | null;
    }): Promise<Record<string, unknown>[]> {
      assertMentorAiAccess({ env: getEnv(), role: params?.role });
      const res = await getClient().getJson<{ tasks?: Record<string, unknown>[] }>(
        '/api/v1/ai/tasks',
        {
          queryParameters: {
            status: params?.status,
            team_id: params?.teamId,
          },
          timeoutMs: getTimeoutMs(),
        }
      );
      return Array.isArray(res?.tasks) ? res.tasks : [];
    },

    async getTask(params: {
      taskId: string;
      role?: string | null;
    }): Promise<Record<string, unknown> | null> {
      assertMentorAiAccess({ env: getEnv(), role: params.role });
      const res = await getClient().getJson<{ task?: Record<string, unknown> }>(
        `/api/v1/ai/tasks/${encodeURIComponent(params.taskId)}`,
        { timeoutMs: getTimeoutMs() }
      );
      return res?.task ?? null;
    },

    async queryData(params: {
      capabilityId: string;
      teamId?: number;
      studentId?: string;
      args?: Record<string, unknown>;
      role?: string | null;
      signal?: AbortSignal;
    }): Promise<Record<string, unknown>> {
      assertMentorAiAccess({ env: getEnv(), role: params.role });
      try {
        return await getClient().postJson<Record<string, unknown>>(
          '/api/v1/ai/data/query',
          {
            capability_id: params.capabilityId,
            ...(params.teamId ? { team_id: params.teamId } : {}),
            ...(params.studentId ? { student_id: params.studentId } : {}),
            args: params.args || {},
          },
          { timeoutMs: getTimeoutMs(), signal: params.signal }
        );
      } catch (err) {
        throw mapApiErrorToServiceError(err);
      }
    },

    async confirmAndExecuteAction(params: {
      card: MentorAiActionCard;
      role?: string | null;
      signal?: AbortSignal;
    }): Promise<MentorAiExecuteResult> {
      assertMentorAiAccess({ env: getEnv(), role: params.role });

      const { card } = params;

      if (!checkOnline()) {
        throw createServiceError(
          'OFFLINE',
          'You are offline. Action was not approved or executed.',
          { retryable: true, cardStatus: 'FAILED' }
        );
      }

      if (isActionCardExpired(card.expiresAt, getNowMs())) {
        return {
          success: false,
          status: 'EXPIRED',
          taskId: card.taskId,
          capabilityId: card.capabilityId,
          teamId: card.teamId,
          error: 'This action confirmation has expired. Please ask the assistant again.',
        };
      }

      try {
        await getClient().postJson(
          `/api/v1/ai/tasks/${encodeURIComponent(card.taskId)}/approve`,
          {},
          { timeoutMs: getTimeoutMs(), signal: params.signal }
        );

        const body = await getClient().postJson<Record<string, unknown>>(
          `/api/v1/ai/tasks/${encodeURIComponent(card.taskId)}/execute`,
          {},
          { timeoutMs: getTimeoutMs(), signal: params.signal }
        );

        const rawStatus =
          typeof body?.status === 'string' ? body.status.toUpperCase() : 'COMPLETED';
        const nextStatus = resolveActionCardNextStatus(card.status, {
          ok: rawStatus === 'COMPLETED' || rawStatus === 'SUCCESS',
          httpStatus: 200,
          responseStatus: rawStatus,
        });

        if (nextStatus !== 'COMPLETED') {
          return {
            success: false,
            status: nextStatus,
            taskId: card.taskId,
            capabilityId: card.capabilityId,
            teamId: card.teamId,
            error:
              typeof body?.error === 'string'
                ? body.error
                : 'Action execution did not complete successfully.',
          };
        }

        return {
          success: true,
          status: 'COMPLETED',
          taskId: card.taskId,
          capabilityId: card.capabilityId,
          teamId: card.teamId,
          executedAt: new Date().toISOString(),
          result: body,
        };
      } catch (err) {
        const mapped = mapApiErrorToServiceError(err);
        if (mapped.code === 'TIMEOUT') throw mapped;
        return {
          success: false,
          status: mapped.cardStatus || 'FAILED',
          taskId: card.taskId,
          capabilityId: card.capabilityId,
          teamId: card.teamId,
          error: mapped.message,
        };
      }
    },

    async rejectAction(params: {
      taskId: string;
      reason?: string | null;
      role?: string | null;
    }): Promise<MentorAiExecuteResult> {
      assertMentorAiAccess({ env: getEnv(), role: params.role });

      if (!checkOnline()) {
        throw createServiceError('OFFLINE', 'You are offline. Reconnect to reject this action.', {
          retryable: true,
        });
      }

      try {
        await getClient().postJson(
          `/api/v1/ai/tasks/${encodeURIComponent(params.taskId)}/reject`,
          params.reason ? { reason: params.reason } : {},
          { timeoutMs: getTimeoutMs() }
        );
        return {
          success: true,
          status: 'REJECTED',
          taskId: params.taskId,
        };
      } catch (err) {
        throw mapApiErrorToServiceError(err);
      }
    },
  };
}

export class MentorAiService {
  private static getDefaultClient() {
    return createMentorAiClient();
  }

  static isEnabled(): boolean {
    return isMentorAiFeatureEnabled();
  }

  static sendChat(params: {
    messages: unknown;
    activeTeamId?: number | null;
    conversationId?: string;
    role?: string | null;
    signal?: AbortSignal;
  }): Promise<MentorAiSendResult> {
    return this.getDefaultClient().sendChat(params);
  }

  static confirmAndExecuteAction(params: {
    card: MentorAiActionCard;
    role?: string | null;
    signal?: AbortSignal;
  }): Promise<MentorAiExecuteResult> {
    return this.getDefaultClient().confirmAndExecuteAction(params);
  }

  static rejectAction(params: {
    taskId: string;
    reason?: string | null;
    role?: string | null;
  }): Promise<MentorAiExecuteResult> {
    return this.getDefaultClient().rejectAction(params);
  }

  static checkHealth(): Promise<{ online: boolean; mode: 'express' | 'edge'; label: string }> {
    return this.getDefaultClient().checkHealth();
  }

  static listTasks(params?: {
    status?: string;
    teamId?: number;
    role?: string | null;
  }): Promise<Record<string, unknown>[]> {
    return this.getDefaultClient().listTasks(params);
  }

  static getTask(params: {
    taskId: string;
    role?: string | null;
  }): Promise<Record<string, unknown> | null> {
    return this.getDefaultClient().getTask(params);
  }

  static queryData(params: {
    capabilityId: string;
    teamId?: number;
    studentId?: string;
    args?: Record<string, unknown>;
    role?: string | null;
    signal?: AbortSignal;
  }): Promise<Record<string, unknown>> {
    return this.getDefaultClient().queryData(params);
  }
}
