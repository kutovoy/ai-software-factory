import { describe, expect, it } from 'bun:test';
import {
  experimentBlocksGate,
  summarizeExperiment,
  twoProportionPValue,
  welchPValue,
  wilsonInterval,
} from '../src/experiment';

const variants = [
  { key: 'control', weight: 50 },
  { key: 'treatment', weight: 50 },
];

describe('Wilson interval', () => {
  it('brackets the observed rate and stays inside [0,1]', () => {
    const ci = wilsonInterval(20, 100);
    expect(ci).not.toBeNull();
    expect(ci!.low).toBeLessThan(0.2);
    expect(ci!.high).toBeGreaterThan(0.2);
    expect(ci!.low).toBeGreaterThanOrEqual(0);
    expect(ci!.high).toBeLessThanOrEqual(1);
  });

  it('is null for an empty sample', () => {
    expect(wilsonInterval(0, 0)).toBeNull();
  });
});

describe('two-proportion test', () => {
  it('returns a small p-value for a large, clear difference', () => {
    const p = twoProportionPValue(20, 1000, 40, 1000);
    expect(p).not.toBeNull();
    expect(p!).toBeLessThan(0.01);
  });

  it('returns a large p-value for nearly identical rates', () => {
    const p = twoProportionPValue(100, 1000, 101, 1000);
    expect(p).not.toBeNull();
    expect(p!).toBeGreaterThan(0.5);
  });

  it('is null when a sample is empty or degenerate', () => {
    expect(twoProportionPValue(0, 0, 5, 100)).toBeNull();
    expect(twoProportionPValue(0, 100, 0, 100)).toBeNull();
  });
});

describe('Welch t-test', () => {
  it('is null for tiny samples and finite otherwise', () => {
    expect(welchPValue(1, 1, 1, 2, 1, 1)).toBeNull();
    const p = welchPValue(10, 4, 100, 12, 4, 100);
    expect(p).not.toBeNull();
    expect(p!).toBeLessThan(0.001);
  });
});

describe('summarizeExperiment', () => {
  const conversionOutcomes = {
    control: Array.from({ length: 200 }, (_, index) => (index < 20 ? 1 : 0)),
    treatment: Array.from({ length: 200 }, (_, index) => (index < 40 ? 1 : 0)),
  };

  it('reports per-variant rates, CI and a p-value when the sample is ready', () => {
    const summary = summarizeExperiment({
      flag: 'checkout_v2',
      variants,
      metricType: 'conversion',
      minSample: 200,
      exposuresByVariant: { control: 200, treatment: 200 },
      outcomesByVariant: conversionOutcomes,
      evaluatedAt: '2026-11-26T00:00:00.000Z',
    });

    expect(summary.sampleStatus).toBe('ready');
    expect(summary.variants[0]?.rate).toBeCloseTo(0.1);
    expect(summary.variants[1]?.rate).toBeCloseTo(0.2);
    expect(summary.variants[0]?.ci?.low).toBeLessThan(0.1);
    expect(summary.pValue).not.toBeNull();
    expect(summary.pValue!).toBeLessThan(0.01);
    expect(summary.significant).toBe(true);
    expect(summary.evaluatedAt).toBe('2026-11-26T00:00:00.000Z');
    expect(experimentBlocksGate(summary)).toBe(false);
  });

  it('marks an insufficient sample and blocks the gate', () => {
    const summary = summarizeExperiment({
      flag: 'checkout_v2',
      variants,
      metricType: 'conversion',
      minSample: 500,
      exposuresByVariant: { control: 200, treatment: 200 },
      outcomesByVariant: conversionOutcomes,
    });
    expect(summary.sampleStatus).toBe('insufficient');
    expect(summary.note).toContain('minimum sample');
    expect(experimentBlocksGate(summary)).toBe(true);
  });

  it('blocks on a breached numeric guardrail', () => {
    const summary = summarizeExperiment({
      flag: 'checkout_v2',
      variants,
      metricType: 'conversion',
      minSample: 200,
      exposuresByVariant: { control: 200, treatment: 200 },
      outcomesByVariant: conversionOutcomes,
      guardrail: { metric: 'error_rate', max: 0.02 },
      guardrailByVariant: { control: [0.01, 0.01], treatment: [0.05, 0.06] },
    });
    expect(summary.guardrail?.status).toBe('breached');
    expect(summary.note).toContain('guardrail error_rate breached');
    expect(experimentBlocksGate(summary)).toBe(true);
  });

  it('reports an unknown guardrail instead of zero when there is no data', () => {
    const summary = summarizeExperiment({
      flag: 'checkout_v2',
      variants,
      metricType: 'conversion',
      minSample: 200,
      exposuresByVariant: { control: 200, treatment: 200 },
      outcomesByVariant: conversionOutcomes,
      guardrail: { metric: 'error_rate', max: 0.02 },
    });
    expect(summary.guardrail?.status).toBe('unknown');
    expect(summary.variants[0]?.guardrailValue).toBeNull();
    expect(experimentBlocksGate(summary)).toBe(false);
  });

  it('keeps a legacy advisory guardrail as text, never a numeric threshold', () => {
    const summary = summarizeExperiment({
      flag: 'checkout_v2',
      variants,
      metricType: 'conversion',
      minSample: 200,
      exposuresByVariant: { control: 200, treatment: 200 },
      outcomesByVariant: conversionOutcomes,
      guardrailAdvisory: 'do not regress p95 latency',
    });
    expect(summary.guardrail?.metric).toBe('advisory');
    expect(summary.guardrail?.status).toBe('unknown');
    expect(summary.guardrail?.advisory).toBe('do not regress p95 latency');
    expect(summary.guardrail?.max).toBeUndefined();
  });

  it('computes a continuous result with Welch approximation', () => {
    const summary = summarizeExperiment({
      flag: 'latency',
      variants,
      metricType: 'continuous',
      minSample: 100,
      exposuresByVariant: { control: 100, treatment: 100 },
      outcomesByVariant: {
        control: Array.from({ length: 100 }, (_, index) => 100 + (index % 2)),
        treatment: Array.from({ length: 100 }, (_, index) => 80 + (index % 2)),
      },
    });
    expect(summary.sampleStatus).toBe('ready');
    expect(summary.variants[0]?.mean).toBeCloseTo(100.5);
    expect(summary.variants[1]?.mean).toBeCloseTo(80.5);
    expect(summary.pValue).not.toBeNull();
    expect(summary.note).toContain('welch_normal_approx');
  });
});
