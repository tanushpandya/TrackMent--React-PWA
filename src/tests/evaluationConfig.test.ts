import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RVCE_EVALUATION_CONFIG,
  EvaluationConfigModel,
  isValidScopeKey,
  normalizeScopeKey,
  pickBestMatch,
  resolveScopeCandidates,
} from '../types/evaluationConfig';

describe('Scoped EvaluationConfig resolution & scope validation', () => {
  it('normalizes scope keys accurately', () => {
    expect(normalizeScopeKey('')).toBe('default');
    expect(normalizeScopeKey('  DEFAULT ')).toBe('default');
    expect(normalizeScopeKey('cse_sem6')).toBe('CSE_SEM6');
    expect(normalizeScopeKey(' sem4 ')).toBe('SEM4');
  });

  it('validates canonical scope keys and rejects ALL_SEM*', () => {
    expect(isValidScopeKey('default')).toBe(true);
    expect(isValidScopeKey('SEM6')).toBe(true);
    expect(isValidScopeKey('CSE_SEM6')).toBe(true);
    expect(isValidScopeKey('AI-ML_SEM8')).toBe(true);

    expect(isValidScopeKey('ALL_SEM6')).toBe(false);
    expect(isValidScopeKey('SEM9')).toBe(false);
    expect(isValidScopeKey('SEM0')).toBe(false);
    expect(isValidScopeKey('CSE')).toBe(false);
  });

  it('resolves ordered candidates matching Flutter EvaluationConfigModel precedence', () => {
    expect(resolveScopeCandidates({ branch: 'CSE', semester: 6 })).toEqual([
      'CSE_SEM6',
      'SEM6',
      'default',
    ]);
    expect(
      resolveScopeCandidates({
        branch: 'CSE',
        semester: 6,
        projectCategory: 'INTERDISCIPLINARY',
      })
    ).toEqual(['SEM6', 'default']);
    expect(resolveScopeCandidates({ branch: 'ALL', semester: 4 })).toEqual(['SEM4', 'default']);
    expect(resolveScopeCandidates({ branch: 'CSE', semester: null })).toEqual(['default']);
  });

  it('picks highest priority matching scheme and falls back to defaultRvce', () => {
    const sem6: EvaluationConfigModel = {
      ...DEFAULT_RVCE_EVALUATION_CONFIG,
      scopeKey: 'SEM6',
      title: 'Semester 6 Scheme',
    };
    const cseSem6: EvaluationConfigModel = {
      ...DEFAULT_RVCE_EVALUATION_CONFIG,
      scopeKey: 'CSE_SEM6',
      title: 'CSE Semester 6 Scheme',
    };
    const configs = [DEFAULT_RVCE_EVALUATION_CONFIG, sem6, cseSem6];

    expect(pickBestMatch(configs, { branch: 'CSE', semester: 6 }).title).toBe(
      'CSE Semester 6 Scheme'
    );
    expect(pickBestMatch(configs, { branch: 'ECE', semester: 6 }).title).toBe(
      'Semester 6 Scheme'
    );
    expect(
      pickBestMatch(configs, { branch: 'CSE', semester: 6, projectCategory: 'INTERDISCIPLINARY' })
        .title
    ).toBe('Semester 6 Scheme');
    expect(pickBestMatch([], { branch: 'CSE', semester: 6 }).scopeKey).toBe('default');
  });
});
