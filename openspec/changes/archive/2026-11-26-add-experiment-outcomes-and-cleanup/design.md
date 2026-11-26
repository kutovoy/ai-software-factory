# Design

## Definition

```yaml
experiment:
  flag: checkout_v2
  variants:
    - { key: control, weight: 50 }
    - { key: treatment, weight: 50 }
  unitAttribute: sub
  successMetric: conversion
  minSample: 200
  guardrail:
    metric: error_rate
    max: 0.02
  cleanupAfterDays: 14
```

The mission schema keeps `successMetric` as a human label and `guardrail` as an optional legacy string. New
optional fields (`variants`, `unitAttribute`, `minSample`, `guardrailMetric`, `guardrailMax`, `guardrailMin`)
are additive; a plan without them resolves to a two-variant 50/50 default, `unitAttribute: sub`, `minSample:
100`, and no numeric guardrail. A string-only guardrail is recorded as `advisory` and never invented into a
number.

## Events

| event | payload |
|---|---|
| `experiment.exposure` | `{flag, variant, unitHash, at}` |
| `experiment.outcome` | `{flag, variant, metric, value, at}` |
| `experiment.result` | `{flag, variants, metricType, n, rate, ci, pValue, guardrail, sampleStatus, gate}` |
| `experiment.cleanup_due` | `{flag, dueAt}` |
| `experiment.cleaned` | `{flag, archivedAt, workItemId}` |

`unitHash` is a SHA-256 of the unit id with a per-factory salt; raw ids and emails never enter the log.

## Ingest

`POST /experiments/:flag/exposures` `{variant, unitId}` and `POST /experiments/:flag/outcomes`
`{variant, metric, value, unitId}`. The route resolves the factory's `experiments.ingestSecret` name (or
`EXPERIMENT_INGEST_TOKEN`), compares an `x-experiment-token` header, hashes the unit id and appends the event
to the work item that owns the flag. Console admins may use their session instead. Unknown flags return 404;
a body over the cap returns `payload_too_large`; missing/invalid token returns `403 experiment_token_invalid`.

## Statistics

- Conversion: per-variant `n`, successes, rate, Wilson 95% interval, two-proportion z-test (two-sided p).
- Continuous: per-variant mean/variance, Welch's t-test.
- `sampleStatus`: `insufficient` when any variant has fewer than `minSample`; the gate never approves on it.
- Guardrail: aggregate metric per variant; `ok` when within `[min,max]`, `breached` when outside, `unknown`
  when the metric has no data. A breach blocks; unknown is reported, not silently treated as ok.
- Fixed horizon: no peeking. The caller decides when to evaluate; the result records `evaluatedAt`.

## Gate and cleanup

Before the review gate, `evaluateExperimentActivity` reads the flag's events, computes the result and records
`experiment.result`. If `sampleStatus` is `insufficient` or the guardrail is `breached`, the workflow forces a
human review gate with a deterministic finding and the agent gate cannot auto-approve. A human can waive with
a recorded reason.

On ship, `cleanupExperimentActivity` checks `cleanupDueAt`. When due it calls Flipt to disable the flag,
records `experiment.cleaned`, and opens one removal work item (`source: api`, title
`Remove experiment flag <flag>`) through the same create + start path as automation. If the work item cannot
be started, the event records the reason instead of claiming success.

## UI

Work-item detail extends the experiment card with variants, sample per variant, rate/CI, p-value, guardrail
status and cleanup due/cleaned. The card is built only from events; a missing result says "not evaluated".
