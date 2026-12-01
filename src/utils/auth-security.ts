/**
 * Client-side authentication and identity hardening helpers.
 */

export const PASSWORD_MIN_LENGTH = 8;
export const STEP_UP_MAX_AGE_MS = 5 * 60 * 1000;

const TEAM_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (unbiased under 256 % 32)

/**
 * Validates that a new password meets TrackMent's minimum strength policy.
 * Returns null if valid, otherwise a user-facing error message.
 */
export function validateStrongPassword(password: string): string | null {
  if (!password || password.length < PASSWORD_MIN_LENGTH) {
    return `Password must be at least ${PASSWORD_MIN_LENGTH} characters long.`;
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Include at least one letter and one number.';
  }
  return null;
}

/**
 * Generates an unpredictable TM-XXXXX team code using the Web Crypto CSPRNG.
 */
export function generateSecureTeamCode(): string {
  const randomBytes = new Uint8Array(5);
  globalThis.crypto.getRandomValues(randomBytes);
  const code = Array.from(randomBytes, (b) => TEAM_CODE_CHARS[b & 31]).join('');
  return `TM-${code}`;
}

function decodeBase64UrlToUtf8(base64Url: string): string {
  const normalized = base64Url.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);

  if (typeof atob !== 'function') {
    return '';
  }

  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8').decode(bytes);
}

/**
 * Decodes the payload JSON object from a JWT without trusting signatures
 * (signature verification happens server-side on Supabase Auth).
 */
export function decodeJwtPayload(token: string): Record<string, unknown> | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 3 || !parts[1]) return null;
  try {
    const json = decodeBase64UrlToUtf8(parts[1]);
    const parsed = JSON.parse(json);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/**
 * Checks whether the active session access token proves an explicit Google OAuth
 * authentication occurred for the expected user within the step-up window.
 */
export function isRecentGoogleStepUpClaim(params: {
  accessToken: string;
  expectedUserId: string;
  requestedAtMs: number;
  maxAgeMs?: number;
  nowMs?: number;
}): boolean {
  const maxAgeMs = params.maxAgeMs ?? STEP_UP_MAX_AGE_MS;
  const nowMs = params.nowMs ?? Date.now();

  if (!Number.isFinite(params.requestedAtMs)) return false;
  if (nowMs - params.requestedAtMs > maxAgeMs) return false;
  if (params.requestedAtMs - nowMs > 60_000) return false;

  const payload = decodeJwtPayload(params.accessToken);
  if (!payload || payload.sub !== params.expectedUserId) return false;

  const amr = payload.amr;
  if (!Array.isArray(amr)) return false;

  return amr.some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    const record = entry as { method?: unknown; timestamp?: unknown };
    if (record.method !== 'oauth' && record.method !== 'google') return false;
    const tsSec = Number(record.timestamp);
    if (!Number.isFinite(tsSec)) return false;
    const tsMs = tsSec * 1000;
    return tsMs >= params.requestedAtMs - 5_000 && nowMs - tsMs <= maxAgeMs;
  });
}
