# Spec Delta

## ADDED Requirements

### Requirement: Board settings

Factory Settings SHALL show a Vercel Board connection form: board mount URL, channel, OIDC token secret
reference, watcher webhook secret reference, qualifying labels, source filter, capability toggles
(create work, project updates, gate replies, task leases), lease TTL, event rate limit and an enabled
switch. It SHALL show the watcher events URL verbatim and SHALL never receive a token value.

#### Scenario: Render
- **WHEN** an operator opens Settings
- **THEN** the Board card shows the current projection and the watcher events URL
- **AND** the form is available

#### Scenario: Save
- **WHEN** an operator saves a valid connection
- **THEN** the console reports success and reloads the projection
- **AND** the API stores secret names only

#### Scenario: Invalid URL
- **WHEN** the board URL is empty or not a URL
- **THEN** the form reports an error and does not save

### Requirement: Board threads table

Settings SHALL list the factory's Board threads with the work item, channel, root message, status,
projection cursor and lease holder/expiry. An empty state SHALL explain that a matching root message or
task creates one.

#### Scenario: Threads present
- **WHEN** the factory has board threads
- **THEN** the table lists them with their lease state

#### Scenario: No threads
- **WHEN** the factory has no board threads
- **THEN** the empty state explains how one is created

### Requirement: Board help

The in-product help entry for Settings SHALL describe the Board connection, the secret-reference rule, the
gate-token reply format and the watcher setup, and SHALL link to `docs/BOARD-WATCHER.md`.

#### Scenario: Help entry
- **WHEN** an operator opens the Settings help
- **THEN** the page explains the Board form, the watcher URL, the gate reply and the lease behaviour
