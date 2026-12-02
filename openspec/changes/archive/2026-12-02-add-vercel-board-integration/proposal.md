# Proposal

## Why

The factory has durable work items, gates, review packets and a commit-bound attestation, but no
human/agent collaboration surface outside the console and no way for a non-console participant to see
the loop or decide a gate in context. [`vercel/board`](https://github.com/vercel/board) supplies
channels, threads, verified actors, tasks/leases and an event feed. The integration makes the board a
conversation and intake surface while the factory remains the source of truth for definitions, runs,
gates and evidence.

## What Changes

- **Board connection.** A per-factory `board` integration stores the board mount URL, channel,
  qualifying labels, source filter, capability toggles, lease TTL and event rate limit. Credentials are
  secret *names* only: an OIDC bearer token whose audience equals the board URL, and a shared HMAC key
  for watcher events.
- **Signed watcher ingress.** A watcher deployed beside the board forwards matching events to
  `POST /api/v1/factories/{id}/integrations/board/events`, signed with `x-factory-signature`. The route
  is server-to-server and bypasses the console session; the HMAC is the authentication. Events are
  deduped by event + message/task id + cursor in `webhook_deliveries`.
- **Work creation.** A matching root `message.posted` or `task.created` creates a normal work item with
  `source: board` and a `sourceRef` carrying the board message, channel and URL. Board text is framed as
  untrusted data. Replies, edits, deletes and label changes never create work.
- **Gate replies.** A reply in a work item's thread decides a pending gate only when it carries an HMAC
  token bound to `(workItemId, stage, attempt)`. The decision goes through the existing
  `submitGateDecisionForApi`, so validation, evidence and autonomy checks still apply; the actor is
  recorded as `board:<actor>`.
- **Thread projection.** The worker replies in the thread with deterministic projections of
  `work_item_events` (stage, gate request/decision, PR, checks, evidence, experiment, lesson, status),
  using an idempotency key per event. A terminal status closes the thread and completes the board task.
- **Task leases.** A board task maps to an advisory lease (`lease_actor`, `lease_expires_at`); a second
  agent cannot claim the same thread while the lease is live, and an expired lease is recoverable.
- **Console.** Settings → Vercel Board renders the connection form, the watcher events URL and the
  threads table with their leases.
- **Docs.** `docs/BOARD-WATCHER.md` documents the watcher snippet, gate reply format, task leases,
  failure behavior, security and local testing.

## Capabilities

### Added Capabilities

- `integrations`: the Vercel Board connection, signed ingress, work creation, gate replies, thread
  projection, task leases and failure behavior.

### Modified Capabilities

- `factory-definition`: the `integrations` enum accepts `board`.
- `factory-loop`: work items may enter with `source: board`; a board reply can decide a gate.
- `http-api`: board configuration, ingress, threads, claim/release and manual projection routes.
- `web-console`: Board settings form and threads table; help updated.

## Impact

- Additive DB migration 026 (`integrations.provider` and `work_items.source` checks; `board_threads`).
- No change to existing factories: the integration is opt-in and a factory without it validates and runs
  unchanged.
- The board token is never stored or projected; a board outage degrades to the console.
- Help, README, STATUS, ROADMAP and DECISIONS are updated in the same change.
