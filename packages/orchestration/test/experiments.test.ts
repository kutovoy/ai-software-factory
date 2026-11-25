import { describe, expect, it } from 'bun:test';
import {
  ensureFeatureFlag,
  evaluateFeatureFlag,
  growthBookFeatureUrl,
  type GrowthBookTarget,
} from '../src/experiments/growthbook';
import { experimentPrBodyLine, experimentPromptLine } from '../src/experiments/summary';

/**
 * GrowthBook client tests (change `add-growthbook-experiments`). Every call goes through a
 * stub `fetch`, so there is no network, no Temporal and no Postgres.
 */

const API_KEY = 'gb_api_key_should_never_leak';
const CLIENT_KEY = 'gb_sdk_client_key';

const target: GrowthBookTarget = {
  apiHost: 'http://growthbook:3100/',
  apiKey: API_KEY,
  project: 'factory',
  environment: 'production',
  owner: 'admin@factory.local',
  clientKey: CLIENT_KEY,
};

interface Call {
  url: string;
  init?: RequestInit;
}

function stubFetch(
  handler: (url: string, init?: RequestInit) => Response,
): { fetchImpl: typeof fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url =
      typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls.push({ url, init });
    return handler(url, init);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function featureBody(overrides: Record<string, unknown> = {}): unknown {
  return {
    feature: {
      id: 'factory_checkout_v2',
      valueType: 'boolean',
      defaultValue: 'true',
      environments: { production: { enabled: true } },
      ...overrides,
    },
  };
}

function header(init: RequestInit | undefined, name: string): string | null {
  const headers = init?.headers;
  if (!headers || typeof headers !== 'object' || headers instanceof Headers) return null;
  const record = headers as Record<string, string>;
  return record[name] ?? record[name.toLowerCase()] ?? null;
}

describe('ensureFeatureFlag', () => {
  it('creates a boolean flag when the GET returns 404', async () => {
    const { fetchImpl, calls } = stubFetch((url) =>
      url.includes('/api/v2/features/factory_checkout_v2')
        ? json({ message: 'not found' }, 404)
        : json(featureBody(), 201),
    );

    const result = await ensureFeatureFlag(target, {
      flag: 'factory_checkout_v2',
      description: 'Factory experiment for Checkout v2',
      fetchImpl,
    });

    expect(result).toEqual({
      provider: 'growthbook',
      flag: 'factory_checkout_v2',
      apiHost: 'http://growthbook:3100',
      project: 'factory',
      environment: 'production',
      created: true,
      enabled: true,
      value: true,
      featureUrl: 'http://growthbook:3100/features/factory_checkout_v2',
    });

    expect(calls.length).toBe(2);
    expect(calls[0]?.init?.method).toBeUndefined();
    expect(calls[1]?.url).toBe('http://growthbook:3100/api/v2/features');
    expect(calls[1]?.init?.method).toBe('POST');
    expect(header(calls[1]?.init, 'Authorization')).toBe(`Bearer ${API_KEY}`);
    expect(header(calls[1]?.init, 'Content-Type')).toBe('application/json');

    const body = JSON.parse(String(calls[1]?.init?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      id: 'factory_checkout_v2',
      owner: 'admin@factory.local',
      description: 'Factory experiment for Checkout v2',
      valueType: 'boolean',
      defaultValue: 'true',
      project: 'factory',
      environments: { production: { enabled: true } },
      tags: ['factory'],
    });
  });

  it('reuses an existing flag without a POST', async () => {
    const { fetchImpl, calls } = stubFetch(() =>
      json(
        featureBody({
          defaultValue: 'false',
          environments: { production: { enabled: true, defaultValue: 'false' } },
        }),
      ),
    );

    const result = await ensureFeatureFlag(target, {
      flag: 'factory_checkout_v2',
      description: 'existing',
      fetchImpl,
    });

    expect(calls.length).toBe(1);
    expect(result.created).toBe(false);
    expect(result.enabled).toBe(true);
    expect(result.value).toBe(false);
  });

  it('treats a 409 as an existing flag and leaves the value unknown', async () => {
    const { fetchImpl } = stubFetch((url) =>
      url.includes('/api/v2/features/factory_checkout_v2')
        ? json({ message: 'not found' }, 404)
        : json({ message: 'already exists' }, 409),
    );

    const result = await ensureFeatureFlag(target, {
      flag: 'factory_checkout_v2',
      description: 'race',
      fetchImpl,
    });

    expect(result.created).toBe(false);
    expect(result.value).toBeNull();
  });

  it('reports a 422 with GrowthBook message and gates, without the API key', async () => {
    const { fetchImpl } = stubFetch((url) =>
      url.includes('/api/v2/features/factory_checkout_v2')
        ? json({ message: 'not found' }, 404)
        : json(
            {
              message: 'Feature id is invalid',
              gates: ['invalid id: must match [a-zA-Z0-9_.:|-]+'],
            },
            422,
          ),
    );

    let message = '';
    try {
      await ensureFeatureFlag(target, {
        flag: 'factory_checkout_v2',
        description: 'bad id',
        fetchImpl,
      });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }

    expect(message).toContain('422');
    expect(message).toContain('Feature id is invalid');
    expect(message).toContain('invalid id');
    expect(message).not.toContain(API_KEY);
  });

  it('throws an auth error with the status on 401/403 and never leaks the key', async () => {
    for (const status of [401, 403]) {
      const { fetchImpl } = stubFetch(() => json({ message: 'unauthorized' }, status));
      let message = '';
      try {
        await ensureFeatureFlag(target, {
          flag: 'factory_checkout_v2',
          description: 'auth',
          fetchImpl,
        });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toContain(String(status));
      expect(message).not.toContain(API_KEY);
    }
  });
});

describe('evaluateFeatureFlag', () => {
  it('reads a true default from the SDK payload without auth', async () => {
    const { fetchImpl, calls } = stubFetch(() =>
      json({ features: { factory_checkout_v2: { defaultValue: true } } }),
    );

    const result = await evaluateFeatureFlag(target, {
      flag: 'factory_checkout_v2',
      fetchImpl,
    });

    expect(result).toEqual({ value: true, found: true });
    expect(calls.length).toBe(1);
    expect(calls[0]?.url).toBe(`http://growthbook:3100/api/features/${CLIENT_KEY}`);
    expect(header(calls[0]?.init, 'Authorization')).toBeNull();
  });

  it('reads a false default and normalises a string value', async () => {
    const { fetchImpl } = stubFetch(() =>
      json({ features: { factory_checkout_v2: { defaultValue: 'false' } } }),
    );
    expect(
      await evaluateFeatureFlag(target, { flag: 'factory_checkout_v2', fetchImpl }),
    ).toEqual({ value: false, found: true });
  });

  it('reports found=false when the flag is absent from the payload', async () => {
    const { fetchImpl } = stubFetch(() => json({ features: { other_flag: { defaultValue: true } } }));
    expect(
      await evaluateFeatureFlag(target, { flag: 'factory_checkout_v2', fetchImpl }),
    ).toEqual({ value: null, found: false });
  });

  it('refuses to evaluate without a client key', async () => {
    const { fetchImpl, calls } = stubFetch(() => json({ features: {} }));
    await expect(
      evaluateFeatureFlag(
        { ...target, clientKey: undefined },
        { flag: 'factory_checkout_v2', fetchImpl },
      ),
    ).rejects.toThrow('client key');
    expect(calls.length).toBe(0);
  });
});

describe('growthBookFeatureUrl', () => {
  it('joins the public URL and the flag without a double slash', () => {
    expect(growthBookFeatureUrl('http://localhost:3101/', 'factory_x')).toBe(
      'http://localhost:3101/features/factory_x',
    );
  });
});

describe('experiment summary lines', () => {
  it('renders the pull-request body line with provider and environment', () => {
    expect(
      experimentPrBodyLine({
        flag: 'factory_checkout_v2',
        value: true,
        provider: 'growthbook',
        environment: 'production',
      }),
    ).toBe('Experiment: factory_checkout_v2 = true (growthbook, production)');
    expect(
      experimentPrBodyLine({ flag: 'factory_x', value: null, provider: null, environment: null }),
    ).toBe('Experiment: factory_x = unknown (growthbook, production)');
    expect(
      experimentPrBodyLine({ flag: null, value: null, provider: null, environment: null }),
    ).toBe('Experiment: none');
  });

  it('renders a bounded prompt line', () => {
    expect(
      experimentPromptLine({ flag: 'factory_checkout_v2', value: false, provider: 'growthbook' }),
    ).toBe('Experiment: factory_checkout_v2 = false (growthbook)');
    expect(experimentPromptLine({ flag: 'factory_x', value: null })).toBe(
      'Experiment: factory_x = unknown',
    );
    expect(experimentPromptLine({ flag: 'a'.repeat(500), value: true }).length).toBeLessThanOrEqual(
      'Experiment: '.length + 200 + ' = true'.length,
    );
  });
});
