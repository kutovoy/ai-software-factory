# Spec Delta

## ADDED Requirements

### Requirement: Readiness gate for autonomy

A factory that opts into `readiness.enforceAutonomy` SHALL NOT widen autonomy while its readiness report is
below `ready`, unless an audited override is recorded.

#### Scenario: Below threshold
- **WHEN** the report is `not_ready` and autonomy is enabled without an override
- **THEN** the request is refused with `readiness_not_ready`
- **AND** the response names the missing checks

#### Scenario: Override
- **WHEN** an operator supplies `{actor, reason}`
- **THEN** the override is recorded
- **AND** autonomy may widen

### Requirement: Readiness names missing workshop pieces

The readiness report SHALL name the missing checks (tests, lint/typecheck, build, dev-env parity, docs,
observability, security, task discovery) instead of returning a generic score.

#### Scenario: Missing checks
- **WHEN** the repo has no test or typecheck script
- **THEN** the report lists those checks as missing
- **AND** the score reflects them

### Requirement: Code mode availability is explicit

The product SHALL NOT expose code mode as a toggle while the harness lacks a bounded programmatic tool API.

#### Scenario: Code mode requested
- **WHEN** a factory or operator asks for code mode
- **THEN** the documentation says it is deferred and why
- **AND** no no-op flag is exposed
