// Matches Studio lib/core/utils/email_role.dart

export type DetailedEmailRole = 'STUDENT' | 'MENTOR' | 'UNKNOWN';

const STUDENT_LOCAL_REGEX = /^[a-z0-9._-]+\.([a-z]{2,4})(\d{2})$/;
const HAS_DIGIT_REGEX = /\d/;

const BRANCH_FROM_CODE: Record<string, string> = {
  cs: 'CSE',
  is: 'ISE',
  ec: 'ECE',
  ee: 'EEE',
  me: 'ME',
  cv: 'CV',
  ai: 'AIML',
  ci: 'AIML',
  bt: 'BT',
  ch: 'CHEM',
  im: 'IEM',
  et: 'ETE',
  cd: 'CD',
  cy: 'CY',
  bai: 'AIML',
};

function localPart(email?: string | null): string | null {
  if (!email) return null;
  const at = email.indexOf('@');
  if (at <= 0) return null;
  return email.substring(0, at).trim().toLowerCase();
}

export function detectDetailedEmailRole(email?: string | null): DetailedEmailRole {
  const local = localPart(email);
  if (!local) return 'UNKNOWN';
  if (STUDENT_LOCAL_REGEX.test(local)) return 'STUDENT';
  if (!HAS_DIGIT_REGEX.test(local)) return 'MENTOR';
  return 'UNKNOWN';
}

export interface StudentEmailInfo {
  branchCode: string;
  yearTwoDigits: string;
  branchLabel: string | null;
  usnPrefix: string;
  rvcePrefix: string;
}

export function parseStudentEmail(email?: string | null): StudentEmailInfo | null {
  const local = localPart(email);
  if (!local) return null;
  const match = STUDENT_LOCAL_REGEX.exec(local);
  if (!match) return null;
  const code = match[1];
  const yearTwoDigits = match[2];
  const branchCode = code.toUpperCase();
  return {
    branchCode,
    yearTwoDigits,
    branchLabel: BRANCH_FROM_CODE[code] ?? null,
    usnPrefix: `1RV${yearTwoDigits}${branchCode}`,
    rvcePrefix: `RVCE${yearTwoDigits}${branchCode}`,
  };
}
