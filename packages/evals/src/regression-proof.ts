/**
 * Pre-patch test proof (change `harden-verification-and-review`, the FrontierCode idea).
 *
 * A new or changed regression test only proves something if it fails on the pre-patch tree.
 * This module is the deterministic decision layer: given the changed test files and the exit
 * codes of the test command before/after the patch, it decides whether the proof holds.
 * Running the command is the caller's job (a runner sandbox or the verify stage), so this
 * module stays pure and testable.
 */

const TEST_FILE_PATTERN =
  /(^|\/)(__tests__|tests?|spec)\/|\.(test|spec)\.[cm]?[jt]sx?$|_test\.(go|py|rs)$|Tests?\.(cs|java|kt)$/;

export interface ChangedFileLike {
  path: string;
  status?: 'added' | 'modified' | 'deleted' | string;
}

export interface RegressionProofPlan {
  /** True when the patch changed at least one test file. */
  required: boolean;
  /** Test files the patch added or modified (deleted tests do not prove a fix). */
  testFiles: string[];
  /** The command the caller should run in both trees. */
  command: string;
  /** The base revision the pre-patch tree is built from. */
  baseRef: string | null;
  /** Stable reason when the plan is not usable; null when it is. */
  reason: string | null;
}

export const REGRESSION_TEST_COMMAND = 'bun test';

/** True when a path looks like a test file. */
export function isTestFile(path: string): boolean {
  return TEST_FILE_PATTERN.test(path.replace(/\\/g, '/'));
}

/**
 * Plans the pre-patch proof. A deleted test cannot prove a fix; a patch with no test file is
 * `not_required` (the existing contract still applies). A missing base ref is reported, not
 * guessed.
 */
export function planRegressionProof(input: {
  changedFiles: ChangedFileLike[];
  testCommand?: string;
  baseRef?: string | null;
}): RegressionProofPlan {
  const testFiles = input.changedFiles
    .filter((file) => file.status !== 'deleted' && isTestFile(file.path))
    .map((file) => file.path.replace(/\\/g, '/'));
  const command = input.testCommand?.trim() || REGRESSION_TEST_COMMAND;
  const baseRef = input.baseRef?.trim() || null;

  let reason: string | null = null;
  if (testFiles.length === 0) {
    reason = 'no_regression_test';
  } else if (!baseRef) {
    reason = 'base_ref_missing';
  }

  return {
    required: testFiles.length > 0,
    testFiles,
    command,
    baseRef,
    reason,
  };
}

export type RegressionProofVerdict =
  | 'proven'
  | 'test_does_not_prove_fix'
  | 'no_regression_test'
  | 'base_ref_missing'
  | 'test_command_unavailable'
  | 'patch_tests_failed';

export interface RegressionProofDecision {
  verdict: RegressionProofVerdict;
  /** True only when the pre-patch run failed and the patched run passed. */
  ok: boolean;
  reason: string;
}

/**
 * Decides the proof from the two runs:
 * - pre-patch must fail (non-zero): the test exercises the missing behaviour;
 * - patched must pass (zero): the change actually fixes it.
 * A command that could not run (127) is `test_command_unavailable`, not a pass.
 */
export function decideRegressionProof(input: {
  plan: RegressionProofPlan;
  prePatchExitCode: number | null;
  patchedExitCode: number | null;
}): RegressionProofDecision {
  const { plan } = input;
  if (!plan.required) {
    return {
      verdict: 'no_regression_test',
      ok: false,
      reason: 'the patch adds or changes no test file',
    };
  }
  if (!plan.baseRef) {
    return {
      verdict: 'base_ref_missing',
      ok: false,
      reason: 'the pre-patch revision is unknown',
    };
  }
  if (input.prePatchExitCode === 127 || input.patchedExitCode === 127) {
    return {
      verdict: 'test_command_unavailable',
      ok: false,
      reason: `the test command could not run (${plan.command})`,
    };
  }
  if (input.prePatchExitCode === null || input.patchedExitCode === null) {
    return {
      verdict: 'test_command_unavailable',
      ok: false,
      reason: 'a test run produced no exit code',
    };
  }
  if (input.prePatchExitCode === 0) {
    return {
      verdict: 'test_does_not_prove_fix',
      ok: false,
      reason: 'the new test already passes on the pre-patch tree',
    };
  }
  if (input.patchedExitCode !== 0) {
    return {
      verdict: 'patch_tests_failed',
      ok: false,
      reason: 'the test still fails after the patch',
    };
  }
  return {
    verdict: 'proven',
    ok: true,
    reason: 'the new test fails before the patch and passes after it',
  };
}
