import { describe, expect, it } from 'bun:test';
import {
  EXPERIMENT_PROVIDERS,
  experimentFlagId,
  experimentsConfigSchema,
  factorySchema,
  missionExperimentSchema,
  missionPlanSchema,
  newMissionFeatureId,
  newMissionId,
  newMissionMilestoneId,
  resolveExperimentsConfig,
  validateMissionPlan,
  type MissionPlan,
} from '../src/index';

function factory(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 'v1alpha1',
    name: 'experiment-demo',
    repositories: [{ owner: 'acme', name: 'api' }],
    agentDefaults: { model: 'test-model' },
    gates: { review: 'human' },
    mergePolicy: 'human',
    ...extra,
  };
}

function plan(overrides: Partial<MissionPlan> = {}): MissionPlan {
  const missionId = newMissionId(1_700_000_000_000);
  const milestoneId = newMissionMilestoneId(1_700_000_000_001);
  const featureId = newMissionFeatureId(1_700_000_000_002);
  return {
    version: 'v1alpha1',
    missionId,
    factory: 'example',
    definitionCommit: 'a1b2c3d4',
    title: 'Run an experiment',
    goal: 'Ship a flag and measure it',
    createdAt: '2026-11-06T00:00:00.000Z',
    validationContract: {
      version: 'v1alpha1',
      missionId,
      factory: 'example',
      definitionCommit: 'a1b2c3d4',
      createdAt: '2026-11-06T00:00:00.000Z',
      enforce: true,
      assertions: [
        {
          id: 'VAL-FLAG-001',
          title: 'Flag resolves',
          assertion: 'The experiment flag resolves to the control variant by default',
          tier: 'e2e',
          required: true,
          tool: 'command',
          evidence: 'exit code 0',
        },
      ],
      risks: [],
      source: 'orchestrator',
    },
    milestones: [
      {
        id: milestoneId,
        title: 'Rollout',
        description: 'One feature',
        order: 0,
        features: [
          {
            id: featureId,
            title: 'Add flag',
            description: 'Introduce the flag',
            order: 0,
            dependsOn: [],
            acceptanceCheckIds: ['VAL-FLAG-001'],
          },
        ],
      },
    ],
    risks: [],
    assumptions: [],
    riskTier: 'low',
    riskReasons: [],
    ...overrides,
  };
}

