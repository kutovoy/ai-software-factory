# Spec Delta

## ADDED Requirements

### Requirement: Board-sourced work items

A work item MAY enter with `source: board`, carrying a `sourceRef` with the board message, channel and
URL. Its prompt SHALL frame the board text as untrusted data. A board-sourced item SHALL run through the
same stage graph, gates, review and merge path as any other item.

#### Scenario: Created from a board message
- **WHEN** a matching board root message creates work
- **THEN** the item has `source: board`
- **AND** its `sourceRef` identifies the board message and channel
- **AND** its prompt frames the text as untrusted data

#### Scenario: Normal loop
- **WHEN** a board-sourced item runs
- **THEN** it uses the factory's stage graph, gates and evidence rules unchanged

### Requirement: Board gate decisions

A board reply SHALL be able to decide a pending gate when it carries the bound token. The decision SHALL
record the actor as `board:<actor>` and SHALL be subject to the same validation, evidence and autonomy
checks as a console decision.

#### Scenario: Approve
- **WHEN** a verified reply carries a valid approve command and token
- **THEN** the gate is approved with actor `board:<actor>`

#### Scenario: Reject
- **WHEN** a verified reply carries a valid reject command and token
- **THEN** the gate is rejected with actor `board:<actor>`

#### Scenario: Invalid token
- **WHEN** the token does not match the pending attempt
- **THEN** the decision is refused
- **AND** the gate stays pending
