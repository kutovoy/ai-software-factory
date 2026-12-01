# Spec Delta

## ADDED Requirements

### Requirement: Attestation gate

The merge queue SHALL verify a commit-bound evidence attestation before merging a pull request.

#### Scenario: Valid attestation
- **WHEN** the branch head has an attestation for the same commit with a valid hash and complete evidence
- **THEN** the pull request may enter the merge train

#### Scenario: Missing or stale attestation
- **WHEN** the attestation is missing, bound to another commit, has an invalid hash, or reports pending
  test-change review or dependency violations
- **THEN** the item becomes `needs_human` with the attestation reason
- **AND** no merge or revert is attempted for that item

#### Scenario: Queue without attestation hook
- **WHEN** a caller does not provide an attestation hook
- **THEN** the queue behaves as before
- **AND** no attestation is invented
