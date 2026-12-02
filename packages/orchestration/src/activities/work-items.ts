import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import {
  DEFAULT_DEPENDENCY_POLICY,
  DEFAULT_QUALITY_STANDARDS,
  DEFAULT_SLOP_BUDGETS,
  PROOF_KINDS,
  appendWorkItemEvent,
  attachPullRequest,
  evaluateAcceptanceCriteria,
  evaluateAttestation,
  evaluateDependencyPolicy,
  evaluateSlopBudget,
  evaluateStandards,
  evaluateValidationContract,
  attestationSubject,
  getAutonomyState,
  getWorkItem,
  getWorkItemCancel,
  highRiskPathsTouched,
  isAttestationShape,
  listWorkItemEvents,
  markWorkItemCancelled,
  parsePatchMetrics,
  recordGateDecision,
  requestGateDecision,
  resolveQualityConfig,
  setWorkItemStatus,
  transitionWorkItem,
  validationContractSchema,
  validationEvidenceSchema,
  type AcceptanceCriterion,
  type AcceptanceCriterionResult,
  type AcceptanceProjection,
  type AgentVerdict,
  type AutonomyState,
  type DependencyChange,
  type DependencyEvaluation,
  type DependencyEvidence,
  type DependencyPolicy,
  type EvidenceApproval,
  type EvidenceAttestation,
  type EvidenceAttestationPayload,
  type EvidenceFinding,
  type EvidenceWaiver,
  type AttestationVerdict,
  type GateDecisionValue,
  type LoopStage,
  type PatchMetrics,
  type ProofKind,
  type QualityStandards,
  type ReviewPacket,
  type RiskTier,
  type SlopBudget,
  type StandardsStatus,
  type ValidationContract,
  type ValidationEvidence,
  type ValidationProjection,
  type CriterionEvidence,
  type WorkItemCancelState,
  type WorkItemEvent,
  type WorkItemStatus,
} from '@factory/core';
import { loadConfig } from '../config';
import { getRun, getSql } from '../db';
import { artifactsDir, patchPath } from '../run-dir';

/**
 * Work item persistence activities.
 *
 * All reads/writes go through `@factory/core`'s repository with the worker's SQL handle;
 * the workflow never touches Postgres (deterministic sandbox). Activities are idempotent
 * (guarded transitions, pending-only gate writes, unchanged-PR no-ops), so Temporal
 * retries are free.
 */

export async function recordStageTransition(args: {
  workItemId: string;
  from: LoopStage;
  to: LoopStage;
  by: string;
  actor?: string | null;
  reason?: string | null;
  loopCountDelta?: number;
}): Promise<void> {
  await transitionWorkItem(getSql(), args);
}

export async function recordGateRequest(args: {
  workItemId: string;
  stage: LoopStage;
  attempt: number;
  gate: string;
  workflowId: string;
  slaAt?: string | null;
}): Promise<void> {
  await requestGateDecision(getSql(), args);
}

export async function resolveGateDecision(args: {
  workItemId: string;
  stage: LoopStage;
  attempt: number;
  decision: GateDecisionValue;
  actor: string;
  reason?: string | null;
  feedback?: string | null;
  verdict?: AgentVerdict | null;
  automatic?: boolean;
}): Promise<void> {
  await recordGateDecision(getSql(), args);
}

export async function attachWorkItemPullRequest(args: {
  workItemId: string;
  prUrl: string;
  prNumber?: number | null;
}): Promise<void> {
  await attachPullRequest(getSql(), args);
}

export async function setWorkItemStatusActivity(args: {
  workItemId: string;
  status: WorkItemStatus;
  actor?: string;
  reason?: string | null;
}): Promise<void> {
  await setWorkItemStatus(getSql(), args);
}

export async function recordWorkItemEvent(args: {
  workItemId: string;
  type: string;
  stage?: string | null;
  actor?: string | null;
  payload?: Record<string, unknown>;
}): Promise<void> {
  await appendWorkItemEvent(getSql(), args);
}

export function emptyAutonomyState(factory: string): AutonomyState {
  return {
    factory,
    enabled: false,
    paused: false,
    actor: null,
    reason: null,
    overrideActor: null,
    overrideReason: null,
    benchmarkGateRequired: false,
    updatedAt: null,
  };
}

/** Read-model autonomy snapshot (kill switch + lights-off policy). */
export async function readAutonomyState(args: { factory: string }): Promise<AutonomyState> {
  return (await getAutonomyState(getSql(), args.factory)) ?? emptyAutonomyState(args.factory);
}

/** Recorded cancellation request, checked before every dispatch (task 1.3). */
export async function readWorkItemCancel(args: {
  workItemId: string;
}): Promise<WorkItemCancelState> {
  return await getWorkItemCancel(getSql(), args.workItemId);
}

/** Terminal cancellation write: `cancelled` + exactly one `work_item.cancelled` event. */
export async function cancelWorkItem(args: {
  workItemId: string;
  stage?: string | null;
  actor?: string | null;
  reason?: string | null;
}): Promise<void> {
  await markWorkItemCancelled(getSql(), args);
}

/* ------------------------------------------------------------ review packet */

/** The fixed checklist shown with every deterministic review packet. */
export const REVIEWER_CHECKLIST = [
  'Intent matches the approved plan and the vertical slice.',
  'The diff stays inside the intended scope; no unrelated files changed.',
  'Every required assertion passed with concrete evidence.',
  'No architecture boundary, dependency-cycle or public-API regression.',
  'No new duplication, dead code or unjustified dependency.',
  'Open questions are answered or explicitly accepted by the reviewer.',
];

export interface DiffStats {
  changedFiles: number;
  additions: number;
  deletions: number;
}

/**
 * Counts changed files and +/- lines from a unified diff. Delegates to the core
 * `parsePatchMetrics` parser (change `add-anti-slop-budgets-and-proof`) so the packet and
 * the slop budget read the same deterministic numbers. Missing input is all zeroes.
 */
export function parsePatchStats(patch: string): DiffStats {
  const metrics = parsePatchMetrics(patch);
  return {
    changedFiles: metrics.changedFiles,
    additions: metrics.additions,
    deletions: metrics.deletions,
  };
}

export interface PacketAssertion {
  id: string;
  status: string;
  evidence: string;
}

/**
 * Reads the newest `validation.evidence` event and maps its `checks` into packet
 * assertions. Malformed entries are ignored; no event means no assertions.
 */
