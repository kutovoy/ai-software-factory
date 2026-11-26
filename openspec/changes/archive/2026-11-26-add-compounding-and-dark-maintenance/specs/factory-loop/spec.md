# Spec Delta

## ADDED Requirements

### Requirement: Session lessons

A failed gate SHALL produce bounded, deterministic lesson proposals with provenance. A lesson SHALL enter a
context pack only after a human approval.

#### Scenario: Failed gate
- **WHEN** a gate resolves `request_changes` with feedback
- **THEN** the loop records one or more `lesson.proposed` events
- **AND** each lesson carries its run/work item/stage provenance

#### Scenario: No lesson invented
- **WHEN** the failure carries no structured evidence
- **THEN** no lesson is proposed

### Requirement: Benchmark-driven routing

Routing SHALL be able to choose a harness/model from measured benchmark results, requiring a minimum sample
and preferring pass rate then cost.

#### Scenario: Measured winner
- **WHEN** a stage has eligible results with sample >= the minimum
- **THEN** the highest pass rate wins
- **AND** cost breaks a tie

#### Scenario: No measurement
- **WHEN** no result meets the minimum sample
- **THEN** the decision reports an honest reason
- **AND** no configuration is promoted

### Requirement: Safe dark maintenance

A factory MAY declare an opt-in nightly maintenance automation that opens one small PR, stays within the
low-risk slop budget and is reverted by the merge queue when checks fail.

#### Scenario: Over budget
- **WHEN** the maintenance diff exceeds the low-risk budget
- **THEN** the change stops and needs a human waiver

#### Scenario: Red checks
- **WHEN** the merge queue checks fail
- **THEN** the change is reverted, not merged

### Requirement: Experiment-driven routing

A canary model/prompt variant SHALL be gated by the experiment success metric and guardrail; a breached
guardrail stops the variant and cleanup disables its flag.

#### Scenario: Guardrail breach
- **WHEN** the canary variant breaches the guardrail
- **THEN** the experiment result blocks the rollout
- **AND** cleanup is recorded
