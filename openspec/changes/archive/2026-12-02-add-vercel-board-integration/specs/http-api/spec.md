# Spec Delta

## ADDED Requirements

### Requirement: Board integration routes

The versioned API SHALL expose the Vercel Board integration under the factory scope:

- `GET /api/v1/factories/{factoryId}/integrations/board` — the connection projection.
- `POST /api/v1/factories/{factoryId}/integrations/board` — configure the connection by secret reference.
- `POST /api/v1/factories/{factoryId}/integrations/board/events` — the signed watcher ingress.
- `GET /api/v1/factories/{factoryId}/board/threads` — the threads and their leases.
- `POST /api/v1/factories/{factoryId}/work-items/{id}/board/thread` — open a thread for a work item.
- `POST /api/v1/factories/{factoryId}/board/threads/{threadId}/claim` — claim the advisory lease.
- `POST /api/v1/factories/{factoryId}/board/threads/{threadId}/release` — release the advisory lease.
- `POST /api/v1/factories/{factoryId}/board/project` — project pending events now (manual/ops trigger).

The OpenAPI document SHALL list every route; the route/spec parity contract test SHALL fail when they
diverge.

#### Scenario: Configure
- **WHEN** a signed-in owner posts a valid board body
- **THEN** the API returns the connection projection
- **AND** the projection never includes a token value

#### Scenario: Signed ingress
- **WHEN** a watcher posts a signed event
- **THEN** the API answers `202` when a work item was created or a gate was decided
- **AND** `200` with an `ignored`/`rejected` reason otherwise

#### Scenario: Unauthorized ingress
- **WHEN** the signature is missing or invalid
- **THEN** the API answers `401 invalid_signature`

#### Scenario: OpenAPI parity
- **WHEN** a route is served but undocumented (or documented but not served)
- **THEN** the contract test fails
