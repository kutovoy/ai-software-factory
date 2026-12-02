# Design

## Architecture

```
board channel ──► watcher (board deployment) ──► POST /api/v1/factories/{id}/integrations/board/events
                                                     │ HMAC-verified, deduped
                                                     ├─ root message/task → work item + thread
                                                     └─ reply with gate token → gate decision

factory worker ──► projectBoardFactory ──► POST /messages (reply in the thread)
```

The board never calls a URL handed to it at runtime. The watcher is code deployed beside the board; its
`run` forwards the event to the factory API. The factory owns the outbound direction.

## Inbound

- **Authentication.** `x-factory-signature: sha256=<hex>` over the raw body with the factory's
  `BOARD_WEBHOOK_SECRET`. The route is registered on the root app, so `AUTH_REQUIRED=1` does not lock
  the watcher out; the HMAC is the authentication.
- **Normalization.** The board's event shape is `{ cursor, type, payload, message, actor }`; labels are a
  string map. A watcher wrapper (`{ event, message }`) is also accepted.
- **Dedupe.** `webhook_deliveries` keyed by `(provider='board', deliveryId=event:message/task id:cursor)`.
  A redelivery is acknowledged and ignored.
- **Rate limit.** `maxEventsPerMinute` (default 60) per factory; past it the ingress answers `429`.
- **Work creation.** Only a root `message.posted` or `task.created` can create work. Labels are matched
  as `key` (presence) or `key=value`. A matching event creates a work item with `source: board`, a
  bounded title from the first line and a framed prompt; the thread is stored in `board_threads`.
- **Gate replies.** `/factory approve|reject|request-changes [workItemId] [stage] <token> [reason]`.
  The token is `HMAC-SHA256(secret, workItemId:stage:attempt)[:16]`, computed from the **pending** gate.
  A mismatch is `invalid_gate_token` and changes nothing. The decision is submitted through the existing
  gate path; the actor is `board:<actor>`.

## Outbound

- **Projection.** `projectBoardFactory` scans each factory's open threads for events above
  `last_projected_event_id`, formats them deterministically and replies. Unknown event types are skipped
  and the cursor advances. A failed post leaves the cursor so the next pass retries.
- **Idempotency.** Every post carries `factory-<workItemId>-<eventId>` as the board's idempotency key.
- **Gate requests.** A gate request is projected only when the webhook secret resolves; the token is
  derived from it. Without the secret, the request is skipped and logged.
- **Terminal status.** `work_item.status` `done`/`cancelled` closes the thread; a board task is re-claimed
  and completed (the board fences every claim write with its `epoch`/`token`).

## Data

Migration 026:
- `integrations.provider` accepts `board`.
- `work_items.source` accepts `board`.
- `board_threads` (id `bt_<ulid>`, factory, work item, board URL, channel, root message id, task id,
  lease actor/expiry, `last_projected_event_id`, status) with one thread per work item.

## Security

- The board token is a secret *name* resolved at run time (ADR-023); it never enters a projection, event
  or log.
- Board text is framed as untrusted data before it reaches an agent.
- Gate replies require the bound token; an arbitrary board user cannot decide a gate by posting text.
- The factory remains the source of truth; the board cannot become a definition store or a gate bypass.

## Failure behavior

- **Board down:** projection records an error and retries; the console stays usable.
- **Factory down:** the watcher's `run` throws; the board retries 5 times (1s → 30s) and records
  `watch.failed`. No work item is created.
- **Duplicate delivery:** deduped; acknowledged and ignored.
- **Rate limit:** `429 rate_limited`.
- **Projection at-least-once:** a crash can duplicate one reply; the marker and idempotency key make it
  visible rather than silent.

## Alternatives considered

- **Embed the board in the API (`local()`):** rejected for this slice; it adds a board dependency and a
  second mount to the API. The watcher-forwarding model keeps the board deployment independent and works
  with hosted or self-hosted boards.
- **Poll `GET /events` from the API:** rejected as the default because it needs a long-lived process and a
  board credential with broad read access. The watcher already has the board's own credentials.
- **Trust a board identity directly:** rejected; the HMAC ingress and the bound gate token are the two
  independent checks.
- **A second `board_events` table:** rejected; `webhook_deliveries` already has the idempotency key and
  audit fields.
