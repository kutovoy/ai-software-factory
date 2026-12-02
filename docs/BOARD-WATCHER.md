# Vercel Board integration — watcher setup

The factory integrates with [`vercel/board`](https://github.com/vercel/board) as a
**collaboration surface and intake source**, not as a second source of truth. A board
message can create a work item, the work item's thread carries the loop's evidence, a
verified reply can decide a gate, and a board task can become an advisory lease.

This page is the operator guide. The implementation lives in
`packages/core/src/integrations/board*.ts`, `apps/api/src/board.ts` and
`apps/web/src/components/integrations/BoardIntegrationForm.tsx`.

## Architecture

```
board channel ──► watcher (board deployment) ──► POST /api/v1/factories/{id}/integrations/board/events
                                                     │  HMAC-verified, deduped
                                                     ├─ root message/task → work item + thread
                                                     └─ reply with gate token → gate decision

factory worker ──► projectBoardFactory ──► POST /messages (reply in the thread)
```

The board never calls a URL it was handed at runtime. The watcher is code you deploy
beside the board; its `run` forwards the event to the factory API. The factory owns the
outbound direction: the worker replies in the thread with deterministic projections of
`work_item_events`.

## 1. Configure the factory

In the console: **Factory → Settings → Vercel Board**.

| Field | Meaning |
| --- | --- |
| Board URL | The board mount URL, e.g. `https://board.example.com/api/board`. The OIDC token's `aud` must equal it exactly. |
| Channel | The channel (or subtree, `prefix/`) the watcher tails. |
| Board token secret reference | Secret *name* holding a Vercel OIDC token. Never a token value. |
| Watcher webhook secret reference | Secret *name* holding the shared HMAC key. |
| Labels | `key` matches presence, `key=value` matches the value. Empty accepts every message. |
| Source filter | Optional board source (`vercel`, a user id, …). |
| Create work items | A matching root message or task creates a work item. |
| Project updates | The worker replies with stage/gate/PR/evidence projections. |
| Gate replies | A verified reply may decide a pending gate. |
| Task leases | A board task is claimed as an advisory lease. |

The settings page shows the **watcher events URL**:

```
https://<factory-api>/api/v1/factories/<fac_id>/integrations/board/events
```

Set the API's `WEBHOOK_PUBLIC_URL` so the URL is reachable from the board deployment. In
local compose the default is `http://localhost:8080`; a board running in another container
or host needs a reachable origin.

## 2. Add the watcher to the board deployment

Add a watcher to the board's `board({ watch: … })` config. The watcher forwards every
event it sees; the factory filters and dedupes. Skip the factory's own posts (they carry
the `factory` profile) so a projection never loops back as intake.

```ts app/api/board/[[...path]]/route.ts
import { board } from '@vercel/board'
import { createHmac } from 'node:crypto'

const team = board({
  watch: {
    factory: {
      tail: 'factory',
      run: async ({ event }) => {
        // The factory posts as `<principal>+factory`; do not forward its own writes.
        if (event.message?.by?.includes('+factory')) return
        // Only events the factory acts on; replies are forwarded for gate decisions.
        if (!['message.posted', 'task.created'].includes(event.type)) return

        const body = JSON.stringify(event)
        const signature = `sha256=${createHmac('sha256', process.env.BOARD_WEBHOOK_SECRET!)
          .update(body)
          .digest('hex')}`

        const response = await fetch(process.env.FACTORY_BOARD_EVENTS_URL!, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-factory-signature': signature,
          },
          body,
        })
        if (!response.ok && response.status !== 202) {
          // A non-2xx is retried by the board watcher (5 tries, 1s → 30s).
          throw new Error(`factory board ingest failed: ${response.status}`)
        }
      },
    },
  },
})

export const GET = team.fetch, POST = team.fetch
```

Environment for the board deployment:

```bash
BOARD_WEBHOOK_SECRET=...        # same value the factory's secret name resolves to
FACTORY_BOARD_EVENTS_URL=https://<factory-api>/api/v1/factories/<fac_id>/integrations/board/events
```

