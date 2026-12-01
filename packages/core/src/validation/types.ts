/**
 * Validation contract types (roadmap item 1).
 *
 * This module has no runtime imports (the `ProofKind` import is type-only and erased), no
 * Node APIs and no zod. Orchestration workflows import it directly (see the
 * `./validation/types` export in `package.json`), so it must stay safe for the
 * Temporal/workflow sandbox.
 */

import type { ProofKind } from '../quality/types';

export const VALIDATION_TIERS = [
  'unit',
  'component',
  'integration',
  'e2e',
  'manual',
  'architecture',
  'maintainability',
  'regression',
] as const;
export type ValidationTier = (typeof VALIDATION_TIERS)[number];

export const VALIDATION_EVIDENCE_SOURCES = ['agent', 'forge', 'human', 'artifact'] as const;
export type ValidationEvidenceSource = (typeof VALIDATION_EVIDENCE_SOURCES)[number];

export const VALIDATION_CHECK_STATUSES = ['pass', 'fail', 'missing'] as const;
export type ValidationCheckStatus = (typeof VALIDATION_CHECK_STATUSES)[number];

/** How a check is expected to produce evidence. */
export type ValidationEvidenceKind = 'command' | 'artifact' | 'forge-check' | 'manual';

export interface ValidationCheck {
  id: string;
  title: string;
  tier: ValidationTier;
  required: boolean;
  evidence: ValidationEvidenceKind;
  command?: string;
  expected?: string;
  /** Named thresholds the evidence must satisfy (e.g. `{ maxDuplicationPercent: 3 }`). */
  thresholds?: Record<string, number>;
  /** Required proof artifact kind for UI/behavioral checks (change `add-anti-slop-budgets-and-proof`). */
  artifactKind?: ProofKind;
}

export interface ValidationConfig {
  enabled?: boolean;
  enforce?: boolean;
  tiers?: ValidationTier[];
  checks?: ValidationCheck[];
  /** Ticket/plan criteria the change must evidence (OpenSpec `add-pr-evidence-gates`). */
  acceptanceCriteria?: AcceptanceCriterion[];
  /** Optional owner routed a test-change review to (OpenSpec `add-pr-evidence-gates`). */
  testOwner?: string;
}

/**
 * One acceptance criterion (OpenSpec `add-pr-evidence-gates`). A criterion is a behavioural
 * statement, not a command: evidence is a command output, artifact or manual confirmation.
 */
export interface AcceptanceCriterion {
  id: string;
  title: string;
  required?: boolean;
}

export interface ValidationContract {
  version: 'v1alpha1';
  workItemId: string;
  factory: string;
  definitionCommit: string;
  createdAt: string;
  enforce: boolean;
  checks: ValidationCheck[];
  /** Criteria the verify stage maps to evidence; empty/absent means no functional gate. */
  acceptanceCriteria?: AcceptanceCriterion[];
  risks: string[];
  source: 'factory' | 'inferred' | 'work-item';
}

export interface ValidationEvidence {
  checkId: string;
  status: 'pass' | 'fail';
  source: ValidationEvidenceSource;
  detail?: string;
  at?: string;
  /** Auditable metric values reported alongside the evidence (finite numbers only). */
  metrics?: Record<string, number>;
  /** Run-scoped proof artifact paths (max 20); omitted when the evidence carries none. */
  artifacts?: string[];
}

export interface ValidationCheckResult {
  check: ValidationCheck;
  status: ValidationCheckStatus;
  source: ValidationEvidenceSource | null;
  evidence?: ValidationEvidence;
}

/** Agent-reported evidence for one acceptance criterion. */
export interface CriterionEvidence {
  criterionId: string;
  status: 'pass' | 'fail';
  detail?: string;
}

export interface AcceptanceCriterionResult {
  criterion: AcceptanceCriterion;
  status: ValidationCheckStatus;
  evidence?: CriterionEvidence;
}

export interface AcceptanceProjection {
  criteria: AcceptanceCriterionResult[];
  complete: boolean;
  missing: string[];
}

