# Spec Delta

## ADDED Requirements

### Requirement: Acceptance criteria mapping

A validation contract MAY declare acceptance criteria. When it does, the verify stage SHALL require one
evidence item per required criterion and SHALL report each criterion as pass, fail or missing.

#### Scenario: Criterion evidence
- **WHEN** the verify agent reports a `criteria` array in its fenced JSON block
- **THEN** each entry maps to a contract criterion id with `status` `pass` or `fail` and an evidence string
- **AND** a `validation.evidence` event records the parsed criteria with the checks

#### Scenario: Missing criterion
- **WHEN** a required criterion has no evidence
- **THEN** its status is `missing`
- **AND** an enforced contract is incomplete and the verify gate stops
- **AND** the review packet lists the missing criterion

#### Scenario: Explicit criteria in the factory
- **WHEN** the factory declares `validation.acceptanceCriteria`
- **THEN** the built contract carries those criteria unchanged
- **AND** an older contract without criteria still validates
