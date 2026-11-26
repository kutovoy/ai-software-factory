import {
  appendWorkItemEvent,
  createWorkItem,
  experimentFlagId,
  listWorkItemEvents,
  loadDefinition,
  newWorkItemId,
  resolveExperimentDefinition,
  resolveExperimentsConfig,
  type LoopStage,
  type MissionExperiment,
  type WorkItemVersion,
} from '@factory/core';
import { experimentBlocksGate, summarizeExperiment } from '@factory/evals';
import { getSql } from '../db';
import {
  disableBooleanFlag,
  ensureBooleanFlag,
  evaluateBooleanFlag,
  fliptFlagUrl,
  type ExperimentFlagResult,
  type FliptTarget,
} from '../experiments/flipt';
import { workItemWorkflowId } from '../types';

/**
 * Experiment flag activity (change `add-keycloak-sso-and-flipt-flags`, ADR-057).
 *
 * Runs once before the factory loop. It reads the definition, resolves the declared
 * `experiments` block, ensures a Flipt boolean flag, evaluates it for a stable entity id
 * and records `experiment.flag_created` / `experiment.flag_evaluated`. Every failure is
 * recorded as `experiment.failed` and reported as `null` — the loop continues without a
 * flag rather than pretending one exists.
 *
 * The entity id is the Keycloak `sub` of the work item's creator when present, otherwise
 * the creator's console user id, otherwise the work item id. It is never an email.
 *
 * Idempotent per (work item, flag): a replay reuses the recorded evidence and never appends
 * a duplicate event. Secrets are resolved by name at run time and never logged.
 */

const DEFAULT_API_URL = 'http://flipt:8080';
const DEFAULT_ENVIRONMENT = 'production';
const DEFAULT_NAMESPACE = 'factory';
const DEFAULT_API_TOKEN_SECRET = 'FLIPT_API_TOKEN';
const DAY_MS = 24 * 60 * 60 * 1000;

function asString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function flagFromEventPayload(payload: Record<string, unknown>): string | null {
  return asString(payload.flag);
}

/** Stable, non-PII unit id: Keycloak sub → creator id → work item id. */
async function resolveEntityId(workItemId: string): Promise<string> {
  const sql = getSql();
  const rows = (await sql`
    select coalesce(u.oidc_subject, w.created_by::text, w.id::text) as entity_id
    from work_items w
    left join users u on u.id = w.created_by
    where w.id = ${workItemId}
    limit 1
  `) as { entity_id: string | null }[];
  return rows[0]?.entity_id ?? workItemId;
}

