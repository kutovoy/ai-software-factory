import { describe, expect, test } from 'bun:test';
import {
  attestationSubject,
  evaluateAttestation,
  evaluateDependencyPolicy,
  parseDependencyChanges,
  planTestChangeReview,
  type EvidenceAttestation,
  type EvidenceAttestationPayload,
} from '../src/quality/pr-evidence';
import {
  evaluateAcceptanceCriteria,
  parseValidationReport,
  type ValidationContract,
} from '../src/validation/types';

const testPatch = [
  'diff --git a/src/app.test.ts b/src/app.test.ts',
  '--- a/src/app.test.ts',
  '+++ b/src/app.test.ts',
  '@@ -1,3 +1,3 @@',
  '-  expect(sum(1, 2)).toBe(3);',
  '+  expect(sum(1, 2)).toBe(4);',
  ' });',
].join('\n');

describe('planTestChangeReview', () => {
  test('flags a removed assertion in an existing test file', () => {
    const plan = planTestChangeReview(testPatch, 'qa-owner');
    expect(plan.required).toBe(true);
    expect(plan.reason).toBe('assertions_removed');
    expect(plan.testFiles).toEqual(['src/app.test.ts']);
    expect(plan.deletedAssertions).toBe(1);
    expect(plan.owner).toBe('qa-owner');
  });

  test('does not flag a new test file or pure additions', () => {
    const added = [
      'diff --git a/src/new.test.ts b/src/new.test.ts',
      'new file mode 100644',
      '--- /dev/null',
      '+++ b/src/new.test.ts',
      '@@ -0,0 +1,2 @@',
      '+test("adds", () => {',
      '+  expect(sum(1, 2)).toBe(3);',
    ].join('\n');
    const plan = planTestChangeReview(added);
    expect(plan.required).toBe(false);
    expect(plan.addedTestFiles).toEqual(['src/new.test.ts']);
  });

  test('flags a deleted test file', () => {
    const deleted = [
      'diff --git a/tests/old.test.ts b/tests/old.test.ts',
      'deleted file mode 100644',
      '--- a/tests/old.test.ts',
      '+++ /dev/null',
      '@@ -1 +0,0 @@',
      '-test("old", () => {});',
    ].join('\n');
    const plan = planTestChangeReview(deleted);
    expect(plan.required).toBe(true);
    expect(plan.reason).toBe('test_deleted');
  });

  test('ignores non-test files', () => {
    const source = [
      'diff --git a/src/app.ts b/src/app.ts',
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1 +1 @@',
      '-assert(value);',
      '+assert(Boolean(value));',
    ].join('\n');
    expect(planTestChangeReview(source).required).toBe(false);
  });
});

describe('parseDependencyChanges', () => {
  test('separates a new dependency from a version bump', () => {
    const patch = [
      'diff --git a/package.json b/package.json',
      '--- a/package.json',
      '+++ b/package.json',
      '@@ -1,6 +1,7 @@',
      ' {',
      '   "dependencies": {',
      '-    "left-pad": "1.0.0",',
      '+    "left-pad": "1.3.0",',
      '+    "brand-new": "2.0.0"',
      '   }',
      ' }',
    ].join('\n');
    const changes = parseDependencyChanges(patch);
    expect(changes.added.map((change) => change.name)).toEqual(['brand-new']);
    expect(changes.removed.map((change) => change.name)).toEqual(['left-pad']);
  });
});

describe('evaluateDependencyPolicy', () => {
  const change = {
    name: 'brand-new',
    version: '1.0.0',
    section: 'dependencies' as const,
    file: 'package.json',
  };

  test('blocks a denied package', () => {
    const result = evaluateDependencyPolicy(
      { added: [change], removed: [] },
      { allow: [], deny: ['brand-new'], requireRegistryEvidence: false },
    );
    expect(result.status).toBe('violations');
    expect(result.violations[0]?.reason).toBe('denied');
  });

  test('blocks a package outside a non-empty allowlist', () => {
    const result = evaluateDependencyPolicy(
      { added: [change], removed: [] },
      { allow: ['@scope/*'], deny: [], requireRegistryEvidence: false },
    );
    expect(result.violations[0]?.reason).toBe('not_allowlisted');
  });

  test('accepts a scoped allowlist match', () => {
    const result = evaluateDependencyPolicy(
      { added: [{ ...change, name: '@scope/pkg' }], removed: [] },
      { allow: ['@scope/*'], deny: [], requireRegistryEvidence: false },
    );
    expect(result.status).toBe('pass');
  });

  test('requires registry evidence when configured', () => {
    const result = evaluateDependencyPolicy(
      { added: [change], removed: [] },
      { allow: [], deny: [], requireRegistryEvidence: true },
    );
    expect(result.missingEvidence).toEqual(['brand-new']);
    expect(result.status).toBe('violations');
  });

  test('reports age, scorecard and CVE violations', () => {
    const result = evaluateDependencyPolicy(
      { added: [change], removed: [] },
      { allow: [], deny: [], maxAgeDays: 30, minScorecard: 6, requireRegistryEvidence: true },
      [{ name: 'brand-new', status: 'pass', ageDays: 2, scorecard: 3, cves: ['CVE-2026-1'] }],
    );
    expect(result.violations.map((violation) => violation.reason)).toEqual([
      'too_new',
      'low_scorecard',
      'cve',
    ]);
  });
});

