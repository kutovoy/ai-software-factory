# Spec Delta

## ADDED Requirements

### Requirement: Experiment flag lifecycle

When a factory declares a GrowthBook experiment provider, the loop SHALL ensure a feature flag
exists before the first stage and SHALL evaluate it through the provider's SDK payload.

#### Scenario: Flag creation
- **WHEN** a work item starts and the provider is GrowthBook
- **THEN** the loop creates the flag if absent, or reuses it
- **AND** records `experiment.flag_created` with the provider, flag, project and environment

#### Scenario: Evaluation
- **WHEN** the flag exists and the SDK client key resolves
- **THEN** the loop records `experiment.flag_evaluated` with the evaluated value
- **AND** the flag and value appear in the stage prompt and the pull-request body

#### Scenario: Unresolvable secret
- **WHEN** the declared API key secret is missing
- **THEN** the loop records `experiment.failed` with the missing name
- **AND** it does not fabricate a flag or an evaluated value

### Requirement: Idempotent experiment evidence

Re-running a stage or resuming after `continueAsNew` SHALL NOT duplicate the experiment events for
the same work item and flag.

#### Scenario: Replay
- **WHEN** the experiment activity runs again for the same work item and flag
- **THEN** it reuses the existing flag and does not append a second `experiment.flag_created`