export async function ensureExperimentFlagActivity(args: {
  workItemId: string;
  factory: string;
  factoryRoot: string;
  title: string;
  experiment?: MissionExperiment | null;
}): Promise<ExperimentFlagResult | null> {
  const { definition } = loadDefinition(args.factoryRoot);
  const config = resolveExperimentsConfig(definition?.manifest.experiments);
  if (!config) return null;

  const sql = getSql();
  const flag = args.experiment?.flag ?? experimentFlagId(config.flagPrefix, args.title);

  // `growthbook` stays accepted for old definitions but is no longer called. Record the
  // honest reason once; other legacy providers are metadata-only and stay silent.
  if (config.provider === 'growthbook') {
    const events = await listWorkItemEvents(sql, args.workItemId, 1000);
    const already = events.some(
      (event) =>
        event.type === 'experiment.failed' &&
        event.payload.reason === 'provider_not_supported' &&
        flagFromEventPayload(event.payload) === flag,
    );
    if (!already) {
      await appendWorkItemEvent(sql, {
        workItemId: args.workItemId,
        type: 'experiment.failed',
        stage: null,
        actor: 'foreman',
        payload: {
          provider: 'growthbook',
          flag,
          reason: 'provider_not_supported',
          message: 'GrowthBook was replaced by Flipt; this definition must migrate',
        },
      });
    }
    return null;
  }
  if (config.provider !== 'flipt') return null;

  const apiTokenSecret = config.apiKeySecret ?? DEFAULT_API_TOKEN_SECRET;
  const apiUrl = config.apiHost ?? process.env.FLIPT_API_URL ?? DEFAULT_API_URL;
  const namespace = config.project ?? process.env.FLIPT_NAMESPACE ?? DEFAULT_NAMESPACE;
  const environment =
    config.environment ?? process.env.FLIPT_ENVIRONMENT ?? DEFAULT_ENVIRONMENT;
  const apiToken = process.env[apiTokenSecret] ?? process.env[DEFAULT_API_TOKEN_SECRET];
  const publicUrl = process.env.FLIPT_PUBLIC_URL ?? 'http://localhost:3102';
  const featureUrl = fliptFlagUrl(publicUrl, namespace, flag);

  const events = await listWorkItemEvents(sql, args.workItemId, 1000);
  const createdEvent = events.find(
    (event) =>
      event.type === 'experiment.flag_created' && flagFromEventPayload(event.payload) === flag,
  );
  const evaluatedEvent = events.find(
    (event) =>
      event.type === 'experiment.flag_evaluated' && flagFromEventPayload(event.payload) === flag,
  );

  // Replay: the evidence already exists. Return it without another provider round-trip or
  // a duplicate event.
  if (createdEvent && evaluatedEvent) {
    return {
      provider: 'flipt',
      flag,
      apiHost: asString(createdEvent.payload.apiHost) ?? apiUrl,
      project: asString(createdEvent.payload.project) ?? namespace,
      environment: asString(createdEvent.payload.environment) ?? environment,
      created: createdEvent.payload.created === true,
      enabled: evaluatedEvent.payload.enabled === true,
      value:
        typeof evaluatedEvent.payload.value === 'boolean' ? evaluatedEvent.payload.value : null,
      featureUrl,
    };
  }

  const fail = async (payload: Record<string, unknown>): Promise<null> => {
    await appendWorkItemEvent(sql, {
      workItemId: args.workItemId,
      type: 'experiment.failed',
      stage: null,
      actor: 'foreman',
      payload: { provider: 'flipt', flag, ...payload },
    });
    return null;
  };

  // A declared provider with an unresolvable token is an honest failure, not a flag.
  if (!apiToken) return await fail({ reason: 'secret_missing', secret: apiTokenSecret });

  const target: FliptTarget = { apiUrl, apiToken, namespace, environment };

  let ensured: ExperimentFlagResult;
  try {
    ensured = await ensureBooleanFlag(target, {
      flag,
      description: `Factory experiment for ${args.title}`.slice(0, 1000),
      enabled: true,
    });
  } catch (error) {
    return await fail({ reason: 'provider_error', message: errorMessage(error) });
  }

  const entityId = await resolveEntityId(args.workItemId);
  let value: boolean | null = ensured.value;
  let found = ensured.value !== null;
  try {
    let evaluation = await evaluateBooleanFlag(target, { flag, entityId });
    // Flipt evaluates synchronously, but a just-created flag can race the read model.
    for (let attempt = 0; attempt < 5 && !evaluation.found; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      evaluation = await evaluateBooleanFlag(target, { flag, entityId });
    }
    found = evaluation.found;
    value = evaluation.found ? evaluation.value : null;
  } catch (error) {
    return await fail({ reason: 'provider_error', message: errorMessage(error) });
  }

  const cleanupAfterDays = args.experiment?.cleanupAfterDays;
  const cleanupDueAt =
    typeof cleanupAfterDays === 'number' && cleanupAfterDays > 0
      ? new Date(Date.now() + cleanupAfterDays * DAY_MS).toISOString()
      : null;

  if (!createdEvent) {
    await appendWorkItemEvent(sql, {
      workItemId: args.workItemId,
      type: 'experiment.flag_created',
      stage: null,
      actor: 'foreman',
      payload: {
        provider: 'flipt',
        flag,
        apiHost: apiUrl,
        project: namespace,
        namespace,
        environment,
        created: ensured.created,
        cleanupDueAt,
      },
    });
  }

  if (!evaluatedEvent) {
    await appendWorkItemEvent(sql, {
      workItemId: args.workItemId,
      type: 'experiment.flag_evaluated',
      stage: null,
      actor: 'foreman',
      payload: {
        provider: 'flipt',
        flag,
        value,
        found,
        enabled: ensured.enabled,
        environment,
        entityId,
      },
    });
  }

  return {
    provider: 'flipt',
    flag,
    apiHost: apiUrl,
    project: namespace,
    environment,
    created: createdEvent ? createdEvent.payload.created === true : ensured.created,
    enabled: ensured.enabled,
    value,
    featureUrl,
  };
}

/* ---------------------------------------------------- outcomes and cleanup */

function newestEvent(
  events: Awaited<ReturnType<typeof listWorkItemEvents>>,
  type: string,
  flag?: string,
): (typeof events)[number] | undefined {
  return [...events]
    .reverse()
    .find(
      (event) =>
        event.type === type &&
        (flag === undefined || event.payload.flag === flag),
    );
}

