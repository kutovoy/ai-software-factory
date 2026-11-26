import { z } from 'zod';
import { secretNameSchema } from './common';

/**
 * Optional experiment provider configuration (change
 * `add-review-capacity-and-compounding`; extended by `add-growthbook-experiments` and
 * `add-keycloak-sso-and-flipt-flags`).
 *
 * The factory declares which provider owns its flags and which secrets (by name) hold the
 * API and SDK keys. `flipt` is the supported provider; `growthbook` remains accepted for old
 * definitions but is not called (the loop records `provider_not_supported`).
 */

export const EXPERIMENT_PROVIDERS = [
  'posthog',
  'statsig',
  'launchdarkly',
  'generic',
  'growthbook',
  'flipt',
] as const;
export type ExperimentProvider = (typeof EXPERIMENT_PROVIDERS)[number];

export interface ExperimentsConfig {
  provider: ExperimentProvider;
  /** Secret *name* holding the provider API key; resolved at run time, never inlined. */
  apiKeySecret?: string;
  /** Secret *name* holding the project/SDK key; resolved at run time, never inlined. */
  projectKeySecret?: string;
  /** Provider API base URL; falls back to `FLIPT_API_URL`. */
  apiHost?: string;
  /** Provider project/namespace; falls back to `FLIPT_NAMESPACE`. */
  project?: string;
  /** Environment label recorded with the flag. Defaults to `production`. */
  environment?: string;
  /** Owner recorded when a provider requires one (legacy GrowthBook keys). */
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
export const DEFAULT_EXPERIMENT_MIN_SAMPLE = 100;
export const DEFAULT_EXPERIMENT_VARIANTS: ExperimentVariant[] = [
  { key: 'control', weight: 50 },
  { key: 'treatment', weight: 50 },
];
export const DEFAULT_EXPERIMENT_UNIT_ATTRIBUTE = 'sub';

export interface ExperimentVariant {
  key: string;
  weight: number;
}

export interface ExperimentGuardrail {
  metric: string;
  max?: number;
  min?: number;
}

/**
 * Fully resolved experiment definition (change `add-experiment-outcomes-and-cleanup`).
 * Legacy plans with only a string guardrail resolve to `guardrail: null` plus an advisory
 * string, so the statistics layer never invents a numeric threshold.
 */
export interface ResolvedExperimentDefinition {
  flag: string | null;
  variants: ExperimentVariant[];
  unitAttribute: string;
  successMetric: string;
  guardrail: ExperimentGuardrail | null;
  guardrailAdvisory: string | null;
  minSample: number;
  cleanupAfterDays: number | null;
}

/**
 * Resolves a mission experiment record into deterministic defaults. Never throws; a missing
 * record yields a two-variant 50/50 definition with `flag: null`.
 */
export function resolveExperimentDefinition(
  experiment?: MissionExperimentLike | null,
  fallbackFlag?: string | null,
): ResolvedExperimentDefinition {
  const variants =
    experiment?.variants && experiment.variants.length >= 2
      ? experiment.variants.map((variant) => ({ key: variant.key, weight: variant.weight }))
      : DEFAULT_EXPERIMENT_VARIANTS.map((variant) => ({ ...variant }));
  const guardrail =
    experiment?.guardrailMetric &&
    (typeof experiment.guardrailMax === 'number' || typeof experiment.guardrailMin === 'number')
      ? {
          metric: experiment.guardrailMetric,
          ...(typeof experiment.guardrailMax === 'number' ? { max: experiment.guardrailMax } : {}),
          ...(typeof experiment.guardrailMin === 'number' ? { min: experiment.guardrailMin } : {}),
        }
      : null;
  return {
    flag: experiment?.flag ?? fallbackFlag ?? null,
    variants,
    unitAttribute: experiment?.unitAttribute ?? DEFAULT_EXPERIMENT_UNIT_ATTRIBUTE,
    successMetric: experiment?.successMetric ?? 'conversion',
    guardrail,
    guardrailAdvisory: guardrail ? null : experiment?.guardrail ?? null,
    minSample:
      typeof experiment?.minSample === 'number' && experiment.minSample > 0
        ? Math.trunc(experiment.minSample)
        : DEFAULT_EXPERIMENT_MIN_SAMPLE,
    cleanupAfterDays:
      typeof experiment?.cleanupAfterDays === 'number' && experiment.cleanupAfterDays > 0
        ? Math.trunc(experiment.cleanupAfterDays)
        : null,
  };
}

/** Structural subset of `MissionExperiment`; avoids a runtime import cycle. */
interface MissionExperimentLike {
  flag?: string;
  successMetric?: string;
  guardrail?: string;
  cleanupAfterDays?: number;
  variants?: Array<{ key: string; weight: number }>;
  unitAttribute?: string;
  minSample?: number;
  guardrailMetric?: string;
  guardrailMax?: number;
  guardrailMin?: number;
}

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
      .regex(/^[A-Za-z0-9_-]+$/, 'flagPrefix must be letters, digits, "_" or "-"')
      .default(DEFAULT_EXPERIMENT_FLAG_PREFIX),
    requireCleanup: z.boolean().default(true),
  })
  .strict();

export type ExperimentsConfigParsed = z.infer<typeof experimentsConfigSchema>;

/**
 * Fully resolved experiment configuration: declared values plus safe defaults. Optional
 * provider coordinates stay `null` when undeclared — the activity layer fills them from
 * `FLIPT_*`; core never reads `process.env`.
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

/** Everything outside Flipt's flag-key alphabet becomes an underscore. */
const FLAG_ID_INVALID = /[^a-z0-9_-]/g;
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
 * character outside `[a-z0-9_-]` replaced by `_`, repeated `_` collapsed, the slug capped
 * at 40 characters and the result guaranteed to be a non-empty valid Flipt key. ISO
 * timestamps are dropped first so re-running the same title reuses the same flag.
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
