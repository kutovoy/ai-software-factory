import { describe, expect, it } from 'bun:test';
import {
  decideRegressionProof,
  isTestFile,
  planRegressionProof,
} from '../src/regression-proof';

describe('isTestFile', () => {
  it('recognises common test layouts', () => {
    expect(isTestFile('src/foo.test.ts')).toBe(true);
    expect(isTestFile('packages/core/test/foo.ts')).toBe(true);
    expect(isTestFile('__tests__/foo.tsx')).toBe(true);
    expect(isTestFile('app/foo_test.py')).toBe(true);
    expect(isTestFile('FooTests.cs')).toBe(true);
    expect(isTestFile('src/foo.ts')).toBe(false);
    expect(isTestFile('README.md')).toBe(false);
  });
});

describe('planRegressionProof', () => {
  it('requires proof when the patch adds or changes a test', () => {
    const plan = planRegressionProof({
      changedFiles: [
        { path: 'src/foo.test.ts', status: 'added' },
        { path: 'src/foo.ts', status: 'modified' },
      ],
      baseRef: 'abc123',
    });
    expect(plan.required).toBe(true);
    expect(plan.testFiles).toEqual(['src/foo.test.ts']);
    expect(plan.reason).toBeNull();
  });

  it('ignores a deleted test: it cannot prove a fix', () => {
    const plan = planRegressionProof({
      changedFiles: [{ path: 'src/foo.test.ts', status: 'deleted' }],
      baseRef: 'abc123',
    });
    expect(plan.required).toBe(false);
    expect(plan.reason).toBe('no_regression_test');
  });

  it('reports a missing base ref instead of guessing one', () => {
    const plan = planRegressionProof({
      changedFiles: [{ path: 'src/foo.test.ts', status: 'modified' }],
      baseRef: '',
    });
    expect(plan.required).toBe(true);
    expect(plan.reason).toBe('base_ref_missing');
  });
});

describe('decideRegressionProof', () => {
  const plan = planRegressionProof({
    changedFiles: [{ path: 'src/foo.test.ts', status: 'added' }],
    baseRef: 'abc123',
  });

  it('passes only when the test fails before and passes after', () => {
    expect(
      decideRegressionProof({ plan, prePatchExitCode: 1, patchedExitCode: 0 }),
    ).toEqual({
      verdict: 'proven',
      ok: true,
      reason: 'the new test fails before the patch and passes after it',
    });
  });

  it('fails when the test already passes pre-patch', () => {
    const decision = decideRegressionProof({ plan, prePatchExitCode: 0, patchedExitCode: 0 });
    expect(decision.ok).toBe(false);
    expect(decision.verdict).toBe('test_does_not_prove_fix');
  });

  it('fails when the test still fails after the patch', () => {
    const decision = decideRegressionProof({ plan, prePatchExitCode: 1, patchedExitCode: 1 });
    expect(decision.ok).toBe(false);
    expect(decision.verdict).toBe('patch_tests_failed');
  });

  it('does not treat a missing command as a failing test', () => {
    const decision = decideRegressionProof({ plan, prePatchExitCode: 127, patchedExitCode: 127 });
    expect(decision.ok).toBe(false);
    expect(decision.verdict).toBe('test_command_unavailable');
  });

  it('fails when no test file changed', () => {
    const empty = planRegressionProof({ changedFiles: [{ path: 'src/foo.ts' }], baseRef: 'abc' });
    expect(decideRegressionProof({ plan: empty, prePatchExitCode: 1, patchedExitCode: 0 }).verdict).toBe(
      'no_regression_test',
    );
  });
});
