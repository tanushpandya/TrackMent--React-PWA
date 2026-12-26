/**
 * Validates and normalizes an external resource URL.
 * Strictly allows only https: schemes to block insecure plaintext downgrades
 * and prevent Stored XSS via javascript:, data:, or vbscript: URIs.
 */
export function sanitizeExternalUrl(raw?: string | null): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' && parsed.hostname) {
      return parsed.href;
    }
    return null;
  } catch {
    return null;
  }
}

export function sanitizeExternalUrlList(links?: string[] | null): string[] {
  if (!Array.isArray(links)) return [];
  const safe: string[] = [];
  for (const item of links) {
    const clean = sanitizeExternalUrl(item);
    if (clean) safe.push(clean);
  }
  return safe;
}

/**
 * Opens an external resource URL in a new browser context only after verifying
 * it uses strict https: transport.
 */
export function launchSafeExternalUrl(raw?: string | null): boolean {
  const safe = sanitizeExternalUrl(raw);
  if (!safe || typeof window === 'undefined') return false;
  window.open(safe, '_blank', 'noopener,noreferrer');
  return true;
}

/**
 * Validates URIs allowed when fetching an in-memory PDF preview Blob.
 * Accepts strict https:, in-memory blob:, or application/pdf data URIs.
 */
export function isTrustedPdfFetchUri(uri?: string | null): boolean {
  if (!uri || typeof uri !== 'string') return false;
  const trimmed = uri.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('blob:')) return true;
  if (trimmed.startsWith('data:application/pdf')) return true;
  return sanitizeExternalUrl(trimmed) !== null;
}
