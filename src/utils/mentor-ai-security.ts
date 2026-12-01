/**
 * Pure client-side security, access-control, endpoint validation, and payload
 * sanitization utilities for Mentor AI CommandBot.
 *
 * IMPORTANT: Keep this module dependency-free (zero imports) so Node ESM
 * security regression tests can transpile and execute it directly.
 */

export const MENTOR_AI_TIMEOUT_MS = 25_000;
export const MENTOR_AI_MAX_HISTORY_TURNS = 12;
export const MENTOR_AI_MAX_HISTORY_BYTES = 16 * 1024;

export interface MentorAiEnvConfig {
  VITE_ENABLE_MENTOR_AI?: string;
  VITE_AI_BASE_URL?: string;
  DEV?: boolean;
  PROD?: boolean;
}

export interface MentorAiErrorClassification {
  code: string;
  message: string;
  retryable: boolean;
  cardStatus?: 'FAILED' | 'EXPIRED';
}

export interface SanitizedOutboundMessage {
  role: 'user' | 'assistant';
  content: string;
}

const DISALLOWED_PROD_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);
const utf8Encoder = new TextEncoder();

export function isMentorAiEnabled(env?: MentorAiEnvConfig | null): boolean {
  return env?.VITE_ENABLE_MENTOR_AI === 'true';
}

export function isMentorRole(role?: string | null): boolean {
  return role === 'MENTOR';
}

export function canAccessMentorAi(params: {
  env?: MentorAiEnvConfig | null;
  role?: string | null;
}): boolean {
  return isMentorAiEnabled(params.env) && isMentorRole(params.role);
}

export function assertMentorAiAccess(params: {
  env?: MentorAiEnvConfig | null;
  role?: string | null;
}): void {
  if (!isMentorAiEnabled(params.env)) {
    const err = new Error('Mentor AI assistant is disabled by configuration.') as Error & {
      code: string;
    };
    err.code = 'FEATURE_DISABLED';
    throw err;
  }

  if (!isMentorRole(params.role)) {
    const err = new Error('Mentor AI assistant is restricted to faculty mentors.') as Error & {
      code: string;
    };
    err.code = 'FORBIDDEN_ROLE';
    throw err;
  }
}

function isDisallowedProdHostname(rawHostname: string): boolean {
  const host = rawHostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (DISALLOWED_PROD_HOSTS.has(host)) return true;
  if (host.startsWith('127.')) return true;
  if (host.endsWith('.local') || host.endsWith('.localhost')) return true;
  return false;
}

/**
 * Validates and normalizes `VITE_AI_BASE_URL`.
 * Returns `null` if unset/blank (Option A Edge Function mode) or if the URL
 * violates scheme, credential, or production HTTPS/host restrictions.
 */
