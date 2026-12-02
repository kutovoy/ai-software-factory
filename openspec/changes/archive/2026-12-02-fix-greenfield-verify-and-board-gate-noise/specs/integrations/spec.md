# Spec Delta

## MODIFIED Requirements

### Requirement: Board thread projection

The worker SHALL project deterministic `work_item_events` into each work item's board thread (stage, gate
request/decision, PR, checks, evidence, experiment, lesson and status). A **human** gate request SHALL
include the reply command and its bound token. An `agent` or `policy:*` gate request SHALL NOT include a
reply command or token and SHALL NOT be projected as a waiting gate; its decision SHALL still be projected.
Projection SHALL be at-least-once and SHALL use an idempotency key per event. A terminal status SHALL close
the thread and complete the board task.

#### Scenario: Stage change
- **WHEN** a work item changes stage
- **THEN** the thread receives a reply naming the old and new stage

#### Scenario: Gate request
- **WHEN** a human gate is requested and the webhook secret resolves
- **THEN** the thread receives the gate request, the reply commands and the bound token

#### Scenario: Agent gate request
- **WHEN** an agent or policy gate is requested
- **THEN** the thread does not receive a reply command or token
- **AND** the subsequent gate decision is projected

#### Scenario: Terminal status
- **WHEN** the work item becomes `done` or `cancelled`
- **THEN** the thread receives the status reply
- **AND** the thread is closed
- **AND** a board task is completed when one is linked

#### Scenario: Unknown event
- **WHEN** an event type has no projection
- **THEN** it is skipped and the cursor advances
