import { describe, expect, it } from 'vitest';
import { detectDetailedEmailRole, parseStudentEmail } from '../utils/emailRole';
import { formatUserError } from '../utils/errorSanitizer';

describe('emailRole institutional detection', () => {
  it('detects RVCE student emails and derives USN prefixes', () => {
    expect(detectDetailedEmailRole('jairaj.cs23@rvce.edu.in')).toBe('STUDENT');
    expect(parseStudentEmail('jairaj.ai24@rvce.edu.in')).toEqual({
      branchCode: 'AI',
      yearTwoDigits: '24',
      branchLabel: 'AIML',
      usnPrefix: '1RV24AI',
      rvcePrefix: 'RVCE24AI',
    });
  });

  it('detects faculty emails without digits as MENTOR', () => {
    expect(detectDetailedEmailRole('faculty.cs@rvce.edu.in')).toBe('MENTOR');
    expect(detectDetailedEmailRole('mentor@rvce.edu.in')).toBe('MENTOR');
  });

  it('returns UNKNOWN for malformed or missing emails', () => {
    expect(detectDetailedEmailRole('')).toBe('UNKNOWN');
    expect(detectDetailedEmailRole(null)).toBe('UNKNOWN');
  });
});

describe('formatUserError PostgrestError trigger surfacing', () => {
  it('surfaces clean Postgres P0001 trigger errors verbatim', () => {
    const err = {
      code: 'P0001',
      message: 'Cohort policy violation: team cannot exceed 4 members.',
      details: null,
      hint: null,
    };
    expect(formatUserError(err)).toBe('Cohort policy violation: team cannot exceed 4 members.');
  });

  it('maps chk_evaluation_configs_scope_key constraint cleanly', () => {
    const err = {
      code: '23514',
      message: 'new row for relation "evaluation_configs" violates check constraint "chk_evaluation_configs_scope_key"',
    };
    expect(formatUserError(err)).toContain('Invalid evaluation scope key');
  });
});