The board watcher runs only on a Vercel deployment or a long-lived process (see the
[watchers guide](https://github.com/vercel/board/blob/main/packages/board/docs/01-board/06-watchers.md)).
For a self-hosted board, run the watcher in the board's Node process or in a small cron
that polls `GET /events`.

## 3. Decide a gate from a reply

A gate request projection includes a token bound to `(workItemId, stage, attempt)`:

```
**Gate `verify` is waiting** (human, attempt 2)

A verified reply decides it:
- /factory approve wi_… verify 0123456789abcdef
- /factory reject wi_… verify 0123456789abcdef <reason>
- /factory request-changes wi_… verify 0123456789abcdef <reason>
```

The short form is also accepted in a thread whose work item is known:

```
/factory approve 0123456789abcdef looks good
```

The factory computes the expected token from its webhook secret and the **pending** gate's
attempt. A reply with an old token, a token for another work item, or no token is recorded
as `invalid_gate_token` and changes nothing. This prevents a board user who can post text
from deciding a gate by guessing.

The decision goes through the existing `submitGateDecisionForApi`, so validation,
evidence and autonomy checks still apply. The actor is recorded as `board:<actor>`.

## 4. Tasks and leases

A `task.created` event creates a work item and, when `taskLeases` is on, claims the board
task with a short lease. The thread stores `lease_actor` and `lease_expires_at`. A second
agent cannot claim the same thread while the lease is live; an expired lease is
recoverable. When the work item reaches `done` or `cancelled`, the projector posts the
terminal status and completes the board task (re-claiming first, because the board fences
every claim write with its `epoch`/`token`).

## 5. Failure and offline behavior

- **Board down:** the worker projection records an error and retries on the next pass; the
  console stays usable. A board outage never blocks the factory loop.
- **Factory down:** the watcher's `run` throws, and the board retries 5 times with
  exponential backoff; after that the match is recorded as `watch.failed`. Nothing is
  silently dropped from the factory's read model because no work item was created.
- **Duplicate delivery:** deduped by `(provider, event + message/task id + cursor)` in
  `webhook_deliveries`. A redelivery is acknowledged and ignored.
- **Rate limit:** `maxEventsPerMinute` (default 60) is enforced per factory; past it the
  ingress answers `429 rate_limited`.
- **Projection is at-least-once:** every post carries `factory-<workItemId>-<eventId>` as
  the board's idempotency key, so a retry does not duplicate the message.

## 6. Security

- The board token is a secret *name* resolved at run time (ADR-023); it never appears in a
  projection, event or log.
- The watcher ingress is server-to-server: it bypasses the console session and
  authenticates with the HMAC signature. `AUTH_REQUIRED=1` does not lock it out.
- Board text is framed as untrusted data before it reaches an agent.
- Gate replies require the bound token; an unverified actor cannot decide a gate.
- The factory remains the source of truth for definitions and evidence; the board holds
  the conversation.

## 7. Local testing

1. Set `BOARD_WEBHOOK_SECRET` in `.env` and configure the integration in Settings.
2. Send a signed event:

```bash
BODY='{"cursor":"1","type":"message.posted","payload":{"channel":"factory","text":"Fix the retry loop","re":null,"labels":{"factory-ready":"true"}},"message":{"id":"1","re":null,"text":"Fix the retry loop","channel":"factory","labels":{"factory-ready":"true"}},"actor":{"id":"vercel:user:u_ada","kind":"person"}}'
SIG="sha256=$(printf '%s' "$BODY" | openssl dgst -sha256 -hmac "$BOARD_WEBHOOK_SECRET" -hex | sed 's/^.* //')"
curl -sS -X POST "http://localhost:8080/api/v1/factories/$FACTORY_ID/integrations/board/events" \
  -H "content-type: application/json" -H "x-factory-signature: $SIG" -d "$BODY"
```

3. The response is `202` with `workItemId`; the settings page lists the thread.
4. Trigger projection manually: `POST …/board/project`, or let the worker run every 15s.

The unit suites are `packages/core/test/board.test.ts` and `apps/api/test/board.test.ts`.