export function assertionsFromWorkItemEvents(events: WorkItemEvent[]): PacketAssertion[] {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event || event.type !== 'validation.evidence') continue;
    const checks = event.payload?.checks;
    if (!Array.isArray(checks)) continue;
    const assertions: PacketAssertion[] = [];
    for (const entry of checks) {
      if (typeof entry !== 'object' || entry === null) continue;
      const check = entry as Record<string, unknown>;
      const id =
        typeof check.checkId === 'string'
          ? check.checkId
          : typeof check.id === 'string'
            ? check.id
            : null;
      const status = typeof check.status === 'string' ? check.status : null;
      if (!id || !status) continue;
      const evidence =
        typeof check.detail === 'string'
          ? check.detail
          : typeof check.evidence === 'string'
            ? check.evidence
            : '';
      assertions.push({ id, status, evidence });
    }
    return assertions;
  }
  return [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === 'string')
    : [];
}

function newestEvent(events: WorkItemEvent[], type: string): WorkItemEvent | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index]?.type === type) return events[index] as WorkItemEvent;
  }
  return null;
}

/** Newest unexpired waiver of `type`; an expired waiver is ignored. */
function activeWaiver(events: WorkItemEvent[], type: string): WorkItemEvent | null {
  const now = Date.now();
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type !== type) continue;
    const expiresAt = event.payload?.expiresAt;
    if (typeof expiresAt === 'string') {
      const at = Date.parse(expiresAt);
      if (Number.isFinite(at) && at <= now) continue;
    }
    return event;
  }
  return null;
}

function testChangeReviewFromEvents(events: WorkItemEvent[]): ReviewPacket['testChangeReview'] {
  const required = newestEvent(events, 'test.change_review');
  if (!required) {
    return {
      required: false,
      status: 'not_required',
      testFiles: [],
      deletedAssertions: 0,
      owner: null,
      reason: 'no_test_changes',
    };
  }
  const waiver = activeWaiver(events, 'test.change_waived');
  const approved = [...events].reverse().find(
    (event) =>
      event.type === 'gate.decided' &&
      event.stage === 'verify' &&
      event.payload?.decision === 'approve' &&
      event.payload?.automatic !== true,
  );
  return {
    required: true,
    status: waiver ? 'waived' : approved ? 'approved' : 'pending',
    testFiles: asStringArray(required.payload.testFiles),
    deletedAssertions: asNumber(required.payload.deletedAssertions),
    owner: typeof required.payload.owner === 'string' ? required.payload.owner : null,
    reason: typeof required.payload.reason === 'string' ? required.payload.reason : 'assertions_removed',
  };
}

function dependencyChanges(value: unknown): DependencyChange[] {
  if (!Array.isArray(value)) return [];
  const changes: DependencyChange[] = [];
  for (const entry of value) {
    const record = asRecord(entry);
    if (typeof record.name !== 'string' || record.name.length === 0) continue;
    const section = record.section;
    if (
      section !== 'dependencies' &&
      section !== 'devDependencies' &&
      section !== 'peerDependencies' &&
      section !== 'optionalDependencies'
    ) {
      continue;
    }
    changes.push({
      name: record.name,
      version: typeof record.version === 'string' ? record.version : '',
      section,
      file: typeof record.file === 'string' ? record.file : 'package.json',
    });
  }
  return changes;
}

function dependencyEvidenceFromEvents(events: WorkItemEvent[]): DependencyEvidence[] {
  const event = newestEvent(events, 'dependency.review');
  const raw = event?.payload?.dependencies;
  if (!Array.isArray(raw)) return [];
  const evidence: DependencyEvidence[] = [];
  for (const entry of raw) {
    const record = asRecord(entry);
    if (typeof record.name !== 'string' || record.name.length === 0) continue;
    if (record.status !== 'pass' && record.status !== 'fail') continue;
    evidence.push({
      name: record.name,
      status: record.status,
      ...(typeof record.ageDays === 'number' && Number.isFinite(record.ageDays)
        ? { ageDays: record.ageDays }
        : {}),
      ...(typeof record.scorecard === 'number' && Number.isFinite(record.scorecard)
        ? { scorecard: record.scorecard }
        : {}),
      ...(Array.isArray(record.cves)
        ? {
            cves: record.cves.filter(
              (cve): cve is string => typeof cve === 'string' && cve.length > 0,
            ),
          }
        : {}),
      ...(typeof record.detail === 'string' ? { detail: record.detail } : {}),
    });
  }
  return evidence;
}

function dependenciesFromEvents(
  events: WorkItemEvent[],
  policy: DependencyPolicy = DEFAULT_DEPENDENCY_POLICY,
): ReviewPacket['dependencies'] {
  const changed = newestEvent(events, 'dependency.changed');
  if (!changed) {
    return {
      status: 'pass',
      added: [],
      removed: [],
      evaluation: evaluateDependencyPolicy({ added: [], removed: [] }, policy),
    };
  }
  const added = dependencyChanges(changed.payload.added);
  const removed = dependencyChanges(changed.payload.removed);
  const storedPolicy = changed.payload.policy;
  const effectivePolicy: DependencyPolicy =
    typeof storedPolicy === 'object' && storedPolicy !== null && !Array.isArray(storedPolicy)
      ? {
          allow: asStringArray((storedPolicy as Record<string, unknown>).allow),
          deny: asStringArray((storedPolicy as Record<string, unknown>).deny),
          ...(typeof (storedPolicy as Record<string, unknown>).maxAgeDays === 'number'
            ? { maxAgeDays: (storedPolicy as Record<string, unknown>).maxAgeDays as number }
            : {}),
          ...(typeof (storedPolicy as Record<string, unknown>).minScorecard === 'number'
            ? { minScorecard: (storedPolicy as Record<string, unknown>).minScorecard as number }
            : {}),
          requireRegistryEvidence:
            (storedPolicy as Record<string, unknown>).requireRegistryEvidence === true,
        }
      : policy;
  const evaluation = evaluateDependencyPolicy(
    { added, removed },
    effectivePolicy,
    dependencyEvidenceFromEvents(events),
  );
  const waiver = activeWaiver(events, 'dependency.waived');
  const status: ReviewPacket['dependencies']['status'] = waiver
    ? 'waived'
    : evaluation.status === 'violations'
      ? 'violations'
      : added.length === 0
        ? 'pass'
        : evaluation.status === 'unknown'
          ? 'unknown'
          : 'pass';
  return { status, added, removed, evaluation };
}

function acceptanceCriteriaFromEvents(
  events: WorkItemEvent[],
  criteria: AcceptanceCriterion[],
): ReviewPacket['acceptanceCriteria'] {
  if (criteria.length === 0) return [];
  const event = newestEvent(events, 'validation.evidence');
  const raw = event?.payload?.criteria;
  const evidence: Array<{ criterionId: string; status: 'pass' | 'fail'; detail?: string }> = [];
  if (Array.isArray(raw)) {
    for (const entry of raw) {
      const record = asRecord(entry);
      if (typeof record.criterionId !== 'string' || record.criterionId.length === 0) continue;
      if (record.status !== 'pass' && record.status !== 'fail') continue;
      evidence.push({
        criterionId: record.criterionId,
        status: record.status,
        ...(typeof record.detail === 'string' ? { detail: record.detail } : {}),
      });
    }
  }
  return evaluateAcceptanceCriteria({ acceptanceCriteria: criteria }, evidence).criteria;
}

