import { supabase, SUPABASE_URL, SUPABASE_ANON_KEY } from './supabase';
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
  validateAiEndpointUrl,
} from '../utils/mentor-ai-security';
import {
  MentorAiActionCard,
  MentorAiChatMessage,
  MentorAiExecuteResult,
  MentorAiSendResult,
  MentorAiStructuredTable,
} from '../types';

export interface MentorAiSupabaseLike {
  auth: {
    getSession: () => Promise<{
      data: { session: { access_token?: string } | null };
      error?: { message: string } | null;
    }>;
  };
  rpc: (
    fn: string,
    args?: Record<string, unknown>
  ) => PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
}

export interface MentorAiClientDeps {
  supabase?: MentorAiSupabaseLike;
  fetch?: typeof fetch;
  fetchImpl?: typeof fetch;
  env?: MentorAiEnvConfig & Record<string, unknown>;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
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
  const metaEnv = typeof import.meta !== 'undefined' ? (import.meta as { env?: MentorAiEnvConfig }).env : undefined;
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

function normalizeActionCard(rawCard: unknown, isOptionB = false): MentorAiActionCard | null {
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
  const expiresAt = rawExpiresAt || (isOptionB ? new Date(Date.now() + 10 * 60_000).toISOString() : '');

  if (!taskId || (!isOptionB && !payloadHash) || !capabilityId || !Number.isFinite(teamId) || !expiresAt) {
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
    // Always force client action cards from chat into unapproved state until explicit mentor action.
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

function normalizeChatResponse(payload: unknown, isOptionB = false): MentorAiChatMessage {
  const root = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {};
  const rawMsg =
    root.message && typeof root.message === 'object'
      ? (root.message as Record<string, unknown>)
      : root;

  const contentCandidate =
    rawMsg.content ?? rawMsg.reply ?? rawMsg.text ?? rawMsg.answer ?? '';
  const content = typeof contentCandidate === 'string' ? contentCandidate : String(contentCandidate ?? '');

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
      root.action_preview,
    isOptionB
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

async function safeReadJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const parsed = await response.json();
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

async function fetchWithTimeout(
  fetchFn: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal
): Promise<Response> {
  const controller = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    controller.abort(externalSignal?.reason ?? new Error('Request cancelled'));
  };

  if (externalSignal) {
    if (externalSignal.aborted) {
      throw createServiceError('ABORTED', 'Request cancelled by user.', { retryable: true });
    }
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort(new Error(`Request timed out after ${timeoutMs}ms`));
  }, timeoutMs);

  try {
    return await fetchFn(url, {
      ...init,
      signal: controller.signal,
    });
  } catch (err) {
    if (timedOut) {
      throw createServiceError(
        'TIMEOUT',
        'AI request timed out. Please check your connection and try again.',
        { retryable: true, cardStatus: 'FAILED' }
      );
    }
    if (externalSignal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      throw createServiceError('ABORTED', 'Request cancelled.', {
        retryable: true,
        cardStatus: 'FAILED',
      });
    }
    throw createServiceError(
      'NETWORK_ERROR',
      err instanceof Error ? err.message : 'Network error communicating with Mentor AI.',
      { retryable: true, cardStatus: 'FAILED' }
    );
  } finally {
    clearTimeout(timer);
    externalSignal?.removeEventListener('abort', onExternalAbort);
  }
}

export function createMentorAiClient(deps: MentorAiClientDeps = {}) {
  const getEnv = (): MentorAiEnvConfig => deps.env ?? getRuntimeEnv();
  const getSupabase = (): MentorAiSupabaseLike => deps.supabase ?? supabase;
  const getFetch = (): typeof fetch => deps.fetch ?? deps.fetchImpl ?? globalThis.fetch;
  const checkOnline = (): boolean =>
    deps.isOnline ? deps.isOnline() : typeof navigator !== 'undefined' ? navigator.onLine : true;
  const getTimeoutMs = (): number => deps.timeoutMs ?? MENTOR_AI_TIMEOUT_MS;
  const getNowMs = (): number => (deps.nowMs ? deps.nowMs() : Date.now());
  const getSupabaseUrl = (): string => {
    const envUrl = typeof deps.env?.VITE_SUPABASE_URL === 'string' ? deps.env.VITE_SUPABASE_URL : '';
    return (deps.supabaseUrl || envUrl || SUPABASE_URL).replace(/\/+$/, '');
  };
  const getSupabaseAnonKey = (): string => {
    const envKey =
      typeof deps.env?.VITE_SUPABASE_ANON_KEY === 'string' ? deps.env.VITE_SUPABASE_ANON_KEY : '';
    return deps.supabaseAnonKey || envKey || SUPABASE_ANON_KEY;
  };

  async function requireSessionJwt(): Promise<string> {
    const { data, error } = await getSupabase().auth.getSession();
    const token = data?.session?.access_token;
    if (error || !token) {
      throw createServiceError(
        'UNAUTHORIZED',
        'Active faculty session not found. Please sign in again.',
        { httpStatus: 401, retryable: false, cardStatus: 'FAILED' }
      );
    }
    return token;
  }

  return {
    async sendChat(params: {
      messages: unknown;
      activeTeamId?: number | null;
      role?: string | null;
      signal?: AbortSignal;
    }): Promise<MentorAiSendResult> {
      const env = getEnv();
      assertMentorAiAccess({ env, role: params.role });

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

      const accessToken = await requireSessionJwt();

      const rawBaseUrl = typeof env.VITE_AI_BASE_URL === 'string' ? env.VITE_AI_BASE_URL.trim() : '';
      const isDev = Boolean(env.DEV && !env.PROD);
      const validatedBaseUrl = validateAiEndpointUrl(rawBaseUrl, { isDev });
      if (rawBaseUrl && !validatedBaseUrl) {
        throw createServiceError(
          'INVALID_AI_ENDPOINT',
          'Configured AI backend URL is invalid or does not meet HTTPS security requirements.',
          { retryable: false }
        );
      }

      const isOptionB = Boolean(validatedBaseUrl);
      const endpoint = isOptionB
        ? `${validatedBaseUrl}/api/chat`
        : `${getSupabaseUrl()}/functions/v1/mentor-ai-chat`;

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken}`,
      };
      if (!isOptionB) {
        headers.apikey = getSupabaseAnonKey();
      }

      const requestBody: Record<string, unknown> = {
        messages: sanitizedMessages,
      };
      if (typeof params.activeTeamId === 'number' && Number.isFinite(params.activeTeamId)) {
        requestBody.active_team_id = params.activeTeamId;
      }

      const response = await fetchWithTimeout(
        getFetch(),
        endpoint,
        {
          method: 'POST',
          headers,
          body: JSON.stringify(requestBody),
        },
        getTimeoutMs(),
        params.signal
      );

      const body = await safeReadJson(response);
      if (!response.ok) {
        const serverMsg =
          typeof body.error === 'string'
            ? body.error
            : typeof body.message === 'string'
              ? body.message
              : typeof body.detail === 'string'
                ? body.detail
                : undefined;
        const classified = classifyAiHttpError(response.status, serverMsg);
        throw createServiceError(classified.code, classified.message, {
          httpStatus: response.status,
          retryable: classified.retryable,
          cardStatus: classified.cardStatus,
        });
      }

      return {
        message: normalizeChatResponse(body, isOptionB),
      };
    },

    async checkHealth(): Promise<{ online: boolean; mode: 'express' | 'edge'; label: string }> {
      const env = getEnv();
      const rawBaseUrl = typeof env.VITE_AI_BASE_URL === 'string' ? env.VITE_AI_BASE_URL.trim() : '';
      const isDev = Boolean(env.DEV && !env.PROD);
      const validatedBaseUrl = validateAiEndpointUrl(rawBaseUrl, { isDev });

      if (!validatedBaseUrl) {
        return { online: true, mode: 'edge', label: 'Edge Function Mode' };
      }

      try {
        const res = await fetchWithTimeout(
          getFetch(),
          `${validatedBaseUrl}/health`,
          { method: 'GET' },
          3000
        );
        if (res.ok) {
          const data = await safeReadJson(res);
          const ok = data.status === 'ok' || res.status === 200;
          return {
            online: ok,
            mode: 'express',
            label: ok ? 'Mentor AI Express Online' : 'Mentor AI Degraded',
          };
        }
      } catch {
        // Offline or unreachable
      }
      return { online: false, mode: 'express', label: 'Express Backend Offline' };
    },

    async confirmAndExecuteAction(params: {
      card: MentorAiActionCard;
      role?: string | null;
      signal?: AbortSignal;
    }): Promise<MentorAiExecuteResult> {
      const env = getEnv();
      assertMentorAiAccess({ env, role: params.role });

      const { card } = params;

      if (!checkOnline()) {
        throw createServiceError(
          'OFFLINE',
          'You are offline. Action was not approved or executed.',
          { retryable: true, cardStatus: 'FAILED' }
        );
      }

      const accessToken = await requireSessionJwt();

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

      const rawBaseUrl = typeof env.VITE_AI_BASE_URL === 'string' ? env.VITE_AI_BASE_URL.trim() : '';
      const isDev = Boolean(env.DEV && !env.PROD);
      const validatedBaseUrl = validateAiEndpointUrl(rawBaseUrl, { isDev });
      if (rawBaseUrl && !validatedBaseUrl) {
        throw createServiceError(
          'INVALID_AI_ENDPOINT',
          'Configured AI backend URL is invalid or does not meet HTTPS security requirements.',
          { retryable: false, cardStatus: 'FAILED' }
        );
      }

      if (validatedBaseUrl) {
        try {
          const approveRes = await fetchWithTimeout(
            getFetch(),
            `${validatedBaseUrl}/api/tasks/${encodeURIComponent(card.taskId)}/approve`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({}),
            },
            getTimeoutMs(),
            params.signal
          );
          if (!approveRes.ok) {
            const errBody = await safeReadJson(approveRes);
            const classified = classifyAiHttpError(
              approveRes.status,
              typeof errBody.error === 'string' ? errBody.error : undefined
            );
            return {
              success: false,
              status: classified.cardStatus || 'FAILED',
              taskId: card.taskId,
              capabilityId: card.capabilityId,
              teamId: card.teamId,
              error: classified.message,
            };
          }

          const execRes = await fetchWithTimeout(
            getFetch(),
            `${validatedBaseUrl}/api/tasks/${encodeURIComponent(card.taskId)}/execute`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${accessToken}`,
              },
              body: JSON.stringify({}),
            },
            getTimeoutMs(),
            params.signal
          );
          const body = await safeReadJson(execRes);
          const rawStatus = typeof body.status === 'string' ? body.status.toUpperCase() : undefined;
          const ok = execRes.ok && (rawStatus === 'COMPLETED' || rawStatus === 'SUCCESS');
          if (!ok) {
            const classified = classifyAiHttpError(
              execRes.status,
              typeof body.error === 'string' ? body.error : undefined
            );
            return {
              success: false,
              status: classified.cardStatus || 'FAILED',
              taskId: card.taskId,
              capabilityId: card.capabilityId,
              teamId: card.teamId,
              error: classified.message,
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
          const serviceErr = err as MentorAiServiceError;
          if (serviceErr?.code === 'TIMEOUT') throw serviceErr;
          return {
            success: false,
            status: 'FAILED',
            taskId: card.taskId,
            capabilityId: card.capabilityId,
            teamId: card.teamId,
            error: serviceErr?.message || 'Failed to execute task on Mentor AI backend.',
          };
        }
      }

