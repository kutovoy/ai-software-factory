import {
  evaluateAcceptanceCriteria,
  evaluateValidationContract,
  validationContractSchema,
  validationEvidenceSchema,
  type CriterionEvidence,
  type ForgeCheck,
  type ValidationEvidence,
  type ValidationProjection,
  type WorkItem,
  type WorkItemEvent,
} from '@factory/core';
import { validationIncomplete } from './errors';

/**
 * Validation-contract projection (spec `validation-contract`, roadmap item 1).
 *
 * The contract is persisted in `work_items.input.validationContract` at creation. Evidence
 * arrives from two append-only sources: the verify agent's `validation.evidence` event and
 * the forge's newest `checks.recorded` event. Everything here is a pure read of the read
 * model — no model call, no shell.
 */

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Parses the agent evidence array; malformed entries are dropped, never guessed. */
function parseEvidence(payload: Record<string, unknown> | undefined): ValidationEvidence[] {
  const raw = payload?.checks;
  if (!Array.isArray(raw)) return [];
  const evidence: ValidationEvidence[] = [];
  for (const entry of raw) {
    const parsed = validationEvidenceSchema.safeParse(entry);
    if (parsed.success) evidence.push(parsed.data);
  }
  return evidence;
}

/** Parses forge check runs (`{name, conclusion, status}`); unknown shapes are dropped. */
function parseForgeChecks(payload: Record<string, unknown> | undefined): ForgeCheck[] {
  const raw = payload?.checks;
  if (!Array.isArray(raw)) return [];
  const checks: ForgeCheck[] = [];
  for (const entry of raw) {
    const record = asRecord(entry);
    if (!record) continue;
    const name = record.name;
    if (typeof name !== 'string' || name.length === 0) continue;
    const conclusion = typeof record.conclusion === 'string' ? record.conclusion : undefined;
    const status = typeof record.status === 'string' ? record.status : undefined;
    checks.push({
      name,
      ...(conclusion !== undefined ? { conclusion } : {}),
      ...(status !== undefined ? { status } : {}),
    });
  }
  return checks;
}

/** Parses the verify agent's acceptance-criteria evidence; malformed entries are dropped. */
function parseCriteria(payload: Record<string, unknown> | undefined): CriterionEvidence[] {
  const raw = payload?.criteria;
  if (!Array.isArray(raw)) return [];
  const criteria: CriterionEvidence[] = [];
  for (const entry of raw) {
    const record = asRecord(entry);
    if (!record) continue;
    const criterionId = record.criterionId;
    const status = record.status;
    if (typeof criterionId !== 'string' || criterionId.length === 0) continue;
    if (status !== 'pass' && status !== 'fail') continue;
    criteria.push({
      criterionId,
      status,
      ...(typeof record.detail === 'string' ? { detail: record.detail } : {}),
    });
  }
  return criteria;
}

/** Newest unexpired waiver of `type`; expired waivers are ignored. */
function activeWaiver(events: WorkItemEvent[], type: string): boolean {
  const now = Date.now();
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type !== type) continue;
    const expiresAt = event.payload?.expiresAt;
    if (typeof expiresAt === 'string') {
      const at = Date.parse(expiresAt);
      if (Number.isFinite(at) && at <= now) continue;
    }
    return true;
  }
  return false;
}

/** True when an existing test/assertion change still lacks a human approval or waiver. */
function testChangePending(events: WorkItemEvent[]): boolean {
  const required = [...events].reverse().find((event) => event.type === 'test.change_review');
  if (!required) return false;
  if (activeWaiver(events, 'test.change_waived')) return false;
  return !events.some(
    (event) =>
      event.type === 'gate.decided' &&
      event.stage === 'verify' &&
      event.payload?.decision === 'approve' &&
      event.payload?.automatic !== true,
  );
}

/** Dependency violation summary from the newest `dependency.changed` event, if unwaived. */
function dependencyViolations(events: WorkItemEvent[]): string[] {
  const changed = [...events].reverse().find((event) => event.type === 'dependency.changed');
  if (!changed) return [];
  if (activeWaiver(events, 'dependency.waived')) return [];
  const evaluation = asRecord(changed.payload.evaluation);
  if (!evaluation || evaluation.status !== 'violations') return [];
  const raw = evaluation.violations;
  if (!Array.isArray(raw)) return ['dependency policy violations'];
  return raw.flatMap((entry) => {
    const record = asRecord(entry);
    if (!record || typeof record.package !== 'string') return [];
    return [`${record.package}:${typeof record.reason === 'string' ? record.reason : 'violation'}`];
  });
}

/** Newest event of `type` from the chronological event list. */
function newestEvent(events: WorkItemEvent[], type: string): WorkItemEvent | null {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    if (events[index].type === type) return events[index];
  }
  return null;
}

/**
 * Projects the persisted contract against the recorded evidence. Returns `null` when the
 * item carries no contract or the persisted value does not validate (e.g. written by an
 * older definition).
 */
export function projectValidation(
  item: WorkItem,
  events: WorkItemEvent[],
): ValidationProjection | null {
  const raw = item.input.validationContract;
  if (raw === undefined) return null;
  const parsed = validationContractSchema.safeParse(raw);
  if (!parsed.success) return null;

  const evidenceEvent = newestEvent(events, 'validation.evidence');
  const evidence = parseEvidence(evidenceEvent?.payload);

  const checksEvent = newestEvent(events, 'checks.recorded');
  const forgeChecks = parseForgeChecks(checksEvent?.payload);

  const contract = parsed.data;
  const projection = evaluateValidationContract(contract, evidence, forgeChecks);
  if ((contract.acceptanceCriteria ?? []).length === 0) return projection;
  return {
    ...projection,
    acceptance: evaluateAcceptanceCriteria(
      contract,
      parseCriteria(evidenceEvent?.payload),
    ),
  };
}

/**
 * Refuses a verify-gate approval while the contract is enforced and required evidence is
 * missing, or a dependency violation is unwaived. A projection-less item and an advisory
 * (`enforce: false`) contract never block on checks; a missing acceptance criterion is shown
 * to the human gate (an agent gate already refuses it) rather than silently approving.
 */
export function assertValidationComplete(item: WorkItem, events: WorkItemEvent[]): void {
  const projection = projectValidation(item, events);
  if (!projection) return;
  const missing: string[] = [];
  if (projection.contract.enforce && !projection.complete) missing.push(...projection.missing);
  if (projection.contract.enforce && projection.acceptance) {
    missing.push(...projection.acceptance.missing.map((id) => `criterion ${id}`));
  }
  missing.push(...dependencyViolations(events));
  if (missing.length > 0) throw validationIncomplete(item.id, missing);
}
