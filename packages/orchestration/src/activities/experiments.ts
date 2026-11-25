import {
  appendWorkItemEvent,
  experimentFlagId,
  listWorkItemEvents,
  loadDefinition,
  resolveExperimentsConfig,
  type MissionExperiment,
} from '@factory/core';
import { getSql } from '../db';
import {
  ensureFeatureFlag,
  evaluateFeatureFlag,
  growthBookFeatureUrl,
  type ExperimentFlagResult,
} from '../experiments/growthbook';

/**
 * Experiment flag activity (change `add-growthbook-experiments`).
 *
 * Runs once before the factory loop. It reads the definition, resolves the declared
 * `experiments` block, ensures a GrowthBook boolean flag, evaluates it through the SDK
 * payload and records `experiment.flag_created` / `experiment.flag_evaluated`. Every
 * failure is recorded as `experiment.failed` and reported as `null` — the loop continues
 * without a flag rather than pretending one exists.
 *
 * Idempotent per (work item, flag): a replay reuses the recorded evidence and never appends
 * a duplicate event. Secrets are resolved by name at run time and never logged.
 */

const DEFAULT_API_HOST = 'http://growthbook:3100';
const DEFAULT_ENVIRONMENT = 'production';
const DEFAULT_OWNER = 'admin@factory.local';
const DEFAULT_API_KEY_SECRET = 'GROWTHBOOK_API_KEY';
const DEFAULT_SDK_KEY_SECRET = 'GROWTHBOOK_SDK_KEY';
const DEFAULT_PROJECT_ENV = 'GROWTHBOOK_PROJECT';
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

export async function ensureExperimentFlagActivity(args: {
  workItemId: string;
  factory: string;
  factoryRoot: string;
  title: string;
  experiment?: MissionExperiment | null;
}): Promise<ExperimentFlagResult | null> {
  const { definition } = loadDefinition(args.factoryRoot);
  const config = resolveExperimentsConfig(definition?.manifest.experiments);
  if (!config || config.provider !== 'growthbook') return null;

  const flag = args.experiment?.flag ?? experimentFlagId(config.flagPrefix, args.title);
  const sql = getSql();

  const apiKeySecret = config.apiKeySecret ?? DEFAULT_API_KEY_SECRET;
  const clientKeySecret = config.projectKeySecret ?? DEFAULT_SDK_KEY_SECRET;
  const apiHost = config.apiHost ?? process.env.GROWTHBOOK_API_HOST ?? DEFAULT_API_HOST;
  const project = config.project ?? process.env.GROWTHBOOK_PROJECT;
  const environment =
    config.environment ?? process.env.GROWTHBOOK_ENVIRONMENT ?? DEFAULT_ENVIRONMENT;
  const owner = config.owner ?? process.env.GROWTHBOOK_OWNER ?? DEFAULT_OWNER;
  const apiKey = process.env[apiKeySecret];
  const clientKey = process.env[clientKeySecret];
  const featureUrl = growthBookFeatureUrl(apiHost, flag);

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
      provider: 'growthbook',
      flag,
      apiHost: asString(createdEvent.payload.apiHost) ?? apiHost,
      project: asString(createdEvent.payload.project) ?? project ?? '',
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
      payload: { provider: 'growthbook', flag, ...payload },
    });
    return null;
  };

  // A declared provider with an unresolvable secret is an honest failure, not a flag.
  if (!apiKey) return await fail({ reason: 'secret_missing', secret: apiKeySecret });
  if (!project) return await fail({ reason: 'secret_missing', secret: DEFAULT_PROJECT_ENV });
  if (!clientKey) return await fail({ reason: 'secret_missing', secret: clientKeySecret });

  const target = { apiHost, apiKey, project, environment, owner, clientKey };

  let ensured: ExperimentFlagResult;
  try {
    ensured = await ensureFeatureFlag(target, {
      flag,
      description: `Factory experiment for ${args.title}`.slice(0, 1000),
      enabled: true,
    });
  } catch (error) {
    return await fail({ reason: 'provider_error', message: errorMessage(error) });
  }

  let value: boolean | null = ensured.value;
  let found = ensured.value !== null;
  try {
    // The SDK payload is cached and rebuilds asynchronously after a feature change; poll
    // briefly so a flag created milliseconds ago is not reported as missing.
    let evaluation = await evaluateFeatureFlag(target, { flag });
    for (let attempt = 0; attempt < 10 && !evaluation.found; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 500));
      evaluation = await evaluateFeatureFlag(target, { flag });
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
        provider: 'growthbook',
        flag,
        apiHost,
        project,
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
        provider: 'growthbook',
        flag,
        value,
        found,
        enabled: ensured.enabled,
        environment,
      },
    });
  }

  return {
    provider: 'growthbook',
    flag,
    apiHost,
    project,
    environment,
    created: createdEvent ? createdEvent.payload.created === true : ensured.created,
    enabled: ensured.enabled,
    value,
    featureUrl,
  };
}