/** Parsed verify report: check evidence plus optional acceptance-criteria evidence. */
export interface ValidationReport {
  evidence: ValidationEvidence[];
  criteria: CriterionEvidence[];
}

export interface ValidationProjection {
  contract: ValidationContract;
  checks: ValidationCheckResult[];
  complete: boolean;
  missing: string[];
  /** Acceptance criteria projection; absent for contracts without criteria. */
  acceptance?: AcceptanceProjection;
}

/** A forge check result (GitHub check run, GitLab pipeline status, ...). */
export interface ForgeCheck {
  name: string;
  conclusion?: string;
  status?: string;
}

/**
 * Appended to the verify stage's prompt when a contract is enforced. The agent finishes
 * with a fenced JSON block so the workflow can parse it without trusting prose.
 */
export const VALIDATION_EVIDENCE_INSTRUCTION = [
  'Before you finish, report validation evidence for every check in the validation contract.',
  'Also report evidence for every acceptance criterion when the contract declares them.',
  'Finish your reply with exactly one fenced JSON block in this shape (no text after it):',
  '```json',
  '{"validation":[{"id":"<check id>","status":"pass|fail","evidence":"<command/output/artifact>"}],"criteria":[{"id":"<criterion id>","status":"pass|fail","evidence":"<what proves it>"}]}',
  '```',
  'Use the check/criterion id verbatim. Report "fail" when it did not pass; never omit one you ran.',
  'When the change adds dependencies, also include `"dependencies":[{"name":"<package>","status":"pass|fail","ageDays":<days>,"scorecard":<0-10>,"cves":["<id>"]}]` if registry data is available.',
].join('\n');

const FENCED_JSON_RE = /```json\s*([\s\S]*?)```/gi;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Keeps finite numeric entries; returns undefined when no usable metric remains. */
function toMetrics(value: unknown): Record<string, number> | undefined {
  if (!isRecord(value)) return undefined;
  const metrics: Record<string, number> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === 'number' && Number.isFinite(raw)) metrics[key] = raw;
  }
  return Object.keys(metrics).length > 0 ? metrics : undefined;
}

/** Keeps non-empty artifact paths (max 20); undefined when nothing usable remains. */
function toArtifacts(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const artifacts = value
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .slice(0, 20);
  return artifacts.length > 0 ? artifacts : undefined;
}

function toEvidence(entry: unknown): ValidationEvidence | null {
  if (!isRecord(entry)) return null;
  const id = entry.id;
  const status = entry.status;
  if (typeof id !== 'string' || id.trim().length === 0) return null;
  if (status !== 'pass' && status !== 'fail') return null;
  const detail =
    typeof entry.evidence === 'string'
      ? entry.evidence
      : typeof entry.detail === 'string'
        ? entry.detail
        : undefined;
  const at = typeof entry.at === 'string' ? entry.at : undefined;
  const metrics = toMetrics(entry.metrics);
  const artifacts = toArtifacts(entry.artifacts);
  return {
    checkId: id,
    status,
    source: 'agent',
    ...(detail !== undefined ? { detail } : {}),
    ...(at !== undefined ? { at } : {}),
    ...(metrics !== undefined ? { metrics } : {}),
    ...(artifacts !== undefined ? { artifacts } : {}),
  };
}

function toCriterion(entry: unknown): CriterionEvidence | null {
  if (!isRecord(entry)) return null;
  const id = entry.id;
  const status = entry.status;
  if (typeof id !== 'string' || id.trim().length === 0) return null;
  if (status !== 'pass' && status !== 'fail') return null;
  const detail =
    typeof entry.evidence === 'string'
      ? entry.evidence
      : typeof entry.detail === 'string'
        ? entry.detail
        : undefined;
  return {
    criterionId: id,
    status,
    ...(detail !== undefined ? { detail } : {}),
  };
}

/**
 * Parses the last fenced ```json block that contains a `validation` array. Malformed
 * entries are ignored; a malformed block falls through to the previous one.
 */