describe('acceptance criteria', () => {
  const contract = {
    acceptanceCriteria: [
      { id: 'ac-1', title: 'shows the empty state', required: true },
      { id: 'ac-2', title: 'keeps the API shape', required: true },
    ],
  } as unknown as ValidationContract;

  test('parses criteria from the fenced report', () => {
    const report = parseValidationReport(
      '```json\n{"validation":[{"id":"build","status":"pass","evidence":"ok"}],"criteria":[{"id":"ac-1","status":"pass","evidence":"screenshot"}]}\n```',
    );
    expect(report.evidence).toHaveLength(1);
    expect(report.criteria).toEqual([
      { criterionId: 'ac-1', status: 'pass', detail: 'screenshot' },
    ]);
  });

  test('reports a missing criterion', () => {
    const projection = evaluateAcceptanceCriteria(contract, [
      { criterionId: 'ac-1', status: 'pass' },
    ]);
    expect(projection.complete).toBe(false);
    expect(projection.missing).toEqual(['ac-2']);
  });

  test('an empty contract is complete', () => {
    expect(evaluateAcceptanceCriteria({ acceptanceCriteria: [] }).complete).toBe(true);
  });
});

describe('evidence attestation', () => {
  const payload: EvidenceAttestationPayload = {
    version: 'v1alpha1',
    workItemId: 'wi_1',
    factory: 'example',
    commit: 'a'.repeat(40),
    definitionCommit: 'b'.repeat(40),
    createdAt: '2026-11-29T00:00:00.000Z',
    riskTier: 'medium',
    toolVersions: { node: '22.0.0', bun: '1.2.0' },
    validation: { complete: true, missing: [] },
    acceptance: { complete: true, missing: [] },
    testChange: 'approved',
    dependencies: 'pass',
    waivers: [],
    approvals: [],
    findings: [],
  };

  test('the subject is stable regardless of record key order', () => {
    const reordered = {
      ...payload,
      toolVersions: { bun: '1.2.0', node: '22.0.0' },
    };
    expect(attestationSubject(reordered)).toBe(attestationSubject(payload));
  });

  test('accepts a matching commit and complete evidence', () => {
    const attestation = { ...payload, hash: 'c'.repeat(64) } as EvidenceAttestation;
    expect(evaluateAttestation(attestation, payload.commit, true).ok).toBe(true);
  });

  test('rejects a stale commit', () => {
    const attestation = { ...payload, hash: 'c'.repeat(64) } as EvidenceAttestation;
    const verdict = evaluateAttestation(attestation, 'd'.repeat(40), true);
    expect(verdict.ok).toBe(false);
    expect(verdict.reason).toBe('attestation_stale');
  });

  test('rejects an invalid hash', () => {
    const attestation = { ...payload, hash: 'c'.repeat(64) } as EvidenceAttestation;
    expect(evaluateAttestation(attestation, payload.commit, false).reason).toBe(
      'attestation_invalid',
    );
  });

  test('rejects pending test-change review and dependency violations', () => {
    const attestation = {
      ...payload,
      testChange: 'pending',
      hash: 'c'.repeat(64),
    } as EvidenceAttestation;
    expect(evaluateAttestation(attestation, payload.commit, true).reason).toBe(
      'test_change_pending',
    );
    const violations = {
      ...payload,
      dependencies: 'violations',
      hash: 'c'.repeat(64),
    } as EvidenceAttestation;
    expect(evaluateAttestation(violations, payload.commit, true).reason).toBe(
      'dependency_violations',
    );
  });
});
