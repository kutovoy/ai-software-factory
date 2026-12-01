# Proposal

## Why

Generation is cheap; verification and review capacity are not. The factory already has a deterministic
validation contract, pre-patch regression proof, slop budgets, risk tiers and a merge queue, but four
review gaps remain:

- an agent can weaken or delete an existing test to make a change pass;
- a new dependency is counted but never vetted (models invent package names);
- a contract proves checks ran, not that the change meets the ticket's acceptance criteria;
- the merge gate trusts green check names instead of evidence bound to the exact commit.

This change closes those gaps with deterministic projections and an explicit waiver path. It is the
first four items from the Safe Software Factory review backlog (`research/safe-software-factory-pr-checks.md`).

## What Changes

- **Test-change review.** The forge records `test.change_review` when a patch deletes or rewrites an
  existing assertion/test in a test file. The verify gate stops an agent auto-approval until a human
  approves or a `test.change_waived` waiver (owner, reason, expiry) is recorded. New tests are not blocked.
- **Dependency policy.** `quality.dependencies` adds an allowlist, denylist, minimum package age and
  minimum OpenSSF Scorecard, and an optional registry-evidence requirement. The forge records
  `dependency.changed`; the review packet and gate block denied/not-allowlisted packages and missing or
  failing registry evidence (age, Scorecard, CVEs).
- **Acceptance-criteria mapping.** The validation contract carries `acceptanceCriteria`; the verify agent
  reports one evidence item per criterion; the projection lists criterion → pass/fail/missing and a
  missing required criterion is a deterministic stop (and a human gate).
- **Evidence attestation.** At the verify gate the loop records `evidence.attestation`: commit SHA,
  definition commit, tool versions, validation/acceptance/test-change/dependency status, waivers,
  human vs agent approvals and a SHA-256 hash over the payload. The merge queue refuses a pull request
  whose branch head has no valid attestation for that exact commit.
- **Waiver API.** `POST /api/v1/factories/{factoryId}/work-items/{id}/waivers` records a bounded waiver
  (kind, owner, reason, expiry) for test-change or dependency violations.

## Capabilities

### Modified Capabilities

- `validation-contract`: acceptance criteria and their projection.
- `factory-loop`: test-change review, dependency policy, attestation at verify.
- `merge-queue`: attestation gate bound to the branch head.
- `http-api`: waiver route.
- `web-console`: review packet renders test-change, dependency, criteria and attestation status; help.

## Impact

- Additive schema fields and event types; no DB migration.
- `quality.dependencies` and `acceptanceCriteria` are opt-in; existing factories validate unchanged.
- Attestation is required only when the merge queue runs with a real forge; the fake forge path records it too.
- Help, README, STATUS and ROADMAP are updated in the same change.
