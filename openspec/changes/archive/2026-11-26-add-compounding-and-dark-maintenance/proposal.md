# Proposal

## Why

The factory can measure itself, but it does not compound: failed gates do not produce durable lessons, routing
is still a guess about which harness/model is better, and there is no bounded nightly maintenance loop. This
change adds compounding and a safe dark loop without a new product.

## What Changes

- **Session lessons.** `extractLessons` derives bounded lessons from structured gate/validation/tool/context
  evidence; a `request_changes` records `lesson.proposed`. Only a human-approved lesson enters a context pack.
- **Benchmark-driven routing.** `chooseRouteFromBenchmarks` ranks measured harness/model results by pass rate,
  cost and a stable tie-break; a result below the minimum sample is not eligible.
- **Safe dark maintenance.** A cron automation can open one small lint/anti-pattern PR, capped by the risk-tier
  slop budget and reverted by the merge queue on red.
- **Experiment-driven routing.** A canary model/prompt variant can be gated by the factory experiment layer's
  success metric and guardrail (documented recipe; opt-in).

## Capabilities

### Modified Capabilities

- `factory-loop`: lesson proposals and benchmark routing input.
- `self-improvement`: lesson approval and provenance.
- `benchmarks`: measured routing eligibility.

## Impact

- Deterministic modules with tests; no model prose becomes policy.
- Dark maintenance is opt-in per factory; no global job.
- Code mode stays deferred (ADR-062).
