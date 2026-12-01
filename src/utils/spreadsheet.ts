/**
 * Spreadsheet export sanitization utilities.
 * Prevents Excel/CSV formula injection (CWE-1236) when exported cells start with
 * formula trigger characters (=, +, -, @, tab, or carriage return).
 */

const FORMULA_TRIGGER_RE = /^[=+\-@\t\r]/;

/**
 * Neutralizes spreadsheet formula prefixes in exported text cells without
 * altering normal numeric or alphanumeric values.
 */
export function sanitizeSpreadsheetText(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (!text) return '';
  return FORMULA_TRIGGER_RE.test(text) ? `'${text}` : text;
}

/**
 * Sanitizes a single CSV cell value against formula injection and wraps it in
 * properly escaped double quotes per RFC 4180.
 */
export function sanitizeCsvCell(value: string | number | null | undefined): string {
  const safeText = sanitizeSpreadsheetText(value);
  return `"${safeText.replace(/"/g, '""')}"`;
}
