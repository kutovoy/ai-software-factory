# Design

## Lessons

`extractLessons` reads gate feedback/reason, failed validation checks, tool errors and context misses. It emits
at most five lessons, deduplicated by kind+summary, with a deterministic id and provenance
(`runId`, `workItemId`, `stage`). `mergeLessons` keeps a bounded list. The workflow records `lesson.proposed`
on `request_changes`; `lesson.approved` is the human promotion that lets the existing context-pack builder pick
it up.

## Benchmark routing

`chooseRouteFromBenchmarks` filters by `sample >= minSample` and an optional cost cap, then sorts by pass rate
desc, cost asc, and `harness/model` for a stable tie-break. A stage with no measured result returns an honest
reason; the caller keeps the existing risk-aware routing rather than inventing a model.

## Dark maintenance

Recipe (opt-in, per factory):

```yaml
automations:
  nightly-maintenance:
    schedule: "0 3 * * *"
    title: "Nightly anti-pattern maintenance"
    prompt: "Fix one small lint/anti-pattern issue. Stay within the low-risk slop budget. Open one PR."
```

It runs under the low risk tier: `quality.slopBudget` caps the diff, the merge queue runs checks and reverts on
red, and a human review gate is forced if the diff exceeds the budget. No global nightly job is enabled by
default.

## Experiment-driven routing

A canary model/prompt variant uses the same Flipt flag + factory experiment layer: exposures/outcomes are
recorded by the app, the guardrail blocks a bad variant, and cleanup disables the flag. This is a recipe, not a
new scheduler.
