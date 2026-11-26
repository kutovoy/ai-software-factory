/**
 * Benchmark-driven routing (change `add-compounding-and-dark-maintenance`).
 *
 * Risk-aware routing sends high-stakes work to a deeper tier, but it still guesses which
 * harness/model is better. This module turns measured benchmark results into a deterministic
 * choice: filter by stage, require a minimum sample, then rank by pass rate and cost. It never
 * promotes a configuration that has not been measured.
 */

export interface BenchmarkRouteResult {
  harness: string;
  model: string;
  /** Observed pass rate in [0,1]. */
  passRate: number;
  /** Observed cost per run in USD. */
  costUsd: number;
  /** Number of benchmark trials behind the result. */
  sample: number;
  /** Definition commit or benchmark id the result came from. */
  sourceRef: string;
}

export interface BenchmarkRoutingInput {
  stage: string;
  /** Minimum trials before a result is eligible. Defaults to 3. */
  minSample?: number;
  results: BenchmarkRouteResult[];
  /** Optional hard cap; a result above it is ineligible. */
  maxCostUsd?: number;
}

export interface BenchmarkRoutingDecision {
  chosen: BenchmarkRouteResult | null;
  /** Stable reason when nothing is eligible; null when a result was chosen. */
  reason: string | null;
  /** All eligible results, best first. */
  ranked: BenchmarkRouteResult[];
}

/**
 * Chooses the best measured configuration for a stage: highest pass rate, then lowest cost,
 * then harness/model for a stable tie-break. A result below `minSample` is not eligible.
 */
export function chooseRouteFromBenchmarks(
  input: BenchmarkRoutingInput,
): BenchmarkRoutingDecision {
  const minSample = Math.max(1, input.minSample ?? 3);
  const eligible = input.results
    .filter((result) => result.sample >= minSample)
    .filter((result) => (input.maxCostUsd === undefined ? true : result.costUsd <= input.maxCostUsd))
    .filter(
      (result) =>
        Number.isFinite(result.passRate) &&
        result.passRate >= 0 &&
        result.passRate <= 1 &&
        Number.isFinite(result.costUsd),
    )
    .sort(
      (a, b) =>
        b.passRate - a.passRate ||
        a.costUsd - b.costUsd ||
        `${a.harness}/${a.model}`.localeCompare(`${b.harness}/${b.model}`),
    );

  if (eligible.length === 0) {
    return {
      chosen: null,
      reason: `no measured result for ${input.stage} with sample >= ${minSample}`,
      ranked: [],
    };
  }
  return { chosen: eligible[0] ?? null, reason: null, ranked: eligible };
}