      const { error: rpcError } = await getSupabase().rpc('approve_or_reject_ai_task', {
        p_task_id: card.taskId,
        p_decision: 'APPROVED',
      });

      if (rpcError) {
        const msg = rpcError.message || 'Failed to record mentor approval.';
        const expired = /expired|410/i.test(msg);
        return {
          success: false,
          status: expired ? 'EXPIRED' : 'FAILED',
          taskId: card.taskId,
          capabilityId: card.capabilityId,
          teamId: card.teamId,
          error: msg,
        };
      }

      const endpoint = `${getSupabaseUrl()}/functions/v1/execute-approved-task`;

      let response: Response;
      try {
        response = await fetchWithTimeout(
          getFetch(),
          endpoint,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
              apikey: getSupabaseAnonKey(),
            },
            body: JSON.stringify({
              taskId: card.taskId,
              payloadHash: card.payloadHash,
            }),
          },
          getTimeoutMs(),
          params.signal
        );
      } catch (err) {
        const serviceErr = err as MentorAiServiceError;
        if (serviceErr?.code === 'TIMEOUT') {
          throw serviceErr;
        }
        return {
          success: false,
          status: 'FAILED',
          taskId: card.taskId,
          capabilityId: card.capabilityId,
          teamId: card.teamId,
          error: serviceErr?.message || 'Network failure while executing approved action.',
        };
      }

      const body = await safeReadJson(response);
      const rawStatus = typeof body.status === 'string' ? body.status.toUpperCase() : undefined;
      const serverMsg =
        typeof body.error === 'string'
          ? body.error
          : typeof body.message === 'string'
            ? body.message
            : typeof body.detail === 'string'
              ? body.detail
              : undefined;

      const verifiedOk =
        response.ok &&
        body.success === true &&
        (rawStatus === 'COMPLETED' || rawStatus === 'SUCCESS');

      const nextStatus = resolveActionCardNextStatus(card.status, {
        ok: verifiedOk,
        httpStatus: response.status,
        responseStatus: rawStatus,
      });

      if (nextStatus !== 'COMPLETED') {
        const classified = response.ok
          ? { message: serverMsg || 'Action execution did not complete successfully.' }
          : classifyAiHttpError(response.status, serverMsg);
        return {
          success: false,
          status: nextStatus,
          taskId: card.taskId,
          capabilityId: card.capabilityId,
          teamId: card.teamId,
          error: classified.message,
        };
      }

      return {
        success: true,
        status: 'COMPLETED',
        taskId: card.taskId,
        capabilityId:
          typeof body.capabilityId === 'string' ? body.capabilityId : card.capabilityId,
        teamId: typeof body.teamId === 'number' ? body.teamId : card.teamId,
        executedAt:
          typeof body.executedAt === 'string' ? body.executedAt : new Date().toISOString(),
        result:
          body.result && typeof body.result === 'object' && !Array.isArray(body.result)
            ? (body.result as Record<string, unknown>)
            : undefined,
      };
    },

    async rejectAction(params: {
      taskId: string;
      reason?: string | null;
      role?: string | null;
    }): Promise<MentorAiExecuteResult> {
      const env = getEnv();
      assertMentorAiAccess({ env, role: params.role });

      if (!checkOnline()) {
        throw createServiceError('OFFLINE', 'You are offline. Reconnect to reject this action.', {
          retryable: true,
        });
      }

      const accessToken = await requireSessionJwt();

      const rawBaseUrl = typeof env.VITE_AI_BASE_URL === 'string' ? env.VITE_AI_BASE_URL.trim() : '';
      const isDev = Boolean(env.DEV && !env.PROD);
      const validatedBaseUrl = validateAiEndpointUrl(rawBaseUrl, { isDev });
      if (validatedBaseUrl) {
        const res = await fetchWithTimeout(
          getFetch(),
          `${validatedBaseUrl}/api/tasks/${encodeURIComponent(params.taskId)}/reject`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${accessToken}`,
            },
            body: JSON.stringify(params.reason ? { reason: params.reason } : {}),
          },
          getTimeoutMs()
        );
        if (!res.ok) {
          throw createServiceError('HTTP_ERROR', 'Failed to reject AI task.', { retryable: true });
        }
        return {
          success: true,
          status: 'REJECTED',
          taskId: params.taskId,
        };
      }

      const { error } = await getSupabase().rpc('approve_or_reject_ai_task', {
        p_task_id: params.taskId,
        p_decision: 'REJECTED',
        p_reason: params.reason ?? null,
      });

      if (error) {
        throw createServiceError('RPC_ERROR', error.message || 'Failed to reject AI task.', {
          retryable: true,
        });
      }

      return {
        success: true,
        status: 'REJECTED',
        taskId: params.taskId,
      };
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
}