/**
 * Deterministic experiment result at a gate (change `add-experiment-outcomes-and-cleanup`).
 *
 * Reads the flag's exposures/outcomes, resolves the definition (variants, metric, sample,
 * guardrail) and records `experiment.result`. Idempotent for the same signature: a replay
 * does not append a duplicate result. Returns `blocked` when the sample is insufficient or
 * a guardrail is breached; the workflow then refuses an agent approval.
 */
export async function evaluateExperimentActivity(args: {
  workItemId: string;
  factory: string;
  factoryRoot: string;
  experiment?: MissionExperiment | null;
  stage?: string | null;
}): Promise<{
  summary: ReturnType<typeof summarizeExperiment>;
  blocked: boolean;
  reason: string | null;
} | null> {
  // Flag lifecycle and experiment outcomes are different things. A factory-level flag
  // (no mission `experiment` record) is evaluated and carried into the PR, but it is not an
  // A/B test: with no declared sample/guardrail, a gate must not invent one and block.
  if (!args.experiment) return null;

  const { definition } = loadDefinition(args.factoryRoot);
  const config = resolveExperimentsConfig(definition?.manifest.experiments);
  if (!config || config.provider !== 'flipt') return null;

  const sql = getSql();
  const events = await listWorkItemEvents(sql, args.workItemId, 1000);
  const created = newestEvent(events, 'experiment.flag_created');
  const flag = asString(created?.payload.flag);
  if (!flag) return null;

  const resolved = resolveExperimentDefinition(args.experiment ?? null, flag);
  const exposureEvents = events.filter(
    (event) => event.type === 'experiment.exposure' && event.payload.flag === flag,
  );
  const outcomeEvents = events.filter(
    (event) => event.type === 'experiment.outcome' && event.payload.flag === flag,
  );

  const exposuresByVariant: Record<string, number> = {};
  for (const event of exposureEvents) {
    const variant = asString(event.payload.variant);
    if (!variant) continue;
    exposuresByVariant[variant] = (exposuresByVariant[variant] ?? 0) + 1;
  }

  const successMetric = resolved.successMetric;
  const successOutcomes = outcomeEvents.filter(
    (event) => event.payload.metric === successMetric,
  );
  const outcomesFor = successOutcomes.length > 0 ? successOutcomes : outcomeEvents;
  const values = outcomesFor
    .map((event) => event.payload.value)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  const metricType: 'conversion' | 'continuous' =
    values.length > 0 && values.every((value) => value === 0 || value === 1)
      ? 'conversion'
      : 'continuous';

  const outcomesByVariant: Record<string, number[]> = {};
  for (const event of outcomesFor) {
    const variant = asString(event.payload.variant);
    const value = event.payload.value;
    if (!variant || typeof value !== 'number' || !Number.isFinite(value)) continue;
    (outcomesByVariant[variant] ??= []).push(value);
  }

  const guardrailByVariant: Record<string, number[]> = {};
  if (resolved.guardrail) {
    for (const event of outcomeEvents) {
      if (event.payload.metric !== resolved.guardrail.metric) continue;
      const variant = asString(event.payload.variant);
      const value = event.payload.value;
      if (!variant || typeof value !== 'number' || !Number.isFinite(value)) continue;
      (guardrailByVariant[variant] ??= []).push(value);
    }
  }

  const summary = summarizeExperiment({
    flag,
    variants: resolved.variants,
    metricType,
    minSample: resolved.minSample,
    exposuresByVariant,
    outcomesByVariant,
    guardrail: resolved.guardrail,
    guardrailByVariant,
    guardrailAdvisory: resolved.guardrailAdvisory,
  });

  const signature = [
    summary.sampleStatus,
    summary.variants.map((variant) => variant.exposures).join(','),
    summary.pValue === null ? 'null' : summary.pValue.toFixed(6),
    summary.guardrail?.status ?? 'none',
  ].join('|');

  const existing = newestEvent(events, 'experiment.result', flag);
  if (existing?.payload.signature !== signature) {
    await appendWorkItemEvent(sql, {
      workItemId: args.workItemId,
      type: 'experiment.result',
      stage: args.stage ?? null,
      actor: 'foreman',
      payload: { ...summary, signature },
    });
  }

  const blocked = experimentBlocksGate(summary);
  return {
    summary,
    blocked,
    reason: blocked ? summary.note ?? 'experiment is not ready' : null,
  };
}

/**
 * Cleanup for a due experiment (change `add-experiment-outcomes-and-cleanup`).
 *
 * Disables the Flipt flag, records `experiment.cleanup_due` and `experiment.cleaned`, and
 * returns the prompt for a removal work item. Idempotent: a second call reuses the recorded
 * evidence and does not disable twice.
 */
