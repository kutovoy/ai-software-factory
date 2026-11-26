import { describe, expect, it } from 'bun:test';
import {
  ensureBooleanFlag,
  evaluateBooleanFlag,
  fliptFlagUrl,
  type FliptTarget,
} from '../src/experiments/flipt';
import { experimentPrBodyLine, experimentPromptLine } from '../src/experiments/summary';

/**
 * Flipt client tests (change `add-keycloak-sso-and-flipt-flags`). Every call goes through a
 * stub `fetch`, so there is no network, no Temporal and no Postgres.
 */

const TOKEN = 'flipt_service_token_should_never_leak';

const target: FliptTarget = {
  apiUrl: 'http://flipt:8080/',
  apiToken: TOKEN,
  namespace: 'factory',
  environment: 'production',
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

function header(init: RequestInit | undefined, name: string): string | null {
  const headers = init?.headers;
  if (!headers || typeof headers !== 'object' || headers instanceof Headers) return null;
  const record = headers as Record<string, string>;
  return record[name] ?? record[name.toLowerCase()] ?? null;
}

describe('ensureBooleanFlag', () => {
  it('creates a boolean flag when the GET returns 404', async () => {
    const { fetchImpl, calls } = stubFetch((url) =>
      url.includes('/api/v1/namespaces/factory/flags/factory_checkout_v2')
        ? json({ message: 'not found' }, 404)
        : json(
            { key: 'factory_checkout_v2', enabled: true, type: 'BOOLEAN_FLAG_TYPE' },
            201,
          ),
    );

    const result = await ensureBooleanFlag(target, {
      flag: 'factory_checkout_v2',
      description: 'Factory experiment for Checkout v2',
      fetchImpl,
    });

    expect(result).toMatchObject({
      provider: 'flipt',
      flag: 'factory_checkout_v2',
      apiHost: 'http://flipt:8080',
      project: 'factory',
      environment: 'production',
      created: true,
      enabled: true,
      value: null,
    });

    expect(calls.length).toBe(2);
    expect(calls[0]?.init?.method).toBeUndefined();
    expect(calls[1]?.url).toBe('http://flipt:8080/api/v1/namespaces/factory/flags');
    expect(calls[1]?.init?.method).toBe('POST');
    expect(header(calls[1]?.init, 'Authorization')).toBe(`Bearer ${TOKEN}`);
    expect(header(calls[1]?.init, 'Content-Type')).toBe('application/json');

    const body = JSON.parse(String(calls[1]?.init?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      key: 'factory_checkout_v2',
      name: 'factory_checkout_v2',
      description: 'Factory experiment for Checkout v2',
      enabled: true,
      type: 'BOOLEAN_FLAG_TYPE',
    });
  });

  it('reuses an existing flag without a POST', async () => {
    const { fetchImpl, calls } = stubFetch(() =>
      json({ key: 'factory_checkout_v2', enabled: true, type: 'BOOLEAN_FLAG_TYPE' }),
    );

    const result = await ensureBooleanFlag(target, {
      flag: 'factory_checkout_v2',
      description: 'existing',
      fetchImpl,
    });

    expect(calls.length).toBe(1);
    expect(result.created).toBe(false);
    expect(result.enabled).toBe(true);
    expect(result.value).toBeNull();
  });

  it('treats a 409 as an existing flag and leaves the value unknown', async () => {
    const { fetchImpl } = stubFetch((url) =>
      url.includes('/api/v1/namespaces/factory/flags/factory_checkout_v2')
        ? json({ message: 'not found' }, 404)
        : json({ message: 'already exists' }, 409),
    );

    const result = await ensureBooleanFlag(target, {
      flag: 'factory_checkout_v2',
      description: 'race',
      fetchImpl,
    });

    expect(result.created).toBe(false);
    expect(result.value).toBeNull();
  });

  it('throws an auth error with the status on 401/403 and never leaks the token', async () => {
    for (const status of [401, 403]) {
      const { fetchImpl } = stubFetch(() => json({ message: 'unauthorized' }, status));
      let message = '';
      try {
        await ensureBooleanFlag(target, {
          flag: 'factory_checkout_v2',
          description: 'auth',
          fetchImpl,
        });
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).toContain(String(status));
      expect(message).not.toContain(TOKEN);
    }
  });
});

describe('evaluateBooleanFlag', () => {
  it('posts the namespace, flag and entity id and reads enabled', async () => {
    const { fetchImpl, calls } = stubFetch(() =>
      json({ enabled: true, reason: 'MATCH_EVALUATION_REASON', requestId: 'r1' }),
    );

    const result = await evaluateBooleanFlag(target, {
      flag: 'factory_checkout_v2',
      entityId: 'kc-sub-123',
      fetchImpl,
    });

    expect(result).toEqual({ value: true, found: true });
    expect(calls.length).toBe(1);
    expect(calls[0]?.url).toBe('http://flipt:8080/evaluate/v1/boolean');
    expect(calls[0]?.init?.method).toBe('POST');
    expect(header(calls[0]?.init, 'Authorization')).toBe(`Bearer ${TOKEN}`);
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual({
      namespaceKey: 'factory',
      flagKey: 'factory_checkout_v2',
      entityId: 'kc-sub-123',
      context: {},
    });
  });

  it('reads a false value', async () => {
    const { fetchImpl } = stubFetch(() => json({ enabled: false }));
    expect(
      await evaluateBooleanFlag(target, { flag: 'f', entityId: 'e', fetchImpl }),
    ).toEqual({ value: false, found: true });
  });

  it('reports found=false on 404 instead of fabricating a value', async () => {
    const { fetchImpl } = stubFetch(() => json({ message: 'not found' }, 404));
    expect(
      await evaluateBooleanFlag(target, { flag: 'f', entityId: 'e', fetchImpl }),
    ).toEqual({ value: null, found: false });
  });

  it('never leaks the token on an auth failure', async () => {
    const { fetchImpl } = stubFetch(() => json({ message: 'unauthorized' }, 403));
    let message = '';
    try {
      await evaluateBooleanFlag(target, { flag: 'f', entityId: 'e', fetchImpl });
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('403');
    expect(message).not.toContain(TOKEN);
  });
});

describe('fliptFlagUrl', () => {
  it('joins the public URL, namespace and flag without a double slash', () => {
    expect(fliptFlagUrl('http://localhost:3102/', 'factory', 'factory_x')).toBe(
      'http://localhost:3102/namespaces/factory/flags/factory_x',
    );
  });
});

describe('experiment summary lines', () => {
  it('renders the pull-request body line with provider and environment', () => {
    expect(
      experimentPrBodyLine({
        flag: 'factory_x',
        value: true,
        provider: 'flipt',
        environment: 'production',
      }),
    ).toBe('Experiment: factory_x = true (flipt, production)');
  });

  it('renders `none` when no flag was recorded', () => {
    expect(
      experimentPrBodyLine({ flag: null, value: null, provider: null, environment: null }),
    ).toBe('Experiment: none');
  });

  it('never fabricates a value in the prompt line', () => {
    expect(experimentPromptLine({ flag: 'factory_x' })).toBe('Experiment: factory_x = unknown');
    expect(experimentPromptLine({ flag: 'factory_x', value: false, provider: 'flipt' })).toBe(
      'Experiment: factory_x = false (flipt)',
    );
  });
});