describe('experiments config', () => {
  it('exposes the supported providers', () => {
    expect(EXPERIMENT_PROVIDERS).toEqual([
      'posthog',
      'statsig',
      'launchdarkly',
      'generic',
      'growthbook',
      'flipt',
    ]);
  });

  it('accepts a Flipt block with an API secret name and overrides', () => {
    const parsed = experimentsConfigSchema.parse({
      provider: 'flipt',
      apiKeySecret: 'FLIPT_API_TOKEN',
      project: 'factory',
    });
    expect(parsed.provider).toBe('flipt');
    expect(parsed.apiKeySecret).toBe('FLIPT_API_TOKEN');
    expect(parsed.project).toBe('factory');
  });

  it('accepts a GrowthBook block with API/SDK secret names and overrides', () => {
    const parsed = experimentsConfigSchema.parse({
      provider: 'growthbook',
      apiKeySecret: 'GROWTHBOOK_API_KEY',
      projectKeySecret: 'GROWTHBOOK_SDK_KEY',
      apiHost: 'http://growthbook:3100',
      project: 'factory',
      environment: 'production',
      owner: 'admin@factory.local',
      flagPrefix: 'hello_nextjs_',
    });
    expect(parsed.provider).toBe('growthbook');
    expect(parsed.apiKeySecret).toBe('GROWTHBOOK_API_KEY');
    expect(parsed.projectKeySecret).toBe('GROWTHBOOK_SDK_KEY');
    expect(parsed.apiHost).toBe('http://growthbook:3100');
    expect(parsed.project).toBe('factory');
    expect(parsed.environment).toBe('production');
    expect(parsed.owner).toBe('admin@factory.local');
    expect(parsed.flagPrefix).toBe('hello_nextjs_');
    expect(parsed.requireCleanup).toBe(true);
  });

  it('rejects inline keys, bad hosts and unknown fields on a GrowthBook block', () => {
    expect(
      experimentsConfigSchema.safeParse({ provider: 'growthbook', apiKey: 'secret_inline' }).success,
    ).toBe(false);
    expect(
      experimentsConfigSchema.safeParse({ provider: 'growthbook', apiHost: 'not a url' }).success,
    ).toBe(false);
    expect(
      experimentsConfigSchema.safeParse({ provider: 'growthbook', sdkKey: 'inline' }).success,
    ).toBe(false);
  });

  it('defaults the flag prefix and cleanup requirement', () => {
    const parsed = experimentsConfigSchema.parse({ provider: 'posthog' });
    expect(parsed).toEqual({
      provider: 'posthog',
      flagPrefix: 'factory_',
      requireCleanup: true,
    });
  });

  it('accepts a secret name reference and explicit overrides', () => {
    const parsed = experimentsConfigSchema.parse({
      provider: 'statsig',
      projectKeySecret: 'STATSIG_KEY',
      flagPrefix: 'demo_',
      requireCleanup: false,
    });
    expect(parsed.projectKeySecret).toBe('STATSIG_KEY');
    expect(parsed.flagPrefix).toBe('demo_');
    expect(parsed.requireCleanup).toBe(false);
  });

  it('rejects unknown providers, inline secrets and unknown fields', () => {
    expect(experimentsConfigSchema.safeParse({ provider: 'split' }).success).toBe(false);
    expect(
      experimentsConfigSchema.safeParse({
        provider: 'generic',
        projectKeySecret: 'sk-live-inline-key',
      }).success,
    ).toBe(false);
    expect(
      experimentsConfigSchema.safeParse({ provider: 'generic', projectKey: 'inline' }).success,
    ).toBe(false);
  });

  it('validates on the factory without breaking old definitions', () => {
    expect(factorySchema.safeParse(factory()).success).toBe(true);
    const parsed = factorySchema.safeParse(
      factory({ experiments: { provider: 'launchdarkly', projectKeySecret: 'LD_KEY' } }),
    );
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.experiments?.provider).toBe('launchdarkly');
      expect(parsed.data.experiments?.flagPrefix).toBe('factory_');
    }
    expect(factorySchema.safeParse(factory({ experiments: { provider: 'nope' } })).success).toBe(
      false,
    );
  });

  it('accepts a GrowthBook factory and keeps old definitions valid', () => {
    expect(factorySchema.safeParse(factory()).success).toBe(true);
    const parsed = factorySchema.safeParse(
      factory({
        experiments: {
          provider: 'growthbook',
          apiKeySecret: 'GROWTHBOOK_API_KEY',
          projectKeySecret: 'GROWTHBOOK_SDK_KEY',
          flagPrefix: 'hello_nextjs_',
          requireCleanup: true,
        },
      }),
    );
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.experiments?.provider).toBe('growthbook');
      expect(parsed.data.experiments?.apiKeySecret).toBe('GROWTHBOOK_API_KEY');
      expect(parsed.data.experiments?.environment).toBeUndefined();
    }
  });
});

describe('resolveExperimentsConfig', () => {
  it('returns null when absent or invalid', () => {
    expect(resolveExperimentsConfig(undefined)).toBeNull();
    expect(resolveExperimentsConfig(null)).toBeNull();
    expect(resolveExperimentsConfig({ provider: 'split' })).toBeNull();
    expect(resolveExperimentsConfig({ provider: 'growthbook', apiKey: 'inline' })).toBeNull();
  });

  it('applies safe defaults for a minimal GrowthBook block', () => {
    expect(resolveExperimentsConfig({ provider: 'growthbook' })).toEqual({
      provider: 'growthbook',
      apiHost: null,
      apiKeySecret: null,
      projectKeySecret: null,
      project: null,
      environment: 'production',
      owner: null,
      flagPrefix: 'factory_',
      requireCleanup: true,
    });
  });

  it('keeps declared overrides and strips a trailing host slash', () => {
    expect(
      resolveExperimentsConfig({
        provider: 'growthbook',
        apiHost: 'http://growthbook:3100/',
        apiKeySecret: 'GB_KEY',
        projectKeySecret: 'GB_SDK',
        project: 'factory',
        environment: 'staging',
        owner: 'ops@factory.local',
        flagPrefix: 'demo_',
        requireCleanup: false,
      }),
    ).toEqual({
      provider: 'growthbook',
      apiHost: 'http://growthbook:3100',
      apiKeySecret: 'GB_KEY',
      projectKeySecret: 'GB_SDK',
      project: 'factory',
      environment: 'staging',
      owner: 'ops@factory.local',
      flagPrefix: 'demo_',
      requireCleanup: false,
    });
  });
});

