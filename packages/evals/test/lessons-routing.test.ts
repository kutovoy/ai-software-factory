import { describe, expect, it } from 'bun:test';
import { extractLessons, mergeLessons } from '../src/lessons';
import { chooseRouteFromBenchmarks } from '../src/routing';

describe('extractLessons', () => {
  it('extracts deterministic gate, validation, tool and context lessons', () => {
    const lessons = extractLessons({
      runId: 'run_1',
      workItemId: 'wi_1',
      stage: 'verify',
      gateFeedback: 'missing regression proof',
      failedChecks: [{ id: 'VAL-1', detail: 'exit code 1' }],
      toolErrors: [{ tool: 'browser', message: 'navigation timeout' }],
      contextMisses: ['src/auth.ts', 'docs/decisions.md'],
    });
    expect(lessons.length).toBeGreaterThanOrEqual(4);
    expect(lessons[0]?.kind).toBe('gate');
    expect(lessons[0]?.summary).toContain('missing regression proof');
    expect(lessons.some((lesson) => lesson.kind === 'validation')).toBe(true);
    expect(lessons.some((lesson) => lesson.kind === 'tool')).toBe(true);
    expect(lessons.some((lesson) => lesson.kind === 'context')).toBe(true);
    expect(lessons.every((lesson) => lesson.source.runId === 'run_1')).toBe(true);
  });

  it('bounds the output and deduplicates identical lessons', () => {
    const lessons = extractLessons(
      {
        gateFeedback: 'same feedback',
        gateReason: 'same feedback',
        failedChecks: [
          { id: 'A', detail: 'x' },
          { id: 'A', detail: 'x' },
        ],
      },
      2,
    );
    expect(lessons.length).toBeLessThanOrEqual(2);
    expect(new Set(lessons.map((lesson) => lesson.id)).size).toBe(lessons.length);
  });

  it('never invents a lesson from empty input', () => {
    expect(extractLessons({})).toEqual([]);
  });
});

describe('mergeLessons', () => {
  it('keeps existing lessons, adds new ones and respects the cap', () => {
    const first = extractLessons({ gateFeedback: 'first' });
    const second = extractLessons({ gateFeedback: 'second' });
    const merged = mergeLessons(first, second, 2);
    expect(merged.map((lesson) => lesson.summary)).toEqual([
      'gate requested changes: first',
      'gate requested changes: second',
    ]);
    expect(mergeLessons(first, first, 5)).toEqual(first);
  });
});

describe('chooseRouteFromBenchmarks', () => {
  const results = [
    { harness: 'opencode', model: 'deep', passRate: 0.9, costUsd: 2, sample: 5, sourceRef: 'b1' },
    { harness: 'opencode', model: 'cheap', passRate: 0.9, costUsd: 0.5, sample: 5, sourceRef: 'b2' },
    { harness: 'claude-code', model: 'deep', passRate: 0.95, costUsd: 4, sample: 2, sourceRef: 'b3' },
    { harness: 'codex', model: 'x', passRate: 0.99, costUsd: 1, sample: 5, sourceRef: 'b4' },
  ];

  it('ranks by pass rate then cost and ignores an under-sampled result', () => {
    const decision = chooseRouteFromBenchmarks({ stage: 'implement', minSample: 3, results });
    expect(decision.chosen?.model).toBe('x');
    expect(decision.ranked.map((result) => result.model)).toEqual(['x', 'cheap', 'deep']);
    expect(decision.reason).toBeNull();
  });

  it('applies a cost cap', () => {
    const decision = chooseRouteFromBenchmarks({
      stage: 'implement',
      minSample: 3,
      maxCostUsd: 0.6,
      results,
    });
    expect(decision.chosen?.model).toBe('cheap');
    expect(decision.ranked).toHaveLength(1);
  });

  it('returns an honest reason when nothing is measured', () => {
    const decision = chooseRouteFromBenchmarks({ stage: 'review', results: [] });
    expect(decision.chosen).toBeNull();
    expect(decision.reason).toContain('no measured result');
  });
});
