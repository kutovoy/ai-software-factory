# Spec Delta

## ADDED Requirements

### Requirement: Experiment outcomes and guardrails

A factory experiment SHALL record exposures and outcomes, compute a deterministic result at the review gate,
and stop the gate when the sample is insufficient or a numeric guardrail is breached.

#### Scenario: Result at the gate
- **WHEN** a Flipt flag has exposures and metric outcomes for its variants
- **THEN** the loop records `experiment.result` with per-variant counts, CI, p-value, sample status and guardrail
- **AND** the result is deterministic for the same input

#### Scenario: Insufficient sample
- **WHEN** any variant has fewer than the declared minimum sample
- **THEN** the result is `insufficient`
- **AND** an agent approval is refused; a human can waive with a reason

#### Scenario: Guardrail breach
- **WHEN** a numeric guardrail is outside its min/max
- **THEN** the result is `breached`
- **AND** the gate stops

#### Scenario: Missing guardrail data
- **WHEN** the guardrail metric has no observations
- **THEN** the status is `unknown`
- **AND** it is never reported as zero or ok

#### Scenario: Legacy advisory guardrail
- **WHEN** a plan carries only the legacy string `guardrail`
- **THEN** it is reported as advisory text
- **AND** no numeric threshold is invented

### Requirement: Experiment cleanup

A due experiment SHALL disable its flag, record `experiment.cleaned`, and open one removal work item.

#### Scenario: Cleanup due
- **WHEN** `cleanupAfterDays` elapses for a flag
- **THEN** the flag is disabled
- **AND** `experiment.cleaned` records the time and whether the disable succeeded
- **AND** a removal work item is started

#### Scenario: Cleanup not due
- **WHEN** the cleanup window has not elapsed
- **THEN** no cleanup runs
- **AND** the due date remains visible
