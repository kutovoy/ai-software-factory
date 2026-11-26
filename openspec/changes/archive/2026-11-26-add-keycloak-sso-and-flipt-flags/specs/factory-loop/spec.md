# Spec Delta

## MODIFIED Requirements

### Requirement: Experiment flag lifecycle

When a factory declares `experiments.provider: flipt`, the loop SHALL ensure a boolean flag exists
before the first stage and SHALL evaluate it for a stable entity id. A provider failure SHALL be
recorded honestly and SHALL NOT block the loop or invent a value.

#### Scenario: Flag creation
- **WHEN** a work item starts and the provider is Flipt
- **THEN** the loop creates the flag if absent, or reuses it
- **AND** records `experiment.flag_created` with the provider, flag, namespace and environment

#### Scenario: Evaluation
- **WHEN** the flag exists and the service token resolves
- **THEN** the loop records `experiment.flag_evaluated` with the evaluated value
- **AND** the flag and value appear in the stage prompt and the pull-request body
- **AND** `entityId` is the Keycloak `sub` or a stable app user id, never an email

#### Scenario: Unresolvable secret
- **WHEN** the declared API token secret is missing
- **THEN** the loop records `experiment.failed` with the missing name
- **AND** it does not fabricate a flag or an evaluated value

#### Scenario: Unsupported provider
- **WHEN** a legacy definition declares `growthbook`
- **THEN** the loop records `experiment.failed` with `provider_not_supported`
- **AND** never calls GrowthBook

### Requirement: Idempotent experiment evidence

Re-running a stage or resuming after `continueAsNew` SHALL NOT duplicate the experiment events for
the same work item and flag.

#### Scenario: Replay
- **WHEN** the experiment activity runs again for the same work item and flag
- **THEN** it reuses the existing flag and does not append a second `experiment.flag_created`
