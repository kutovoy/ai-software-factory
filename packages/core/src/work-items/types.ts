import { z } from 'zod';
import type { RiskTier } from '../governance/risk';
import type { ProofKind, SlopBudget, StandardsStatus } from '../quality/types';
import type {
  DependencyChange,
  DependencyEvaluation,
  EvidenceAttestation,
} from '../quality/pr-evidence';
import type { AcceptanceCriterionResult } from '../validation/types';
import { codedString } from '../schema/common';
import { LOOP_STAGES } from '../stage-graph/graph';

/**
 * A work item is a persisted record, not a workflow variable (design decision 1): it has a
 * stable `wi_<ulid>` id, a type, source context (enough to reply to the original
 * thread/issue), lineage (`parentId`) and a current stage. The workflow id is derived from
 * the id, so a worker restart reattaches to the same item.
 */

export const WORK_ITEM_TYPES = ['task', 'bug', 'incident', 'pr_review'] as const;
export type WorkItemType = (typeof WORK_ITEM_TYPES)[number];

export const WORK_ITEM_SOURCES = [
  'forge',
  'slack',
  'cron',
  'manual',
  'sentry',
  'posthog',
  'linear',
  'jira',
  'api',
  'mission',
  'board',
] as const;
export type WorkItemSource = (typeof WORK_ITEM_SOURCES)[number];

export const WORK_ITEM_STATUSES = ['active', 'blocked', 'escalated', 'done', 'cancelled'] as const;
export type WorkItemStatus = (typeof WORK_ITEM_STATUSES)[number];

/**
 * Statuses a work item may be retried from (spec `factory-loop` › Work-item retry).
 *
 * `failed` is accepted for forward compatibility: no writer produces it today (a stage run
 * that fails escalates the item), but an item recorded as `failed` by an external producer
 * must still be recoverable. `active` and `done` are never retryable.
 */
export const RETRYABLE_WORK_ITEM_STATUSES = [
  'escalated',
  'failed',
  'blocked',
  'cancelled',
] as const;
export type RetryableWorkItemStatus = (typeof RETRYABLE_WORK_ITEM_STATUSES)[number];

export function isRetryableWorkItemStatus(status: string): status is RetryableWorkItemStatus {
  return (RETRYABLE_WORK_ITEM_STATUSES as readonly string[]).includes(status);
}

/** Which factory version a work item ran (canary routing, ADR-021). */
export const WORK_ITEM_VERSIONS = ['stable', 'candidate'] as const;
export type WorkItemVersion = (typeof WORK_ITEM_VERSIONS)[number];

export const GATE_DECISIONS = ['approve', 'reject', 'request_changes'] as const;
export type GateDecisionValue = (typeof GATE_DECISIONS)[number];

/** `wi_` + a 26-character Crockford base32 ULID. */
export const WORK_ITEM_ID_RE = /^wi_[0-9A-HJKMNP-TV-Z]{26}$/;

export const FACTORY_NAME_RE = /^[a-z0-9][a-z0-9._-]*$/;

/**
 * The internal factory key (change `add-factory-identity`): a legacy top-level directory
 * (`example`) or an owner-scoped path (`alice/example`). URLs use the opaque `fac_<ulid>`
 * id instead; the key is what the DB columns and the definition directory use.
 */
export const FACTORY_KEY_RE = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)?$/;

/** True for a key that is owner-scoped (`owner/name`) rather than a legacy top-level name. */
export function isOwnerScopedFactoryKey(key: string): boolean {
  return key.includes('/');
}