export function validateAiEndpointUrl(
  rawUrl?: string | null,
  options: { isDev?: boolean } = {}
): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  if (parsed.username || parsed.password) {
    return null;
  }

  if (!parsed.hostname) {
    return null;
  }

  const isDev = Boolean(options?.isDev);
  if (!isDev) {
    if (parsed.protocol !== 'https:') {
      return null;
    }
    if (isDisallowedProdHostname(parsed.hostname)) {
      return null;
    }
  }

  const cleanPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${cleanPath}`;
}

function jsonByteLength(value: unknown): number {
  return utf8Encoder.encode(JSON.stringify(value)).length;
}

function truncateContentToFitBytes(role: 'user' | 'assistant', content: string, maxBytes: number): string {
  let low = 0;
  let high = content.length;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    const candidate = content.slice(0, mid);
    if (jsonByteLength([{ role, content: candidate }]) <= maxBytes) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  let sliced = content.slice(0, low);
  // Avoid leaving a dangling high surrogate at the truncation boundary.
  if (sliced.length > 0) {
    const lastCode = sliced.charCodeAt(sliced.length - 1);
    if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
      sliced = sliced.slice(0, -1);
    }
  }
  return sliced;
}

/**
 * Strips disallowed roles (e.g. `system`, `tool`) and unexpected properties
 * (e.g. `is_approved`), drops blank messages, caps history to the last 12 turns,
 * and enforces a 16 KB UTF-8 JSON payload ceiling.
 */
export function sanitizeOutboundMessages(messages: unknown): SanitizedOutboundMessage[] {
  if (!Array.isArray(messages)) return [];

  const cleaned: SanitizedOutboundMessage[] = [];
  for (const entry of messages) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as Record<string, unknown>;
    if (record.role !== 'user' && record.role !== 'assistant') continue;
    if (typeof record.content !== 'string') continue;

    const trimmed = record.content.trim();
    if (!trimmed) continue;

    cleaned.push({
      role: record.role,
      content: trimmed,
    });
  }

  const cappedTurns = cleaned.slice(-MENTOR_AI_MAX_HISTORY_TURNS);

  while (cappedTurns.length > 1 && jsonByteLength(cappedTurns) > MENTOR_AI_MAX_HISTORY_BYTES) {
    cappedTurns.shift();
  }

  if (cappedTurns.length === 1 && jsonByteLength(cappedTurns) > MENTOR_AI_MAX_HISTORY_BYTES) {
    const only = cappedTurns[0];
    const truncated = truncateContentToFitBytes(only.role, only.content, MENTOR_AI_MAX_HISTORY_BYTES);
    if (!truncated) return [];
    cappedTurns[0] = { role: only.role, content: truncated };
  }

  return cappedTurns;
}

export function classifyAiHttpError(
  status: number,
  serverMessage?: string
): MentorAiErrorClassification {
  const trimmedServerMsg = typeof serverMessage === 'string' ? serverMessage.trim() : '';

  switch (status) {
    case 401:
      return {
        code: 'UNAUTHORIZED',
        message: trimmedServerMsg || 'Your session has expired. Please sign in again.',
        retryable: false,
        cardStatus: 'FAILED',
      };
    case 403:
      return {
        code: 'FORBIDDEN',
        message: trimmedServerMsg || 'Only authorized faculty mentors can access Mentor AI.',
        retryable: false,
        cardStatus: 'FAILED',
      };
    case 409:
      return {
        code: 'CONFLICT',
        message: trimmedServerMsg || 'Action conflict: task state or payload hash mismatch.',
        retryable: false,
        cardStatus: 'FAILED',
      };
    case 410:
      return {
        code: 'EXPIRED',
        message: trimmedServerMsg || 'This action confirmation has expired. Please request it again.',
        retryable: false,
        cardStatus: 'EXPIRED',
      };
    case 429:
      return {
        code: 'RATE_LIMITED',
        message:
          trimmedServerMsg || 'AI assistant rate limit reached. Please wait briefly before retrying.',
        retryable: true,
        cardStatus: 'FAILED',
      };
    case 503:
      return {
        code: 'SERVICE_UNAVAILABLE',
        message:
          trimmedServerMsg || 'Mentor AI assistant is currently disabled or temporarily unavailable.',
        retryable: true,
        cardStatus: 'FAILED',
      };
    default:
      return {
        code: status >= 500 ? 'SERVER_ERROR' : 'REQUEST_ERROR',
        message: trimmedServerMsg || `AI request failed with status ${status}.`,
        retryable: status >= 500,
        cardStatus: 'FAILED',
      };
  }
}

export function resolveActionCardNextStatus(
  _currentStatus: string,
  outcome: { ok: boolean; httpStatus?: number; responseStatus?: string }
): 'COMPLETED' | 'EXPIRED' | 'FAILED' {
  const normalizedStatus =
    typeof outcome.responseStatus === 'string' ? outcome.responseStatus.toUpperCase() : '';

  if (outcome.httpStatus === 410 || normalizedStatus === 'EXPIRED') {
    return 'EXPIRED';
  }

  if (outcome.ok && (normalizedStatus === 'COMPLETED' || normalizedStatus === 'SUCCESS')) {
    return 'COMPLETED';
  }

  return 'FAILED';
}

export function isActionCardExpired(expiresAtIso: string, nowMs: number = Date.now()): boolean {
  if (!expiresAtIso || typeof expiresAtIso !== 'string') return true;
  const expiresMs = Date.parse(expiresAtIso);
  if (!Number.isFinite(expiresMs)) return true;
  return expiresMs <= nowMs;
}
