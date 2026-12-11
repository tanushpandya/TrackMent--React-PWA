import { describe, expect, it } from 'vitest';
import { LargestRemainderAllocator } from '../utils/largestRemainderAllocator';

describe('LargestRemainderAllocator', () => {
  it('conserves Phase 1 total marks (40 max)', () => {
    for (const target of [0, 17, 25, 39, 40]) {
      const res = LargestRemainderAllocator.allocatePhase1(target);
      const sum = res.problem_definition + res.objectives + res.methodology;
      expect(sum).toBe(target);
      expect(res.problem_definition).toBeLessThanOrEqual(20);
      expect(res.objectives).toBeLessThanOrEqual(10);
      expect(res.methodology).toBeLessThanOrEqual(10);
    }
  });

  it('conserves Phase 2 total marks and partial results sub-criteria (60 max)', () => {
    for (const target of [0, 19, 37, 55, 60]) {
      const res = LargestRemainderAllocator.allocatePhase2(target);
      const topSum = res.project_execution + res.tools_techniques + res.partial_results;
      const subSum =
        res.partial_results_clarity +
        res.partial_results_progress +
        res.partial_results_analysis;
      expect(topSum).toBe(target);
      expect(subSum).toBe(res.partial_results);
    }
  });

  it('enforces Phase 3 ceiling guard at 80 core marks before assigning notable_outcomes', () => {
    const at75 = LargestRemainderAllocator.allocatePhase3(75);
    expect(at75.notable_outcomes).toBe(0);
    expect(
      at75.prototype_demo +
        at75.results_discussion +
        at75.report +
        at75.poster_ppt +
        at75.notable_outcomes
    ).toBe(75);

    const at92 = LargestRemainderAllocator.allocatePhase3(92);
    expect(at92.notable_outcomes).toBe(12);
    expect(
      at92.prototype_demo + at92.results_discussion + at92.report + at92.poster_ppt
    ).toBe(80);
    expect(at92.notable_outcomes + 80).toBe(92);
  });

  it('allocates arbitrary custom rubrics with Hamilton-Hare conservation & priority tie-breaking', () => {
    const criteria = [
      { key: 'design', maxMarks: 10, priorityOrder: 1 },
      { key: 'impl', maxMarks: 10, priorityOrder: 2 },
      { key: 'testing', maxMarks: 10, priorityOrder: 3 },
    ];
    const res = LargestRemainderAllocator.allocateForCriteria(10, criteria);
    expect(res.design + res.impl + res.testing).toBe(10);
    // Exact tie (3.333 each -> remainder 0.333): priorityOrder 1 receives the remaining +1
    expect(res.design).toBe(4);
    expect(res.impl).toBe(3);
    expect(res.testing).toBe(3);
  });

  it('clamps out-of-range totals cleanly in allocateForCriteria', () => {
    const criteria = [
      { key: 'a', maxMarks: 15, priorityOrder: 1 },
      { key: 'b', maxMarks: 10, priorityOrder: 2 },
    ];
    expect(LargestRemainderAllocator.allocateForCriteria(-5, criteria)).toEqual({ a: 0, b: 0 });
    expect(LargestRemainderAllocator.allocateForCriteria(99, criteria)).toEqual({ a: 15, b: 10 });
  });
});