export const workItemSchema = z
  .object({
    id: codedString(WORK_ITEM_ID_RE, 'invalid_value', 'work item id must be wi_<ulid>'),
    type: z.enum(WORK_ITEM_TYPES),
    source: z.enum(WORK_ITEM_SOURCES),
    /** Enough to reply to the original thread/issue (e.g. `{kind, id, url, channel}`). */
    sourceRef: z.record(z.string(), z.unknown()).default({}),
    title: z.string().min(1).max(200),
    stage: z.enum(LOOP_STAGES),
    status: z.enum(WORK_ITEM_STATUSES).default('active'),
    parentId: z.string().regex(WORK_ITEM_ID_RE).nullable().default(null),
    /** Internal key: `<name>` (legacy) or `<owner>/<name>`. */
    factory: codedString(FACTORY_KEY_RE, 'invalid_value', 'invalid factory key'),
    /** Stable `fac_<ulid>` identity of the factory; null for rows written before it existed. */
    factoryId: z.string().nullable().default(null),
    definitionCommit: z.string().min(7),
    /**
     * Canary routing (ADR-021): assigned once at creation and honoured by every stage of
     * this item. `null` when no rollout was active.
     */
    canaryRolloutId: z.string().min(1).nullable().default(null),
    definitionVersion: z.enum(WORK_ITEM_VERSIONS).default('stable'),
    /** True when the pinned definition was dirty at creation (the commit is the identity). */
    definitionDirty: z.boolean().default(false),
    /**
     * Opaque creation snapshot (stage order, gates, resolved run defaults). A retry reuses
     * it so the item keeps the harness/model/runner it was created with.
     */
    input: z.record(z.string(), z.unknown()).default({}),
    prUrl: z.string().url().nullable().default(null),
    prNumber: z.number().int().min(1).nullable().default(null),
    loopCount: z.number().int().min(0).default(0),
    /**
     * Attempt counter (1-based): 1 for the first dispatch, incremented by every retry. The
     * live workflow id is `factory-<id>` for attempt 1 and `factory-<id>-a<n>` afterwards.
     */
    attempt: z.number().int().min(1).default(1),
    /** When the item was last retried (the newest `work_item.retried` event), else null. */
    retriedAt: z.string().nullable().default(null),
    /** The workflow currently driving the item (null until it is first started). */
    workflowId: z.string().nullable().default(null),
    /**
     * Cooperative cancellation (harden-runtime). The request is recorded once; the
     * workflow cancels the in-flight stage child and ends `cancelled`.
     */
    cancelRequestedAt: z.string().nullable().default(null),
    cancelActor: z.string().nullable().default(null),
    cancelReason: z.string().nullable().default(null),
    /** Mission linkage (roadmap item 12): the parent mission and feature, when applicable. */
    missionId: z.string().nullable().default(null),
    missionFeatureId: z.string().nullable().default(null),
    /**
     * Owner (change `add-console-auth`): the `users.id` that created the item, or null for
     * rows written before auth / by automations. Members only see their own items; admins
     * see everything (design decision 4).
     */
    createdBy: z.string().nullable().default(null),
    createdAt: z.string().optional(),
    updatedAt: z.string().optional(),
  })
  .strict();

export type WorkItem = z.infer<typeof workItemSchema>;

export const createWorkItemSchema = z
  .object({
    factory: codedString(FACTORY_KEY_RE, 'invalid_value', 'invalid factory key'),
    title: z.string().min(1).max(200),
    type: z.enum(WORK_ITEM_TYPES).default('task'),
    source: z.enum(WORK_ITEM_SOURCES).default('manual'),
    sourceRef: z.record(z.string(), z.unknown()).default({}),
    parentId: z.string().regex(WORK_ITEM_ID_RE).optional(),
    definitionCommit: z.string().min(7),
    /** Defaults to the first stage of the compiled graph. */
    stage: z.enum(LOOP_STAGES).optional(),
  })
  .strict();

export type NewWorkItem = z.infer<typeof createWorkItemSchema>;

export const gateDecisionRequestSchema = z
  .object({
    decision: z.enum(GATE_DECISIONS),
    actor: z.string().min(1).max(120),
    reason: z.string().max(2000).optional(),
    feedback: z.string().max(4000).optional(),
  })
  .strict();

export type GateDecisionRequest = z.infer<typeof gateDecisionRequestSchema>;

export const autonomyOverrideSchema = z
  .object({ actor: z.string().min(1).max(120), reason: z.string().min(1).max(2000) })
  .strict();

export const autonomyRequestSchema = z
  .object({
    factory: codedString(FACTORY_KEY_RE, 'invalid_value', 'invalid factory key'),
    enabled: z.boolean(),
    actor: z.string().min(1).max(120),
    reason: z.string().min(1).max(2000),
    override: autonomyOverrideSchema.optional(),
  })
  .strict();

export type AutonomyRequestInput = z.infer<typeof autonomyRequestSchema>;