function attestationFromEvents(events: WorkItemEvent[]): EvidenceAttestation | null {
  const event = newestEvent(events, 'evidence.attestation');
  if (!event) return null;
  return isAttestationShape(event.payload) ? event.payload : null;
}


function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function asNullableNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function isProofKindName(value: unknown): value is ProofKind {
  return typeof value === 'string' && (PROOF_KINDS as readonly string[]).includes(value);
}

/** Merges a stored budget with the tier default; a missing field inherits the default. */
function parseSlopBudget(value: unknown, fallback: SlopBudget): SlopBudget {
  const record = asRecord(value);
  return {
    maxDiffLines: asNumber(record.maxDiffLines, fallback.maxDiffLines),
    maxChangedFiles: asNumber(record.maxChangedFiles, fallback.maxChangedFiles),
    maxNewDependencies: asNumber(record.maxNewDependencies, fallback.maxNewDependencies),
    maxDuplicationDeltaPercent: asNumber(
      record.maxDuplicationDeltaPercent,
      fallback.maxDuplicationDeltaPercent,
    ),
    maxComplexityDelta: asNumber(record.maxComplexityDelta, fallback.maxComplexityDelta),
  };
}

/* ------------------------------------------------------- packet v2 helpers */

/** Duplication/complexity reported by the newest `validation.evidence` event, else null. */
export function slopMetricsFromEvents(events: WorkItemEvent[]): {
  duplicationDeltaPercent: number | null;
  complexityDelta: number | null;
} {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (!event || event.type !== 'validation.evidence') continue;
    const checks = event.payload?.checks;
    if (!Array.isArray(checks)) continue;
    let duplication: number | null = null;
    let complexity: number | null = null;
    for (const entry of checks) {
      if (typeof entry !== 'object' || entry === null) continue;
      const metrics = (entry as Record<string, unknown>).metrics;
      if (typeof metrics !== 'object' || metrics === null || Array.isArray(metrics)) continue;
      const record = metrics as Record<string, unknown>;
      const pick = (...keys: string[]): number | null => {
        for (const key of keys) {
          const value = record[key];
          if (typeof value === 'number' && Number.isFinite(value)) return value;
        }
        return null;
      };
      duplication = duplication ?? pick('duplicationDeltaPercent', 'maxDuplicationPercent');
      complexity = complexity ?? pick('complexityDelta', 'maxComplexity');
    }
    return { duplicationDeltaPercent: duplication, complexityDelta: complexity };
  }
  return { duplicationDeltaPercent: null, complexityDelta: null };
}

/** Maps a patch artifact path/name to the proof kind it represents. */
export function classifyProofArtifact(nameOrPath: string): ProofKind {
  const path = typeof nameOrPath === 'string' ? nameOrPath.toLowerCase() : '';
  const base = path.split('/').pop() ?? path;
  if (/\.(png|jpe?g|gif|webp|avif|bmp)$/.test(base)) return 'screenshot';
  if (/\.(mp4|webm|mov|m4v|avi)$/.test(base)) return 'video';
  if (/\.(html?|htm)$/.test(base)) return 'html';
  if (base.includes('curl') || /\.(curl|har)$/.test(base)) return 'curl';
  if (/(report|junit|results?|test-?report)/.test(base) || /\.(json|xml|log|txt|md)$/.test(base)) {
    return 'report';
  }
  return 'file';
}

function looksPublicApi(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    lower.includes('openapi') ||
    /(^|\/)api\//.test(lower) ||
    /(^|\/)api\.(ts|js|py|go|rs|java)$/.test(lower)
  );
}

function looksSchema(path: string): boolean {
  const lower = path.toLowerCase();
  return lower.includes('schema') || lower.includes('migration');
}

function looksUi(path: string): boolean {
  const lower = path.toLowerCase();
  return (
    /(^|\/)(app|pages|components)\//.test(lower) ||
    /\.(tsx|jsx|css|scss|html|vue|svelte)$/.test(lower)
  );
}

/** Blast radius from measured files and the governance high-risk globs. */
export function blastRadiusFor(
  metrics: PatchMetrics,
  highRiskPatterns: string[],
): ReviewPacket['blastRadius'] {
  const paths = metrics.files.map((file) => file.path);
  return {
    paths,
    highRiskPaths: highRiskPathsTouched(paths, highRiskPatterns),
    publicApiChanges: paths.filter(looksPublicApi).length,
    schemaChanges: paths.filter(looksSchema).length,
  };
}

/**
 * Standards status for a measured blast radius (change
 * `add-risk-aware-routing-and-standards`). Deterministic and exported so the packet, the
 * event and the gate all read the same numbers.
 */
export function standardsFor(
  blastRadius: ReviewPacket['blastRadius'],
  config: QualityStandards,
): StandardsStatus {
  return evaluateStandards(
    {
      publicApiChanges: blastRadius.publicApiChanges,
      schemaChanges: blastRadius.schemaChanges,
    },
    config,
  );
}

/**
 * Defensive parse of a stored `standards` payload (old packets have none). Caps fall back to
 * the resolved config; counts fall back to zero. A missing/unknown status is re-derived from
 * the counts so an old packet never claims a pass it did not measure.
 */
export function parseStandards(
  value: unknown,
  fallback: QualityStandards,
): StandardsStatus {
  const record = asRecord(value);
  const maxPublicApiChanges = asNumber(record.maxPublicApiChanges, fallback.maxPublicApiChanges);
  const maxSchemaChanges = asNumber(record.maxSchemaChanges, fallback.maxSchemaChanges);
  const publicApiChanges = asNumber(record.publicApiChanges);
  const schemaChanges = asNumber(record.schemaChanges);
  const status: StandardsStatus['status'] =
    record.status === 'pass' || record.status === 'exceeded'
      ? record.status
      : publicApiChanges > maxPublicApiChanges || schemaChanges > maxSchemaChanges
        ? 'exceeded'
        : 'pass';
  return {
    maxPublicApiChanges,
    maxSchemaChanges,
    publicApiChanges,
    schemaChanges,
    status,
  };
}


