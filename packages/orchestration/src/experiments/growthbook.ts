/**
 * GrowthBook flag client (change `add-growthbook-experiments`).
 *
 * Two calls, both plain `fetch` so a unit test can stub them:
 * - `ensureFeatureFlag` — the v2 admin API (`/api/v2/features`), authenticated with a
 *   system API key. GET first, create when absent, treat 409 as "already exists".
 * - `evaluateFeatureFlag` — the public SDK payload (`/api/features/:clientKey`), no auth.
 *
 * Secrets never appear in an error message or a URL that is logged: the API key is only
 * sent in the `Authorization` header, the SDK key only in the SDK payload path.
 */

export interface GrowthBookTarget {
  apiHost: string;
  apiKey: string;
  project: string;
  environment: string;
  owner: string;
  /** SDK connection client key; required for evaluation. */
  clientKey?: string;
}

export interface ExperimentFlagResult {
  provider: 'growthbook';
  flag: string;
  apiHost: string;
  project: string;
  environment: string;
  /** True when this call created the feature (false when it already existed). */
  created: boolean;
  /** Whether the flag is enabled in the target environment. */
  enabled: boolean;
  /** Boolean value read from the feature/SDK payload; `null` when unknown. */
  value: boolean | null;
  /** Console link for the feature (`<apiHost>/features/<flag>`). */
  featureUrl: string;
}

export interface EnsureFeatureFlagOptions {
  flag: string;
  description: string;
  /** Enabled in the target environment. Defaults to true. */
  enabled?: boolean;
  /** Test seam: replaces the global `fetch`. */
  fetchImpl?: typeof fetch;
}

export interface EvaluateFeatureFlagOptions {
  flag: string;
  /** Test seam: replaces the global `fetch`. */
  fetchImpl?: typeof fetch;
}

function trimTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '');
}

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function parseBoolean(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return null;
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Enabled state and boolean default for a flag in one environment. */
function flagStateFromFeature(
  feature: unknown,
  environment: string,
): { enabled: boolean; value: boolean | null } {
  const record = asRecord(feature);
  const environments = asRecord(record.environments);
  const env = asRecord(environments[environment]);
  return {
    enabled: env.enabled === true,
    value: parseBoolean(env.defaultValue) ?? parseBoolean(record.defaultValue),
  };
}

/** Console link for a flag. Callers may pass the browser-facing host. */
export function growthBookFeatureUrl(publicUrl: string, flag: string): string {
  return `${trimTrailingSlash(publicUrl)}/features/${flag}`;
}

/**
 * Ensures a boolean feature flag exists in GrowthBook and returns its state.
 *
 * - `GET /api/v2/features/:id` → 200 existing, 404 absent, 401/403 a thrown auth error.
 * - `POST /api/v2/features` when absent; `409` means another run created it first.
 * - `422` is reported with GrowthBook's `message`/`gates` instead of a bare status.
 *
 * The API key is only ever placed in the `Authorization` header.
 */
export async function ensureFeatureFlag(
  target: GrowthBookTarget,
  opts: EnsureFeatureFlagOptions,
): Promise<ExperimentFlagResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const apiHost = trimTrailingSlash(target.apiHost);
  const enabled = opts.enabled ?? true;
  const authHeaders = {
    Authorization: `Bearer ${target.apiKey}`,
    Accept: 'application/json',
  };
  const featureUrl = growthBookFeatureUrl(apiHost, opts.flag);

  const existing = await fetchImpl(
    `${apiHost}/api/v2/features/${encodeURIComponent(opts.flag)}`,
    { headers: authHeaders },
  );

  if (existing.status === 401 || existing.status === 403) {
    throw new Error(
      `GrowthBook rejected the API key (${existing.status}) for feature flag "${opts.flag}"`,
    );
  }
  if (existing.ok) {
    const body = asRecord(await readJson(existing));
    const state = flagStateFromFeature(body.feature ?? body, target.environment);
    return {
      provider: 'growthbook',
      flag: opts.flag,
      apiHost,
      project: target.project,
      environment: target.environment,
      created: false,
      enabled: state.enabled,
      value: state.value,
      featureUrl,
    };
  }
  if (existing.status !== 404) {
    throw new Error(
      `GrowthBook request failed (${existing.status}) for feature flag "${opts.flag}"`,
    );
  }

  const created = await fetchImpl(`${apiHost}/api/v2/features`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      id: opts.flag,
      owner: target.owner,
      description: opts.description.slice(0, 1000) || opts.flag,
      valueType: 'boolean',
      defaultValue: enabled ? 'true' : 'false',
      project: target.project,
      environments: { [target.environment]: { enabled } },
      tags: ['factory'],
    }),
  });

  if (created.status === 409) {
    // A concurrent run created the flag between our GET and POST. The evaluation step
    // reads the real value; this call reports only what it can prove.
    return {
      provider: 'growthbook',
      flag: opts.flag,
      apiHost,
      project: target.project,
      environment: target.environment,
      created: false,
      enabled,
      value: null,
      featureUrl,
    };
  }

  if (created.status === 422) {
    const body = asRecord(await readJson(created));
    const message =
      typeof body.message === 'string' && body.message.length > 0
        ? body.message
        : 'invalid feature definition';
    const gates = Array.isArray(body.gates)
      ? body.gates.filter((gate): gate is string => typeof gate === 'string')
      : [];
    throw new Error(
      `GrowthBook rejected feature flag "${opts.flag}" (422): ${message}` +
        (gates.length > 0 ? ` [${gates.join(', ')}]` : ''),
    );
  }

  if (!created.ok) {
    throw new Error(
      `GrowthBook could not create feature flag "${opts.flag}" (${created.status})`,
    );
  }

  const body = asRecord(await readJson(created));
  const state = flagStateFromFeature(body.feature ?? body, target.environment);
  return {
    provider: 'growthbook',
    flag: opts.flag,
    apiHost,
    project: target.project,
    environment: target.environment,
    created: true,
    enabled: state.enabled,
    value: state.value ?? enabled,
    featureUrl,
  };
}

/**
 * Evaluates a flag through the SDK payload with the connection's client key.
 * No `Authorization` header: the client key is public by design.
 */
export async function evaluateFeatureFlag(
  target: GrowthBookTarget,
  opts: EvaluateFeatureFlagOptions,
): Promise<{ value: boolean | null; found: boolean }> {
  if (!target.clientKey) {
    throw new Error('GrowthBook SDK client key is not configured');
  }
  const fetchImpl = opts.fetchImpl ?? fetch;
  const apiHost = trimTrailingSlash(target.apiHost);
  const response = await fetchImpl(
    `${apiHost}/api/features/${encodeURIComponent(target.clientKey)}`,
    { headers: { Accept: 'application/json' } },
  );
  if (!response.ok) {
    throw new Error(`GrowthBook SDK payload request failed (${response.status})`);
  }
  const body = asRecord(await readJson(response));
  const features = asRecord(body.features);
  if (!Object.prototype.hasOwnProperty.call(features, opts.flag)) {
    return { value: null, found: false };
  }
  return { value: parseBoolean(asRecord(features[opts.flag]).defaultValue), found: true };
}
