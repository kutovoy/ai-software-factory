# Tasks

## 1. Compose and bootstrap

- [x] 1.1 Add `growthbook` + `growthbook-db` services, volumes and healthchecks.
- [x] 1.2 Pass `GROWTHBOOK_*` env to api/worker and the public URL/enabled flag to web.
- [x] 1.3 Add an idempotent `scripts/growthbook-bootstrap.sh` (admin, org, API key, project,
  environment, SDK connection, secret names, restart).
- [x] 1.4 Extend `scripts/smoke.sh` with a GrowthBook health/link check.

## 2. Core contract

- [x] 2.1 Add `growthbook` to `EXPERIMENT_PROVIDERS` and optional host/project/environment/owner/
  API-key secret fields to the `experiments` schema.
- [x] 2.2 Add `resolveExperimentsConfig` and event types `experiment.flag_created`,
  `experiment.flag_evaluated`, `experiment.failed`.

## 3. Orchestration

- [x] 3.1 Add a GrowthBook client: ensure a boolean feature, evaluate via the SDK payload.
- [x] 3.2 Add `ensureExperimentFlagActivity` with idempotent events and honest failures.
- [x] 3.3 Call it before the loop; carry the flag into stage prompts and the PR body.
- [x] 3.4 Tests: flag naming, client parsing/errors, event idempotency.

## 4. Console

- [x] 4.1 Group Forgejo + GrowthBook under an External toolkit submenu.
- [x] 4.2 Show the work-item experiment card with a GrowthBook feature link.
- [x] 4.3 Update help (menu reference, work items, settings, experiments) and E2E nav.

## 5. Verification

- [x] 5.1 `bun run ci`, `openspec validate --all`, `bash scripts/smoke.sh`, Playwright.
- [x] 5.2 Declare GrowthBook on `hello-nextjs`, rerun the cycle, assert the flag exists and
  evaluates to `true`.
