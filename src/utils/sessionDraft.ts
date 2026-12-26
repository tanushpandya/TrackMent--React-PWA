const DRAFT_PREFIX = 'trackment_form_draft_';
const EXPIRY_FLAG_KEY = 'trackment_session_expired_notice';

export interface SavedFormDraft {
  route: string;
  savedAt: number;
  fields: Record<string, string>;
}

/**
 * Snapshot visible non-sensitive form fields before session-expiry sign-out (Cystron #8).
 * Strictly ignores password inputs, hidden tokens, and Turnstile fields.
 */
export function preserveActiveFormDrafts(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const route = window.location.pathname || '/';
    const inputs = Array.from(
      document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        'input:not([type="password"]):not([type="hidden"]):not([type="file"]), textarea, select'
      )
    );

    const fields: Record<string, string> = {};
    inputs.forEach((el, index) => {
      if (el.disabled) return;
      const name = (el.name || el.id || el.getAttribute('aria-label') || '').trim();
      if (!name || /turnstile|password|token|secret/i.test(name)) return;
      const val = el.value;
      if (typeof val === 'string' && val.trim().length > 0 && val.length <= 8000) {
        fields[`${name}::${index}`] = val;
      }
    });

    if (Object.keys(fields).length === 0) return false;

    const payload: SavedFormDraft = {
      route,
      savedAt: Date.now(),
      fields,
    };
    sessionStorage.setItem(`${DRAFT_PREFIX}${route}`, JSON.stringify(payload));
    sessionStorage.setItem(EXPIRY_FLAG_KEY, route);
    return true;
  } catch {
    return false;
  }
}

export function consumeExpiredSessionRoute(): string | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const route = sessionStorage.getItem(EXPIRY_FLAG_KEY);
    if (route) sessionStorage.removeItem(EXPIRY_FLAG_KEY);
    return route;
  } catch {
    return null;
  }
}

export function loadFormDraft(route: string): SavedFormDraft | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${DRAFT_PREFIX}${route}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SavedFormDraft;
    // Discard drafts older than 30 minutes
    if (!parsed || typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > 30 * 60_000) {
      sessionStorage.removeItem(`${DRAFT_PREFIX}${route}`);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function clearFormDraft(route: string): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(`${DRAFT_PREFIX}${route}`);
  } catch {
    // Ignore storage cleanup errors
  }
}

export function saveNamedDraft(key: string, data: Record<string, unknown>): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(`${DRAFT_PREFIX}named_${key}`, JSON.stringify({ savedAt: Date.now(), data }));
  } catch {
    // Ignore quota errors
  }
}

export function readNamedDraft<T extends Record<string, unknown>>(key: string): T | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${DRAFT_PREFIX}named_${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; data?: T };
    if (!parsed?.savedAt || Date.now() - parsed.savedAt > 30 * 60_000) {
      sessionStorage.removeItem(`${DRAFT_PREFIX}named_${key}`);
      return null;
    }
    return parsed.data ?? null;
  } catch {
    return null;
  }
}

export function clearNamedDraft(key: string): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(`${DRAFT_PREFIX}named_${key}`);
  } catch {
    // Ignore storage cleanup errors
  }
}
