# Proposal

## Why

The board A/B verification exposed two deterministic false stops/noise sources. A greenfield project
(`site/` with a brand-new test file) was escalated by the verify gate because `planRegressionProof`
requires a pre-patch proof for any test file in the patch, while `forgeOpenPullRequest` hardcodes every
changed file as `status: 'modified'`; a test that did not exist before the patch cannot have a pre-patch
run. Separately, the board projector posts a "Gate is waiting" reply prompt (with a token) for agent
gates that the worker decides immediately, inviting humans to reply to gates that are not pending.

## What Changes

- **Added tests do not require pre-patch proof.** `planRegressionProof` requires proof only for
  `modified` test files. `added` test files are recorded for visibility but do not make the proof
  required; `deleted` tests remain excluded.
- **Forge derives file status.** `forgeOpenPullRequest` derives `added` / `modified` / `deleted` for
  each changed file from the branch base snapshot instead of passing `status: 'modified'` for all.
- **Board gate projection is human-only.** `projectWorkItemEvent` projects the reply command and bound
  token only for `gate: 'human'`. `agent` and `policy:*` gate requests are not projected as waiting;
  their `gate.decided` projection still records the decision. This removes misleading reply prompts and
  cuts thread volume.
- Tests cover added vs modified regression plans, forge status derivation, and human vs agent gate
  projections.

## Capabilities

### New Capabilities

- None.

### Modified Capabilities

- `factory-loop`: Pre-patch test proof applies to modified tests, not added tests; the forge records
  accurate file statuses.
- `integrations`: Board thread projection includes the reply command and token only for human gates.

## Impact

- `packages/evals/src/regression-proof.ts` and its tests.
- `packages/orchestration/src/activities/forge.ts` (file status derivation).
- `packages/core/src/integrations/board.ts` and `packages/core/test/board.test.ts`.
- No database migration, no API route/shape change, no new dependency.
- Existing factories and runs are unaffected except that a greenfield patch with only added tests no
  longer stops the verify gate, and board threads no longer show agent-gate reply prompts.