export async function cleanupExperimentActivity(args: {
  workItemId: string;
  factory: string;
  factoryRoot: string;
  experiment?: MissionExperiment | null;
}): Promise<{ flag: string; title: string; prompt: string; disabled: boolean } | null> {
  const { definition } = loadDefinition(args.factoryRoot);
  const config = resolveExperimentsConfig(definition?.manifest.experiments);
  if (!config || config.provider !== 'flipt') return null;

  const sql = getSql();
  const events = await listWorkItemEvents(sql, args.workItemId, 1000);
  const created = newestEvent(events, 'experiment.flag_created');
  const flag = asString(created?.payload.flag);
  if (!flag) return null;

  const resolved = resolveExperimentDefinition(args.experiment ?? null, flag);
  const dueAt =
    asString(created?.payload.cleanupDueAt) ??
    (resolved.cleanupAfterDays
      ? new Date(Date.now() + resolved.cleanupAfterDays * DAY_MS).toISOString()
      : null);
  if (!dueAt || Date.parse(dueAt) > Date.now()) return null;

  const cleaned = newestEvent(events, 'experiment.cleaned', flag);
  if (cleaned) {
    return {
      flag,
      title: `Remove experiment flag ${flag}`,
      prompt: `Remove the experiment flag ${flag} from the code and Flipt.`,
      disabled: cleaned.payload.disabled === true,
    };
  }

  if (!newestEvent(events, 'experiment.cleanup_due', flag)) {
    await appendWorkItemEvent(sql, {
      workItemId: args.workItemId,
      type: 'experiment.cleanup_due',
      stage: null,
      actor: 'foreman',
      payload: { flag, dueAt },
    });
  }

  const apiToken = process.env[config.apiKeySecret ?? DEFAULT_API_TOKEN_SECRET] ??
    process.env[DEFAULT_API_TOKEN_SECRET];
  let disabled = false;
  if (apiToken) {
    const target: FliptTarget = {
      apiUrl: config.apiHost ?? process.env.FLIPT_API_URL ?? DEFAULT_API_URL,
      apiToken,
      namespace: config.project ?? process.env.FLIPT_NAMESPACE ?? DEFAULT_NAMESPACE,
      environment: config.environment ?? process.env.FLIPT_ENVIRONMENT ?? DEFAULT_ENVIRONMENT,
    };
    try {
      disabled = await disableBooleanFlag(target, { flag });
    } catch {
      disabled = false;
    }
  }

  await appendWorkItemEvent(sql, {
    workItemId: args.workItemId,
    type: 'experiment.cleaned',
    stage: null,
    actor: 'foreman',
    payload: {
      flag,
      archivedAt: new Date().toISOString(),
      disabled,
      workItemId: null,
      note: disabled ? null : 'flag could not be disabled; removal work item still opened',
    },
  });

  return {
    flag,
    title: `Remove experiment flag ${flag}`,
    prompt: `Remove the experiment flag ${flag} from the code and Flipt. Update tests, docs and any references, and confirm the flag is gone.`,
    disabled,
  };
}

/**
 * Creates the removal work item for a cleaned flag. The workflow starts the child
 * `FactoryWorkflow` with its own stage graph/gates, so the removal is real work, not a row.
 */
export async function createExperimentCleanupWorkItemActivity(args: {
  factory: string;
  factoryId?: string | null;
  title: string;
  flag: string;
  prompt: string;
  definitionCommit: string;
  definitionDirty?: boolean;
  definitionVersion?: WorkItemVersion;
  stage: LoopStage;
  stageGraph: string[];
  gates: Record<string, string>;
  mergePolicy: string;
}): Promise<{ workItemId: string; workflowId: string; title: string }> {
  const workItemId = newWorkItemId();
  const workflowId = workItemWorkflowId(workItemId);
  await createWorkItem(getSql(), {
    id: workItemId,
    factory: args.factory,
    ...(args.factoryId ? { factoryId: args.factoryId } : {}),
    type: 'task',
    source: 'api',
    sourceRef: { experimentCleanup: args.flag },
    title: args.title,
    stage: args.stage,
    definitionCommit: args.definitionCommit,
    definitionDirty: args.definitionDirty ?? false,
    definitionVersion: args.definitionVersion ?? 'stable',
    workflowId,
    input: {
      stageGraph: args.stageGraph,
      gates: args.gates,
      mergePolicy: args.mergePolicy,
      prompt: args.prompt,
      experimentCleanup: args.flag,
    },
  });
  return { workItemId, workflowId, title: args.title };
}