/** Ordered files a reviewer should open first: high-risk first, then the largest change. */export function buildReadFirst(
  files: PatchMetrics['files'],
  highRiskPaths: string[],
): Array<{ path: string; why: string }> {
  const risky = new Set(highRiskPaths);
  return [...files]
    .sort((left, right) => {
      const leftRisk = risky.has(left.path) ? 1 : 0;
      const rightRisk = risky.has(right.path) ? 1 : 0;
      if (leftRisk !== rightRisk) return rightRisk - leftRisk;
      if (left.additions !== right.additions) return right.additions - left.additions;
      return left.path.localeCompare(right.path);
    })
    .slice(0, 5)
    .map((file) => {
      const why: string[] = [];
      if (risky.has(file.path)) why.push('high-risk path');
      if (looksPublicApi(file.path) || looksSchema(file.path)) {
        why.push('touches public API/schema');
      }
      if (why.length === 0) {
        why.push(file.additions + file.deletions > 0 ? 'largest change' : 'changed file');
      }
      return { path: file.path, why: why.join('; ') };
    });
}

/** Reviewer roles implied by the change: correctness always, then the extra lenses. */
export function reviewerRolesFor(args: {
  architectureImpact?: string[];
  highRiskPaths?: string[];
  paths?: string[];
}): string[] {
  const roles = ['correctness'];
  if ((args.architectureImpact ?? []).length > 0) roles.push('architecture');
  if ((args.highRiskPaths ?? []).length > 0) roles.push('security');
  if ((args.paths ?? []).some(looksUi)) roles.push('product');
  return roles;
}

/** Honest comprehension estimates; `modulesWithoutOwner` is not computed (unknown = 0). */
export function comprehensionFor(
  files: PatchMetrics['files'],
  diffLines: number,
): ReviewPacket['comprehension'] {
  return {
    estimatedReadMinutes: Math.max(1, Math.ceil(diffLines / 200)),
    filesWithoutTests: files.filter(
      (file) => !/(test|spec|__tests__|e2e)/i.test(file.path),
    ).length,
    modulesWithoutOwner: 0,
  };
}

/** Budget-vs-actual projection stored on the packet. */
export function slopActualFor(
  metrics: PatchMetrics,
  delta: { duplicationDeltaPercent: number | null; complexityDelta: number | null },
): ReviewPacket['slopActual'] {
  return {
    changedFiles: metrics.changedFiles,
    additions: metrics.additions,
    deletions: metrics.deletions,
    diffLines: metrics.diffLines,
    newDependencies: metrics.newDependencies,
    duplicationDeltaPercent: delta.duplicationDeltaPercent,
    complexityDelta: delta.complexityDelta,
  };
}

/** Gate decisions and review verdicts from the newest 50 events, newest first (max 10). */
export function decisionsFromEvents(
  events: WorkItemEvent[],
  limit = 10,
): ReviewPacket['decisions'] {
  const recent = events.slice(-50);
  const decisions: ReviewPacket['decisions'] = [];
  for (let index = recent.length - 1; index >= 0 && decisions.length < limit; index -= 1) {
    const event = recent[index];
    if (!event) continue;
    const payload = asRecord(event.payload);
    if (event.type === 'gate.decided') {
      const decision = typeof payload.decision === 'string' ? payload.decision : '';
      if (decision.length === 0) continue;
      decisions.push({
        at: event.createdAt ?? '',
        actor:
          typeof payload.actor === 'string' && payload.actor.length > 0
            ? payload.actor
            : (event.actor ?? ''),
        decision,
        reason:
          typeof payload.reason === 'string'
            ? payload.reason
            : typeof payload.feedback === 'string'
              ? payload.feedback
              : '',
        ref: `gate:${event.stage ?? 'unknown'}:${
          typeof payload.attempt === 'number' ? payload.attempt : 0
        }`,
      });
    } else if (event.type === 'review.verdict') {
      const decision = typeof payload.verdict === 'string' ? payload.verdict : '';
      if (decision.length === 0) continue;
      const findings = Array.isArray(payload.findings) ? payload.findings : [];
      const summaries = findings
        .map((finding) => asRecord(finding).summary)
        .filter((summary): summary is string => typeof summary === 'string')
        .slice(0, 2);
      decisions.push({
        at: event.createdAt ?? '',
        actor: event.actor ?? '',
        decision,
        reason: summaries.join('; ').slice(0, 300),
        ref: `review:${event.stage ?? 'unknown'}:${
          typeof payload.reviewer === 'string' ? payload.reviewer : 'committee'
        }`,
      });
    }
  }
  return decisions;
}

/** Local files under `runs/<id>/artifacts`, recursively, deterministic order. */
async function localArtifactFiles(root: string, depth = 0): Promise<string[]> {
  if (depth > 3) return [];
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch {
    return [];
  }
  entries.sort((left, right) => left.name.localeCompare(right.name));
  const files: string[] = [];
  for (const entry of entries) {
    const full = join(root, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await localArtifactFiles(full, depth + 1)));
    } else if (entry.isFile()) {
      files.push(full);
    }
    if (files.length >= 64) break;
  }
  return files;
}

/**
 * Proof artifacts for a run: the run row's artifact metadata plus files in
 * `runs/<id>/artifacts`. Local files get a sha256; every record is bound to the commit.
 * Missing run rows / directories yield an empty list, never a failure.
 */
