# Spec Delta

## ADDED Requirements

### Requirement: Test-change review

A patch that removes or rewrites an existing assertion or test declaration SHALL require an explicit
test-change review before the verify gate can auto-approve.

#### Scenario: Existing assertion removed
- **WHEN** the captured patch deletes an assertion/test declaration from an existing test file
- **THEN** the forge records `test.change_review` with the test files, deleted count and owner
- **AND** an agent gate reports `request_changes` until a human approval or waiver is recorded

#### Scenario: New tests only
- **WHEN** the patch adds a new test file or only adds assertions
- **THEN** no test-change review is required
- **AND** the normal validation path continues

#### Scenario: Waiver
- **WHEN** a `test.change_waived` waiver with an owner, reason and unexpired `expiresAt` is recorded
- **THEN** the gate may pass
- **AND** the review packet reports the waiver instead of a pending review

### Requirement: Dependency policy

A factory MAY declare `quality.dependencies`. When it does, every added dependency SHALL be checked against
the allowlist, denylist, package age, Scorecard and registry evidence before the verify gate passes.

#### Scenario: Denied or not allowlisted
- **WHEN** an added package is on the denylist or outside a non-empty allowlist
- **THEN** the forge records `dependency.changed` with a `violations` status
- **AND** an agent gate reports `request_changes`

#### Scenario: Registry evidence required
- **WHEN** `requireRegistryEvidence` is on and an added package has no evidence
- **THEN** the package is listed as `missing_evidence`
- **AND** the gate stops until evidence or a waiver is recorded

#### Scenario: Version bump
- **WHEN** a package appears in both the added and removed lines of the same `package.json`
- **THEN** it is treated as a version change, not a new dependency
- **AND** it does not require allowlist approval

### Requirement: Evidence attestation

The verify stage SHALL record an `evidence.attestation` bound to the pull request commit, and the merge
queue SHALL refuse a pull request whose branch head has no valid attestation.

#### Scenario: Attestation recorded
- **WHEN** the verify gate completes
- **THEN** `evidence.attestation` records the commit, definition commit, tool versions, validation and
  acceptance status, test-change and dependency status, waivers, approvals and a SHA-256 hash
- **AND** the review packet links the attestation

#### Scenario: Stale attestation
- **WHEN** the pull request branch head no longer matches the attested commit
- **THEN** the merge queue marks the item `needs_human` with an attestation reason
- **AND** nothing merges

#### Scenario: Invalid hash
- **WHEN** the stored payload does not hash to its recorded digest
- **THEN** the attestation is invalid
- **AND** the merge queue refuses the merge