/** Event types written to `work_item_events`. Kept as a union so the UI can branch on them. */
export const WORK_ITEM_EVENT_TYPES = [
  'work_item.created',
  'stage.changed',
  'dispatch.requested',
  'dispatch.denied',
  'judgement.call',
  'judgement.escalated',
  'gate.requested',
  'gate.decided',
  'gate.escalated',
  'review.verdict',
  /** Deterministic compact packet assembled after review/verify evidence is available. */
  'review.packet',
  'pr.opened',
  'checks.recorded',
  'loop.requested_changes',
  'loop.escalated',
  'autonomy.paused',
  'autonomy.enabled',
  'autonomy.refused',
  /** An automation could not satisfy the benchmark attestation; it runs with human gates. */
  'autonomy.attestation_missing',
  'cancel.requested',
  'work_item.cancelled',
  /** A terminal item was re-opened and its current stage dispatched under a new attempt. */
  'work_item.retried',
  /** A mission feature produced no patch because the integrated branch already satisfies it. */
  'work_item.no_changes',
  'runner.sandbox_unavailable',
  'work_item.status',
  'work_item.spawned',
  /** Validation contract evidence reported by the verify/QA agent. */
  'validation.evidence',
  /** A verify gate refused approval because required validation evidence is missing. */
  'validation.failed',
  /** Deterministic guard hooks passed before a PR commit. */
  'guard.checked',
  /** Deterministic guard hooks failed; the PR is not committed. */
  'guard.failed',
  /** Deterministic slop metrics measured from the captured patch (anti-slop budgets). */
  'slop.measured',
  /** A risk-tiered slop budget was exceeded; the review gate stops or requires a waiver. */
  'slop.budget_exceeded',
  /** Public-API/schema standards were exceeded; an agent gate requests changes. */
  'standards.exceeded',
  /** Optional model-written review explainer artifact; never replaces packet facts. */
  'review.explainer',
  /** Deterministic context pack built before implementation and referenced by the packet. */
  'context.pack',
  /** A provider feature flag was ensured before the loop (change `add-growthbook-experiments`). */
  'experiment.flag_created',
  /** The experiment flag was evaluated through the provider SDK payload. */
  'experiment.flag_evaluated',
  /** The experiment could not be set up (missing secret or provider error); no flag invented. */
  'experiment.failed',
  /** A unit saw a variant (change `add-experiment-outcomes-and-cleanup`); unit id is hashed. */
  'experiment.exposure',
  /** A metric value for a unit in a variant; aggregate only, never raw PII. */
  'experiment.outcome',
  /** Deterministic experiment result (sample, CI, p-value, guardrail) at a gate. */
  'experiment.result',
  /** A flag reached its cleanup window; a removal work item is due. */
  'experiment.cleanup_due',
  /** The flag was disabled and a removal work item opened. */
  'experiment.cleaned',
  /** The patch changed a test file; a pre-patch proof is required (regression tier). */
  'regression.required',
  /** A pre-patch proof was evaluated (fails before, passes after). */
  'regression.evaluated',
  /** A required pre-patch proof is missing; the verify gate stops. */
  'regression.missing',
  /** A deterministic lesson proposed from failed run evidence. */
  'lesson.proposed',
  /** A human approved a lesson for context packs. */
  'lesson.approved',
  /** The forge committed the pull request branch; binds evidence to this SHA. */
  'pr.commit',
  /** An existing test/assertion was changed or deleted; a review is required. */
  'test.change_review',
  /** A bounded waiver approved a test-change review. */
  'test.change_waived',
  /** Added dependencies and the policy evaluation recorded by the forge. */
  'dependency.changed',
  /** Registry evidence (age, scorecard, CVEs) reported by the verify run. */
  'dependency.review',
  /** A bounded waiver approved a dependency violation. */
  'dependency.waived',
  /** Commit-bound evidence bundle used by the merge gate. */
  'evidence.attestation',
] as const;
export type WorkItemEventType = (typeof WORK_ITEM_EVENT_TYPES)[number];

/**
 * Deterministic review packet (change `harden-factory-quality`). Assembled from plan,
 * evidence and diff data — not model prose — so a human review gate has an auditable
 * decision surface while the full diff stays linked.
 *
 * Review packet v2 (change `add-anti-slop-budgets-and-proof`) adds budget vs actual, blast
 * radius, proof artifacts, a read-first list, decisions, reviewer roles and comprehension.
 * `add-risk-aware-routing-and-standards` adds the measured standards status.
 */
export interface ReviewPacket {
  riskTier: RiskTier;
  intent: string;
  planRef: string | null;
  changedFiles: number;
  diffStats: { additions: number; deletions: number };
  assertions: Array<{ id: string; status: string; evidence: string }>;
  architectureImpact: string[];
  openQuestions: string[];
  reviewerChecklist: string[];
  slopBudget: SlopBudget;
  slopActual: {
    changedFiles: number;
    additions: number;
    deletions: number;
    diffLines: number;
    newDependencies: number;
    duplicationDeltaPercent: number | null;
    complexityDelta: number | null;
  };
  slopStatus: 'pass' | 'exceeded' | 'unknown';
  blastRadius: {
    paths: string[];
    highRiskPaths: string[];
    publicApiChanges: number;
    schemaChanges: number;
  };
  /** Measured public-API/schema blast radius against the factory's standards caps. */
  standards: StandardsStatus;
  proofArtifacts: Array<{
    kind: ProofKind;
    path: string;
    label: string;
    commit?: string;
    hash?: string;
  }>;
  readFirst: Array<{ path: string; why: string }>;
  decisions: Array<{
    at: string;
    actor: string;
    decision: string;
    reason: string;
    ref?: string;
  }>;
  reviewerRoles: string[];
  comprehension: {
    estimatedReadMinutes: number;
    filesWithoutTests: number;
    modulesWithoutOwner: number;
  };
  contextPackRef: string | null;
  /** Test-change review status (OpenSpec `add-pr-evidence-gates`). */
  testChangeReview: {
    required: boolean;
    status: 'not_required' | 'pending' | 'approved' | 'waived';
    testFiles: string[];
    deletedAssertions: number;
    owner: string | null;
    reason: string;
  };
  /** Added-dependency policy status (OpenSpec `add-pr-evidence-gates`). */
  dependencies: {
    status: 'pass' | 'violations' | 'waived' | 'unknown';
    added: DependencyChange[];
    removed: DependencyChange[];
    evaluation: DependencyEvaluation;
  };
  /** Acceptance criteria projection (OpenSpec `add-pr-evidence-gates`). */
  acceptanceCriteria: AcceptanceCriterionResult[];
  /** Commit-bound evidence attestation (OpenSpec `add-pr-evidence-gates`). */
  attestation: EvidenceAttestation | null;
}