export async function proofArtifactsFor(
  patchRunId: string | null,
  definitionCommit?: string,
): Promise<ReviewPacket['proofArtifacts']> {
  if (!patchRunId) return [];
  const artifacts: ReviewPacket['proofArtifacts'] = [];
  const seen = new Set<string>();
  const commit = definitionCommit;

  try {
    const run = await getRun(patchRunId);
    const rows = Array.isArray(run?.artifacts) ? run.artifacts : [];
    for (const row of rows) {
      const record = asRecord(row);
      const path = typeof record.path === 'string' ? record.path : null;
      if (!path) continue;
      const key = path.replace(/^artifacts\//, '');
      if (seen.has(key)) continue;
      seen.add(key);
      artifacts.push({
        kind: classifyProofArtifact(path),
        path,
        label: path.split('/').pop() ?? path,
        ...(commit ? { commit } : {}),
        ...(typeof record.sha256 === 'string' && record.sha256.length > 0
          ? { hash: record.sha256 }
          : {}),
      });
      if (artifacts.length >= 20) return artifacts;
    }
  } catch {
    // No DB / run row: fall through to the local directory.
  }

  const root = artifactsDir(loadConfig().runsDir, patchRunId);
  for (const full of await localArtifactFiles(root)) {
    const name = full.slice(root.length + 1).replaceAll('\\', '/');
    if (seen.has(name)) continue;
    seen.add(name);
    let hash: string | undefined;
    try {
      hash = createHash('sha256').update(await readFile(full)).digest('hex');
    } catch {
      hash = undefined;
    }
    artifacts.push({
      kind: classifyProofArtifact(name),
      path: `artifacts/${name}`,
      label: name.split('/').pop() ?? name,
      ...(commit ? { commit } : {}),
      ...(hash ? { hash } : {}),
    });
    if (artifacts.length >= 20) break;
  }
  return artifacts;
}

function packetFromPayload(
  payload: Record<string, unknown>,
  fallback: {
    riskTier: RiskTier;
    intent: string;
    slopBudget: SlopBudget;
    standards: QualityStandards;
  },
): ReviewPacket {
  const diffStats = asRecord(payload.diffStats);
  const changedFiles = asNumber(payload.changedFiles);
  const additions = asNumber(diffStats.additions);
  const deletions = asNumber(diffStats.deletions);
  const storedActual = asRecord(payload.slopActual);
  const blastRadius = asRecord(payload.blastRadius);
  const comprehension = asRecord(payload.comprehension);
  const storedTest = asRecord(payload.testChangeReview);
  const storedDependencies = asRecord(payload.dependencies);
  const storedEvaluation = asRecord(storedDependencies.evaluation);
  const storedAdded = dependencyChanges(storedDependencies.added);
  const storedRemoved = dependencyChanges(storedDependencies.removed);
  const testStatus =
    storedTest.status === 'not_required' ||
    storedTest.status === 'pending' ||
    storedTest.status === 'approved' ||
    storedTest.status === 'waived'
      ? storedTest.status
      : 'not_required';
  const dependencyStatus =
    storedDependencies.status === 'pass' ||
    storedDependencies.status === 'violations' ||
    storedDependencies.status === 'waived' ||
    storedDependencies.status === 'unknown'
      ? storedDependencies.status
      : 'unknown';
  const criteria: AcceptanceCriterionResult[] = Array.isArray(payload.acceptanceCriteria)
    ? payload.acceptanceCriteria.flatMap((entry) => {
        const record = asRecord(entry);
        const criterion = asRecord(record.criterion);
        if (typeof criterion.id !== 'string' || criterion.id.length === 0) return [];
        const status =
          record.status === 'pass' || record.status === 'fail' || record.status === 'missing'
            ? record.status
            : 'missing';
        return [
          {
            criterion: {
              id: criterion.id,
              title: typeof criterion.title === 'string' ? criterion.title : criterion.id,
              required: criterion.required !== false,
            },
            status,
          },
        ];
      })
    : [];
  return {
    riskTier:
      payload.riskTier === 'low' || payload.riskTier === 'medium' || payload.riskTier === 'high'
        ? payload.riskTier
        : fallback.riskTier,
    intent: typeof payload.intent === 'string' ? payload.intent : fallback.intent,
    planRef: typeof payload.planRef === 'string' ? payload.planRef : null,
    changedFiles,
    diffStats: { additions, deletions },
    assertions: Array.isArray(payload.assertions)
      ? payload.assertions
          .filter((entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null)
          .map((entry) => ({
            id: typeof entry.id === 'string' ? entry.id : '',
            status: typeof entry.status === 'string' ? entry.status : '',
            evidence: typeof entry.evidence === 'string' ? entry.evidence : '',
          }))
          .filter((entry) => entry.id.length > 0)
      : [],
    architectureImpact: asStringArray(payload.architectureImpact),
    openQuestions: asStringArray(payload.openQuestions),
    reviewerChecklist: Array.isArray(payload.reviewerChecklist)
      ? asStringArray(payload.reviewerChecklist)
      : [...REVIEWER_CHECKLIST],
    slopBudget: parseSlopBudget(payload.slopBudget, fallback.slopBudget),
    slopActual: {
      changedFiles: asNumber(storedActual.changedFiles, changedFiles),
      additions: asNumber(storedActual.additions, additions),
      deletions: asNumber(storedActual.deletions, deletions),
      diffLines: asNumber(storedActual.diffLines, additions + deletions),
      newDependencies: asNumber(storedActual.newDependencies),
      duplicationDeltaPercent: asNullableNumber(storedActual.duplicationDeltaPercent),
      complexityDelta: asNullableNumber(storedActual.complexityDelta),
    },
    slopStatus:
      payload.slopStatus === 'pass' ||
      payload.slopStatus === 'exceeded' ||
      payload.slopStatus === 'unknown'
        ? payload.slopStatus
        : 'unknown',
    blastRadius: {
      paths: asStringArray(blastRadius.paths),
      highRiskPaths: asStringArray(blastRadius.highRiskPaths),
      publicApiChanges: asNumber(blastRadius.publicApiChanges),
      schemaChanges: asNumber(blastRadius.schemaChanges),
    },
    standards: parseStandards(payload.standards, fallback.standards),
    proofArtifacts: (Array.isArray(payload.proofArtifacts) ? payload.proofArtifacts : [])
      .map(asRecord)
      .filter((entry) => typeof entry.path === 'string' && entry.path.length > 0)
      .map((entry) => ({
        kind: isProofKindName(entry.kind) ? entry.kind : 'file',
        path: entry.path as string,
        label: typeof entry.label === 'string' ? entry.label : '',
        ...(typeof entry.commit === 'string' ? { commit: entry.commit } : {}),
        ...(typeof entry.hash === 'string' ? { hash: entry.hash } : {}),
      })),
    readFirst: (Array.isArray(payload.readFirst) ? payload.readFirst : [])
      .map(asRecord)
      .filter((entry) => typeof entry.path === 'string' && entry.path.length > 0)
      .map((entry) => ({
        path: entry.path as string,
        why: typeof entry.why === 'string' ? entry.why : '',
      })),
    decisions: (Array.isArray(payload.decisions) ? payload.decisions : [])
      .map(asRecord)
      .filter((entry) => typeof entry.decision === 'string' && entry.decision.length > 0)
      .map((entry) => ({
        at: typeof entry.at === 'string' ? entry.at : '',
        actor: typeof entry.actor === 'string' ? entry.actor : '',
        decision: entry.decision as string,
        reason: typeof entry.reason === 'string' ? entry.reason : '',
        ...(typeof entry.ref === 'string' ? { ref: entry.ref } : {}),
      })),
    reviewerRoles: asStringArray(payload.reviewerRoles),
    comprehension: {
      estimatedReadMinutes: Math.max(
        1,
        asNumber(
          comprehension.estimatedReadMinutes,
          Math.max(1, Math.ceil((additions + deletions) / 200)),
        ),
      ),
      filesWithoutTests: asNumber(comprehension.filesWithoutTests),
      modulesWithoutOwner: asNumber(comprehension.modulesWithoutOwner),
    },
    contextPackRef: typeof payload.contextPackRef === 'string' ? payload.contextPackRef : null,
    testChangeReview: {
      required: storedTest.required === true,
      status: testStatus,
      testFiles: asStringArray(storedTest.testFiles),
      deletedAssertions: asNumber(storedTest.deletedAssertions),
      owner: typeof storedTest.owner === 'string' ? storedTest.owner : null,
      reason: typeof storedTest.reason === 'string' ? storedTest.reason : 'no_test_changes',
    },
    dependencies: {
      status: dependencyStatus,
      added: storedAdded,
      removed: storedRemoved,
      evaluation: {
        status:
          storedEvaluation.status === 'pass' ||
          storedEvaluation.status === 'violations' ||
          storedEvaluation.status === 'unknown'
            ? storedEvaluation.status
            : storedAdded.length > 0
              ? 'unknown'
              : 'pass',
        added: storedAdded,
        removed: storedRemoved,
        violations: Array.isArray(storedEvaluation.violations)
          ? storedEvaluation.violations.flatMap((entry) => {
              const record = asRecord(entry);
              if (typeof record.package !== 'string' || record.package.length === 0) return [];
              const reason = record.reason;
              if (typeof reason !== 'string') return [];
              return [
                {
                  package: record.package,
                  reason: reason as DependencyEvaluation['violations'][number]['reason'],
                  ...(typeof record.detail === 'string' ? { detail: record.detail } : {}),
                },
              ];
            })
          : [],
        missingEvidence: asStringArray(storedEvaluation.missingEvidence),
      },
    },
    acceptanceCriteria: criteria,
    attestation: isAttestationShape(payload.attestation) ? payload.attestation : null,
  };
}

/**
 * Deterministic review packet (change `harden-factory-quality`, task 5.1; extended to v2 by
 * `add-anti-slop-budgets-and-proof`, task 2.1).
 *
 * Assembled from plan metadata, validation evidence, the captured patch and run artifacts —
 * never model prose. Idempotent per (item, stage, attempt): a retried stage returns the
 * existing packet instead of appending duplicate `review.packet` / slop events. A missing
 * patch yields zero metrics and an `unknown` budget status; the activity never fails because
 * the run directory was cleaned or the patch is absent.
 */
export async function recordReviewPacket(args: {
  workItemId: string;
  /** Stage the packet belongs to; used with `attempt` for idempotency. */
  stage?: string;
  /** Stage attempt the packet belongs to. */
  attempt?: number;
  riskTier: RiskTier;
  intent: string;
  planRef?: string | null;
  patchRunId?: string | null;
  architectureImpact?: string[];
  openQuestions?: string[];
  reviewerChecklist?: string[];
  /** Resolved budget for `riskTier`; defaults to the shipped tier budget. */
  slopBudget?: SlopBudget;
  /** Governance high-risk globs used for blast radius and reviewer roles. */
  highRiskPaths?: string[];
  /** Stable context-pack reference; recorded so the UI can link the pack. */
  contextPackRef?: string | null;
  /** Definition commit proof artifacts are bound to. */
  definitionCommit?: string;
  /** Resolved public-API/schema caps; defaults to the shipped standards. */
  standards?: QualityStandards;
  /** Contract acceptance criteria for the packet projection (OpenSpec `add-pr-evidence-gates`). */
  acceptanceCriteria?: AcceptanceCriterion[];
  /** Resolved dependency policy; defaults to the shipped policy. */
  dependencyPolicy?: DependencyPolicy;
}): Promise<ReviewPacket> {
  const sql = getSql();
  const workItem = await getWorkItem(sql, args.workItemId);
  if (!workItem) throw new Error(`work item ${args.workItemId} does not exist`);

  const events = await listWorkItemEvents(sql, args.workItemId, 1000);
  const budget = args.slopBudget ?? DEFAULT_SLOP_BUDGETS[args.riskTier];
  const standardsConfig = args.standards ?? DEFAULT_QUALITY_STANDARDS;
  const existing = events.find(
    (event) =>
      event.type === 'review.packet' &&
      (args.stage === undefined || event.stage === args.stage) &&
      (args.attempt === undefined || event.payload?.attempt === args.attempt),
  );
  if (existing) {
    return packetFromPayload(existing.payload, {
      riskTier: args.riskTier,
      intent: args.intent,
      slopBudget: budget,
      standards: standardsConfig,
    });
  }

  let metrics: PatchMetrics = parsePatchMetrics('');
  let patchExists = false;
  if (args.patchRunId) {
    try {
      const patch = await readFile(patchPath(loadConfig().runsDir, args.patchRunId), 'utf8');
      if (typeof patch === 'string' && patch.trim().length > 0) {
        metrics = parsePatchMetrics(patch);
        patchExists = true;
      }
    } catch {
      // Missing/cleaned run directory: the packet still describes the evidence and plan.
    }
  }

  const deltas = slopMetricsFromEvents(events);
  const slopActual = slopActualFor(metrics, deltas);
  const evaluation = evaluateSlopBudget(slopActual, budget);
  const blastRadius = blastRadiusFor(metrics, args.highRiskPaths ?? []);
  const standards = standardsFor(blastRadius, standardsConfig);
  const proofArtifacts = await proofArtifactsFor(args.patchRunId ?? null, args.definitionCommit);
  const readFirst = buildReadFirst(metrics.files, blastRadius.highRiskPaths);
  const decisions = decisionsFromEvents(events);
  const reviewerRoles = reviewerRolesFor({
    architectureImpact: args.architectureImpact ?? [],
    highRiskPaths: blastRadius.highRiskPaths,
    paths: blastRadius.paths,
  });
  const comprehension = comprehensionFor(metrics.files, metrics.diffLines);
  const testChangeReview = testChangeReviewFromEvents(events);
  const dependencies = dependenciesFromEvents(
    events,
    args.dependencyPolicy ?? DEFAULT_DEPENDENCY_POLICY,
  );
  const acceptanceCriteria = acceptanceCriteriaFromEvents(
    events,
    args.acceptanceCriteria ?? [],
  );
  const attestation = attestationFromEvents(events);

  const packet: ReviewPacket = {
    riskTier: args.riskTier,
    intent: args.intent,
    planRef: args.planRef ?? null,
    changedFiles: metrics.changedFiles,
    diffStats: { additions: metrics.additions, deletions: metrics.deletions },
    assertions: assertionsFromWorkItemEvents(events),
    architectureImpact: args.architectureImpact ?? [],
    openQuestions: args.openQuestions ?? [],
    reviewerChecklist: args.reviewerChecklist ?? [...REVIEWER_CHECKLIST],
    slopBudget: budget,
    slopActual,
    slopStatus: evaluation.status,
    blastRadius,
    standards,
    proofArtifacts,
    readFirst,
    decisions,
    reviewerRoles,
    comprehension,
    contextPackRef: args.contextPackRef ?? null,
    testChangeReview,
    dependencies,
    acceptanceCriteria,
    attestation,
  };

  const stage = args.stage ?? workItem.stage;

  // Deterministic slop measurement (task 1.3). Only a real patch produces metrics; the
  // events are written before the packet so the audit trail keeps its causal order.
  if (patchExists) {
    await appendWorkItemEvent(sql, {
      workItemId: args.workItemId,
      type: 'slop.measured',
      stage,
      actor: 'foreman',
      payload: {
        metrics: slopActual,
        budget,
        status: evaluation.status,
        overages: evaluation.overages,
        ...(args.attempt !== undefined ? { attempt: args.attempt } : {}),
      },
    });
    if (evaluation.status === 'exceeded') {
      await appendWorkItemEvent(sql, {
        workItemId: args.workItemId,
        type: 'slop.budget_exceeded',
        stage,
        actor: 'foreman',
        payload: {
          metrics: slopActual,
          budget,
          overages: evaluation.overages,
          riskTier: args.riskTier,
          ...(args.attempt !== undefined ? { attempt: args.attempt } : {}),
        },
      });
    }
  }

  // Standards guard (change `add-risk-aware-routing-and-standards`): recorded before the
  // packet so the audit trail keeps its causal order. Idempotent because an existing packet
  // returns above without appending anything.
  if (standards.status === 'exceeded') {
    await appendWorkItemEvent(sql, {
      workItemId: args.workItemId,
      type: 'standards.exceeded',
      stage,
      actor: 'foreman',
      payload: {
        standards,
        riskTier: args.riskTier,
        ...(args.attempt !== undefined ? { attempt: args.attempt } : {}),
      },
    });
  }

  await appendWorkItemEvent(sql, {
    workItemId: args.workItemId,
    type: 'review.packet',
    stage,
    actor: 'foreman',
    payload: {
      ...packet,
      ...(args.attempt !== undefined ? { attempt: args.attempt } : {}),
    },
  });

  return packet;
}

/**
 * Optional model-written review explainer (task 2.3): an executive summary and/or an HTML
 * page. Clearly separate from the deterministic packet — facts never come from this event.
 * Bounded and idempotent per (item, stage, attempt).
 */
export async function recordReviewExplainer(args: {
  workItemId: string;
  summary: string;
  html?: string;
  stage?: string;
  attempt?: number;
}): Promise<{ recorded: boolean }> {
  const sql = getSql();
  const workItem = await getWorkItem(sql, args.workItemId);
  if (!workItem) throw new Error(`work item ${args.workItemId} does not exist`);

  const stage = args.stage ?? workItem.stage;
  const summary = typeof args.summary === 'string' ? args.summary.trim().slice(0, 4000) : '';
  if (summary.length === 0) return { recorded: false };

  const events = await listWorkItemEvents(sql, args.workItemId, 1000);
  const existing = events.find(
    (event) =>
      event.type === 'review.explainer' &&
      event.stage === stage &&
      (args.attempt === undefined || event.payload?.attempt === args.attempt),
  );
  if (existing) return { recorded: false };

  await appendWorkItemEvent(sql, {
    workItemId: args.workItemId,
    type: 'review.explainer',
    stage,
    actor: 'foreman',
    payload: {
      summary,
      ...(typeof args.html === 'string' && args.html.trim().length > 0
        ? { html: args.html.slice(0, 20_000) }
        : {}),
      ...(args.attempt !== undefined ? { attempt: args.attempt } : {}),
    },
  });
  return { recorded: true };
}

/* ------------------------------------------------------- regression proof */

/**
 * Pre-patch proof status for a work item (change `harden-verification-and-review`).
 *
 * The forge records `regression.required` when the patch modifies a test file (an added test has
 * no pre-patch version and does not require proof). This activity reports whether a
 * `regression.evaluated` event with `ok: true` exists. The verify stage
 * uses it to stop a gate when the proof is missing; it never invents a result.
 */
export async function regressionStatusActivity(args: {
  workItemId: string;
}): Promise<{
  required: boolean;
  ok: boolean;
  testFiles: string[];
  command: string | null;
  baseRef: string | null;
  verdict: string | null;
}> {
  const events = await listWorkItemEvents(getSql(), args.workItemId, 1000);
  const required = [...events].reverse().find((event) => event.type === 'regression.required');
  if (!required) {
    return {
      required: false,
      ok: true,
      testFiles: [],
      command: null,
      baseRef: null,
      verdict: null,
    };
  }
  const evaluated = [...events].reverse().find((event) => event.type === 'regression.evaluated');
  const testFiles = Array.isArray(required.payload.testFiles)
    ? required.payload.testFiles.filter((file): file is string => typeof file === 'string')
    : [];
  return {
    required: true,
    ok: evaluated?.payload.ok === true,
    testFiles,
    command: typeof required.payload.command === 'string' ? required.payload.command : null,
    baseRef: typeof required.payload.baseRef === 'string' ? required.payload.baseRef : null,
    verdict: typeof evaluated?.payload.verdict === 'string' ? evaluated.payload.verdict : null,
  };
}

/* ------------------------------------------------- PR evidence (attestation) */

function validationEvidenceFromEvents(events: WorkItemEvent[]): ValidationEvidence[] {
  const event = newestEvent(events, 'validation.evidence');
  const raw = event?.payload?.checks;
  if (!Array.isArray(raw)) return [];
  const evidence: ValidationEvidence[] = [];
  for (const entry of raw) {
    const parsed = validationEvidenceSchema.safeParse(entry);
    if (parsed.success) evidence.push(parsed.data);
  }
  return evidence;
}

function criterionEvidenceFromEvents(events: WorkItemEvent[]): CriterionEvidence[] {
  const event = newestEvent(events, 'validation.evidence');
  const raw = event?.payload?.criteria;
  if (!Array.isArray(raw)) return [];
  const evidence: CriterionEvidence[] = [];
  for (const entry of raw) {
    const record = asRecord(entry);
    if (typeof record.criterionId !== 'string' || record.criterionId.length === 0) continue;
    if (record.status !== 'pass' && record.status !== 'fail') continue;
    evidence.push({
      criterionId: record.criterionId,
      status: record.status,
      ...(typeof record.detail === 'string' ? { detail: record.detail } : {}),
    });
  }
  return evidence;
}

/**
 * Test-change, dependency and acceptance-criteria status for a work item (OpenSpec
 * `add-pr-evidence-gates`). Pure read of the append-only events; the verify stage uses it to
 * stop a gate without trusting prose.
 */
export async function prEvidenceStatusActivity(args: {
  workItemId: string;
  acceptanceCriteria?: AcceptanceCriterion[];
  dependencyPolicy?: DependencyPolicy;
}): Promise<{
  testChange: ReviewPacket['testChangeReview'];
  dependencies: ReviewPacket['dependencies'];
  acceptance: AcceptanceProjection;
}> {
  const events = await listWorkItemEvents(getSql(), args.workItemId, 1000);
  return {
    testChange: testChangeReviewFromEvents(events),
    dependencies: dependenciesFromEvents(events, args.dependencyPolicy ?? DEFAULT_DEPENDENCY_POLICY),
    acceptance: evaluateAcceptanceCriteria(
      { acceptanceCriteria: args.acceptanceCriteria ?? [] },
      criterionEvidenceFromEvents(events),
    ),
  };
}

/** Records registry evidence reported by the verify run (age, Scorecard, CVEs). */
export async function recordDependencyReviewActivity(args: {
  workItemId: string;
  stage?: string;
  actor?: string;
  dependencies: DependencyEvidence[];
}): Promise<void> {
  if (args.dependencies.length === 0) return;
  await appendWorkItemEvent(getSql(), {
    workItemId: args.workItemId,
    type: 'dependency.review',
    stage: args.stage ?? 'verify',
    actor: args.actor ?? 'qa',
    payload: { dependencies: args.dependencies },
  });
}

/**
 * Builds and records the commit-bound evidence attestation (OpenSpec `add-pr-evidence-gates`).
 * Returns null when no `pr.commit` exists (nothing to bind) or the item is gone. The hash is
 * SHA-256 over the canonical payload; a later push makes the attestation stale by design.
 */
export async function recordEvidenceAttestation(args: {
  workItemId: string;
}): Promise<EvidenceAttestation | null> {
  const sql = getSql();
  const item = await getWorkItem(sql, args.workItemId);
  if (!item) return null;
  const events = await listWorkItemEvents(sql, args.workItemId, 1000);
  const commitEvent = newestEvent(events, 'pr.commit');
  const commit =
    typeof commitEvent?.payload?.commit === 'string' ? commitEvent.payload.commit : null;
  if (!commit) return null;

  const parsed = item.input.validationContract
    ? validationContractSchema.safeParse(item.input.validationContract)
    : null;
  const contract = parsed?.success ? parsed.data : null;
  const evidence = validationEvidenceFromEvents(events);
  const validation = contract
    ? evaluateValidationContract(contract, evidence)
    : { complete: true, missing: [] as string[] };
  const acceptance = contract
    ? evaluateAcceptanceCriteria(contract, criterionEvidenceFromEvents(events))
    : { complete: true, missing: [] as string[], criteria: [] };
  // An advisory contract (`enforce: false`) does not block the merge on missing evidence;
  // the attestation records the honest projection but treats advisory gaps as accepted.
  const enforced = contract?.enforce === true;
  const validationComplete = enforced ? validation.complete : true;
  const acceptanceComplete = enforced ? acceptance.complete : true;
  const testChange = testChangeReviewFromEvents(events);
  const dependencies = dependenciesFromEvents(
    events,
    resolveQualityConfig(item.input.quality).dependencies,
  );

  const waivers: EvidenceWaiver[] = [];
  for (const [type, kind] of [
    ['test.change_waived', 'test_change'],
    ['dependency.waived', 'dependency'],
  ] as const) {
    const event = activeWaiver(events, type);
    if (!event) continue;
    const owner = typeof event.payload.owner === 'string' ? event.payload.owner : event.actor ?? 'unknown';
    const reason = typeof event.payload.reason === 'string' ? event.payload.reason : '';
    waivers.push({
      kind,
      owner,
      reason,
      ...(typeof event.payload.expiresAt === 'string' ? { expiresAt: event.payload.expiresAt } : {}),
    });
  }

  const approvals: EvidenceApproval[] = events
    .filter((event) => event.type === 'gate.decided' && event.payload.automatic !== true)
    .map((event) => ({
      actor: event.actor ?? 'human',
      role: typeof event.payload.role === 'string' ? event.payload.role : 'reviewer',
      human: true,
      at: event.createdAt ?? '',
      commit,
    }));

  const findings: EvidenceFinding[] = [];
  const verdictEvent = newestEvent(events, 'review.verdict');
  const rawFindings = verdictEvent?.payload?.findings;
  if (Array.isArray(rawFindings)) {
    for (const entry of rawFindings) {
      const record = asRecord(entry);
      const summary = typeof record.summary === 'string' ? record.summary : null;
      if (!summary) continue;
      const severity =
        record.severity === 'blocker' || record.severity === 'warning' ? record.severity : 'info';
      findings.push({
        id: typeof record.id === 'string' && record.id.length > 0 ? record.id : summary,
        severity,
        disposition: record.disposition === 'fixed' || record.disposition === 'waived' || record.disposition === 'accepted'
          ? record.disposition
          : 'open',
      });
    }
  }

  const payload: EvidenceAttestationPayload = {
    version: 'v1alpha1',
    workItemId: args.workItemId,
    factory: item.factory,
    commit,
    definitionCommit: item.definitionCommit,
    createdAt: new Date().toISOString(),
    riskTier: (typeof item.input.riskTier === 'string'
      ? item.input.riskTier
      : 'low') as RiskTier,
    toolVersions: {
      node: process.versions.node,
      bun: process.versions.bun ?? 'unknown',
    },
    validation: { complete: validationComplete, missing: validation.missing },
    acceptance: { complete: acceptanceComplete, missing: acceptance.missing },
    testChange: testChange.status,
    dependencies: dependencies.status,
    waivers,
    approvals,
    findings,
  };
  const hash = createHash('sha256').update(attestationSubject(payload)).digest('hex');
  const attestation: EvidenceAttestation = { ...payload, hash };
  await appendWorkItemEvent(sql, {
    workItemId: args.workItemId,
    type: 'evidence.attestation',
    stage: 'verify',
    actor: 'qa',
    payload: attestation as unknown as Record<string, unknown>,
  });
  return attestation;
}

/**
 * Verifies the newest attestation against an expected commit. The merge queue calls this with
 * the branch head; a missing/stale/invalid attestation or incomplete evidence refuses merge.
 */
export async function verifyEvidenceAttestation(args: {
  workItemId: string;
  commit: string;
}): Promise<AttestationVerdict> {
  const events = await listWorkItemEvents(getSql(), args.workItemId, 1000);
  const attestation = attestationFromEvents(events);
  if (!attestation) return { ok: false, reason: 'attestation_missing' };
  const { hash, ...payload } = attestation;
  const expected = createHash('sha256').update(attestationSubject(payload)).digest('hex');
  return evaluateAttestation(attestation, args.commit, expected === hash);
}