export function parseValidationReport(text: string): ValidationReport {
  if (typeof text !== 'string' || text.length === 0) return { evidence: [], criteria: [] };
  const blocks: string[] = [];
  FENCED_JSON_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FENCED_JSON_RE.exec(text)) !== null) {
    blocks.push(match[1]);
  }
  // Some harnesses return the evidence object as the whole summary (no fenced block).
  // Accept that shape too; a non-JSON summary still falls through to no evidence.
  if (blocks.length === 0 && text.trim().startsWith('{')) blocks.push(text);
  for (let index = blocks.length - 1; index >= 0; index -= 1) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(blocks[index]);
    } catch {
      continue;
    }
    if (!isRecord(parsed) || !Array.isArray(parsed.validation)) continue;
    const evidence: ValidationEvidence[] = [];
    for (const entry of parsed.validation) {
      const mapped = toEvidence(entry);
      if (mapped) evidence.push(mapped);
    }
    const criteria: CriterionEvidence[] = [];
    if (Array.isArray(parsed.criteria)) {
      for (const entry of parsed.criteria) {
        const mapped = toCriterion(entry);
        if (mapped) criteria.push(mapped);
      }
    }
    return { evidence, criteria };
  }
  return { evidence: [], criteria: [] };
}

/** Backwards-compatible check-only parser. */
export function parseValidationEvidence(text: string): ValidationEvidence[] {
  return parseValidationReport(text).evidence;
}

/**
 * Projects acceptance criteria against agent evidence. A criterion without evidence is
 * `missing`; a required missing criterion makes the projection incomplete.
 */
export function evaluateAcceptanceCriteria(
  contract: { acceptanceCriteria?: AcceptanceCriterion[] },
  evidence: CriterionEvidence[] = [],
): AcceptanceProjection {
  const explicit = new Map<string, CriterionEvidence>();
  for (const item of evidence) explicit.set(item.criterionId, item);

  const criteria: AcceptanceCriterionResult[] = (contract.acceptanceCriteria ?? []).map(
    (criterion) => {
      const found = explicit.get(criterion.id);
      if (found) {
        return { criterion, status: found.status, evidence: found };
      }
      return { criterion, status: 'missing' };
    },
  );

  const missing = criteria
    .filter((result) => (result.criterion.required ?? true) && result.status !== 'pass')
    .map((result) => result.criterion.id);

  return { criteria, complete: missing.length === 0, missing };
}

function normalize(value: string): string {
  return value.trim().toLowerCase();
}

function forgeStatus(check: ForgeCheck): 'pass' | 'fail' | null {
  const value = check.conclusion ?? check.status;
  if (typeof value !== 'string' || value.length === 0) return null;
  const normalized = normalize(value);
  return normalized === 'success' || normalized === 'skipped' ? 'pass' : 'fail';
}

/**
 * Evaluates a contract against agent evidence and forge check results.
 *
 * Explicit evidence wins by check id. Otherwise a forge check whose lowercased name
 * matches the check id or title is used (`success`/`skipped` pass, anything else fails).
 * A required check that is not passing makes the projection incomplete and is listed in
 * `missing`.
 */
export function evaluateValidationContract(
  contract: ValidationContract,
  evidence: ValidationEvidence[],
  forgeChecks: ForgeCheck[] = [],
): ValidationProjection {
  const explicit = new Map<string, ValidationEvidence>();
  for (const item of evidence) explicit.set(item.checkId, item);

  const checks: ValidationCheckResult[] = contract.checks.map((check) => {
    const agentEvidence = explicit.get(check.id);
    if (agentEvidence) {
      return {
        check,
        status: agentEvidence.status,
        source: agentEvidence.source,
        evidence: agentEvidence,
      };
    }

    const forge = forgeChecks.find(
      (candidate) =>
        normalize(candidate.name) === normalize(check.id) ||
        normalize(candidate.name) === normalize(check.title),
    );
    if (forge) {
      const status = forgeStatus(forge);
      if (status !== null) {
        return { check, status, source: 'forge' };
      }
    }

    return { check, status: 'missing', source: null };
  });

  const missing = checks
    .filter((result) => result.check.required && result.status !== 'pass')
    .map((result) => result.check.id);

  return {
    contract,
    checks,
    complete: missing.length === 0,
    missing,
  };
}
