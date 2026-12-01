# validation-contract Specification

## Purpose
Defines the machine-checkable validation contract a work item must satisfy, its QA tiers,
evidence and the verify-gate enforcement.

## Requirements

### Requirement: Contract creation

A work item SHALL receive a validation contract when the factory enables validation.

#### Scenario: Build from factory and repository
- **WHEN** a work item is created for a factory with validation enabled
- **THEN** the contract records the work-item id, factory, definition commit and creation time
- **AND** it contains at least one check with `id`, `title`, `tier`, `required`, `evidence` and optional `command`
- **AND** tiers are drawn from `unit`, `component`, `integration`, `e2e` and `manual`

#### Scenario: Inferred checks
- **WHEN** the factory declares no explicit checks
- **THEN** the builder infers checks from repository scripts for typecheck, lint, test, build and e2e
- **AND** it always adds a manual acceptance check for the work-item title

#### Scenario: Explicit checks
- **WHEN** the factory declares `validation.checks`
- **THEN** those checks are used as declared
- **AND** the contract keeps the factory's `enforce` setting

### Requirement: QA pyramid

The contract SHALL express the QA pyramid as tiers rather than requiring one test tool.

#### Scenario: Tier coverage
- **WHEN** a repository has unit tests and a Playwright configuration
- **THEN** the contract contains unit, integration and e2e checks
- **AND** a manual acceptance check remains required

#### Scenario: Missing tier
- **WHEN** a required tier has no evidence
- **THEN** the projection reports that check as `missing`
- **AND** the contract is not complete

### Requirement: Evidence

The verify stage SHALL accept evidence from the QA agent and forge checks.

#### Scenario: Agent evidence
- **WHEN** the verify agent ends its summary with a fenced JSON block containing `validation`
- **THEN** each entry maps to a contract check id with `status` `pass` or `fail` and an evidence string
- **AND** a `validation.evidence` event records the parsed evidence

#### Scenario: Forge evidence
- **WHEN** forge checks are recorded
- **THEN** check names matching a contract id or title supply pass/fail evidence
- **AND** forge evidence does not override explicit agent evidence

#### Scenario: Missing evidence
- **WHEN** a required check has neither agent nor forge evidence
- **THEN** its status is `missing`
- **AND** the contract is incomplete

### Requirement: Enforcement

A verify gate SHALL NOT approve while the contract is incomplete when `validation.enforce` is true.

#### Scenario: Human approval refused
- **WHEN** a human tries to approve the verify gate with required evidence missing
- **THEN** the API refuses with `validation_incomplete`
- **AND** the response lists the missing check ids

#### Scenario: Agent gate
- **WHEN** an agent-gated verify stage has incomplete required evidence
- **THEN** the stage gate resolves `request_changes`
- **AND** the feedback names the missing checks

#### Scenario: Enforcement off
- **WHEN** `validation.enforce` is false
- **THEN** the contract is projected but the verify gate is not blocked

### Requirement: Projection

The work-item detail SHALL project the contract and its current evidence.

#### Scenario: Detail
- **WHEN** a work item is read
- **THEN** `validation` contains `contract`, `checks`, `complete` and `missing`
- **AND** each check reports `status`, `source` and optional `evidence`

#### Scenario: No contract
- **WHEN** validation is disabled or no contract exists
- **THEN** `validation` is `null`
- **AND** no checks are invented

### Requirement: Mission validation contract

A mission SHALL have a validation contract written before features are defined, with behavioral assertions,
required flags, tools and expected evidence.

#### Scenario: Contract evaluation
- **WHEN** a milestone validator reports evidence
- **THEN** the contract is evaluated by assertion id
- **AND** missing required assertions make the milestone fail
- **AND** the evidence and findings are persisted

#### Scenario: Fix features
- **WHEN** a required assertion fails
- **THEN** the orchestrator creates fix features targeting the failing assertions
- **AND** validators do not implement fixes

### Requirement: Architecture and maintainability assertions

Validation contracts SHALL support `architecture` and `maintainability` tiers with thresholded evidence, and
medium/high-risk runnable goals SHALL include them.

#### Scenario: Missing evidence
- **WHEN** a required architecture or maintainability assertion has no evidence
- **THEN** the verify gate refuses approval

#### Scenario: Deterministic check
- **WHEN** the repository provides an architecture or maintainability script
- **THEN** the assertion runs that command and records the result and metrics

#### Scenario: Agent report
- **WHEN** no deterministic script exists
- **THEN** the validator produces a concrete report with the thresholds used

### Requirement: Proof evidence

Validation checks SHALL support an optional `artifactKind` and evidence SHALL carry optional artifact paths.
A required proof artifact SHALL be bound to the run and commit that produced it.

#### Scenario: Screenshot proof
- **WHEN** a UI assertion declares `artifactKind: screenshot` and the verify run produces a screenshot
- **THEN** the evidence records the artifact path
- **AND** the projection marks the check as complete

#### Scenario: Missing proof
- **WHEN** a required proof is absent
- **THEN** the check is `missing`
- **AND** the verify gate does not approve

### Requirement: Anti-slop checks

The validation builder SHALL infer a deterministic anti-slop/maintainability check when the repository
provides an `anti-slop` script.

#### Scenario: Anti-slop script
- **WHEN** `package.json` declares `anti-slop`, `lint:anti-slop` or `quality:anti-slop`
- **THEN** the contract includes a maintainability check with the script command
- **AND** a non-zero exit fails the verify gate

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
