# Tasks

## 1. Schema and events

- [x] 1.1 Extend `MissionExperiment` and its schema with variants, unit attribute, min sample, numeric guardrail.
- [x] 1.2 Add `experiment.exposure`, `experiment.outcome`, `experiment.result`, `experiment.cleanup_due`,
  `experiment.cleaned` event types.
- [x] 1.3 Resolver with safe defaults and legacy compatibility.

## 2. Statistics

- [x] 2.1 `packages/evals/src/experiment.ts`: Wilson interval, two-proportion z-test, Welch t-test.
- [x] 2.2 Deterministic `summarizeExperiment` with sample guard and guardrail status.
- [x] 2.3 Tests: known fixtures, insufficient sample, guardrail breach, unknown metric.

## 3. Ingest

- [x] 3.1 Token-scoped `POST /experiments/:flag/exposures` and `/outcomes`.
- [x] 3.2 Hash unit ids; reject PII-shaped raw ids? (hash only; never store raw).
- [x] 3.3 OpenAPI + tests.

## 4. Gate and cleanup

- [x] 4.1 `evaluateExperimentActivity` records `experiment.result` and returns a gate verdict.
- [x] 4.2 Workflow forces a human gate on insufficient sample / guardrail breach.
- [x] 4.3 `cleanupExperimentActivity` disables the flag, records `experiment.cleaned`, opens a removal item.
- [x] 4.4 Tests: result idempotency, breach stop, cleanup idempotency.

## 5. UI and docs

- [x] 5.1 Experiment card: variants, sample, result, CI, p-value, guardrail, cleanup.
- [x] 5.2 Help/README/STATUS/ROADMAP/DECISIONS.
- [x] 5.3 Verify with a two-variant experiment and a guardrail breach.
