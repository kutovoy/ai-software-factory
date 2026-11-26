/**
 * Deterministic experiment statistics (change `add-experiment-outcomes-and-cleanup`).
 *
 * Flipt assigns variants; this module decides whether the result is real. It is pure and
 * fixed-horizon: the caller decides when to evaluate, and the summary records `evaluatedAt`.
 * Missing data is `unknown`, never zero. No model prose, no sequential peeking.
 */

export type ExperimentMetricType = 'conversion' | 'continuous';
export type ExperimentSampleStatus = 'ready' | 'insufficient';
export type ExperimentGuardrailStatus = 'ok' | 'breached' | 'unknown';

export interface ExperimentVariantSpec {
  key: string;
  weight: number;
}

export interface ExperimentGuardrailSpec {
  metric: string;
  max?: number;
  min?: number;
}

export interface ExperimentVariantResult {
  key: string;
  weight: number;
  /** Units assigned to this variant. */
  exposures: number;
  /** Metric observations recorded for this variant. */
  outcomes: number;
  /** Conversion successes (`value > 0`); null for a continuous metric. */
  successes: number | null;
  /** Conversion rate; null for a continuous metric or no exposures. */
  rate: number | null;
  /** Wilson 95% interval for the conversion rate; null when not computable. */
  ci: { low: number; high: number } | null;
  /** Mean metric value for a continuous metric; null otherwise. */
  mean: number | null;
  /** Sample variance for a continuous metric; null otherwise. */
  variance: number | null;
  /** Aggregate guardrail value; null when no observations. */
  guardrailValue: number | null;
  guardrailStatus: ExperimentGuardrailStatus;
}

export interface ExperimentSummary {
  flag: string;
  metricType: ExperimentMetricType;
  variants: ExperimentVariantResult[];
  sampleStatus: ExperimentSampleStatus;
  minSample: number;
  /** Two-sided p-value for the first two variants; null when not computable. */
  pValue: number | null;
  /** True when pValue < 0.05; null when no p-value. */
  significant: boolean | null;
  guardrail: {
    metric: string;
    max?: number;
    min?: number;
    status: ExperimentGuardrailStatus;
    /** Legacy advisory text; never converted to a numeric threshold. */
    advisory: string | null;
  } | null;
  evaluatedAt: string;
  /** Human-readable reason when a result is not actionable; null when ready. */
  note: string | null;
}

export interface ExperimentAggregateInput {
  flag: string;
  variants: ExperimentVariantSpec[];
  metricType: ExperimentMetricType;
  minSample: number;
  exposuresByVariant: Record<string, number>;
  outcomesByVariant: Record<string, number[]>;
  guardrail?: ExperimentGuardrailSpec | null;
  guardrailByVariant?: Record<string, number[]>;
  guardrailAdvisory?: string | null;
  evaluatedAt?: string;
}

/** Abramowitz–Stegun approximation of `erf` (max error ~1.5e-7). */
function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const y =
    1 -
    (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t +
      0.254829592) *
      t *
      Math.exp(-ax * ax);
  return sign * y;
}

/** Standard normal CDF. */
export function normalCdf(z: number): number {
  return 0.5 * (1 + erf(z / Math.SQRT2));
}

/** Wilson score interval for a binomial proportion (z = 1.96 by default). */
export function wilsonInterval(
  successes: number,
  n: number,
  z = 1.96,
): { low: number; high: number } | null {
  if (n <= 0) return null;
  const p = successes / n;
  const denom = 1 + (z * z) / n;
  const centre = (p + (z * z) / (2 * n)) / denom;
  const margin = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / denom;
  return {
    low: Math.max(0, centre - margin),
    high: Math.min(1, centre + margin),
  };
}

