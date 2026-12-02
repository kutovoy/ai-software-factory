# Design

## Context

See `proposal.md` — Why. The relevant current state:

- `planRegressionProof` (`packages/evals/src/regression-proof.ts`) receives `ChangedFileLike[]` and treats
  every non-deleted test file as requiring a pre-patch proof.
- `forgeOpenPullRequest` (`packages/orchestration/src/activities/forge.ts`) applies the patch to the branch
  base snapshot (`base.files`) and passes every changed file as `status: 'modified'`, because
  `applyPatch` returns `{ path, content }` only.
- `projectWorkItemEvent` (`packages/core/src/integrations/board.ts`) formats every `gate.requested` with the
  reply command and token, regardless of `payload.gate`.

## Goals / Non-Goals

**Goals:**

- A patch that only adds test files no longer makes the pre-patch proof required, so greenfield work can
  pass verify.
- The forge records accurate `added` / `modified` / `deleted` statuses for every changed file.
- Board threads show reply commands and tokens only for human gates, reducing noise and misleading prompts.
- Existing behavior for modified tests and human gates is unchanged.

**Non-Goals:**

- Changing the `regression` validation tier, the contract, or the verify gate's enforcement rules.
- Weakening the proof for modified tests or the test-change review for rewrites.
- Suppressing agent-gate decisions or other board projections.

## Decisions

### 1. Derive status in the forge from the base snapshot

`forgeOpenPullRequest` already has `base.files` (path → content at the branch head) and `files` (the applied
patch result, where `content === null` means deleted). Derive:

```ts
const changedFiles = files.map((change) => ({
  path: change.path,
  status:
    change.content === null
      ? 'deleted'
      : base.files[change.path] === undefined
        ? 'added'
        : 'modified',
}));
```

Alternative considered: extend `FileChange` with a status returned by `applyPatch`. Rejected because the
base snapshot is already available at the call site and the patch module is shared by other callers that do
not need statuses.

### 2. Require proof only for modified test files

In `planRegressionProof`, split the test files by status:

- `modifiedTestFiles` → `required = modifiedTestFiles.length > 0`;
- `addedTestFiles` → recorded for visibility, never required;
- `deleted` → excluded (existing behavior).

`testFiles` keeps the union so events and the review packet can show every test file in the patch; the plan
gains `addedTestFiles` (and keeps `reason: 'new_test_files_only'` when only added tests exist). The verify
gate already checks `regression.required && !regression.ok`, so a plan with no modified tests cannot stop
the gate.

Alternative considered: require a proof for added tests by running them against the pre-patch tree. Rejected:
the test file does not exist pre-patch, so this needs a synthetic checkout and a runner-side executor; it is
a larger change and the normal TDD case does not need it.

### 3. Project reply prompts only for human gates

In `projectWorkItemEvent`, `gate.requested` returns `null` unless `payload.gate === 'human'`. The
`gate.decided` projection still runs for every gate, so the thread records the agent/policy decision. This
is preferable to a neutral "agent gate requested" line, which would still add volume for no reply value.

Alternative considered: keep the request line but omit the token/reply commands. Rejected because the
"Gate is waiting" wording still misleads and the decision follows within seconds.

## Risks / Trade-offs

- **Renamed tests look added + deleted** → no pre-patch proof is required. Acceptable: a rename does not
  change behavior; the test-change review still flags deleted assertions.
- **A new test that should prove a bug is not forced to** → the review committee and the test-change review
  remain the guardrails for new tests. This matches `planTestChangeReview`, which already treats new tests as
  normal.
- **Agent-gate request lines disappear from the thread** → the decision line preserves the audit trail; the
  work-item event log still has `gate.requested`.
- **Status derivation depends on the base snapshot being the branch head** → `forgeOpenPullRequest` already
  checks out the branch before applying the patch; a re-run whose file is already on the base is classified
  `modified`, which is correct.

## Migration Plan

- No database migration; deploy the updated worker/API image.
- Rollback: revert the three code changes; no persisted state depends on them.
- Re-run a greenfield A/B to confirm the verify gate passes and the board thread no longer shows agent-gate
  reply prompts.
