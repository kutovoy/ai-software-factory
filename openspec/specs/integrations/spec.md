# integrations Specification

## Purpose
TBD - created by archiving change add-vercel-board-integration. Update Purpose after archive.

## Requirements

### Requirement: Board connection by secret reference

A factory SHALL be able to configure a Vercel Board connection with a board mount URL, a channel, a
qualifying-label set, an optional source filter, capability toggles (create work, project updates, gate
replies, task leases), a lease TTL and an event rate limit. Credentials SHALL be secret *names* only: an
OIDC bearer token whose audience equals the board URL, and a shared HMAC key for watcher events. A value
that looks like a token SHALL be rejected.

#### Scenario: Configure
- **WHEN** an operator saves a board URL, channel and secret names
- **THEN** the integration is stored with those names, never the values
- **AND** the API reports `configured`, `secretConfigured` and `webhookSecretConfigured`

#### Scenario: Literal token
- **WHEN** a secret reference looks like a token value
- **THEN** the request is refused with `invalid_request`

#### Scenario: Enabled without a watcher secret
- **WHEN** an operator enables the integration without a webhook secret reference
- **THEN** the request is refused with `invalid_request`

### Requirement: Signed watcher ingress

The factory SHALL expose a server-to-server ingress for board watcher events. The ingress SHALL verify an
HMAC-SHA256 signature over the raw body before parsing, SHALL be reachable without a console session, and
SHALL record every delivery with its decision.

#### Scenario: Valid signature
- **WHEN** a watcher posts an event with a matching `x-factory-signature`
- **THEN** the event is parsed and processed

#### Scenario: Invalid signature
- **WHEN** the signature is missing or does not match
- **THEN** the ingress answers `401 invalid_signature`
- **AND** no work item or gate decision is created

#### Scenario: Rate limit
- **WHEN** a factory exceeds its configured events per minute
- **THEN** the ingress answers `429 rate_limited`

#### Scenario: Unconfigured or disabled
- **WHEN** the integration is missing, disabled or its secret is unresolved
- **THEN** the ingress answers `409` with a stable code
- **AND** nothing is created

### Requirement: Board work creation and dedupe

A matching root `message.posted` or `task.created` SHALL create a normal work item with `source: board`
and a `sourceRef` carrying the board message, channel and URL. Board text SHALL be framed as untrusted
data. Replies, edits, deletes, label changes and task lifecycle events SHALL NOT create work. A delivery
SHALL be deduped by event + message/task id + cursor.

#### Scenario: Matching root message
- **WHEN** a root message in the configured channel carries a qualifying label
- **THEN** one work item is created
- **AND** a `board_threads` row links it to the root message

#### Scenario: Reply
- **WHEN** the event is a reply
- **THEN** no new work item is created

#### Scenario: Duplicate delivery
- **WHEN** the same event is delivered again
- **THEN** the ingress answers `ignored` with `duplicate_delivery`
- **AND** no second work item is created

#### Scenario: Missing label
- **WHEN** a root message does not carry a configured label
- **THEN** the event is ignored with `label_mismatch`

### Requirement: Verified gate replies

A reply in a work item's thread SHALL decide a pending gate only when it carries a token bound to
`(workItemId, stage, attempt)` and matches the pending gate. The decision SHALL go through the existing
gate path, so validation, evidence and autonomy checks still apply. The actor SHALL be recorded as
`board:<actor>`.

#### Scenario: Valid approve
- **WHEN** a reply carries `/factory approve <workItemId> <stage> <token>`
- **THEN** the pending gate is approved
- **AND** the event log records `gate.decided` with actor `board:<actor>`

#### Scenario: Old or wrong token
- **WHEN** the token does not match the pending attempt
- **THEN** the reply is rejected with `invalid_gate_token`
- **AND** the gate stays pending

#### Scenario: No pending gate
- **WHEN** the work item has no pending gate for the stage
- **THEN** the reply is ignored

#### Scenario: Gate checks still apply
- **WHEN** an approval would violate an enforced validation contract
- **THEN** the decision is rejected with the existing validation error
- **AND** the gate stays pending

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

### Requirement: Board task leases

A board task SHALL map to an advisory lease. A second actor SHALL NOT claim the same thread while the
lease is live; an expired lease SHALL be recoverable.

#### Scenario: Claim
- **WHEN** an actor claims a free thread
- **THEN** the thread stores the actor and an expiry

#### Scenario: Conflict
- **WHEN** another actor claims a live lease
- **THEN** the claim is refused with `board_lease_unavailable`

#### Scenario: Expired lease
- **WHEN** a lease has expired
- **THEN** a new actor may claim it

### Requirement: Board failure and offline behavior

A board outage SHALL NOT block the factory loop or the console. Projection SHALL retry on the next pass;
the watcher SHALL retry a failed forward; a duplicate SHALL be ignored.

#### Scenario: Board unreachable
- **WHEN** the board HTTP call fails
- **THEN** the projector records an error and leaves the cursor
- **AND** the console stays usable

#### Scenario: Factory unreachable
- **WHEN** the watcher cannot reach the factory
- **THEN** its `run` throws and the board retries with backoff

#### Scenario: No secrets in logs
- **WHEN** any board operation fails
- **THEN** the error names the secret *name* only, never its value
