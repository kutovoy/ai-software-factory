# Spec Delta

## ADDED Requirements

### Requirement: Waiver API

A factory-scoped route SHALL record a bounded waiver for a test-change or dependency gate.

#### Scenario: Record waiver
- **WHEN** a caller posts `{kind, owner, reason, expiresAt?}` to the work-item waiver route
- **THEN** a `test.change_waived` or `dependency.waived` event is recorded with the actor and reason
- **AND** the response returns the recorded waiver

#### Scenario: Scope
- **WHEN** the work item belongs to another factory or another owner
- **THEN** the route returns 404
- **AND** no waiver is recorded

#### Scenario: Expired waiver
- **WHEN** a waiver's `expiresAt` is in the past
- **THEN** the gate ignores it
- **AND** the review packet reports the gate as pending again
