# Proposal

## Why

The factory can declare an experiment on a mission plan, but until now that record was metadata
only: no provider was called, no flag existed, and the loop could not prove the change was behind
a real flag. The experiment block was a promise the factory never kept.

## What Changes

- **GrowthBook as a self-hosted provider.** Compose runs GrowthBook (front-end, API, MongoDB) next
  to the forge; a bootstrap script provisions the admin, organization, API key, project, SDK
  connection and secrets. No provider credential is written to a definition or a log.
- **Real flag lifecycle.** When a factory declares `experiments.provider: growthbook`, the loop
  ensures a boolean feature flag exists in GrowthBook before the first stage, evaluates it through
  the SDK payload with the client key, and records `experiment.flag_created` /
  `experiment.flag_evaluated` / `experiment.failed` events. The flag and its value are carried into
  the stage prompt and the pull-request body.
- **External toolkit menu.** Forgejo and GrowthBook are grouped under one "External toolkit"
  submenu in the left rail instead of a single forge link.
- **Work-item experiment card.** Work-item detail shows the provider, flag, value, host and a link
  to the feature in GrowthBook, from the recorded events.
- **Hello-world proof.** The `hello-nextjs` factory declares GrowthBook and the cycle script
  asserts the flag exists and evaluates to `true` after the run.

## Capabilities

### Modified Capabilities

- `factory-definition`: `experiments` block accepts `growthbook`, API/SDK secret references, host,
  project, environment and owner.
- `factory-loop`: experiment flag creation/evaluation before the loop, events, prompt and PR body.
- `web-console`: external toolkit submenu and the work-item experiment card.

## Impact

- Additive schema/config; old definitions validate unchanged.
- No DB migration: experiment state lives in work-item events and the GrowthBook instance.
- Compose adds GrowthBook + MongoDB; the bootstrap script writes credentials to `.env` only.
- Tests: schema, flag client, event recording, nav/experiment projection, Playwright nav.
