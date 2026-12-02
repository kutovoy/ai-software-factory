/** Wire shapes returned by `apps/api`. Kept structural: no shared runtime types. */

export type RunStatus = 'pending' | 'running' | 'ok' | 'error' | 'cancelled';

export interface RunSummary {
  id: string;
  factory: string;
  definitionCommit: string;
  definitionDirty: boolean;
  harness: string;
  model: string | null;
  runner: string;
  kind: string;
  title: string | null;
  status: RunStatus;
  /** Owning work item for a factory stage run; null for chat runs. */
  workItemId?: string | null;
  startedAt: string;
  endedAt: string | null;
  costUsd: number | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface RunStep {
  step_id: string;
  kind: string;
  status: 'running' | 'ok' | 'error' | 'cancelled';
  detail: unknown;
  error: string | null;
  started_at: string;
  ended_at: string | null;
}

export interface RunArtifact {
  path: string;
  bytes?: number;
  kind?: string;
  sha256?: string;
  /** Object-store key when the blob lives in the artifact store (ADR-047). */
  storageKey?: string;
  /** Bucket that holds the object; present with `storageKey`. */
  bucket?: string;
  /** MIME type recorded at upload time. */
  contentType?: string;
}

export interface PermissionRow {
  request_id: string;
  action: string;
  detail: unknown;
  decision: 'allow' | 'deny' | 'always' | null;
  requested_at: string;
  decided_at: string | null;
}

export interface RunRow {
  id: string;
  factory: string;
  definition_commit: string;
  definition_dirty: boolean;
  harness: string;
  model: string | null;
  runner: string;
  kind: string;
  title: string | null;
  input: unknown;
  status: RunStatus;
  workflow_id: string;
  temporal_run_id: string | null;
  session_ref: string | null;
  error: string | null;
  summary: string | null;
  /** Present when cancellation was requested through the console (cooperative cancel). */
  cancel_requested_at?: string | null;
  cancel_reason?: string | null;
  started_at: string;
  ended_at: string | null;
  cost_usd: string | number | null;
  input_tokens: string | number | null;
  output_tokens: string | number | null;
  artifacts: unknown;
}

export interface RunDetail {
  /** Raw row (snake_case) as returned by the API. */
  run: RunRow;
  /** Camel-cased projection — prefer this for display fields. */
  summary: RunSummary;
  steps: RunStep[];
  artifacts: RunArtifact[] | null;
  permissions: PermissionRow[];
  pendingPermissions: PermissionRow[];
  proxyAttempts: unknown[];
  /** Set when this run was created by retrying another run. */
  retryOf: string | null;
  /** The run created by retrying this one, when it exists. */
  retriedBy: string | null;
  /** Deterministic trace metrics; null when the run has no event log. */
  trace: TraceMetrics | null;
}

export interface TraceMetrics {
  toolCalls: number;
  failedToolCalls: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  cacheReadTokens: number;
  reasoningTokens: number;
  assistantMessages: number;
  assistantChars: number;
  finalSummaryChars: number;
  fileEdits: number;
  changedFiles: number;
  patchBytes: number;
  testCommands: number;
  redundantTestCommands: number;
  reviewFindings: number;
  reviewSummaryChars: number;
}

export interface GateStage {
  stage: string;
  gate: string;
  source: 'automation' | 'factory' | 'global';
}

export interface GateResolution {
  stages: Record<string, GateStage>;
  mergePolicy: string;
  fullyAutonomous: boolean;
  benchmarkGateRequired: boolean;
}

export interface FactoryVersionSummary {
  commit: string;
  shortCommit: string;
  tag: string | null;
  contentHash: string | null;
  dirty: boolean | null;
}

export interface FactoryListItem {
  /** Stable `fac_<ulid>` identity — the only value a console URL may carry. */
  id: string | null;
  /** Internal key: `<name>` (legacy) or `<owner>/<name>`. */
  key: string;
  /** Directory name (last key segment). */
  name: string;
  /** Definition path below the factory root (equal to `key`). */
  path: string;
  /** Console username of the owner, or null for a pre-auth deployment. */
  owner: string | null;
  manifestName: string | null;
  alias: string | null;
  description: string | null;
  repoCount: number;
  resourceCount: number;
  valid: boolean;
  errorCount: number;
  version: FactoryVersionSummary | null;
}

export interface FactoryManifest {
  schemaVersion: string;
  name: string;
  alias?: string;
  description?: string;
  repositories: { owner: string; name: string }[];
  agentDefaults: {
    harness?: { type: string; model: string };
    model?: string;
    runner?: string;
  };
  gates: Record<string, string>;
  mergePolicy: string;
  secrets: string[];
  /** Declared MCP servers (spec `mcp-integration`). */
  mcp?: {
    servers?: {
      name: string;
      transport: string;
      command?: string;
      args?: string[];
      env?: Record<string, string>;
      url?: string;
      headers?: Record<string, string>;
    }[];
  };
  /** @deprecated Legacy server map; prefer `mcp.servers`. */
  mcpServers?: Record<string, unknown>;
  integrations?: string[];
  selfImprovement?: {
    enabled: boolean;
    failedRunThreshold: number;
    reviewerType: string;
    requireBenchmarkWin: boolean;
  };
  improvement?: {
    authority: ImprovementAuthorityWire;
    canaryPercent?: number;
    rollbackThreshold?: number;
    observationWindowHours?: number;
    maxProbes?: number;
  };
  /** Validation contract declaration (spec `validation-contract`, roadmap item 1). */
  validation?: {
    enabled?: boolean;
    enforce?: boolean;
    checks?: ValidationCheckWire[];
  };
  /** Agent readiness policy (spec `agent-readiness`, roadmap item 2); advisory by default. */
  readiness?: {
    enforceAutonomy?: boolean;
    thresholds?: { ready: number; warn: number };
  };
  /** Deterministic pre-PR guard hooks (spec `guard-hooks`, roadmap item 4). */
  guard?: Record<string, unknown>;
  /**
   * Optional experiment provider metadata (change `add-review-capacity-and-compounding`).
   * Metadata only in P1: no provider is called and `projectKeySecret` is a secret *name*.
   */
  experiments?: ExperimentsConfigWire;
}

/** `factory.yaml` › `experiments` as declared. Absent means "not configured". */
export interface ExperimentsConfigWire {
  provider: 'posthog' | 'statsig' | 'launchdarkly' | 'generic' | 'growthbook';
  /** Secret name holding the provider API key; never the value (`add-growthbook-experiments`). */
  apiKeySecret?: string;
  /** Secret name holding the project/SDK key; never the value. */
  projectKeySecret?: string;
  /** Provider API host override; falls back to environment configuration. */
  apiHost?: string;
  /** Provider project override. */
  project?: string;
  /** Provider environment override (e.g. `production`). */
  environment?: string;
  /** Owner recorded when the provider requires one (GrowthBook system keys). */
  owner?: string;
  /** Prefix applied to every flag the factory creates (defaults to `factory_`). */
  flagPrefix?: string;
  requireCleanup?: boolean;
}

export interface FactoryDetail {
  /** Stable `fac_<ulid>` identity. */
  id: string | null;
  /** Internal definition key (`<name>` or `<owner>/<name>`); the display fallback. */
  name: string;
  /** Definition path below the factory root (equal to `name`). */
  key: string;
  manifest: FactoryManifest;
  manifestName: string;
  alias: string | null;
  description: string | null;
  repoCount: number;
  resourceCount: number;
  version: FactoryVersionSummary | null;
  gates: GateResolution;
  fullyAutonomous: boolean;
  benchmarkGateRequired: boolean;
  /** Default model resolved from `env:` if needed; `null` when the reference is unset. */
  defaultModel: string | null;
}

export interface ResourceSummary {
  kind: string;
  name: string;
  path: string;
  format: 'yaml' | 'markdown';
  summary: string;
  /** Normalised document as declared in git (schema defaults applied). */
  doc: unknown;
}

export interface FactoryResources {
  factory: string;
  counts: Record<string, number>;
  resources: ResourceSummary[];
}

export interface FactoryVersionEntry {
  commit: string;
  shortCommit: string;
  tag: string | null;
  date: string | null;
  message: string;
}

export interface DefinitionDiff {
  added: { kind: string; name: string }[];
  removed: { kind: string; name: string }[];
  changed: { kind: string; name: string; changes: { pointer: string; old: unknown; new: unknown }[] }[];
  isEmpty: boolean;
}

export interface FactoryDiff {
  factory: string;
  from: { commit: string | null; tag: string | null };
  to: { commit: string; tag: string | null };
  diff: DefinitionDiff;
  text: string;
}

/* ----------------------------------------------------------- work items */

/** Loop stages in board order (mirrors `LOOP_STAGES` in `@factory/core`). */
export const WORK_ITEM_STAGES = [
  'triage',
  'spec',
  'plan',
  'implement',
  'review',
  'verify',
  'ship',
] as const;

export type WorkItemStage = (typeof WORK_ITEM_STAGES)[number];

export interface WorkItemSummary {
  id: string;
  /** Internal factory key. */
  factory: string;
  /** Stable factory id; the segment every console link uses. */
  factoryId?: string | null;
  type: string;
  source: string;
  sourceRef: Record<string, unknown>;
  title: string;
  stage: string;
  status: string;
  parentId: string | null;
  definitionCommit: string;
  /** Canary routing (ADR-021). */
  definitionVersion?: 'stable' | 'candidate';
  canaryRolloutId?: string | null;
  prUrl: string | null;
  prNumber: number | null;
  loopCount: number;
  /** 1-based item attempt; a retry lands on ≥ 2 and starts `factory-<id>-a<n>`. */
  attempt?: number;
  retriedAt?: string | null;
  workflowId?: string | null;
  cancelRequestedAt?: string | null;
  cancelActor?: string | null;
  cancelReason?: string | null;
  /**
   * Creation snapshot when the API exposes it (`contextPackRef`, planning metadata). Optional:
   * older APIs omit it, so the console must render nothing rather than assume fields.
   */
  input?: Record<string, unknown>;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface WorkItemEvent {
  id: number;
  workItemId: string;
  type: string;
  stage: string | null;
  actor: string | null;
  payload: Record<string, unknown>;
  createdAt: string | null;
}

export type ProofKindWire = 'screenshot' | 'video' | 'html' | 'curl' | 'report' | 'file';

export interface ReviewPacketSlopBudgetWire {
  maxDiffLines: number;
  maxChangedFiles: number;
  maxNewDependencies: number;
  maxDuplicationDeltaPercent: number;
  maxComplexityDelta: number;
}

export interface ReviewPacketSlopActualWire {
  changedFiles: number;
  additions: number;
  deletions: number;
  diffLines: number;
  newDependencies: number;
  duplicationDeltaPercent: number | null;
  complexityDelta: number | null;
}

export interface ReviewPacketProofWire {
  kind: ProofKindWire;
  path: string;
  label: string;
  commit?: string;
  hash?: string;
}

export interface ReviewPacketReadFirstWire {
  path: string;
  why: string;
}

export interface ReviewPacketDecisionWire {
  at: string;
  actor: string;
  decision: string;
  reason: string;
  ref?: string;
}

/** Test-change review status (`add-pr-evidence-gates`). Optional on older packets. */
export interface ReviewPacketTestChangeWire {
  required: boolean;
  status: 'not_required' | 'pending' | 'approved' | 'waived';
  testFiles: string[];
  deletedAssertions: number;
  owner: string | null;
  reason: string;
}

/** Added-dependency policy status (`add-pr-evidence-gates`). */
export interface ReviewPacketDependencyWire {
  status: 'pass' | 'violations' | 'waived' | 'unknown';
  added: { name: string; version: string; section: string; file: string }[];
  removed: { name: string; version: string; section: string; file: string }[];
  violations: { package: string; reason: string; detail?: string }[];
}

/** Acceptance-criteria projection (`add-pr-evidence-gates`). */
export interface ReviewPacketCriterionWire {
  id: string;
  title: string;
  required: boolean;
  status: 'pass' | 'fail' | 'missing';
}

/** Commit-bound attestation (`add-pr-evidence-gates`). */
export interface ReviewPacketAttestationWire {
  commit: string;
  hash: string;
  createdAt: string;
  validationComplete: boolean;
  acceptanceComplete: boolean;
  testChange: string;
  dependencies: string;
}

/**
 * Standards guard result (`add-risk-aware-routing-and-standards`): measured public-API/schema
 * counts against the factory's resolved caps. Optional on the wire so a packet recorded before
 * the guard still renders honestly.
 */
export interface ReviewPacketStandardsWire {
  maxPublicApiChanges: number;
  maxSchemaChanges: number;
  publicApiChanges: number;
  schemaChanges: number;
  status: 'pass' | 'exceeded';
}

/**
 * Deterministic review packet (`harden-factory-quality`), stored as a `review.packet`
 * work-item event. It is assembled from plan, evidence and diff data — not model prose — so a
 * high-risk human review gate has an auditable decision surface while the full diff stays
 * linked.
 *
 * Packet v2 (`add-anti-slop-budgets-and-proof`) adds budget vs actual, blast radius, proof
 * artifacts, read-first, decisions, reviewer roles, comprehension and the context-pack ref.
 * Every v2 field is optional here so a packet written before v2 still renders honestly.
 */
export interface ReviewPacketWire {
  riskTier: RiskTierWire;
  intent: string;
  planRef: string | null;
  changedFiles: number;
  diffStats: { additions: number; deletions: number };
  assertions: { id: string; status: string; evidence: string }[];
  architectureImpact: string[];
  openQuestions: string[];
  reviewerChecklist: string[];
  slopBudget?: ReviewPacketSlopBudgetWire;
  slopActual?: ReviewPacketSlopActualWire;
  slopStatus?: 'pass' | 'exceeded' | 'unknown';
  blastRadius?: {
    paths: string[];
    highRiskPaths: string[];
    publicApiChanges: number;
    schemaChanges: number;
  };
  standards?: ReviewPacketStandardsWire;
  proofArtifacts?: ReviewPacketProofWire[];
  readFirst?: ReviewPacketReadFirstWire[];
  decisions?: ReviewPacketDecisionWire[];
  reviewerRoles?: string[];
  comprehension?: {
    estimatedReadMinutes: number;
    filesWithoutTests: number;
    modulesWithoutOwner: number;
  };
  contextPackRef?: string | null;
  testChangeReview?: ReviewPacketTestChangeWire;
  dependencies?: ReviewPacketDependencyWire;
  acceptanceCriteria?: ReviewPacketCriterionWire[];
  attestation?: ReviewPacketAttestationWire | null;
}

export interface GateDecisionVerdictWire {
  decision: 'approve' | 'request_changes' | 'reject' | 'unknown';
  source: 'structured' | 'textual' | 'none';
  summary?: string;
  findings?: unknown[];
}

export interface GateDecisionRecord {
  workItemId: string;
  stage: string;
  attempt: number;
  gate: string;
  workflowId: string | null;
  decision: 'approve' | 'reject' | 'request_changes' | null;
  actor: string | null;
  reason: string | null;
  feedback: string | null;
  /** Agent verdict that produced an automatic decision; null for human gates / older rows. */
  verdict: GateDecisionVerdictWire | null;
  automatic: boolean;
  requestedAt: string | null;
  slaAt: string | null;
  decidedAt: string | null;
}

/* ------------------------------------------------------------- inbox */

export interface InboxGateWire {
  workItem: WorkItemSummary;
  factoryId: string;
  factoryName: string;
  gate: GateDecisionRecord;
  /**
   * Newest deterministic review packet recorded for the work item (`review.packet` event);
   * absent or null when the loop has not assembled one yet. Additive: older APIs omit it.
   */
  reviewPacket?: ReviewPacketWire | null;
}

export interface InboxPermissionWire {
  runId: string;
  factoryId: string;
  factoryName: string;
  title: string;
  action: string;
  requestId: string;
  requestedAt: string;
  commit: string;
}

export interface InboxFailureWire {
  runId: string;
  factoryId: string;
  factoryName: string;
  title: string;
  at: string;
  commit: string;
  errorCode: string;
  error: string;
}

export interface InboxProjectionWire {
  gates: InboxGateWire[];
  permissions: InboxPermissionWire[];
  failures: InboxFailureWire[];
  counts: { gates: number; permissions: number; failures: number; missions?: number };
  /**
   * Mission-level waits (change `add-long-running-missions`): a pending plan gate or a
   * blocked mission. Optional so an older API projection still renders.
   */
  missions?: InboxMissionWire[];
}

/** One mission that needs a human: a plan gate, or a blocked mission without a gate. */
export interface InboxMissionWire {
  /** Full summary when the projection carries it; entries without one are skipped. */
  mission?: MissionSummary;
  factoryId?: string;
  factoryName?: string;
  /** The waiting plan gate, when one is open. */
  gate?: MissionGate | null;
  /** Why a blocked mission is listed when no gate waits. */
  reason?: string | null;
}

/* ------------------------------------------------------- validation contract */

export interface ValidationCheckWire {
  id: string;
  title: string;
  tier:
    | 'unit'
    | 'component'
    | 'integration'
    | 'e2e'
    | 'manual'
    | 'architecture'
    | 'maintainability';
  required: boolean;
  evidence: 'command' | 'artifact' | 'forge-check' | 'manual';
  command?: string;
  expected?: string;
  /** Named thresholds the evidence must satisfy (e.g. `{ maxDependencyCycles: 0 }`). */
  thresholds?: Record<string, number>;
}

export interface ValidationEvidenceWire {
  checkId: string;
  status: 'pass' | 'fail';
  source: 'agent' | 'forge' | 'human' | 'artifact';
  detail?: string;
  at?: string;
  /** Measured metrics for thresholded checks (e.g. dependency cycles, duplication). */
  metrics?: Record<string, number>;
}

export interface ValidationCheckResultWire {
  check: ValidationCheckWire;
  status: 'pass' | 'fail' | 'missing';
  source: 'agent' | 'forge' | 'human' | 'artifact' | null;
  evidence?: ValidationEvidenceWire;
}

export interface ValidationContractWire {
  version: string;
  workItemId: string;
  factory: string;
  definitionCommit: string;
  createdAt: string;
  enforce: boolean;
  checks: ValidationCheckWire[];
  risks: string[];
  source: 'factory' | 'inferred' | 'work-item';
}

export interface ValidationProjectionWire {
  contract: ValidationContractWire;
  checks: ValidationCheckResultWire[];
  complete: boolean;
  missing: string[];
}

export interface WorkItemDetail {
  workItem: WorkItemSummary;
  events: WorkItemEvent[];
  gates: GateDecisionRecord[];
  pendingGate: GateDecisionRecord | null;
  workflowId: string;
  /** Validation contract projection; `null` when the item carries no contract. */
  validation: ValidationProjectionWire | null;
}

export interface WorkItemBoardEventWire {
  type: string;
  stage: string | null;
  payload: Record<string, unknown>;
  createdAt: string | null;
}

export interface WorkItemBoardCardWire extends WorkItemSummary {
  pendingGate: GateDecisionRecord | null;
  events: WorkItemBoardEventWire[];
}

export interface WorkItemBoardResponseWire {
  workItems: WorkItemBoardCardWire[];
  counts: Record<string, number>;
  total: number;
  nextCursor: string | null;
}

export interface CreatedWorkItem {
  workItem: WorkItemSummary;
  workflow: { workflowId: string; temporalRunId: string } | null;
}

/** `GET /factories/:factoryId/autonomy` — the declared policy + live state + newest event. */
export interface AutonomyReadWire {
  factory: string;
  declared: {
    stages: Record<string, { gate: string; source: string }>;
    mergePolicy: string;
    fullyAutonomous: boolean;
    benchmarkGateRequired: boolean;
  };
  enabled: boolean;
  paused: boolean;
  actor: string | null;
  reason: string | null;
  updatedAt: string | null;
  overrideActor: string | null;
  overrideReason: string | null;
  everEnabled: boolean;
  benchmarkAttestation: {
    required: boolean;
    satisfied: boolean;
    code: 'benchmark_attestation_missing' | null;
    reason: string | null;
  };
  lastEvent: {
    type: string;
    actor: string | null;
    reason: string | null;
    at: string | null;
    payload: Record<string, unknown>;
  } | null;
  /**
   * Review-capacity projection (change `add-review-capacity-and-compounding`). Optional so a
   * console can read an older API that predates the field.
   */
  reviewCapacity?: ReviewCapacityStatusWire;
  /** Aggregate comprehension proxies; absent on older APIs. */
  comprehension?: ComprehensionMetricsWire;
}

/**
 * The factory-level attention budget measured against `quality.reviewCapacity`. `reasons`
 * names every exceeded cap; empty when within bounds.
 */
export interface ReviewCapacityStatusWire {
  saturated: boolean;
  openGates: number;
  unreadDiffLines: number;
  oldestGateHours: number;
  reasons: string[];
}

/**
 * Honest aggregate proxies. They never claim a human read a specific diff; they describe how
 * much shipped work has not been reviewed by a human.
 */
export interface ComprehensionMetricsWire {
  unreadDiffLines: number;
  itemsWithoutHumanReview: number;
  modulesWithoutHumanTouch: number;
  reviewCoveragePercent: number;
}

export interface AutonomyState {
  factory: string;
  enabled: boolean;
  paused: boolean;
  actor: string | null;
  reason: string | null;
  overrideActor: string | null;
  overrideReason: string | null;
  benchmarkGateRequired: boolean;
  benchmarkGateSatisfied: boolean;
  benchmarkAttestationSatisfied?: boolean;
  benchmarkAttestationCode?: 'benchmark_attestation_missing' | null;
  signaled: number;
}

/* --------------------------------------------------------------- budget */

/** One spend window or the concurrency counter. An absent `cap` means "not configured". */
export interface BudgetWindowWire {
  cap?: number;
  spentUsd: number;
  exhausted: boolean;
}

export interface BudgetConcurrencyWire {
  cap?: number;
  active: number;
  exhausted: boolean;
}

/**
 * `GET /factories/:factoryId/budget` — declared caps merged with live usage. Lifetime spend
 * stays top-level (`spentUsd` / `exhausted`); day, month and concurrency are nested so an
 * unconfigured cap can be reported as absent rather than zero.
 */
export interface BudgetWire {
  maxCostUsdPerRun?: number;
  maxCostUsdPerStage?: number;
  maxCostUsdPerFactory?: number;
  maxCostUsdPerDay?: number;
  maxCostUsdPerMonth?: number;
  maxConcurrentRuns?: number;
  spentUsd: number;
  exhausted: boolean;
  day: BudgetWindowWire;
  month: BudgetWindowWire;
  concurrency: BudgetConcurrencyWire;
  anyExhausted: boolean;
}

export interface BudgetResponseWire {
  budget: BudgetWire;
}

/* ---------------------------------------------------------- agent readiness */

export interface ReadinessCheckWire {
  id: string;
  label: string;
  section: 'repository' | 'factory';
  passed: boolean;
  weight: number;
  evidence: string;
  remediation: string;
}

export interface ReadinessSectionWire {
  id: 'repository' | 'factory';
  label: string;
  score: number;
  checks: ReadinessCheckWire[];
}

export interface ReadinessReportWire {
  root: string;
  generatedAt: string;
  score: number;
  status: 'ready' | 'warn' | 'not_ready';
  thresholds: { ready: number; warn: number };
  sections: ReadinessSectionWire[];
  checks: ReadinessCheckWire[];
  summary: string;
}

/* ------------------------------------------------------------- guard hooks */

export interface GuardHookEventWire {
  workItemId: string;
  type: string;
  stage: string | null;
  actor: string | null;
  payload: Record<string, unknown>;
  createdAt: string | null;
}

export interface GuardHooksWire {
  factory: string;
  config: Record<string, unknown>;
  defaults: Record<string, unknown>;
  recent: GuardHookEventWire[];
}

/* -------------------------------------------------------------- scoring */

export interface ScorerLabelWire {
  value: string;
  score: number;
  description?: string;
}

export interface CalibrationResultWire {
  id: number;
  setId: string;
  factory: string;
  scorer: string;
  rubricHash: string;
  judgeModel: string;
  judgeModelVersion: string | null;
  sampleSize: number;
  agreementExact: number | null;
  agreementWithinTolerance: number | null;
  tolerance: number;
  threshold: number;
  confusion: Record<string, Record<string, number>>;
  verdict: 'pass' | 'fail' | 'insufficient_data';
  createdAt: string | null;
}

export interface ScorerApiEntry {
  name: string;
  path: string;
  description: string | null;
  body: string;
  scorerClass: 'deterministic' | 'judge';
  /** Wire alias for `scorerClass`. */
  class: 'deterministic' | 'judge';
  labels: ScorerLabelWire[];
  passingScore: number;
  samplingRate: number;
  judgeModel: string;
  selfImprovement: boolean;
  agents: string[];
  checks: string[];
  rubricHash: string;
  calibration: {
    required: boolean;
    calibrated: boolean;
    latest: CalibrationResultWire | null;
  };
}

export interface ScorersResponse {
  factory: string;
  scorers: ScorerApiEntry[];
  budget: { maxPerDay: number; usedToday: number; remaining: number };
  benchmarkGate: { required: boolean; satisfied: boolean; reason: string | null };
}

export interface ScoreEvidenceWire {
  kind: string;
  ref: string;
  detail: Record<string, unknown>;
}

export interface ScoreProvenanceWire {
  judgeModel: string | null;
  judgeModelVersion: string | null;
  promptHash: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  costUsd: number | null;
}

export interface ScoreRecordWire {
  id: string;
  scoreRunId: string | null;
  factory: string;
  runId: string;
  workItemId: string | null;
  stage: string | null;
  scorer: string;
  scorerClass: 'deterministic' | 'judge';
  rubricHash: string;
  status: 'ok' | 'error' | 'skipped';
  errorCode: string | null;
  label: string | null;
  score: number | null;
  passing: boolean;
  rationale: string | null;
  evidenceRefs: string[];
  uncalibrated: boolean;
  provenance: ScoreProvenanceWire;
  createdAt: string | null;
  evidence?: ScoreEvidenceWire[];
}

export interface ScoreAggregateWire {
  scorer: string;
  scorerClass: 'deterministic' | 'judge';
  sampleCount: number;
  passingCount: number;
  passRate: number | null;
  weightedScore: number | null;
  errorCount: number;
  skippedCount: number;
  uncalibratedCount: number;
  costUsd: number;
  benchmarkEligible: boolean;
}

export interface ScoresResponse {
  scores: ScoreRecordWire[];
  aggregate: ScoreAggregateWire[];
}

export interface ScoreEventWire {
  id: number;
  scoreId: string;
  factory: string;
  runId: string;
  type: string;
  payload: Record<string, unknown>;
  createdAt: string | null;
}

export interface ScoreDetailResponse {
  score: ScoreRecordWire;
  evidence: ScoreEvidenceWire[];
  events: ScoreEventWire[];
  calibration: CalibrationResultWire | null;
}

export interface CalibrationItemWire {
  id: number;
  setId: string;
  runId: string | null;
  workItemId: string | null;
  humanLabel: string;
  humanScore: number;
  notes: string | null;
  createdAt: string | null;
}

export interface CalibrationSetWire {
  id: string;
  name: string;
  minSize: number;
  threshold: number;
  tolerance: number;
  itemCount: number;
  items: CalibrationItemWire[];
}

export interface CalibrationStatusResponse {
  factory: string;
  scorer: string;
  rubricHash: string;
  judgeModel: string;
  calibrated: boolean;
  latest: CalibrationResultWire | null;
  sets: CalibrationSetWire[];
  results: CalibrationResultWire[];
}

export interface CalibrationResponse {
  factory: string;
  scorer: string;
  setId: string;
  setName: string;
  rubricHash: string;
  judgeModel: string;
  judgeModelVersion: string | null;
  calibration: {
    status: 'ok' | 'insufficient_data';
    verdict: 'pass' | 'fail' | 'insufficient_data';
    sampleSize: number;
    minSize: number;
    agreementExact: number | null;
    agreementWithinTolerance: number | null;
    tolerance: number;
    threshold: number;
    confusion: Record<string, Record<string, number>>;
    reason?: string;
  };
  result: CalibrationResultWire;
  items: {
    item: CalibrationItemWire;
    judgeLabel: string | null;
    judgeScore: number | null;
    error: string | null;
  }[];
}

export interface MetricCardWire {
  key: string;
  label: string;
  value: number | null;
  unit: string;
  sampleSize: number;
  definition: string;
  reason?: string;
}

export interface StageCostWire {
  stage: string;
  costUsd: number;
  runCount: number;
}

export interface FactoryMetricsResponse {
  factory: string;
  window: { from: string; to: string; days: number; label: string };
  metrics: MetricCardWire[];
  costByStage: StageCostWire[];
  unattributedCost: { costUsd: number; runCount: number };
  benchmarkGate: { required: boolean; satisfied: boolean; reason: string | null };
}

export interface StartScoringResponse {
  factory: string;
  trigger: 'on_demand';
  workflow: { workflowId: string; temporalRunId: string };
  runs: string[];
}

/* ----------------------------------------------------------- benchmarks */

export interface BenchmarkConfigurationWire {
  name: string;
  agents: { agent: string; model?: string; harness?: string }[];
}

export interface BenchmarkTaskWire {
  slug: string;
  path: string;
  title: string;
  prompt: string;
  successCriteria: string;
  startingRepoRefs: string[];
  tags: string[];
  sourceRunId: string | null;
}

export interface BenchmarkAttestationWire {
  id: string;
  factory: string;
  definitionCommit: string;
  suite: string;
  configHash: string;
  passRate: number | null;
  calibrationOk: boolean;
  passed: boolean;
  partial: boolean;
  benchmarkRunId: string | null;
  createdAt: string | null;
}

export interface BenchmarkSuiteEntryWire {
  name: string;
  path: string;
  description: string | null;
  agent: string;
  configurations: BenchmarkConfigurationWire[];
  tasks: BenchmarkTaskWire[];
  configHash: string;
  trialCount: number;
  attestation: BenchmarkAttestationWire | null;
}

export interface BenchmarkGateStatusWire {
  factory: string;
  definitionCommit: string;
  required: boolean;
  satisfied: boolean;
  code: 'benchmark_attestation_missing' | null;
  reason: string | null;
  suites: { suite: string; configHash: string; attestation: BenchmarkAttestationWire | null }[];
}

export interface BenchmarkRunWire {
  id: string;
  factory: string;
  suite: string;
  definitionCommit: string;
  configHash: string;
  status: 'queued' | 'running' | 'completed' | 'error' | 'cancelled';
  tasks: string[];
  configurations: string[];
  matrix: { configuration: string; task: string }[];
  estimateUsd: number | null;
  maxCostUsd: number;
  spentUsd: number;
  budgetExhausted: boolean;
  partial: boolean;
  passRate: number | null;
  calibrationOk: boolean;
  passed: boolean;
  error: string | null;
  workflowId: string | null;
  temporalRunId: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface BenchmarkSuiteListResponse {
  factory: string;
  alias: string | null;
  definitionCommit: string;
  definitionDirty: boolean;
  suites: BenchmarkSuiteEntryWire[];
  latestRun: BenchmarkRunWire | null;
  attestations: BenchmarkAttestationWire[];
  benchmarkGate: BenchmarkGateStatusWire;
}

export interface BenchmarkTrialWire {
  id: string;
  benchmarkRunId: string;
  factory: string;
  suite: string;
  configuration: string;
  task: string;
  runId: string | null;
  status: 'pending' | 'running' | 'ok' | 'error' | 'skipped';
  errorCode: string | null;
  score: number | null;
  passing: boolean;
  costUsd: number;
  uncalibrated: boolean;
  startingRepoRefs: string[];
  repo: string | null;
  definitionCommit: string;
  configHash: string;
  startedAt: string | null;
  endedAt: string | null;
}

export interface BenchmarkResultWire {
  benchmarkRunId: string;
  configuration: string;
  passRate: number | null;
  weightedScore: number | null;
  sampleSize: number;
  passingCount: number;
  costUsd: number;
  errors: number;
  skipped: number;
  uncalibrated: boolean;
  labels: string[];
  frontier: boolean;
  dominatedBy: string | null;
}

export interface BenchmarkAggregateWire {
  configurations: {
    configuration: string;
    passRate: number | null;
    weightedScore: number | null;
    sampleSize: number;
    passingCount: number;
    costUsd: number;
    errors: number;
    skipped: number;
    uncalibrated: boolean;
  }[];
  sampleSize: number;
  passingCount: number;
  passRate: number | null;
  weightedScore: number | null;
  costUsd: number;
  errors: number;
  skipped: number;
  uncalibrated: boolean;
  calibrationOk: boolean;
  passed: boolean;
  threshold: number;
}

export interface BenchmarkRunDetailResponse {
  benchmark: BenchmarkRunWire;
  trials: BenchmarkTrialWire[];
  results: BenchmarkResultWire[];
  events: { id: number; benchmarkRunId: string; factory: string; type: string; payload: Record<string, unknown>; createdAt: string | null }[];
  aggregate: BenchmarkAggregateWire;
  frontier: string[];
  labels: { highest_performance: string | null; most_efficient: string | null; lowest_cost: string | null };
  dominated: { configuration: string; by: string }[];
  recommendation: { configuration: string; reason: 'dominance' | 'only_configuration' } | null;
  recommendationReason: string | null;
  attestation: BenchmarkAttestationWire | null;
}

export interface BenchmarkEstimateWire {
  factory: string;
  suite: string;
  definitionCommit: string;
  configHash: string;
  configurations: string[];
  tasks: string[];
  trials: number;
  fullMatrix: boolean;
  estimate: {
    trials: number;
    medianRunCostUsd: number;
    estimateUsd: number;
    thresholdUsd: number;
    requiresConfirmation: boolean;
  };
}

export interface StartedBenchmarkWire {
  factory: string;
  suite: string;
  benchmark: BenchmarkRunWire;
  estimate: BenchmarkEstimateWire['estimate'];
  workflow: { workflowId: string; temporalRunId: string };
  trials: number;
}

export interface AttestationsResponse {
  factory: string;
  definitionCommit: string;
  attestations: BenchmarkAttestationWire[];
  benchmarkGate: BenchmarkGateStatusWire;
}

/* ------------------------------------------------------ self-improvement */

export type ImprovementAuthorityWire =
  | 'propose_only'
  | 'auto_merge_on_benchmark'
  | 'canary';

export interface ImprovementResolvedWire {
  authority: ImprovementAuthorityWire;
  canaryPercent: number | null;
  rollbackThreshold: number | null;
  observationWindowHours: number;
  maxProbes: number;
  source: 'declared' | 'default';
  canaryAvailable: boolean;
}

export interface ImprovementEligibilityWire {
  eligible: boolean;
  authority: ImprovementAuthorityWire;
  minScoredRuns: number;
  scoredRuns: number;
  calibratedJudges: string[];
  uncalibratedJudges: string[];
  reasons: string[];
}

export interface ImprovementRunWire {
  id: string;
  factory: string;
  definitionCommit: string;
  trigger: 'scheduled' | 'on_demand';
  status: 'queued' | 'running' | 'completed' | 'error' | 'skipped';
  authority: string;
  eligibility: Record<string, unknown>;
  proposals: number;
  lessons: number;
  decision: string | null;
  error: string | null;
  workflowId: string | null;
  temporalRunId: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface ProposalEditWire {
  id: string;
  proposalId: string;
  kind: 'invariant' | 'domain';
  path: string;
  rationale: string;
  content: string;
  scope: 'in_scope' | 'out_of_scope';
  rejected: boolean;
  rejectionCode: string | null;
  contrast: Record<string, unknown> | null;
  createdAt: string | null;
}

export interface ProposalProbeWire {
  id: string;
  proposalId: string;
  editId: string;
  workItemId: string | null;
  runId: string | null;
  matchedInputs: Record<string, unknown>;
  baselineScore: number | null;
  candidateScore: number | null;
  delta: number | null;
  winner: boolean;
  createdAt: string | null;
}

export type ProposalStatusWire =
  | 'open'
  | 'accepted'
  | 'rejected'
  | 'no_improvement'
  | 'pr_open'
  | 'merged'
  | 'canary'
  | 'rolled_back'
  | 'canary_not_available'
  | 'failed';

export interface ProposalWire {
  id: string;
  improvementRunId: string | null;
  factory: string;
  kind: 'improvement' | 'authority_change';
  authority: string;
  status: ProposalStatusWire;
  title: string;
  summary: string;
  impact: number;
  evidence: Record<string, unknown>;
  failureSignature: string;
  files: string[];
  diff: { path: string; before: string; after: string }[];
  candidateHash: string | null;
  prUrl: string | null;
  prNumber: number | null;
  decisionActor: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  edits?: ProposalEditWire[];
  probes?: ProposalProbeWire[];
}

export interface LessonWire {
  id: string;
  factory: string;
  cue: string;
  lesson: string;
  evidence: Record<string, unknown>;
  confidence: number;
  proposalId: string | null;
  originFactory: string;
  promoted: boolean;
  promotedBy: string | null;
  promotedAt: string | null;
  createdAt: string | null;
}

export interface ImprovementOverviewWire {
  factory: string;
  alias: string | null;
  definitionCommit: string;
  definitionDirty: boolean;
  authority: ImprovementAuthorityWire;
  resolved: ImprovementResolvedWire;
  eligibility: ImprovementEligibilityWire;
  lastRun: ImprovementRunWire | null;
  proposals: ProposalWire[];
  lessonCount: number;
  canary: {
    available: boolean;
    configuredPercent: number | null;
    rollbackThreshold: number | null;
    observationWindowHours: number;
    active: {
      rolloutId: string;
      status: CanaryStatusWire;
      candidateVersion: string;
      stableVersion: string;
      canaryPercent: number;
      startedAt: string | null;
      endsAt: string | null;
    } | null;
  };
}

/* ------------------------------------------------------ canary (Phase 5b) */

export type CanaryStatusWire = 'pending' | 'active' | 'promoted' | 'rolled_back' | 'unavailable';

export interface CanaryRolloutWire {
  id: string;
  factory: string;
  proposalId: string;
  candidateVersion: string;
  stableVersion: string;
  candidateCommit: string | null;
  stableCommit: string | null;
  candidateRoot: string | null;
  canaryPercent: number;
  rollbackThreshold: number;
  observationWindowHours: number;
  status: CanaryStatusWire;
  reason: string | null;
  prUrl: string | null;
  prNumber: number | null;
  actor: string | null;
  evidence: Record<string, unknown>;
  deploymentStatus: 'deployed' | 'promoted_pending_deploy' | 'promotion_pending_deploy' | null;
  deployedAt: string | null;
  deployHook: string | null;
  deployError: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface CanarySeriesBucketWire {
  bucketStart: string;
  bucketEnd: string;
  version: 'stable' | 'candidate';
  scores: number;
  passing: number;
  passRate: number | null;
  runs: number;
  failedRuns: number;
  errorRate: number | null;
  reason: string | null;
}

export interface CanarySeriesWire {
  rolloutId: string;
  bucketHours: number;
  from: string;
  to: string;
  stable: CanarySeriesBucketWire[];
  candidate: CanarySeriesBucketWire[];
}

export interface CanaryStatsWire {
  workItems: number;
  scores: number;
  passing: number;
  errors: number;
  passRate: number | null;
  meanScore: number | null;
  runs: number;
  failedRuns: number;
  failureRate: number | null;
}

export interface CanaryMetricsWire {
  rolloutId: string;
  status: string;
  reason: string | null;
  startedAt: string | null;
  endedAt: string | null;
  canaryPercent: number;
  rollbackThreshold: number;
  observationWindowHours: number;
  stable: CanaryStatsWire;
  candidate: CanaryStatsWire;
  threshold: number;
  passRateDelta: number | null;
  failureRateDelta: number | null;
  regressionExceeded: boolean;
  regressionReason: string | null;
  detail: string;
  insufficientData: boolean;
  evidence: Record<string, unknown>;
}

export interface CanaryRolloutViewWire {
  rollout: CanaryRolloutWire;
  window: {
    startedAt: string | null;
    endsAt: string | null;
    elapsedMs: number;
    remainingMs: number;
    complete: boolean;
    observationWindowHours: number;
  };
  split: {
    canaryPercent: number;
    stablePercent: number;
    candidateItems: number;
    stableItems: number;
    totalItems: number;
  };
  metrics: CanaryMetricsWire | null;
  series: CanarySeriesWire | null;
  events: { type: string; payload: Record<string, unknown>; createdAt: string | null }[];
}

export interface CanaryPruneResponseWire {
  factory: string;
  keep: number;
  kept: string[];
  removed: string[];
  protected: string[];
}

export interface CanaryOverviewWire {
  factory: string;
  definitionCommit: string;
  authority: ImprovementAuthorityWire;
  resolved: ImprovementResolvedWire;
  available: boolean;
  active: CanaryRolloutViewWire | null;
  history: CanaryRolloutViewWire[];
  proposals: ProposalWire[];
}

export interface ProposalDetailWire {
  proposal: ProposalWire;
  edits: ProposalEditWire[];
  probes: ProposalProbeWire[];
  events: { type: string; subject: string; payload: Record<string, unknown>; createdAt: string | null }[];
}

export interface StartedImprovementWire {
  factory: string;
  improvement: ImprovementRunWire;
  workflow: { workflowId: string; temporalRunId: string };
}

export interface AuthorityChangeWire {
  confirmationRequired: boolean;
  factory: string;
  from: ImprovementResolvedWire;
  to: ImprovementResolvedWire;
  diff: { pointer: string; old: unknown; new: unknown }[];
  text: string;
  proposal?: ProposalWire;
  prUrl?: string | null;
  prNumber?: number | null;
}

/* -------------------------------------------- secrets registry (Phase 6) */

export type SecretStatusWire = 'resolved' | 'unresolved';

export interface SecretViewWire {
  name: string;
  provider: string;
  scope: string;
  description: string | null;
  /** `resolved` when the name currently resolves in the runtime environment. */
  status: SecretStatusWire;
  lastRotatedAt: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  useCount: number;
  lastRunId: string | null;
  lastUsedAt: string | null;
}

export interface UnregisteredSecretWire {
  name: string;
  references: SecretReferenceWire[];
}

export interface SecretsResponseWire {
  secrets: SecretViewWire[];
  /** Names a definition references but the registry does not know. */
  unregistered: UnregisteredSecretWire[];
}

export interface SecretReferenceWire {
  name: string;
  /** Factory directory the reference comes from (path-is-identity). */
  factory?: string;
  kind: 'factory' | 'agent' | 'agentDefaults' | 'mcp';
  resource: string;
  pointer: string;
}

export interface SecretUsageResponseWire {
  name: string;
  registered: boolean;
  status: SecretStatusWire;
  useCount: number;
  lastRunId: string | null;
  lastUsedAt: string | null;
  runs: { runId: string; resolved: boolean; recordedAt: string | null }[];
  references: SecretReferenceWire[];
}

/* ------------------------------------------------- MCP registry (Phase 6) */

export interface McpLastTestWire {
  ok: boolean;
  transport: string;
  latencyMs: number | null;
  error: string | null;
  runnerId: string | null;
  createdAt: string | null;
}

export interface McpServerViewWire {
  name: string;
  transport: 'stdio' | 'http';
  command: string | null;
  args: string[];
  /** Environment key -> secret name (never a value). */
  env: Record<string, string>;
  url: string | null;
  /** Header name -> secret name (never a value). */
  headers: Record<string, string>;
  status: 'untested' | 'healthy' | 'unhealthy';
  /** True once the server is present in the registry index (registerable/testable). */
  registered: boolean;
  description: string | null;
  /** Tool glob the server contributes (`"<server>*"`). */
  toolGlob: string;
  agents: string[];
  deniedAgents: string[];
  lastTest: McpLastTestWire | null;
}

export interface McpAgentViewWire {
  agent: string;
  servers: string[];
  allow: string[];
  deny: string[];
  declared: boolean;
}

export interface McpProjectionWire {
  factory: string;
  servers: McpServerViewWire[];
  agents: McpAgentViewWire[];
}

export interface McpTestResponseWire {
  factory: string;
  server: string;
  workflowId: string;
  result: {
    ok: boolean;
    transport: string;
    latencyMs: number;
    error: string | null;
    executor: string;
  };
}

/* ------------------------------------------------ integrations (Phase 3b) */
export interface IntegrationRepoWire {
  owner: string;
  name: string;
}

export interface GithubIntegrationWire {
  configured: boolean;
  provider: 'github';
  factory: string;
  /** Secret names only — values never leave the API. */
  secretRef: string | null;
  webhookSecretRef: string | null;
  secretConfigured: boolean;
  webhookSecretConfigured: boolean;
  repos: IntegrationRepoWire[];
  dryRun: boolean;
  mergeQueue: boolean;
  events: string[];
  labels: string[];
  branch: string | null;
  skipBots: 'all' | 'none';
  enabled: boolean;
  webhookUrl: string;
  updatedAt: string | null;
}

export interface IntegrationsResponseWire {
  factory: string;
  github: GithubIntegrationWire;
  others: unknown[];
}

/* ------------------------------------------------ Vercel Board (2026-12-02) */

export interface BoardIntegrationWire {
  configured: boolean;
  provider: 'board';
  factory: string;
  boardUrl: string | null;
  channel: string | null;
  /** Secret names only — values never leave the API. */
  secretRef: string | null;
  webhookSecretRef: string | null;
  secretConfigured: boolean;
  webhookSecretConfigured: boolean;
  labels: string[];
  source: string | null;
  autoCreate: boolean;
  projectUpdates: boolean;
  gateReplies: boolean;
  taskLeases: boolean;
  leaseTtlMs: number;
  maxEventsPerMinute: number;
  enabled: boolean;
  /** Where the board watcher POSTs its signed events. */
  eventsUrl: string;
  updatedAt: string | null;
}

export interface BoardThreadWire {
  id: string;
  workItemId: string;
  boardUrl: string;
  channel: string;
  rootMessageId: string;
  taskId: string | null;
  leaseActor: string | null;
  leaseExpiresAt: string | null;
  lastProjectedEventId: number;
  status: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface BoardThreadsResponseWire {
  factory: string;
  threads: BoardThreadWire[];
}

/* -------------------------------------------------- merge queue (Phase 3b) */

export interface MergeBatchItemWire {
  id: string;
  batchId: string | null;
  factory: string;
  prNumber: number;
  workItemId: string | null;
  head: string;
  status: 'queued' | 'batched' | 'merged' | 'reverted' | 'needs_human' | 'failed';
  commitSha: string | null;
  evidence: Record<string, unknown>;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface MergeBatchWire {
  id: string;
  factory: string;
  repo: string;
  status:
    | 'queued'
    | 'merging'
    | 'verifying'
    | 'merged'
    | 'bisected'
    | 'reverted'
    | 'checks_timeout'
    | 'failed';
  batchSize: number;
  baseSha: string | null;
  mergeSha: string | null;
  checks: { name: string; conclusion: string; url?: string }[];
  evidence: Record<string, unknown>;
  actor: string | null;
  reason: string | null;
  workflowId: string | null;
  createdAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface MergeEventWire {
  id: number;
  batchId: string;
  factory: string;
  type: string;
  subject: string;
  payload: Record<string, unknown>;
  createdAt: string | null;
}

export interface MergeQueueResponseWire {
  factory: string;
  batchSize: number;
  checksTimeoutMs: number;
  inFlight: MergeBatchWire | null;
  queued: MergeBatchItemWire[];
  batches: (MergeBatchWire & { items: MergeBatchItemWire[]; events: MergeEventWire[] })[];
  workflow: { status: string; workflowId: string } | null;
}

/* ------------------------------------------------- automations (Phase 3b) */

export interface AutomationScheduleWire {
  status: string;
  temporalScheduleId: string | null;
  cron: string | null;
  lastFireAt: string | null;
  lastWorkItemId: string | null;
  fireCount: number;
  lastError: string | null;
}

export interface AutomationWebhookWire {
  deliveries: number;
  accepted: number;
  ignored: number;
  lastDeliveryAt: string | null;
  lastWorkItemId: string | null;
}

export interface AutomationViewWire {
  name: string;
  displayName: string;
  enabled: boolean;
  agent: string | null;
  cron: string | null;
  webhookEvents: string[];
  schedule: AutomationScheduleWire | null;
  webhook: AutomationWebhookWire;
}

export interface AutomationsResponseWire {
  factory: string;
  automations: AutomationViewWire[];
  webhook: { url: string; secretRef: string | null };
  schedules: unknown[];
}

/* ------------------------------------------------------------ auth (Phase 6) */

export type UserRole = 'admin' | 'member';

/** Public user shape returned by `/auth/me` and `/users` (never carries a hash). */
export interface UserWire {
  id: string;
  email: string;
  username: string;
  name: string | null;
  role: UserRole;
  disabled: boolean;
  forgeOrg: string | null;
  createdAt: string | null;
  updatedAt: string | null;
}

/* ----------------------------------------- remote runners (change `add-remote-runners`) */

/**
 * Host lifecycle, mirrored from the `runner_hosts.status` check constraint
 * (`packages/core/migrations/022_remote_runners.sql`). `ready` is the only state the
 * scheduler will lease from; `drain` is a separate operator flag on top of it.
 */
export type RunnerHostStatusWire =
  | 'pending'
  | 'provisioning'
  | 'initializing'
  | 'ready'
  | 'not_ready'
  | 'unreachable'
  | 'maintenance'
  | 'deleting'
  | 'error';

export type RunnerLeaseStateWire = 'active' | 'released' | 'expired' | 'error';

export type RunnerAlertStateWire = 'firing' | 'acknowledged' | 'resolved' | 'silenced';

export type RunnerAlertSeverityWire = 'warning' | 'critical';

export type RunnerAlertScopeWire = 'global' | 'pool' | 'host';

export type RunnerAlertComparisonWire = 'gt' | 'lt';

/** Labels are operator-declared `key: value` pairs used by the scheduler's match. */
export type RunnerLabelsWire = Record<string, string>;

/** A registered remote host (`GET /runners`, `GET /runners/:id`). */
export interface RunnerHostWire {
  id: string;
  name: string;
  owner: string | null;
  tenant: string;
  platform: string;
  arch: string;
  pool: string;
  labels: RunnerLabelsWire;
  maxConcurrent: number;
  agentVersion: string | null;
  status: RunnerHostStatusWire;
  drain: boolean;
  lastHeartbeat: string | null;
  enrolledAt: string | null;
  /** Leases currently held by this host (capacity is `maxConcurrent - activeLeases`). */
  activeLeases: number;
  cpuPercent: number | null;
  memoryUsedPercent: number | null;
  diskUsedPercent: number | null;
  /** Non-resolved alerts (firing + acknowledged + silenced). */
  alertCount: number;
  /** Latest raw heartbeat payload, for the extra counters the gauges do not surface. */
  metrics?: Record<string, unknown> | null;
}

/** One stored heartbeat sample (`runner_metrics`). */
export interface RunnerMetricSampleWire {
  capturedAt: string;
  cpuPercent: number | null;
  memoryUsedPercent: number | null;
  diskUsedPercent: number | null;
  metrics: Record<string, unknown> | null;
}

/** A reserved execution slot (`runner_leases`). */
export interface RunnerLeaseWire {
  id: string;
  runId: string;
  runnerId: string;
  hostId?: string;
  state: RunnerLeaseStateWire;
  createdAt: string | null;
  expiresAt: string | null;
  lastHeartbeat: string | null;
}

/** A threshold alert (`runner_alerts`). */
export interface RunnerAlertWire {
  id: string;
  hostId: string;
  hostName: string;
  ruleId: string;
  metric: string;
  severity: RunnerAlertSeverityWire;
  state: RunnerAlertStateWire;
  value: number | null;
  message: string;
  firstSeen: string | null;
  lastSeen: string | null;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
  silencedUntil: string | null;
  resolvedAt: string | null;
}

/** An alert rule (`runner_alert_rules`); the migration seeds the default global set. */
export interface RunnerAlertRuleWire {
  id: string;
  scope: RunnerAlertScopeWire;
  hostId: string | null;
  pool: string | null;
  metric: string;
  comparison: RunnerAlertComparisonWire;
  threshold: number;
  durationSeconds: number;
  severity: RunnerAlertSeverityWire;
  channel: string;
  enabled: boolean;
}

/** A preflight check reported by the enrollment script, before installation. */
export interface RunnerPreflightCheckWire {
  id: string;
  label?: string;
  ok: boolean;
  detail?: string | null;
}

export interface RunnerPreflightWire {
  status: string;
  checks: RunnerPreflightCheckWire[];
  checkedAt?: string | null;
  message?: string | null;
}

/**
 * An enrollment. The create response carries the one-time `token` plus the commands;
 * the follow-up read (`GET /runners/enrollments/:id`) carries the stored `preflight`.
 * The token is returned exactly once — the API keeps only its hash.
 */
export interface RunnerEnrollmentWire {
  id: string;
  name: string;
  platform: string;
  arch: string;
  pool: string;
  labels: RunnerLabelsWire;
  maxConcurrent: number;
  expiresAt: string | null;
  usedAt: string | null;
  /** Present only in the create response. */
  token?: string;
  preflightCommand?: string;
  installCommand?: string;
  preflight?: RunnerPreflightWire | null;
}

export interface RunnerEnrollmentResponseWire {
  enrollment: RunnerEnrollmentWire;
}

export interface RunnersResponseWire {
  hosts: RunnerHostWire[];
}

export interface RunnerDetailResponseWire {
  host: RunnerHostWire;
  metrics: RunnerMetricSampleWire[];
  leases: RunnerLeaseWire[];
  alerts: RunnerAlertWire[];
}

export interface RunnerAlertsResponseWire {
  alerts: RunnerAlertWire[];
}

export interface RunnerAlertRulesResponseWire {
  rules: RunnerAlertRuleWire[];
}

export interface RunnerAlertResponseWire {
  alert: RunnerAlertWire;
}

/* ---------------------------------------- long-running missions (change `add-long-running-missions`) */

/**
 * Mission lifecycle, mirrored from `MISSION_STATUSES` in `@factory/core`. A mission is the
 * durable goal above work items: the plan gate parks it in `awaiting_plan_approval`, budget
 * exhaustion parks it in `blocked`, and only a human pause/resume/cancel changes it while it
 * runs.
 */
export type MissionStatusWire =
  | 'planning'
  | 'awaiting_plan_approval'
  | 'running'
  | 'paused'
  | 'blocked'
  | 'done'
  | 'failed'
  | 'cancelled';

export type MissionFeatureStatusWire =
  | 'pending'
  | 'ready'
  | 'running'
  | 'done'
  | 'failed'
  | 'skipped';

export type MissionMilestoneStatusWire =
  | 'pending'
  | 'running'
  | 'validating'
  | 'done'
  | 'failed'
  | 'blocked';

export type MissionValidationKindWire = 'scrutiny' | 'user-testing' | 'contract';

export type MissionValidationStatusWire = 'pending' | 'running' | 'passed' | 'failed' | 'error';

/** Optional mission caps; the factory budget/quotas still apply on top. */
export interface MissionBudgetWire {
  maxCostUsd?: number;
  maxRuns?: number;
  maxWallClockHours?: number;
}

/**
 * Risk tier for a mission plan or feature (`harden-factory-quality`). Low may auto-approve
 * under full autonomy; medium and high always need a human plan gate, and high also needs a
 * human review gate. Absent on pre-change plans — treat it as `low`, never invent a tier.
 */
export type RiskTierWire = 'low' | 'medium' | 'high';

/** Upstream product review: the problem, the behaviour it must show, and any mockups. */
export interface MissionProductReviewWire {
  problem: string;
  desiredBehavior: string[];
  mockups: string[];
  /** Mockup/diagram artifacts (`show-me` output) referenced by the plan; optional. */
  visualArtifacts?: string[];
}

export interface MissionArchitectureComponentWire {
  name: string;
  responsibility: string;
  contracts: string[];
}

/** System architecture captured before implementation. */
export interface MissionArchitectureWire {
  summary: string;
  components: MissionArchitectureComponentWire[];
  dataModels: string[];
  constraints: string[];
}

export interface MissionProgramModuleWire {
  name: string;
  path: string;
  responsibility: string;
  publicApi: string[];
}

/** Program design: modules, their public surface and the call graph between them. */
export interface MissionProgramDesignWire {
  modules: MissionProgramModuleWire[];
  callGraph: string[];
}

/** An end-to-end behaviour the plan delivers, with the checks that verify it. */
export interface MissionVerticalSliceWire {
  name: string;
  order: number;
  featureIds: string[];
  checks: string[];
}

/** One behavioral assertion in the mission-level validation contract. */
export interface MissionValidationAssertionWire {
  id: string;
  title: string;
  /** The observable behaviour the validator must exercise or inspect. */
  assertion: string;
  tier:
    | 'unit'
    | 'component'
    | 'integration'
    | 'e2e'
    | 'manual'
    | 'architecture'
    | 'maintainability';
  required: boolean;
  /** `agent-browser`, `playwright`, `command`, `manual`, … */
  tool: string;
  /** Expected evidence, e.g. `screenshot`, `network`, `exit code 0`, `artifact`. */
  evidence: string;
  command?: string;
  expected?: string;
  /** Named thresholds the evidence must satisfy (e.g. `{ maxDependencyCycles: 0 }`). */
  thresholds?: Record<string, number>;
}

export interface MissionValidationContractWire {
  version: string;
  missionId: string;
  factory: string;
  definitionCommit: string;
  createdAt: string;
  enforce: boolean;
  assertions: MissionValidationAssertionWire[];
  risks: string[];
  source: 'orchestrator' | 'human' | 'factory';
}

export interface MissionPlanFeatureWire {
  id: string;
  title: string;
  description: string;
  order: number;
  dependsOn: string[];
  acceptanceCheckIds: string[];
  workItemType?: string;
  /** Derived feature risk tier; absent means it inherits the plan tier. */
  riskTier?: RiskTierWire;
  /** The end-to-end behaviour this feature delivers, or what an enabler unblocks. */
  verticalSlice?: string;
  /** `slice` ships a behaviour; `enabler` is scaffolding that a later slice verifies. */
  kind?: 'slice' | 'enabler';
}

export interface MissionPlanMilestoneWire {
  id: string;
  title: string;
  description: string;
  order: number;
  features: MissionPlanFeatureWire[];
}

/**
 * Optional experiment/rollout record on a mission plan (change
 * `add-review-capacity-and-compounding`). Metadata only: the flag, the metric that proves it
 * worked, an optional guardrail and a cleanup window. Absent on plans written before the
 * change, and never derived by the console.
 */
export interface MissionExperimentWire {
  flag: string;
  successMetric: string;
  guardrail?: string;
  cleanupAfterDays?: number;
}

/** The planner's persisted plan (`missions.plan`), approved before features run. */
export interface MissionPlanWire {
  version: string;
  missionId: string;
  factory: string;
  definitionCommit: string;
  title: string;
  goal: string;
  createdAt: string;
  validationContract: MissionValidationContractWire;
  milestones: MissionPlanMilestoneWire[];
  risks: string[];
  assumptions: string[];
  /**
   * Derived plan risk tier. The core schema defaults it to `low`; a plan persisted before
   * `harden-factory-quality` has no field, so the console treats it as `low` without inventing
   * reasons.
   */
  riskTier?: RiskTierWire;
  /** Human-readable reasons behind `riskTier`; absent on pre-change plans. */
  riskReasons?: string[];
  /** Optional upstream planning artifacts; old plans remain valid without them. */
  productReview?: MissionProductReviewWire;
  architecture?: MissionArchitectureWire;
  programDesign?: MissionProgramDesignWire;
  verticalSlices?: MissionVerticalSliceWire[];
  /**
   * Planning depth metadata (`add-anti-slop-budgets-and-proof`): how much plan/artifact the
   * loop right-sizes to. Absent on plans written before the change.
   */
  planDepth?: 'none' | 'light' | 'full';
  /** How much review/attention the change is expected to need. */
  expectedPain?: 'low' | 'medium' | 'high';
  /** The smallest change that unlocks the outcome. */
  leverage?: string;
  /** Optional experiment/rollout/cleanup record; absent on pre-change plans. */
  experiment?: MissionExperimentWire;
}

/** A mission row plus the list projection counters. */
export interface MissionSummary {
  id: string;
  /** Internal factory key. */
  factory: string;
  /** Stable factory id; the segment every console link uses. */
  factoryId?: string | null;
  title: string;
  goal: string;
  status: MissionStatusWire;
  definitionCommit: string;
  planVersion: number;
  currentMilestoneId: string | null;
  currentFeatureId: string | null;
  workflowId: string | null;
  budget: MissionBudgetWire;
  error: string | null;
  /** Persisted plan; `null` while planning or when the planner has not proposed one. */
  plan?: MissionPlanWire | null;
  featureTotal: number;
  featureDone: number;
  featureFailed: number;
  milestoneTotal: number;
  milestoneDone: number;
  spendUsd: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface MissionMilestone {
  id: string;
  missionId: string;
  ordinal: number;
  title: string;
  description: string;
  status: MissionMilestoneStatusWire;
  validationRound: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface MissionFeature {
  id: string;
  missionId: string;
  milestoneId: string;
  ordinal: number;
  title: string;
  description: string;
  status: MissionFeatureStatusWire;
  /** Feature ids that must be `done` before this feature can start. */
  dependsOn: string[];
  /** Validation assertion ids this feature claims to fulfill. */
  acceptanceCheckIds: string[];
  /** The work item executing this feature; `null` until it is created. */
  workItemId: string | null;
  /** Set when the feature was created from a validator finding. */
  fixForFeatureId: string | null;
  attempt: number;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface MissionCheckpoint {
  id: number;
  missionId: string;
  seq: number;
  kind: string;
  milestoneId: string | null;
  featureId: string | null;
  dedupeKey: string | null;
  /** Small durable state snapshot; large artifacts stay in the artifact store. */
  state: Record<string, unknown>;
  createdAt: string | null;
}

export interface MissionEvent {
  id: number;
  missionId: string;
  type: string;
  milestoneId: string | null;
  featureId: string | null;
  actor: string | null;
  payload: Record<string, unknown>;
  createdAt: string | null;
}

/** A mission-level gate (today: the plan gate). */
export interface MissionGate {
  missionId: string;
  gate: string;
  attempt: number;
  workflowId: string | null;
  decision: 'approve' | 'reject' | 'request_changes' | null;
  actor: string | null;
  reason: string | null;
  feedback: string | null;
  requestedAt: string | null;
  slaAt: string | null;
  decidedAt: string | null;
}

export interface MissionValidation {
  id: string;
  missionId: string;
  milestoneId: string;
  round: number;
  kind: MissionValidationKindWire;
  /** The fresh validator run that produced the verdict. */
  runId: string | null;
  status: MissionValidationStatusWire;
  verdict: 'approve' | 'reject' | 'needs_human' | null;
  findings: Record<string, unknown>[];
  evidence: Record<string, unknown>[];
  createdAt: string | null;
  updatedAt: string | null;
}

/**
 * Spend/run/duration accounting for one mission. Caps come from `missions.budget`; the
 * counters are derived from the runs attributed to the mission. Absent caps mean "not
 * configured", never zero.
 */
export interface MissionBudgetUsage {
  budget?: MissionBudgetWire;
  spendUsd?: number;
  runs?: number;
  startedAt?: string | null;
  remainingUsd?: number | null;
  remainingRuns?: number | null;
  wallClockHours?: number | null;
  costExhausted?: boolean;
  runsExhausted?: boolean;
  wallClockExhausted?: boolean;
  exhausted?: boolean;
}

/** `GET /factories/:factoryId/missions/:id` — everything the detail page renders. */
export interface MissionDetail {
  mission: MissionSummary;
  milestones: MissionMilestone[];
  features: MissionFeature[];
  checkpoints: MissionCheckpoint[];
  events: MissionEvent[];
  validations: MissionValidation[];
  gates: MissionGate[];
  pendingGate: MissionGate | null;
  workItems: WorkItemSummary[];
  budgetUsage: MissionBudgetUsage | null;
}

export interface MissionListResponseWire {
  missions: MissionSummary[];
}

export interface CreatedMission {
  mission: MissionSummary;
  workflow: { workflowId: string; temporalRunId?: string | null } | null;
}
