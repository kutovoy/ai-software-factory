/**
 * Flipt flag client (change `add-keycloak-sso-and-flipt-flags`, ADR-057).
 *
 * Two calls, both plain `fetch` so a unit test can stub them:
 * - `ensureBooleanFlag` — `GET /api/v1/namespaces/:ns/flags/:key`, create on 404 with
 *   `POST /api/v1/namespaces/:ns/flags`, treat 409 as "already exists".
 * - `evaluateBooleanFlag` — `POST /evaluate/v1/boolean` with a stable `entityId`.
 *
 * The service token is only sent in the `Authorization` header and never appears in an error
 * message, a URL or a log.
 */

export interface FliptTarget {
  /** Compose-network base URL, e.g. `http://flipt:8080`. */
  apiUrl: string;
  /** Static service token; resolved from `FLIPT_API_TOKEN` by the activity. */
  apiToken: string;
  /** Namespace that holds factory flags. */
  namespace: string;
  /** Environment label recorded with the evidence (Flipt v1 has one flag store). */
  environment: string;
}

export interface ExperimentFlagResult {
  provider: 'flipt';
  flag: string;
  /** Base URL used by the factory (internal). */
  apiHost: string;
  /** Namespace, reported as `project` to keep the event shape stable. */
  project: string;
  environment: string;
  /** True when this call created the flag (false when it already existed). */
  created: boolean;
  /** Whether the flag is enabled. */
  enabled: boolean;
  /** Boolean value read from the evaluation API; `null` when unknown. */
  value: boolean | null;
  /** Browser-facing flag URL. */
  featureUrl: string;
}

export interface EnsureFlagOptions {
  flag: string;
  description: string;
  /** Enabled on creation. Defaults to true. */
  enabled?: boolean;
  /** Test seam: replaces the global `fetch`. */
  fetchImpl?: typeof fetch;
}

export interface EvaluateFlagOptions {
  flag: string;
  /** Stable unit id: the Keycloak `sub` or an app user id. Never an email. */
  entityId: string;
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

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Browser-facing flag URL in the Flipt UI. */
export function fliptFlagUrl(publicUrl: string, namespace: string, flag: string): string {
  return `${trimTrailingSlash(publicUrl)}/namespaces/${encodeURIComponent(
    namespace,
  )}/flags/${encodeURIComponent(flag)}`;
}

function flagState(flag: unknown): { enabled: boolean; exists: boolean } {
  const record = asRecord(flag);
  return { enabled: record.enabled === true, exists: typeof record.key === 'string' };
}

/**
 * Ensures a boolean flag exists and returns its state.
 *
 * - 401/403: the service token is wrong; thrown, never logged with the token.
 * - 404: create it; 409 means a concurrent run created it first.
 */
export async function ensureBooleanFlag(
  target: FliptTarget,
  opts: EnsureFlagOptions,
): Promise<ExperimentFlagResult> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const apiUrl = trimTrailingSlash(target.apiUrl);
  const namespace = encodeURIComponent(target.namespace);
  const flagKey = encodeURIComponent(opts.flag);
  const enabled = opts.enabled ?? true;
  const authHeaders = {
    Authorization: `Bearer ${target.apiToken}`,
    Accept: 'application/json',
  };
  const featureUrl = fliptFlagUrl(
    process.env.FLIPT_PUBLIC_URL ?? 'http://localhost:3102',
    target.namespace,
    opts.flag,
  );

  const existing = await fetchImpl(
    `${apiUrl}/api/v1/namespaces/${namespace}/flags/${flagKey}`,
    { headers: authHeaders },
  );

  if (existing.status === 401 || existing.status === 403) {
    throw new Error(
      `Flipt rejected the service token (${existing.status}) for flag "${opts.flag}"`,
    );
  }
  if (existing.ok) {
    const state = flagState(await readJson(existing));
    return {
      provider: 'flipt',
      flag: opts.flag,
      apiHost: apiUrl,
      project: target.namespace,
      environment: target.environment,
      created: false,
      enabled: state.enabled,
      value: null,
      featureUrl,
    };
  }
  if (existing.status !== 404) {
    throw new Error(`Flipt request failed (${existing.status}) for flag "${opts.flag}"`);
  }

  const created = await fetchImpl(`${apiUrl}/api/v1/namespaces/${namespace}/flags`, {
    method: 'POST',
    headers: { ...authHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      key: opts.flag,
      name: opts.flag,
      description: opts.description.slice(0, 1000) || opts.flag,
      enabled,
      type: 'BOOLEAN_FLAG_TYPE',
    }),
  });

  if (created.status === 409) {
    // A concurrent run created the flag between our GET and POST; the evaluation step reads
    // the real value, this call reports only what it can prove.
    return {
      provider: 'flipt',
      flag: opts.flag,
      apiHost: apiUrl,
      project: target.namespace,
      environment: target.environment,
      created: false,
      enabled,
      value: null,
      featureUrl,
    };
  }

  if (!created.ok) {
    throw new Error(`Flipt could not create flag "${opts.flag}" (${created.status})`);
  }

  const state = flagState(await readJson(created));
  return {
    provider: 'flipt',
    flag: opts.flag,
    apiHost: apiUrl,
    project: target.namespace,
    environment: target.environment,
    created: true,
    enabled: state.exists ? state.enabled : enabled,
    value: null,
    featureUrl,
  };
}

/**
 * Evaluates a boolean flag for one entity. A 404 means the flag does not exist (not an
 * error): `found` is false and `value` stays null, so the caller never fabricates a value.
 */
export async function evaluateBooleanFlag(
  target: FliptTarget,
  opts: EvaluateFlagOptions,
): Promise<{ value: boolean | null; found: boolean }> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const apiUrl = trimTrailingSlash(target.apiUrl);
  const response = await fetchImpl(`${apiUrl}/evaluate/v1/boolean`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${target.apiToken}`,
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      namespaceKey: target.namespace,
      flagKey: opts.flag,
      entityId: opts.entityId,
      context: {},
    }),
  });

  if (response.status === 401 || response.status === 403) {
    throw new Error(`Flipt rejected the service token (${response.status}) during evaluation`);
  }
  if (response.status === 404) return { value: null, found: false };
  if (!response.ok) {
    throw new Error(`Flipt evaluation failed (${response.status}) for flag "${opts.flag}"`);
  }

  const body = asRecord(await readJson(response));
  if (typeof body.enabled !== 'boolean') return { value: null, found: false };
  return { value: body.enabled, found: true };
}

/**
 * Disables a flag (cleanup). Flipt v1 has no archive state, so the safe local action is to
 * disable it; a removal work item carries the actual deletion decision.
 */
export async function disableBooleanFlag(
  target: FliptTarget,
  opts: { flag: string; fetchImpl?: typeof fetch },
): Promise<boolean> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const apiUrl = trimTrailingSlash(target.apiUrl);
  const response = await fetchImpl(
    `${apiUrl}/api/v1/namespaces/${encodeURIComponent(target.namespace)}/flags/${encodeURIComponent(opts.flag)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${target.apiToken}`,
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ enabled: false }),
    },
  );
  return response.ok;
}
