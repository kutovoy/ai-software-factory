# Design

## Test-change review

`planTestChangeReview(patch)` is a pure parser over the unified diff. A file is a test file when its path
matches `__tests__/`, `tests/`, `test/`, `spec/`, `*.test.*`, `*.spec.*`, `test_*.py` or `*_test.go`.
Inside a test-file hunk it counts deleted assertion/test-declaration lines (`expect(`, `assert`,
`should`, `t.Error`, `pytest.raises`, `self.assert*`, `assert_eq!`, `assertEquals`, `require.Equal`, test
declarations) and detects a deleted test file. `required` is true only when an existing test file loses an
assertion/declaration or is deleted; a new test file or pure additions never block.

The forge records `test.change_review` with `{required, testFiles, deletedAssertions, owner, reason}`.
The verify stage reads the newest event and the newest `test.change_waived` waiver. A waiver is valid when
its `expiresAt` is absent or in the future. Missing approval/waiver makes an agent gate `request_changes`;
a human verify approval counts as the approval and the packet shows the status. A waiver is recorded by the
waiver API with `owner`, `reason` and optional `expiresAt`; no secret or model claim is trusted.

## Dependency policy

`parseDependencyChanges(patch)` reads `package.json` hunks and emits added/removed package entries. A name
that appears in both added and removed is a version bump, not a new dependency, so it is not treated as new.

`evaluateDependencyPolicy(changes, policy, evidence)` is deterministic:

- `deny` → `denied`;
- non-empty `allow` (exact or `@scope/*`) and an added package outside it → `not_allowlisted`;
- registry evidence (`{name,status,ageDays,scorecard,cves}`) with `status: fail`, `ageDays < maxAgeDays`,
  `scorecard < minScorecard` or a non-empty `cves` → the matching violation;
- `requireRegistryEvidence` and no evidence for an added package → `missing_evidence`.

The forge records `dependency.changed` with the changes, policy and evaluation; the verify run reports
`dependencies` evidence in its fenced JSON and the stage records `dependency.review`. The review packet
merges both into one status. Violations block an agent gate; the waiver API can record a bounded
`dependency.waived` waiver, which the packet reports as `waived`.

## Acceptance criteria

`ValidationContract.acceptanceCriteria` is an array of `{id,title,required?}`. The evidence instruction now
asks for a second array in the same fenced block:

```json
{"validation":[...],"criteria":[{"id":"<criterion id>","status":"pass|fail","evidence":"<...>"}]}
```

`parseValidationReport` returns checks and criteria; `evaluateAcceptanceCriteria` maps each criterion to
`pass`, `fail` or `missing`. A missing required criterion makes the contract projection incomplete and the
verify gate stops (`validationFailed`). The review packet carries the same projection so a human sees which
criterion has no evidence.

## Evidence attestation

`recordEvidenceAttestation` (activity, Node crypto) builds:

- `commit` from the newest `pr.commit` event (recorded by the forge at PR open);
- `definitionCommit`, `factory`, `workItemId`, `riskTier`;
- `toolVersions` (`node`, `bun`, `typescript` when available);
- validation + acceptance projections from the newest `validation.evidence`;
- test-change and dependency statuses from their events and waivers;
- approvals from `gate.decided` events (`human` when `automatic !== true`);
- open findings from `review.findings` when present.

The payload is canonicalized with `attestationSubject` (stable JSON) and hashed with SHA-256. The event
`evidence.attestation` stores the payload plus `hash`.

`verifyEvidenceAttestation(workItemId, commit)` requires the newest attestation to match `commit`, recompute
the same hash, and report `validation.complete`, `acceptance.complete`, no pending test-change review and no
dependency violations. The merge activity resolves the pull request branch head with `forge.checkout` and
passes a verifier to the merge engine.

`MergeQueueOptions.attestation` is an optional hook. Before merging an item the engine calls it; a negative
answer marks the item `needs_human` with `reason: attestation_missing` (or the reported reason) and emits
`merge.item.needs_human` without merging. Existing callers that pass no hook keep today's behaviour.

## Waiver API

`POST /api/v1/factories/{factoryId}/work-items/{id}/waivers` accepts
`{kind: 'test_change'|'dependency', owner, reason, expiresAt?}`. It records the matching `test.change_waived`
or `dependency.waived` event and returns the recorded waiver. It is factory-scoped and owner-checked like the
other work-item routes. Waivers are append-only; an expired waiver is ignored by the gate.

## Review packet

`ReviewPacket` gains `testChangeReview`, `dependencies`, `acceptanceCriteria` and `attestation`. All are
additive; `packetFromPayload` supplies honest defaults for packets recorded before this change. The web
`ReviewPacketWire` marks them optional and the card renders one compact evidence section.
