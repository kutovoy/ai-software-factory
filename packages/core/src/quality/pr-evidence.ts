import type { RiskTier } from '../governance/risk';
import type { DependencyPolicy } from './types';

/**
 * Deterministic PR evidence (OpenSpec `add-pr-evidence-gates`).
 *
 * Pure data in, facts out: a unified diff and a policy, never a model call. Used by the forge
 * (record events), the review packet (project status) and the merge queue (verify attestation).
 * No Node APIs so the module stays safe for the Temporal workflow sandbox.
 */

/* ----------------------------------------------------------- test changes */

export interface TestChangePlan {
  required: boolean;
  /** Existing test files that lost an assertion/declaration, or were deleted. */
  testFiles: string[];
  /** New test files in the patch; they never require a review. */
  addedTestFiles: string[];
  modifiedTestFiles: string[];
  deletedAssertions: number;
  owner: string | null;
  reason: 'no_test_changes' | 'new_tests_only' | 'assertions_removed' | 'test_deleted';
}

const TEST_PATH_RE =
  /(^|\/)(__tests__|tests?|spec)\/|\.(test|spec)\.[cm]?[jt]sx?$|(^|\/)test_[^/]+\.py$|_test\.go$/i;

const ASSERTION_LINE_RE =
  /^\s*(?:-\s*)?(?:expect\s*\(|assert[.\s(]|assert_eq!|assert_ne!|assertEquals|assertEqual|should[.\s(]|t\.(?:Error|Fatal|Run)|pytest\.raises|self\.assert|require\.(?:Equal|True|False|NoError|Error)|\.to(?:Be|Equal|Have|Match|Throw)|test\s*\(|it\s*\(|describe\s*\()/;

/** True when the path looks like a test file. */
export function isTestPath(path: string): boolean {
  return TEST_PATH_RE.test(path);
}

interface DiffFile {
  path: string;
  newFile: boolean;
  deletedFile: boolean;
  deletedAssertions: number;
  deletedLines: number;
}

function parseDiffFiles(patch: string): DiffFile[] {
  if (typeof patch !== 'string' || patch.trim().length === 0) return [];
  const files: DiffFile[] = [];
  let current: DiffFile | null = null;

  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      current = {
        path: match ? match[2] : '',
        newFile: false,
        deletedFile: false,
        deletedAssertions: 0,
        deletedLines: 0,
      };
      files.push(current);
      continue;
    }
    if (current === null) continue;
    if (line.startsWith('new file mode')) {
      current.newFile = true;
      continue;
    }
    if (line.startsWith('deleted file mode')) {
      current.deletedFile = true;
      continue;
    }
    if (line.startsWith('+++ ') || line.startsWith('--- ') || line.startsWith('@@')) continue;
    const marker = line[0];
    if (marker === '-') {
      current.deletedLines += 1;
      if (ASSERTION_LINE_RE.test(line.slice(1))) current.deletedAssertions += 1;
    }
  }
  return files.filter((file) => file.path.length > 0);
}

/**
 * Plans a test-change review from the unified diff. Only an existing test file that loses an
 * assertion/declaration (or is deleted) is flagged; a new test file or pure additions are not.
 */
export function planTestChangeReview(patch: string, owner: string | null = null): TestChangePlan {
  const files = parseDiffFiles(patch);
  const testFiles: string[] = [];
  const addedTestFiles: string[] = [];
  const modifiedTestFiles: string[] = [];
  let deletedAssertions = 0;
  let deletedTest = false;

  for (const file of files) {
    if (!isTestPath(file.path)) continue;
    if (file.newFile) {
      addedTestFiles.push(file.path);
      continue;
    }
    modifiedTestFiles.push(file.path);
    if (file.deletedFile) {
      deletedTest = true;
      testFiles.push(file.path);
      continue;
    }
    if (file.deletedAssertions > 0) {
      deletedAssertions += file.deletedAssertions;
      testFiles.push(file.path);
    }
  }

  const required = deletedTest || deletedAssertions > 0;
  const reason: TestChangePlan['reason'] = required
    ? deletedTest
      ? 'test_deleted'
      : 'assertions_removed'
    : addedTestFiles.length > 0
      ? 'new_tests_only'
      : 'no_test_changes';

  return {
    required,
    testFiles: required ? testFiles : [],
    addedTestFiles,
    modifiedTestFiles,
    deletedAssertions,
    owner,
    reason,
  };
}

/* ----------------------------------------------------------- dependencies */

export type DependencySection =
  | 'dependencies'
  | 'devDependencies'
  | 'peerDependencies'
  | 'optionalDependencies';

export interface DependencyChange {
  name: string;
  version: string;
  section: DependencySection;
  file: string;
}

export interface DependencyEvidence {
  name: string;
  status: 'pass' | 'fail';
  ageDays?: number;
  scorecard?: number;
  cves?: string[];
  detail?: string;
}

export type DependencyViolationReason =
  | 'denied'
  | 'not_allowlisted'
  | 'too_new'
  | 'low_scorecard'
  | 'cve'
  | 'evidence_failed'
  | 'missing_evidence';

export interface DependencyViolation {
  package: string;
  reason: DependencyViolationReason;
  detail?: string;
}

export interface DependencyEvaluation {
  status: 'pass' | 'violations' | 'unknown';
  added: DependencyChange[];
  removed: DependencyChange[];
  violations: DependencyViolation[];
  missingEvidence: string[];
}

const DEPENDENCY_SECTION_RE =
  /^"(dependencies|devDependencies|peerDependencies|optionalDependencies)"\s*:\s*\{/;

function dependencyEntry(line: string): { name: string; version: string } | null {
  const match = /^\s*"([^"]+)"\s*:\s*"([^"]*)"\s*,?\s*$/.exec(line);
  if (!match) return null;
  const name = match[1];
  if (!name || name === 'dependencies' || name === 'devDependencies') return null;
  return { name, version: match[2] ?? '' };
}

/** Parses added/removed dependency entries from `package.json` hunks in a unified diff. */
export function parseDependencyChanges(patch: string): {
  added: DependencyChange[];
  removed: DependencyChange[];
} {
  const added: DependencyChange[] = [];
  const removed: DependencyChange[] = [];
  let file = '';
  let section: DependencySection | null = null;

  for (const line of patch.split(/\r?\n/)) {
    if (line.startsWith('diff --git ')) {
      const match = /^diff --git a\/(.+?) b\/(.+)$/.exec(line);
      file = match ? match[2] : '';
      section = null;
      continue;
    }
    if (file.length === 0) continue;
    if (!file.split('/').pop()?.endsWith('package.json')) continue;

    const marker = line[0];
    if (marker !== '+' && marker !== '-' && marker !== ' ') continue;
    const content = line.slice(1);
    const sectionMatch = DEPENDENCY_SECTION_RE.exec(content.trim());
    if (sectionMatch) {
      section = sectionMatch[1] as DependencySection;
      continue;
    }
    if (/^\s*"[^"]+"\s*:\s*\{/.test(content) || content.trim().startsWith('}')) {
      section = null;
      continue;
    }
    if (section === null) continue;
    const entry = dependencyEntry(content);
    if (!entry) continue;
    const change: DependencyChange = {
      name: entry.name,
      version: entry.version,
      section,
      file,
    };
    if (marker === '+') added.push(change);
    else if (marker === '-') removed.push(change);
  }

  // A package that appears in both added and removed lines is a version bump, not a new one.
  const removedKeys = new Set(removed.map((change) => `${change.file}#${change.name}`));
  const netAdded = added.filter((change) => !removedKeys.has(`${change.file}#${change.name}`));

  return { added: dedupe(netAdded), removed: dedupe(removed) };
}

function dedupe(changes: DependencyChange[]): DependencyChange[] {
  const seen = new Set<string>();
  const out: DependencyChange[] = [];
  for (const change of changes) {
    const key = `${change.file}#${change.name}#${change.version}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(change);
  }
  return out;
}

function matchesName(entry: string, name: string): boolean {
  if (entry.endsWith('*')) return name.startsWith(entry.slice(0, -1));
  return entry === name;
}

/**
 * Evaluates added dependencies against the policy and optional registry evidence. No policy
 * (empty allow/deny and no evidence requirement) means `pass`; unknown input never invents a
 * violation.
 */
export function evaluateDependencyPolicy(
  changes: { added: DependencyChange[]; removed: DependencyChange[] },
  policy: DependencyPolicy,
  evidence: DependencyEvidence[] = [],
): DependencyEvaluation {
  const added = Array.isArray(changes.added) ? changes.added : [];
  const removed = Array.isArray(changes.removed) ? changes.removed : [];
  if (added.length === 0) {
    return { status: 'pass', added, removed, violations: [], missingEvidence: [] };
  }

  const byName = new Map<string, DependencyEvidence>();
  for (const entry of evidence) {
    if (typeof entry?.name === 'string' && entry.name.length > 0) byName.set(entry.name, entry);
  }

  const violations: DependencyViolation[] = [];
  const missingEvidence: string[] = [];
  const allow = Array.isArray(policy.allow) ? policy.allow : [];
  const deny = Array.isArray(policy.deny) ? policy.deny : [];

  for (const change of added) {
    const name = change.name;
    if (deny.some((entry) => matchesName(entry, name))) {
      violations.push({ package: name, reason: 'denied' });
      continue;
    }
    if (allow.length > 0 && !allow.some((entry) => matchesName(entry, name))) {
      violations.push({ package: name, reason: 'not_allowlisted' });
      continue;
    }

    const registry = byName.get(name);
    if (!registry) {
      if (policy.requireRegistryEvidence) {
        missingEvidence.push(name);
        violations.push({ package: name, reason: 'missing_evidence' });
      }
      continue;
    }
    if (registry.status === 'fail') {
      violations.push({
        package: name,
        reason: 'evidence_failed',
        ...(registry.detail ? { detail: registry.detail } : {}),
      });
    }
    if (
      policy.maxAgeDays !== undefined &&
      typeof registry.ageDays === 'number' &&
      Number.isFinite(registry.ageDays) &&
      registry.ageDays < policy.maxAgeDays
    ) {
      violations.push({
        package: name,
        reason: 'too_new',
        detail: `${registry.ageDays} days old < ${policy.maxAgeDays}`,
      });
    }
    if (
      policy.minScorecard !== undefined &&
      typeof registry.scorecard === 'number' &&
      Number.isFinite(registry.scorecard) &&
      registry.scorecard < policy.minScorecard
    ) {
      violations.push({
        package: name,
        reason: 'low_scorecard',
        detail: `${registry.scorecard} < ${policy.minScorecard}`,
      });
    }
    if (Array.isArray(registry.cves) && registry.cves.length > 0) {
      violations.push({
        package: name,
        reason: 'cve',
        detail: registry.cves.join(', '),
      });
    }
  }

  return {
    status: violations.length > 0 ? 'violations' : 'pass',
    added,
    removed,
    violations,
    missingEvidence,
  };
}

/* --------------------------------------------------------- evidence parse */

const FENCED_JSON_RE = /```json\s*([\s\S]*?)```/gi;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toDependencyEvidence(entry: unknown): DependencyEvidence | null {
  if (!isRecord(entry)) return null;
  const name = entry.name;
  if (typeof name !== 'string' || name.trim().length === 0) return null;
  const status = entry.status === 'pass' || entry.status === 'fail' ? entry.status : null;
  if (status === null) return null;
  const ageDays =
    typeof entry.ageDays === 'number' && Number.isFinite(entry.ageDays) && entry.ageDays >= 0
      ? entry.ageDays
      : undefined;
  const scorecard =
    typeof entry.scorecard === 'number' && Number.isFinite(entry.scorecard)
      ? entry.scorecard
      : undefined;
  const cves = Array.isArray(entry.cves)
    ? entry.cves.filter((cve): cve is string => typeof cve === 'string' && cve.length > 0)
    : undefined;
  const detail = typeof entry.detail === 'string' ? entry.detail : undefined;
  return {
    name,
    status,
    ...(ageDays !== undefined ? { ageDays } : {}),
    ...(scorecard !== undefined ? { scorecard } : {}),
    ...(cves !== undefined ? { cves } : {}),
    ...(detail !== undefined ? { detail } : {}),
  };
}

/**
 * Parses the last fenced JSON block that carries a `dependencies` array. Malformed entries
 * are dropped; no block means no evidence, never an invented verdict.
 */
export function parseDependencyEvidence(text: string): DependencyEvidence[] {
  if (typeof text !== 'string' || text.length === 0) return [];
  const blocks: string[] = [];
  FENCED_JSON_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FENCED_JSON_RE.exec(text)) !== null) blocks.push(match[1]);
  if (blocks.length === 0 && text.trim().startsWith('{')) blocks.push(text);
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(blocks[index] as string);
    } catch {
      continue;
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.dependencies)) continue;
    const evidence: DependencyEvidence[] = [];
    for (const entry of parsed.dependencies) {
      const mapped = toDependencyEvidence(entry);
      if (mapped) evidence.push(mapped);
    }
    return evidence;
  }
  return [];
}

/* ------------------------------------------------------------ attestation */

export const ATTESTATION_VERSION = 'v1alpha1';

export interface EvidenceWaiver {
  kind: 'test_change' | 'dependency';
  owner: string;
  reason: string;
  expiresAt?: string;
}

export interface EvidenceApproval {
  actor: string;
  role: string;
  human: boolean;
  at: string;
  commit: string;
}

export interface EvidenceFinding {
  id: string;
  severity: 'info' | 'warning' | 'blocker';
  disposition: 'open' | 'fixed' | 'waived' | 'accepted';
}

export interface EvidenceAttestationPayload {
  version: typeof ATTESTATION_VERSION;
  workItemId: string;
  factory: string;
  commit: string;
  definitionCommit: string;
  createdAt: string;
  riskTier: RiskTier;
  toolVersions: Record<string, string>;
  validation: { complete: boolean; missing: string[] };
  acceptance: { complete: boolean; missing: string[] };
  testChange: 'not_required' | 'pending' | 'approved' | 'waived';
  dependencies: 'pass' | 'violations' | 'waived' | 'unknown';
  waivers: EvidenceWaiver[];
  approvals: EvidenceApproval[];
  findings: EvidenceFinding[];
}

export interface EvidenceAttestation extends EvidenceAttestationPayload {
  /** SHA-256 over `attestationSubject(payload)`. */
  hash: string;
}

/**
 * Canonical subject for hashing. Field order is fixed by the interface and arrays are
 * normalized, so the same payload always produces the same digest across processes.
 */
export function attestationSubject(payload: EvidenceAttestationPayload): string {
  return JSON.stringify({
    version: payload.version,
    workItemId: payload.workItemId,
    factory: payload.factory,
    commit: payload.commit,
    definitionCommit: payload.definitionCommit,
    createdAt: payload.createdAt,
    riskTier: payload.riskTier,
    toolVersions: sortRecord(payload.toolVersions),
    validation: { complete: payload.validation.complete, missing: [...payload.validation.missing].sort() },
    acceptance: { complete: payload.acceptance.complete, missing: [...payload.acceptance.missing].sort() },
    testChange: payload.testChange,
    dependencies: payload.dependencies,
    waivers: payload.waivers.map((waiver) => ({
      kind: waiver.kind,
      owner: waiver.owner,
      reason: waiver.reason,
      ...(waiver.expiresAt ? { expiresAt: waiver.expiresAt } : {}),
    })),
    approvals: payload.approvals.map((approval) => ({
      actor: approval.actor,
      role: approval.role,
      human: approval.human,
      at: approval.at,
      commit: approval.commit,
    })),
    findings: payload.findings.map((finding) => ({
      id: finding.id,
      severity: finding.severity,
      disposition: finding.disposition,
    })),
  });
}

function sortRecord(value: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of Object.keys(value).sort()) out[key] = value[key] as string;
  return out;
}

/** Structural check for a stored attestation payload (used before trusting its fields). */
export function isAttestationShape(value: unknown): value is EvidenceAttestation {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return (
    record.version === ATTESTATION_VERSION &&
    typeof record.workItemId === 'string' &&
    typeof record.factory === 'string' &&
    typeof record.commit === 'string' &&
    record.commit.length >= 7 &&
    typeof record.definitionCommit === 'string' &&
    typeof record.createdAt === 'string' &&
    typeof record.hash === 'string' &&
    record.hash.length === 64 &&
    typeof record.validation === 'object' &&
    record.validation !== null &&
    typeof record.acceptance === 'object' &&
    record.acceptance !== null
  );
}

export interface AttestationVerdict {
  ok: boolean;
  reason:
    | 'ok'
    | 'attestation_missing'
    | 'attestation_stale'
    | 'attestation_invalid'
    | 'validation_incomplete'
    | 'acceptance_incomplete'
    | 'test_change_pending'
    | 'dependency_violations';
  detail?: string;
}

/**
 * Evaluates a stored attestation against the expected commit. The hash comparison is done by
 * the caller (Node crypto); this function enforces the semantic preconditions.
 */
export function evaluateAttestation(
  attestation: EvidenceAttestation | null,
  expectedCommit: string,
  hashMatches: boolean,
): AttestationVerdict {
  if (!attestation) return { ok: false, reason: 'attestation_missing' };
  if (attestation.commit !== expectedCommit) {
    return {
      ok: false,
      reason: 'attestation_stale',
      detail: `attested ${attestation.commit.slice(0, 12)} != head ${expectedCommit.slice(0, 12)}`,
    };
  }
  if (!hashMatches) return { ok: false, reason: 'attestation_invalid', detail: 'hash mismatch' };
  if (!attestation.validation.complete) {
    return {
      ok: false,
      reason: 'validation_incomplete',
      detail: attestation.validation.missing.join(', '),
    };
  }
  if (!attestation.acceptance.complete) {
    return {
      ok: false,
      reason: 'acceptance_incomplete',
      detail: attestation.acceptance.missing.join(', '),
    };
  }
  if (attestation.testChange === 'pending') {
    return { ok: false, reason: 'test_change_pending' };
  }
  if (attestation.dependencies === 'violations') {
    return { ok: false, reason: 'dependency_violations' };
  }
  return { ok: true, reason: 'ok' };
}
