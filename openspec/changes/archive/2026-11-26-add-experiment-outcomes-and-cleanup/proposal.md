# Proposal

## Why

Phase 0 gave the factory a real flag, but the lifecycle stops at evaluation: the factory records intent, not
outcome. A flag can accumulate forever, a guardrail is only a string, and a reviewer cannot see whether the
experiment actually worked. The factory's scarce resource is human judgment, so an experiment must produce a
deterministic result and a cleanup obligation rather than another dashboard to read.

## What Changes

- **Experiment definition.** A plan or factory can declare variants, a unit attribute, a success metric, a
  numeric guardrail, a minimum sample and a cleanup window. Legacy string guardrails stay valid.
- **Exposure/outcome events.** `experiment.exposure`, `experiment.outcome`, `experiment.result`,
  `experiment.cleanup_due` and `experiment.cleaned` join the append-only work-item event log.
- **Token-scoped ingest.** `POST /api/v1/experiments/:flag/exposures` and `/outcomes` let a generated app
  record aggregate-safe data with a factory experiment token; console admins can use their session.
- **Deterministic statistics.** `packages/evals/src/experiment.ts` computes per-variant counts, conversion
  rate + Wilson interval, a two-proportion test, mean + Welch's t-test for continuous metrics, a sample-size
  guard and a guardrail status. Missing data is `unknown`, never zero; no model prose.
- **Gate stop.** At the review gate the loop records `experiment.result`; a guardrail breach or insufficient
  sample forces a human gate with the deterministic reason. An agent gate is not allowed to approve it.
- **Cleanup.** A due cleanup disables the Flipt flag, records `experiment.cleaned`, and opens one removal
  work item. No stale flags.
- **UI/help.** The experiment card shows variants, sample, result, CI, p-value, guardrail and cleanup; the
  Inbox/mission surfaces link to it.

## Capabilities

### Modified Capabilities

- `factory-definition`: structured experiment fields; legacy plans validate.
- `factory-loop`: exposure/outcome/result/cleanup events, gate stop and cleanup work item.
- `http-api`: token-scoped exposure/outcome ingest.
- `web-console`: experiment result card and help.

## Impact

- Additive schema and event types; no DB migration (events are JSONB).
- New deterministic module in `packages/evals` with tests.
- Flipt cleanup disables the flag (v1 has no archive state); deletion stays a removal work item.
- No third-party statistics engine.
