import { z } from 'zod';
import { secretNameSchema } from './common';

/**
 * Optional experiment provider configuration (change
 * `add-review-capacity-and-compounding`; extended by `add-growthbook-experiments`).
 *
 * The factory declares which provider owns its flags and which secrets (by name) hold the
 * API and SDK keys. A provider may be called at run time (GrowthBook today); keys are never
 * written here — only the names that resolve them.
 */

export const EXPERIMENT_PROVIDERS = [
  'posthog',
  'statsig',
  'launchdarkly',
  'generic',
  'growthbook',
] as const;
export type ExperimentProvider = (typeof EXPERIMENT_PROVIDERS)[number];

export interface ExperimentsConfig {
  provider: ExperimentProvider;
  /** Secret *name* holding the provider API key; resolved at run time, never inlined. */
  apiKeySecret?: string;
  /** Secret *name* holding the project/SDK key; resolved at run time, never inlined. */
  projectKeySecret?: string;
  /** Provider API base URL; falls back to `GROWTHBOOK_API_HOST`. */
  apiHost?: string;
  /** Provider project key; falls back to `GROWTHBOOK_PROJECT`. */
  project?: string;
  /** Provider environment flags are enabled in. Defaults to `production`. */
  environment?: string;
  /** Owner recorded when a provider requires one (GrowthBook system keys). */
  owner?: string;
  /** Prefix applied to every flag the factory creates. Defaults to `factory_`. */
  flagPrefix?: string;
  /** Whether an experiment must be cleaned up after its rollout window. */
  requireCleanup?: boolean;
}

export const DEFAULT_EXPERIMENT_FLAG_PREFIX = 'factory_';
export const DEFAULT_EXPERIMENT_ENVIRONMENT = 'production';
/** Longest slug derived from a work-item title (the prefix is added on top). */
export const MAX_EXPERIMENT_FLAG_SLUG_LENGTH = 40;

export const experimentsConfigSchema = z
  .object({
    provider: z.enum(EXPERIMENT_PROVIDERS),
    apiKeySecret: secretNameSchema.optional(),
    projectKeySecret: secretNameSchema.optional(),
    apiHost: z.string().min(1).max(500).url().optional(),
    project: z.string().min(1).max(120).optional(),
    environment: z.string().min(1).max(120).optional(),
    owner: z.string().min(1).max(200).optional(),
    flagPrefix: z
      .string()
      .min(1)
      .max(60)
      .regex(/^[A-Za-z0-9_.-]+$/, 'flagPrefix must be letters, digits, ".", "_" or "-"')
      .default(DEFAULT_EXPERIMENT_FLAG_PREFIX),
    requireCleanup: z.boolean().default(true),
  })
  .strict();

export type ExperimentsConfigParsed = z.infer<typeof experimentsConfigSchema>;

/**
 * Fully resolved experiment configuration: declared values plus safe defaults. Optional
 * provider coordinates stay `null` when undeclared — the activity layer fills them from
 * `GROWTHBOOK_*`; core never reads `process.env`.
 */
export interface ResolvedExperimentsConfig {
  provider: ExperimentProvider;
  apiHost: string | null;
  apiKeySecret: string | null;
  projectKeySecret: string | null;
  project: string | null;
  environment: string;
  owner: string | null;
  flagPrefix: string;
  requireCleanup: boolean;
}

/**
 * Resolves an `experiments` block from a loaded manifest (or raw unknown JSON). Returns
 * `null` when the block is absent or invalid, so a caller can skip the provider instead of
 * guessing. Never throws and never touches the environment.
 */
export function resolveExperimentsConfig(value: unknown): ResolvedExperimentsConfig | null {
  if (value === undefined || value === null) return null;
  const parsed = experimentsConfigSchema.safeParse(value);
  if (!parsed.success) return null;
  const config = parsed.data;
  return {
    provider: config.provider,
    apiHost: config.apiHost ? config.apiHost.replace(/\/+$/, '') : null,
    apiKeySecret: config.apiKeySecret ?? null,
    projectKeySecret: config.projectKeySecret ?? null,
    project: config.project ?? null,
    environment: config.environment ?? DEFAULT_EXPERIMENT_ENVIRONMENT,
    owner: config.owner ?? null,
    flagPrefix: config.flagPrefix ?? DEFAULT_EXPERIMENT_FLAG_PREFIX,
    requireCleanup: config.requireCleanup ?? true,
  };
}

/** Everything outside the provider's flag-id alphabet becomes an underscore. */
const FLAG_ID_INVALID = /[^a-z0-9_.:|-]/g;

function sanitizeFlagFragment(value: string): string {
  return value
    .toLowerCase()
    .replace(FLAG_ID_INVALID, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** ISO-8601 timestamps in a title are noise for a flag id (cycle prompts carry one). */
const ISO_TIMESTAMP = /\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/g;

/**
 * Deterministic flag id for a work item: `<prefix><slug(title)>`, lowercased, with every
 * character outside `[a-z0-9_.:|-]` replaced by `_`, repeated `_` collapsed, the slug capped
 * at 40 characters and the result guaranteed to be a non-empty valid id. ISO timestamps are
 * dropped first so re-running the same title reuses the same flag.
 *
 * Pure and exported so the workflow, the activity and the console all derive the same id.
 */
export function experimentFlagId(prefix: string, title: string): string {
  const slug =
    sanitizeFlagFragment(title.replace(ISO_TIMESTAMP, ' '))
      .slice(0, MAX_EXPERIMENT_FLAG_SLUG_LENGTH)
      .replace(/_+$/g, '') || 'experiment';
  const flag = sanitizeFlagFragment(`${prefix}${slug}`);
  return flag.length > 0 ? flag : 'experiment';
}
