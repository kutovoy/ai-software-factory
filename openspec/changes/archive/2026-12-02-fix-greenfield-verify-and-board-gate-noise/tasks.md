# Tasks

## 1. Regression proof for greenfield patches

- [x] 1.1 Update `planRegressionProof` to split test files by status: require the pre-patch proof only for
  `modified` tests, record `added` tests for visibility, and exclude `deleted` tests.
- [x] 1.2 Derive `added` / `modified` / `deleted` in `forgeOpenPullRequest` from `base.files` instead of
  passing `status: 'modified'` for every changed file.
- [x] 1.3 Add tests: added-only patch is not required; modified test is required; deleted test is excluded;
  mixed patch reports the added files without requiring them.

## 2. Board gate projection

- [x] 2.1 `projectWorkItemEvent` projects the reply command and bound token only for `gate: 'human'`;
  `agent` and `policy:*` gate requests return no projection.
- [x] 2.2 Keep the `gate.decided` projection for every gate.
- [x] 2.3 Add tests: human gate includes the token and reply commands; agent gate returns `null`; the
  decision still projects.

## 3. Verification and docs

- [x] 3.1 Run the affected package tests (`packages/core`, `packages/evals`, `packages/orchestration`).
- [x] 3.2 Run `bun run ci` and `openspec validate --all`.
- [x] 3.3 Update `docs/STATUS.md`, `research/board-ab-comparison.md` and the README `## What's new` entry.
- [x] 3.4 Record the follow-up: re-run a focused greenfield A/B when the next greenfield factory is exercised;
  the unit/integration tests in 1.3 and 2.3 verify the changed behaviour now.