/** Two-sided p-value for a two-proportion z-test; null when a sample is empty or degenerate. */
export function twoProportionPValue(
  successesA: number,
  nA: number,
  successesB: number,
  nB: number,
): number | null {
  if (nA <= 0 || nB <= 0) return null;
  const pooled = (successesA + successesB) / (nA + nB);
  if (pooled <= 0 || pooled >= 1) return null;
  const se = Math.sqrt(pooled * (1 - pooled) * (1 / nA + 1 / nB));
  if (se === 0) return null;
  const z = (successesA / nA - successesB / nB) / se;
  return Math.min(1, Math.max(0, 2 * (1 - normalCdf(Math.abs(z)))));
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function sampleVariance(values: number[]): number | null {
  if (values.length < 2) return null;
  const m = mean(values) as number;
  return values.reduce((sum, value) => sum + (value - m) ** 2, 0) / (values.length - 1);
}

/**
 * Welch's t-test, reported with a normal approximation. At the minimum sample sizes the
 * factory enforces (>= 100) the difference is negligible, and the result is labelled
 * `welch_normal_approx` in the note rather than pretending to be exact.
 */
export function welchPValue(
  meanA: number,
  varianceA: number,
  nA: number,
  meanB: number,
  varianceB: number,
  nB: number,
): number | null {
  if (nA < 2 || nB < 2) return null;
  const se = Math.sqrt(varianceA / nA + varianceB / nB);
  if (!Number.isFinite(se) || se === 0) return null;
  const t = (meanA - meanB) / se;
  return Math.min(1, Math.max(0, 2 * (1 - normalCdf(Math.abs(t)))));
}

function guardrailStatus(
  value: number | null,
  guardrail: ExperimentGuardrailSpec | null | undefined,
): ExperimentGuardrailStatus {
  if (!guardrail || value === null) return 'unknown';
  if (typeof guardrail.max === 'number' && value > guardrail.max) return 'breached';
  if (typeof guardrail.min === 'number' && value < guardrail.min) return 'breached';
  return 'ok';
}

/**
 * Summarises an experiment from exposures and metric outcomes. Deterministic: the same input
 * always produces the same result (apart from the caller-supplied `evaluatedAt`).
 */
export function summarizeExperiment(input: ExperimentAggregateInput): ExperimentSummary {
  const variants: ExperimentVariantResult[] = input.variants.map((variant) => {
    const exposures = Math.max(0, input.exposuresByVariant[variant.key] ?? 0);
    const outcomes = input.outcomesByVariant[variant.key] ?? [];
    const guardrailValues = input.guardrailByVariant?.[variant.key] ?? [];
    const guardrailValue = mean(guardrailValues);

    if (input.metricType === 'conversion') {
      const successes = outcomes.filter((value) => value > 0).length;
      const rate = exposures > 0 ? successes / exposures : null;
      return {
        key: variant.key,
        weight: variant.weight,
        exposures,
        outcomes: outcomes.length,
        successes,
        rate,
        ci: rate === null ? null : wilsonInterval(successes, exposures),
        mean: null,
        variance: null,
        guardrailValue,
        guardrailStatus: guardrailStatus(guardrailValue, input.guardrail),
      };
    }

    const m = mean(outcomes);
    const variance = sampleVariance(outcomes);
    return {
      key: variant.key,
      weight: variant.weight,
      exposures,
      outcomes: outcomes.length,
      successes: null,
      rate: null,
      ci: null,
      mean: m,
      variance,
      guardrailValue,
      guardrailStatus: guardrailStatus(guardrailValue, input.guardrail),
    };
  });

  const sampleStatus: ExperimentSampleStatus = variants.every((variant) =>
    input.metricType === 'conversion'
      ? variant.exposures >= input.minSample
      : variant.outcomes >= input.minSample,
  )
    ? 'ready'
    : 'insufficient';

  const [a, b] = variants;
  let pValue: number | null = null;
  if (a && b) {
    if (input.metricType === 'conversion') {
      pValue = twoProportionPValue(a.successes ?? 0, a.exposures, b.successes ?? 0, b.exposures);
    } else if (a.mean !== null && b.mean !== null && a.variance !== null && b.variance !== null) {
      pValue = welchPValue(a.mean, a.variance, a.outcomes, b.mean, b.variance, b.outcomes);
    }
  }

  const guardrailBreached = variants.some((variant) => variant.guardrailStatus === 'breached');
  const guardrailUnknown = variants.every((variant) => variant.guardrailStatus === 'unknown');
  const guardrailStatusValue: ExperimentGuardrailStatus = guardrailBreached
    ? 'breached'
    : guardrailUnknown
      ? 'unknown'
      : 'ok';

  const notes: string[] = [];
  if (sampleStatus === 'insufficient') {
    notes.push(`minimum sample ${input.minSample} per variant not reached`);
  }
  if (input.guardrail && guardrailStatusValue === 'breached') {
    notes.push(`guardrail ${input.guardrail.metric} breached`);
  }
  if (input.guardrail && guardrailStatusValue === 'unknown') {
    notes.push(`guardrail ${input.guardrail.metric} has no observations`);
  }
  if (input.metricType === 'continuous' && pValue !== null) {
    notes.push('welch_normal_approx');
  }

  return {
    flag: input.flag,
    metricType: input.metricType,
    variants,
    sampleStatus,
    minSample: input.minSample,
    pValue,
    significant: pValue === null ? null : pValue < 0.05,
    guardrail: input.guardrail
      ? {
          metric: input.guardrail.metric,
          ...(typeof input.guardrail.max === 'number' ? { max: input.guardrail.max } : {}),
          ...(typeof input.guardrail.min === 'number' ? { min: input.guardrail.min } : {}),
          status: guardrailStatusValue,
          advisory: input.guardrailAdvisory ?? null,
        }
      : input.guardrailAdvisory
        ? {
            metric: 'advisory',
            status: 'unknown',
            advisory: input.guardrailAdvisory,
          }
        : null,
    evaluatedAt: input.evaluatedAt ?? new Date().toISOString(),
    note: notes.length > 0 ? notes.join('; ') : null,
  };
}

/** True when the result must stop a gate: too little data or a breached guardrail. */
export function experimentBlocksGate(summary: ExperimentSummary): boolean {
  return summary.sampleStatus !== 'ready' || summary.guardrail?.status === 'breached';
}