describe('experimentFlagId', () => {
  it('prefixes a slug derived from the title', () => {
    expect(experimentFlagId('factory_', 'Checkout v2')).toBe('factory_checkout_v2');
    expect(experimentFlagId('hello_nextjs_', 'Hello Next.js')).toBe('hello_nextjs_hello_next_js');
  });

  it('sanitizes punctuation, keeps the allowed alphabet and collapses repeats', () => {
    expect(experimentFlagId('factory_', 'Checkout v2: cart|flow!')).toBe(
      'factory_checkout_v2_cart_flow',
    );
    expect(experimentFlagId('factory_', 'a___b   c')).toBe('factory_a_b_c');
    expect(experimentFlagId('factory_', '  leading and trailing  ')).toBe(
      'factory_leading_and_trailing',
    );
  });

  it('drops ISO timestamps so a rerun of the same title reuses the flag', () => {
    expect(
      experimentFlagId('hello_nextjs_', 'Build the site (2026-11-25T16:37:52.794Z)'),
    ).toBe('hello_nextjs_build_the_site');
    expect(
      experimentFlagId('factory_', '2026-11-25 16:37:52 checkout v2'),
    ).toBe('factory_checkout_v2');
  });

  it('caps the slug at 40 characters', () => {
    const id = experimentFlagId('factory_', 'a'.repeat(120));
    expect(id).toBe(`factory_${'a'.repeat(40)}`);
    expect(id.length).toBe('factory_'.length + 40);
  });

  it('guarantees a non-empty valid id for unicode, empty and odd prefixes', () => {
    expect(experimentFlagId('factory_', 'Привет мир')).toBe('factory_experiment');
    expect(experimentFlagId('factory_', '')).toBe('factory_experiment');
    expect(experimentFlagId('', '')).toBe('experiment');
    expect(experimentFlagId('Bad Prefix!', 'Feature')).toBe('bad_prefix_feature');
    for (const id of [
      experimentFlagId('factory_', 'Привет мир'),
      experimentFlagId('', ''),
      experimentFlagId('factory_', 'a'.repeat(120)),
    ]) {
      expect(id).toMatch(/^[a-zA-Z0-9_.:|-]+$/);
      expect(id.length).toBeGreaterThan(0);
    }
  });
});

describe('mission experiment metadata', () => {
  it('keeps old plans valid without an experiment', () => {
    expect(missionPlanSchema.safeParse(plan()).success).toBe(true);
    expect(validateMissionPlan(plan()).errors).toEqual([]);
  });

  it('accepts a full experiment record', () => {
    const withExperiment = plan({
      experiment: {
        flag: 'factory_checkout_v2',
        successMetric: 'checkout conversion rate',
        guardrail: 'payment error rate must not increase',
        cleanupAfterDays: 30,
      },
    });
    const parsed = missionPlanSchema.safeParse(withExperiment);
    expect(parsed.success).toBe(true);
    expect(validateMissionPlan(withExperiment).errors).toEqual([]);
  });

  it('requires a flag and a success metric', () => {
    expect(missionExperimentSchema.safeParse({ successMetric: 'conversion' }).success).toBe(false);
    expect(missionExperimentSchema.safeParse({ flag: 'x' }).success).toBe(false);
  });

  it('rejects unknown experiment fields and out-of-range cleanup windows', () => {
    expect(
      missionPlanSchema.safeParse(
        plan({
          experiment: {
            flag: 'f',
            successMetric: 'm',
            rollout: 'gradual',
          } as unknown as MissionPlan['experiment'],
        }),
      ).success,
    ).toBe(false);
    expect(
      missionPlanSchema.safeParse(
        plan({ experiment: { flag: 'f', successMetric: 'm', cleanupAfterDays: 500 } }),
      ).success,
    ).toBe(false);
  });
});
