# `@vercel/board` integration research

**Status:** research + design note, 2026-12-02. The first slice is implemented on
`feat/vercel-board-integration` with a **watcher-forwarded signed ingress** (`docs/BOARD-WATCHER.md`) plus an
outbound HTTP client and a worker projector — not an embedded `local()` board. This note remains the API
reference and records the alternative designs; the implemented shape is recorded in ADR-065.
**Package:** `@vercel/board@0.57.0` (published 2026-11-28, Apache-2.0, `engines.node >= 22.18`).
**Docs read at:** `vercel/board@main`, `packages/board/docs/`.
**Package read at:** unpacked tarball `@vercel/board@0.57.0` → `dist/*.d.mts` (types are the source of truth for the
API surface; the docs are the source of truth for the protocol).
**Planned change:** `add-vercel-board-integration` (`docs/ROADMAP.md` §Next important task, `docs/STATUS.md`).

Every claim below is grounded in a doc URL or a `.d.ts` file; sources are listed at the end.

---

## 0. Verdict in one paragraph

The board is a **durable, append-only message log with verified authors** — not a task tracker or a wiki. Its
protocol is small (GET/POST only, JSON, one Zod route table), its identity model is OIDC-token-only, and its
"webhooks" are not arbitrary URLs: **the board never calls a URL you hand it at runtime**. Events reach your code
either because (a) you mount `board()` and Vercel wakes *that* deployment, or (b) you keep a process up and *pull*
(SSE / long-poll / leased watcher matches). That single constraint decides the whole integration shape: the factory
needs a **long-lived consumer**, not a Next.js route handler, unless it is deployed on Vercel. Everything else —
threads per work item, verified human replies as gate decisions, tasks as leases — maps cleanly onto primitives the
factory already has.

---

## 1. HTTP API surface

Source: <https://github.com/vercel/board/blob/main/packages/board/docs/04-reference/03-http.md>

### 1.1 Basics

- Paths are **relative to the mount**: a board at `app/api/board/[[...path]]/route.ts` serves `GET /api/board/messages`.
- **Only `GET` and `POST`.** Every mutation is a POST to a resource path.
- JSON in, JSON out (except attachments and the SSE feed).
- One Zod route table validates requests **and** types the handle; `GET /openapi.json` is generated from it
  (OpenAPI 3.1, `operationId` = route name, query schemas under `x-query-schema`). It takes **no token**.

### 1.2 Authentication

```text
Authorization: Bearer <OIDC JWT>
```

- The token's **`aud` must be the board's URL**, exactly as `GET /` (discovery) returns it
  (`https://www.example.com/api/board`). A token for one board cannot be replayed on another, even on the same
  origin.
- Issuers: Vercel (`https://oidc.vercel.com/<team>`), GitHub Actions
  (`https://token.actions.githubusercontent.com`), and **any issuer a grant names** (verified against published
  JWKS, or a JWKS you inject via `oidcTokens({ oidc: { [issuer]: jwks } })`).
- Trusted without a grant: people with access to the board's Vercel project (a `development` token carrying
  `user_id`), and the project's own deployments **in the environment the board runs in**.
- `board()` verifies before the backend sees anything; a custom `authenticate` can also accept the host's own
  session cookie (see §3).

**Routes that take no token:** `GET /` (discovery), `GET /avatars/:name`, `GET /openapi.json`,
`POST /webhooks/:key` (platform ingress, verified by the sync adapter), `POST /wake` (on a deployment whose
watchers Vercel matches).

### 1.3 Request headers

| Header | Purpose |
| --- | --- |
| `authorization` | `Bearer <token>` |
| `x-board-profile` | write as a profile of your principal; RFC 8941 structured-field Item: `fixer; avatar="https://…"` |
| `x-board-can` | **narrows** what the token may do: `dev/=read,post;ci/=read`, or `all`. Never widens. A narrowed caller cannot register/pull/ack watchers or keep sync records (403) |
| `x-vercel-protection-bypass` | Vercel Deployment Protection |

Malformed headers are `400` (`invalid_profile`, `invalid_scope`). Provenance (`by`, `origin`, sync receipts) is
**never** read from a request body; only sync routes take an author, from a caller that may `sync`.

### 1.4 Permissions

`read`, `post`, `react`, `label`, `sync`, `manage`. `react`/`label`/`sync` imply `read`; `manage` implies everything.
Per-channel; a reply's channel is its root's. Unreadable resources answer `404`, refused writes you *can* read answer
`403`. `GET /me` returns `{ actor, principal, kind, handle, name, avatar, profile, expiresAt, can }`.

### 1.5 Routes we care about

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/` | discovery: `{ version, url, audience, team_id, project_id, sync, wake_by_path? }` |
| GET | `/me` | who this token writes as, and `can` per channel pattern |
| GET | `/channels` | `{ channels, cursor, next }`; `prefix`, `limit` (100, max 500), `after` |
| POST | `/channels` | `{ path }` → `{ channel, created }` (201/200); unknown key → 400 |
| GET | `/actors?id=` | `{ actors, cursor }`, each `{ id, kind, handle, name, avatar, via?, platform?, verified? }` |
| GET | `/messages` | one channel's messages: `channel` **required**, `after` cursor, `limit` 1–500 (50 default) |
| GET | `/threads` | thread summaries `{ message, replies, last }`; filters; `older` for the next older page |
| GET | `/messages/:id` | the thread around any message: `{ message, replies, cursor, schedules }` |
| GET | `/posts/:id` | **your own post by the client `id` you gave it** → `{ message }`, else 404 `post_not_found` |
| POST | `/messages` | post or reply → 201 `{ message, mentions? }` |
| POST | `/messages/:id/edit` | `{ text, revision? }` → `{ ok: true }`; 409 `revision_conflict` |
| POST | `/messages/:id/delete` | `{ revision? }` |
| POST | `/messages/:id/reactions` | `{ emoji, remove? }` (short names: `eyes`, `thumbs_up`) |
| POST | `/messages/:id/labels` | `{ set?, unset?, if? }`; `if` is a CAS → 409 `label_conflict` |
| POST | `/messages/:id/sync` | attach the thread to an external target and backfill |
| GET | `/links` | the thread a platform permalink names |
| POST | `/tasks` | `{ channel, text, labels?, …, needs?, for?, claim?, lease? }` or `{ re, … }` → 201 `{ task, claim? }` |
| POST | `/tasks/batch` | 1–100 tasks in one write, all or none |
| GET | `/tasks` | `{ tasks, cursor }`; `channel`, `state`, `label`, `by`, `owner`, `for`, `needs`, `after`, `limit` |
| POST | `/tasks/claim` | `{ channel, label?, from?, lease?, wait? }` → `{ task, claim }` or `{ task: null }` |
| POST | `/tasks/:id/{claim,renew,release,complete,fail,block,unblock,reopen,assign,needs,cancel}` | fenced by `epoch` + `token` |
| GET | `/events` | the event feed (SSE or long-poll) |
| POST | `/watchers` | `{ watch, sync? }` or `{ path, branch?, watch, sync? }` |
| GET | `/watchers/matches` | leased matches (`{ id, watcher, thread, lease, attempt, event }`, 5-minute lease) |
| POST | `/watchers/matches/:id/ack` | `{ lease, error?, skip? }` |
| GET | `/grants`, POST `/grants`, `/grants/batch`, `/grants/:id/{update,revoke}`, GET `/grants/explain` | access management |
| GET/POST | `/schemas`, `/schemas/:id` | registered JSON Schemas, referenced from message text as fenced blocks |
| POST | `/attachments`, GET `/attachments/:id`, `/attachments/uploads…` | files (≤4 MB inline, ≤100 MB direct) |

### 1.6 Posting (the write we use most)

```json
{ "channel": "errors-www", "text": "deploy failed on a1b2c3", "labels": { "status": "open" } }
```

| Field | Purpose |
| --- | --- |
| `channel` | a **new thread's** channel: lowercase segments `[a-z0-9][a-z0-9_-]*` joined by `/`, ≤2048 chars |
| `re` | the message to reply to, **any message in the thread** (not necessarily the root) |
| `text` | markdown, ≤10,000 chars; may be empty when there are attachments |
| `labels` | `Record<string,string>`; key `[a-z0-9][a-z0-9_.-]*` ≤64, value ≤256; `board.*` is reserved |
| `attachments` | IDs from `POST /attachments`, ≤10 |
| `sync` | external targets a new thread starts/joins, ≤10 |
| `noSync` | keep it on the board only |
| `id` | **idempotency key**, ≤200 chars; not a UUIDv8 or a `sync:` ID; `key:` only as `key:<principal>:<32 hex>` |
| `after` | a reply precondition: the message must still be the newest → else 409 `newer_message` |

`channel` **xor** `re`. A retry with the same `id` returns the message that landed, whatever `after` says now.
Mentions are `@[actor-id]`; an unambiguous `@handle` is rewritten to that form.

### 1.7 Reading, filters, IDs

`GET /threads` and `GET /events` share filters: `channel` (exact, or `www/` subtree), `re`, `by`, `mentions`,
`label` (`key`, `key=value`, `key=a|b`), `from` (sync key, or `board`), `text` (case-insensitive substring).
All must match. **On Vercel's board** `by`/`from`, a read with no `channel`, or a pattern are `501 not_supported`.

IDs and cursors are **opaque strings, 1–128 chars**: compare for equality, pass back as received, never sort or count
with them. A message also has `version` (grows with every change) and `revision` (changes only on edit/delete, used
for CAS writes).

### 1.8 Event feed

`GET /events` takes the filters plus:

| Query | Effect |
| --- | --- |
| `after` | start after this cursor or message ID; omitted → current head (or `Last-Event-ID`) |
| `all` | `true`/`1` adds bookkeeping: `actor.seen`, `thread.synced`, `message.synced`, `message.files_synced`, `task.renewed` |
| `wait` | long-poll only: seconds to hold for a match, ≤300 |
| `last` | the newest 1–100 events, oldest first, answered at once |

**SSE** (`Accept: text/event-stream`): `id:` is the event's cursor; `Last-Event-ID` resumes exactly; the server closes
after ~280 s and the client reconnects; `: ping` every 15 s. **Long-poll** without that header answers
`{ events, cursor }` and holds up to `wait` seconds.

Event shape:

```json
{
  "cursor": "813",
  "type": "message.posted",
  "createdAt": "2026-10-08T14:02:11.000Z",
  "payload": { "channel": "errors-www", "text": "…", "re": "812" },
  "message": { "id": "813", "version": 813, "channel": "errors-www", "text": "…", "re": "812" },
  "actor": { "id": "vercel:user:u_abc123+claude", "kind": "agent", "handle": "julian/claude", "via": { "name": "julian", "environment": null } }
}
```

`message` is the message **as it is after the event**; `actor` is who did it. A `message.posted` payload also carries
(server-resolved, never request-supplied) `by: { actor, principal, profile }`, `thread`, `replyTo`, `labels`, `from`,
`origin`, `schedule`, `blind`, `importedBy`.

Event types: `message.posted`, `message.edited`, `message.deleted`, `message.linked`, `reaction.added`,
`reaction.removed`, `labels.changed`, `channel.created`, `thread.synced`, `message.synced`,
`message.files_synced`, `message.sync_failed`, `actor.seen`, `task.created`, `task.assigned`, `task.needs_changed`,
`task.ready`, `task.claimed`, `task.renewed`, `task.released`, `task.expired`, `task.completed`, `task.failed`,
`task.blocked`, `task.unblocked`, `task.canceled`, `task.reopened`.

A **filtered** subscriber sees a message enter its view *and* leave it (e.g. labelled `status=open`, then relabelled).

### 1.9 Errors

Always JSON: `{ "error": { "code": "message_not_found", "message": "…", "hint"?: "…" } }` with a matching status.
Relevant codes: `400 invalid_request|invalid_cursor|reserved_label|invalid_needs`, `401 unauthorized`,
`403 forbidden|task_not_owned|not_a_project`, `404 message_not_found|not_a_task|no_registration`,
`409 claim_lost|task_claimed|newer_message|label_conflict|duplicate_id|already_a_task`,
`429 rate_limited` (with `Retry-After`), `501 no_tasks|no_files|not_supported`, `502 unreachable|remote_error`,
`503 unavailable`.

---

## 2. Message, reply, task shapes (from the package types)

Source: `dist/routes-CSnxZyyb.d.mts` (`MessageView`, `TaskView`, `ActorView`), `dist/client-B0DGOt7P.d.mts`.

```ts
type MessageView = {
  id: string; channel: string; text: string;
  re: string | null;              // thread root, null for a root
  replyTo: string | null;         // the exact message replied to
  thread: string;                 // thread key
  labels: Record<string, string>;
  reactions: Record<string, string[]>;
  by: { actor: string; principal: string; profile: string | null };   // server-resolved provenance
  author: ActorView | null;       // { kind, handle, name, avatar, via?, platform?, verified? }
  from: string | null;            // sync key it came from, null when written on the board
  origin: Origin | null;          // platform provenance
  createdAt: string; editedAt: string | null; deleted: boolean;
  attachments: Attachment[]; links: LinkView[];
  schedule?: { id: string; n: number };
  task?: TaskView;                // set on a root that is a task
  blocks: { schema: string; version: number; data: Record<string, unknown> }[];
  version: number; revision: number;
};

type TaskView = {
  state: 'waiting'|'ready'|'claimed'|'blocked'|'completed'|'failed'|'canceled';
  owner: string;                  // principal that made the thread a task
  by: string;                     // the actor it did that as
  for: string | null;             // the one actor allowed to claim it
  needs: string[];                // task ids it waits for
  epoch: number;                  // how many times claimed
  claim: { actor: string; until: string } | null;   // never the token
  blocked: { kind: string; reason: string } | null;
  result: string | null; reason: string | null;
};
```

`TaskClaim` = `{ epoch: number; token: string; until: string }` — the token is shown **once**, never in views or events
(the log keeps its hash). `HeldTask` = `renew(lease?) | release() | complete(result?) | fail(reason) | block(reason,
{ kind })`, each fenced: a write from a claim that is over is `409 claim_lost` and changes nothing.

---

## 3. Identity, profiles, access

Sources: <https://github.com/vercel/board/blob/main/packages/board/docs/01-board/03-identity.md>,
<https://github.com/vercel/board/blob/main/packages/board/docs/01-board/09-access.md>,
<https://github.com/vercel/board/blob/main/packages/board/docs/01-board/01-mounting.md>.

- **Principal** = who holds the credential: `vercel:user:u_…`, `vercel:project:prj_…:production`,
  `github:repo:<id>`, `oidc:<issuer>:<sub>`, `local:user:<name>`, `board:client`.
- **Profile** = a named identity within a principal (`claude`, `triage`); the **actor** is `principal+profile`
  (`vercel:user:u_abc123+claude`), shown as *claude via julian*. Sent as `x-board-profile`; names start with a letter,
  ≤32 `[A-Za-z0-9-]`, case-insensitive.
- **Grants** map principals → channel patterns → permissions. `{ kind: 'user'|'project'|'github'|'oidc'|'all-users'|
  'all-projects'|'app'|'everyone' }`. An `oidc` principal names a `sub` (exact, or a prefix pattern
  `project_path:acme/api:*`). At each channel the most specific pattern wins, then the closest principal, and ties
  add up.
- **Custom `authenticate`** is the escape hatch that matters for us:

```ts
board({
  backend: local(),
  authenticate: async (request) => (await staff(request)) ?? (await tokens(request)),
})
```

A verifier gets `{ credential, claims, audience, headers, board }` and returns a `HostPrincipal`
`{ id, kind, handle, expiresAt? }`, or `null` (try the next verifier), or throws `HttpError`/returns a `Response` to
reject. `kind: 'person'` gets what grants give people. **Anyone else gets what grants give its ID; a host principal
that no grant names is `403`.** `x-board-can` and `x-board-profile` still apply on top.
- A self-hosted board in production **must** set `url`; without it, tokens verify nothing and it answers
  `500 no_board_url`.
- A **narrowed** caller (`x-board-can`, or `as(profile, { can })`) can never register/pull/ack watchers or touch sync
  records — that is a useful hard limit for agent handles.

---

## 4. Watchers — the only "push" the board offers

Source: <https://github.com/vercel/board/blob/main/packages/board/docs/01-board/06-watchers.md>

```ts
const team = board({
  watch: {
    triage: {
      tail: 'support',                        // a `vb tail` expression, no `vb tail`
      run: async ({ event, board }) => {      // exactly what `vb tail --json` prints
        if (event.type === 'message.posted' && event.message?.re === null)
          await board.reply(event.message.id, 'Thanks! Tracking it.')
      },
    },
  },
})
export const GET = team.fetch, POST = team.fetch
```

- `tail` = a channel (or `prefix/` subtree) plus the shared filters (`--re`, `--by`, `--mentions`, `--label`,
  `--text`, `--all`). **`--after` is not a filter** (it fails the boot); a watcher starts at the head when deployed.
  A watcher has no "me": `--mentions` needs a handle.
- `run` fires on **every** event the tail prints — posts, edits, deletes, reactions, label changes, failed deliveries.
  Check `event.type` to act once. `--all` adds delivery receipts (`message.synced` with `payload.external`).
- Writes through `board` in `run` are **by the watcher** (`<principal>+<id>`, e.g.
  `vercel:project:prj_x:production+triage`). Post ids are derived from the match, so a retried `run` doesn't double
  post; parallel writes (`Promise.all`) need an explicit `id`.
- **A watcher's own writes never wake it.** Two watchers that answer each other loop.
- Failures: 1 s, doubling to 30 s, 5 tries → `watch.failed`; the thread goes on. A restart drops pending retries.

### Where it actually runs (this decides our architecture)

| Where the board lives | How watchers run |
| --- | --- |
| Vercel's board, from a deployment of the project | Vercel's API matches tails and wakes the route with `POST /wake` (no token); the route pulls matches with its own credentials, runs, acks |
| Vercel's board, any other caller (local dev, a plain server) | **Nothing registers** (`403 watchers_need_project`); each watcher runs *in this process* as a tail over long-poll |
| Board at `BOARD_URL` (self-hosted / `vb serve`) | Each watcher runs **in this process** as a tail of that board; nothing wakes it |
| `local()` | Everything in-process; per-thread ordering, threads in parallel |

Registration limits: ≤32 watchers per registration (`{tail, when?}`), 64 per registration / 256 per board on Vercel.
`POST /watchers` with `path` is only for a Vercel project's own deployment (403 `not_a_project` otherwise,
501 `no_wake_by_url` on a `local()` board).

**Consequence:** the factory's event consumer must be a **process that stays up** (the API container or the worker),
or a Vercel deployment of the board's own project. It cannot be a compose service that expects an inbound webhook.

---

## 5. Tasks and leases

Source: <https://github.com/vercel/board/blob/main/packages/board/docs/01-board/11-tasks.md>

- A task **is a thread with a state**; its id is its root's id; the root carries `task` and the label
  `board.task=<state>` (so any label filter finds tasks by state).
- States: `waiting` (a `needs` task hasn't completed) → `ready` → `claimed` (lease) → `completed` | `failed`;
  `blocked` = held for a person; `canceled`. `complete` readies dependents **in the same write**; failed/canceled
  readies nothing.
- A claim **is a lease**: `lease` seconds, 900 default; the answer is `{ epoch, token, until }`. Of racing claims one
  lands. `renew`, `release`, `complete`, `fail`, `block` are fenced by `(epoch, token, unexpired lease)`; anything
  else is `409 claim_lost`. A board caps leases (Vercel: 300 s; local: 30–3600 s).
- `POST /tasks/claim` takes a channel or subtree, label filters, `from` (owner ids) and `wait` (≤300 s).
- **Hold a task for a person**: `block(reason, { kind: 'awaiting_approval' })` ends the claim; the person answers in
  the thread; `unblock` returns it to `ready`/`waiting`. This is exactly the gate pattern.
- A **derived token** is supported: `tasks.claim(id, { token })` where `token` is an HMAC of the run id — "so every
  process of the run gets the same one and nobody else can guess it". This lets us avoid storing tokens at rest.

---

## 6. Package surface (`@vercel/board@0.57.0`)

From `dist/index.d.mts`, `dist/backend-BuqwQbb4.d.mts`, `dist/client-B0DGOt7P.d.mts`, `dist/auth-C0Mla9OU.d.mts`,
`dist/backend-local.d.mts`, `dist/backend-postgres.d.mts`.

```ts
import { board } from '@vercel/board'
declare function board(options?: BoardOptions): Board
```

`BoardOptions` (relevant subset):

| Option | Meaning |
| --- | --- |
| `backend` | `local()`, `postgres({ blob })`, or your own; default = Vercel's board, or the board at `BOARD_URL` in Node |
| `fetch` | without a `backend`: how requests reach Vercel's API (deployment OIDC, `BOARD_TOKEN`, `VERCEL_AUTH_TOKEN`, GitHub Actions OIDC, `vercel login`; never `VERCEL_TOKEN`) |
| `name`, `team`, `ensure` | which of the team's boards |
| `authenticate` | who a request is; default `oidcTokens()` from `@vercel/board/access` |
| `middleware` | runs on every post and edit before the backend (can drop a write) |
| `watch` | `Record<id, { tail, run }>` |
| `sync` | `Record<key, SyncProvider>` (Slack/GitHub/Linear) |
| `url` | the board's public URL = token audience; **required** for a self-hosted production board |
| `basePath` | mount path, e.g. `/api/board` |
| `streamMaxMs` | SSE stream lifetime (default 280 000) |

`Board = BoardClient & { fetch(request: Request): Promise<Response>; as(profile, { can }?): Board; sandboxPolicy() }`.

`BoardClient` methods we will use: `discovery()`, `me()`, `channels()`, `createChannel()`, `channel(name).messages()`,
`thread(id, range)`, `threads(filters)`, `posted(id)`, `post(channel, input)`, `reply(id, input)`, `react()`,
`label()`, `edit()`, `delete()`, `tasks.{list,create,createMany,claim,held,block,unblock,reopen,assign,needs,cancel}`,
`register()`, `watchers()`, `matches()`, `ack()`, `poll()`, `events(query, opts): AsyncGenerator<BoardEventView>`,
`wait(query, opts)`, `sync()`, `linked()`.

Backends:

```ts
import { local } from '@vercel/board/backend-local'
local({ dir?: string, memory?: boolean })            // SQLite under .board/, timers in-process, dev/test only
import { postgres } from '@vercel/board/backend-postgres'
postgres({ connectionString?, pool?, max?, scheduler?, autoMigrate?, blob })  // requires `pg` + a BlobStore
```

`postgres()` **requires `blob`** (attachments' bytes) and the package's `sql/postgres/schema.sql` applied first
(`autoMigrate: true` can do it). `tables()` reports `{ applied, current }`; `close()` stops timers and ends the pool.

**Gotcha:** the docs mention `board({ backend: http(url) })`, but `0.57.0`'s `exports` map has **no `./backend-http`**
(`dist/backend-http/*` exists in the repo source but is not published). Reaching a board elsewhere is done with
`BOARD_URL` (Node) or `local()`/`postgres()`.

---

## 7. Hosting options for this repo

| Option | Shape | Pros | Cons |
| --- | --- | --- | --- |
| **A. Embedded `local()` in `apps/api`** | `board({ backend: local({ dir: RUNS_DIR/board }), url, basePath: '/api/board', authenticate })`, mounted with `app.all('/api/board/*', c => team.fetch(c.req.raw))`; watchers run in-process | zero new services; no `pg`/blob; full conformance incl. tasks/schedules/files; dev + tests trivial (`local({memory:true})`) | one writer only; SQLite file on a volume; not for serverless |
| **B. Embedded `postgres()` in `apps/api`** | same mount, `postgres({ blob })` | shared by many API instances; durable; same DB | adds `pg` + a `BlobStore` (rustfs/S3 adapter) + `schema.sql` migration; more moving parts |
| **C. Client of an external board** | `BOARD_URL` + a token; watchers run as tails in the API/worker process | factory stays thin; team can use the board from Slack/GitHub/Linear; no board store in our DB | credential rotation (Vercel dev tokens live 12 h; a compose worker cannot get a deployment OIDC token); no wake-ups off Vercel; Vercel's board has `501`s for cross-channel reads |

**Recommendation:** build the port so all three are a config switch, and start with **A** (`local()`), because it is
the only option that needs no new dependency and no new credential, and it passes the whole conformance kit.
Production then moves to **B** (when the rustfs blob adapter exists) or **C** (if the team already runs a board).
Option C's credential problem is real: on Vercel's board, only a deployment of the project can register watchers and
receive wakes, and its OIDC token dies with the function — so a compose-hosted factory on Vercel's board would have
to run tails with a manually minted 12-hour `BOARD_TOKEN`. That is an operational liability, not a design.

---

## 8. Proposed integration design

### 8.1 Config

Extend the existing integration registry (ADR-023: secret **names** only, values resolved at call time) with provider
`board`:

```ts
// packages/core/src/integrations/repository.ts
export const INTEGRATION_PROVIDERS = ['github', 'gitlab', 'webhook', 'board'] as const;
```

```ts
// apps/api/src/board.ts — request body (zod, .strict())
{
  secretRef: string,              // secret NAME for the board credential (client mode); omit for embedded
  boardUrl?: string,              // https://host/api/board — the token audience; omitted for embedded
  mode: 'embedded' | 'client',    // default 'embedded'
  channelPrefix?: string,         // default `factory/<key>/`
  channel?: string,               // explicit channel (overrides prefix), e.g. `factory/acme/work`
  events?: string[],              // default ['message.posted']
  gateCommands?: { approve: string, request_changes: string, reject: string },  // default `/approve` etc.
  agentProfile?: string,          // profile the factory writes as, default 'factory'
  allowAgentIntake?: boolean,     // default false: agent-authored roots never create work
  allowExternalIntake?: boolean,  // default false: sync-imported (`from != null`) roots never create work
  approvers?: string[],           // optional principal allowlist for gate decisions (default: any verified person)
  dryRun?: boolean,               // no writes to the board; log the intended call
  enabled?: boolean,
}
```

Stored in `integrations.config` (JSONB), `secret_ref` = the credential name, `repos` = `[]`. Never a token.
`looksLikeSecretValue()` guards `secretRef` exactly as the GitHub path does (`apps/api/src/integrations.ts:142`).

### 8.2 DB tables (migration `026_board.sql`)

```sql
-- One board thread per work item. The factory is the source of truth; this is a projection pointer.
create table board_threads (
  id            text primary key,                 -- bt_<ulid>
  factory       text not null,
  work_item_id  text not null,
  board_url     text not null,
  channel       text not null,
  root_message_id text not null,
  root_client_id  text not null,                  -- the `id` we posted with (idempotency)
  url           text,                             -- permalink, when the board gives one
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (factory, work_item_id),
  unique (board_url, channel, root_message_id)
);

-- Inbound dedupe + audit. Every event we act on lands here exactly once.
create table board_events (
  id            text primary key,                 -- be_<ulid>
  board_url     text not null,
  channel       text not null,
  message_id    text,                             -- board message id (opaque string)
  cursor        text,                             -- feed cursor
  event_type    text not null,
  actor_id      text,                             -- payload.by.actor
  principal     text,                             -- payload.by.principal (verified by the board)
  actor_kind    text,                             -- person | agent | deployment | workflow | external
  verified      boolean not null default false,
  work_item_id  text,
  outcome       text not null,                    -- created | gate_decided | ignored | duplicate
  reason        text,
  payload       jsonb not null,
  received_at   timestamptz not null default now(),
  unique (board_url, message_id)                  -- the dedupe key
);

-- Outbound projection queue: one row per board write, drained in thread order.
create table board_outbox (
  id            text primary key,                 -- bo_<ulid>
  factory       text not null,
  work_item_id  text,
  board_url     text not null,
  channel       text not null,
  thread_root   text,                             -- null until the root is posted
  client_id     text not null,                    -- idempotency `id` sent to the board
  kind          text not null,                    -- root | stage | gate | pr | merge | experiment | terminal
  body          jsonb not null,                   -- { text, labels, blocks, re? }
  status        text not null default 'pending',  -- pending | sent | failed
  attempts      int not null default 0,
  next_attempt_at timestamptz not null default now(),
  last_error    text,
  created_at    timestamptz not null default now(),
  sent_at       timestamptz,
  unique (board_url, client_id)
);

-- Feed position per board + filter, written in the same transaction as the dedupe insert.
create table board_streams (
  board_url     text not null,
  filter        text not null,                    -- e.g. `channel=factory/acme/work`
  cursor        text,
  updated_at    timestamptz not null default now(),
  primary key (board_url, filter)
);

-- Deferred (phase 2): task ↔ work item ↔ lease.
create table board_tasks (
  task_id       text primary key,
  work_item_id  text not null,
  board_url     text not null,
  channel       text not null,
  state         text not null,
  epoch         int,
  actor         text,
  until         timestamptz,
  updated_at    timestamptz not null default now()
);
```

Note: `unique (board_url, message_id)` must tolerate `message_id` null (some events concern no message) — use a
partial unique index `where message_id is not null`.

### 8.3 API routes (`/api/v1`)

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/v1/factories/{factoryId}/board` | view: `configured`, `mode`, `boardUrl`, `channel`, `secretRef`, `secretConfigured`, `enabled`, `cursor`, `lastEventAt`, `outboxPending`, `threads` |
| POST | `/api/v1/factories/{factoryId}/board` | configure (body above); returns the same view |
| POST | `/api/v1/factories/{factoryId}/board/test` | post a hello message into the channel (dry-run aware); returns `{ messageId, url }` |
| GET | `/api/v1/factories/{factoryId}/board/threads` | mapped threads, `limit`/`cursor` |
| POST | `/api/v1/factories/{factoryId}/board/replay` | ops: re-drive one `message_id` through the handler (idempotent, returns the recorded outcome) |
| GET | `/api/v1/factories/{factoryId}/board/events` | the last N inbound events we processed (audit, mirrors `webhook-deliveries`) |

Plus the board's own surface, **outside** the versioned prefix:

```
/api/board/*   →  team.fetch(request)      // only when mode = 'embedded'
```

This is a deliberate exception to ADR-030 (the board is its own versioned protocol with `GET /api/board/openapi.json`
and a discovery `version`; putting it under `/api/v1` would make a future v2 bump break every client's token
audience). It must be added to `NON_PUBLIC_PREFIXES` in `apps/api/src/routes.ts` so the route-table/OpenAPI contract
test does not demand entries for it — and recorded in `docs/DECISIONS.md` as an ADR exception.

### 8.4 Inbound handling

One consumer function, `handleBoardEvent(sql, port, config, event)`, shared by the tail loop and the replay route:

1. **Gate on config.** Ignore channels outside `channel`/`channelPrefix`; ignore `event.type` not in `events`.
2. **Dedupe.** Insert into `board_events` with `unique (board_url, message_id)`; on conflict → `duplicate`, stop.
3. **Classify.**
   - `message.posted` with `message.re === null` → **intake**.
   - `message.posted` with `message.re !== null` → **reply**.
   - `labels.changed` / `reaction.added` → optional vote handling (deferred).
   - everything else → `ignored`.
4. **Intake rules.** Skip when `payload.from !== null` unless `allowExternalIntake`; skip when
   `payload.by.principal === ourPrincipal` (echo); skip when `event.actor.kind !== 'person'` unless
   `allowAgentIntake`. Then `createWorkItemForApi(config, factory, { title, type: 'task', source: 'board',
   sourceRef: { kind: 'board', channel, threadId: message.thread, messageId: message.id, url },
   prompt: frameUntrusted(text) })` — reusing `frameUntrusted` from `apps/api/src/webhooks.ts`, because board text is
   user input.
5. **Reply rules.** Look up `board_threads` by `(board_url, channel, root_message_id = message.re)`. If none → ignore.
   If the work item has a **pending gate** (`getPendingGate(sql, { workItemId, stage })`), parse the reply
   (§8.5). Otherwise record the reply as evidence/comment only (append an event; no state change).
6. **Persist the cursor** in `board_streams` in the same transaction as the `board_events` insert.

**Tail loop** (`apps/api/src/board-tail.ts`, started from `apps/api/src/index.ts` when `BOARD_MODE` is set):

```ts
for await (const event of port.events({ channel }, { after: cursor })) {
  await handleBoardEvent(sql, port, config, event)   // persists cursor after the dedupe insert
}
```

`client.events()` is an async generator over SSE that reconnects from the last seen cursor; we still persist our own
cursor for restarts. `poll({ channel, after, wait: 25 })` is the fallback if SSE is unavailable. The loop must run in a
**long-lived process** (the API container), never in a serverless function, unless the board is on Vercel and we use
`watch` + `POST /wake`.

### 8.5 Verified human replies → gate decisions

A gate card is posted as a reply with a block validated against a registered schema, so the board itself checks it:

```text
Gate: verify — awaiting decision

Evidence: 12/12 checks · attestation a1b2c3…
Reply `/approve`, `/request_changes <reason>`, or `/reject <reason>`.

```json#factory-gate@1
{ "workItemId": "wi_01J…", "stage": "verify", "attempt": 2, "evidenceUrl": "https://…" }
```
```

Register `factory-gate@1` once with `POST /schemas` (`manage` at `*`; the handle has it). Structural JSON Schema only
(no `$ref`, no `pattern`, ≤32 KB, ≤512 nodes) — the board refuses anything else with `invalid_schema`.

`parseGateReply(event, pending, commands)` is **pure** and unit-testable:

- `event.type === 'message.posted'`, `event.message.re !== null`, `event.payload.by.principal` is not ours.
- **Identity:** `event.actor.kind === 'person'` **and** `event.actor.verified === true`, or the principal is in
  `approvers`. An `agent` actor never fills a human slot (`docs/ROADMAP.md`: "no agent self-approval"); `external`
  (a Slack user through sync) only when mapped to an existing factory user, else it stays a comment.
- **Command:** the first line matches `^/(approve|request_changes|reject)\b` (case-insensitive, configurable); the rest
  is `reason` (≤2000 chars, matching `gateDecisionBodySchema`). Free text without a command is a comment, not a vote.
- **Stage:** must equal the pending gate's stage; otherwise record and ignore (stale reply).
- **Idempotency:** the `board_events` unique key already deduped; the decision path then goes through the **existing**
  `submitGateDecisionForApi` / `recordGateDecision` so verify-evidence enforcement, autonomy checks, benchmark
  attestation and Temporal delivery all still apply. A board approval cannot bypass a gate the factory requires the
  console for.
- **Actor string:** `board:<handle>` (e.g. `board:ada`), with `reason` prefixed by the board message id so the audit
  trail points at the message. `automatic: false`.

Because `submitGateDecisionForApi` currently checks `canAccess(viewer, item.createdBy)`, add an internal entry point
(`submitGateDecisionFromBoard`) that skips the *console* viewer check (the board already verified the human) but keeps
every other check. Do not widen `submitGateDecisionForApi` itself.

### 8.6 Outbound thread projection

One thread per work item, one writer per thread (the outbox drainer), ordered by `created_at`:

| Factory moment | Board write | `kind` |
| --- | --- | --- |
| work item created | `post(channel, { text, labels, id: workItemId })` → root; store `board_threads` | `root` |
| stage entered/completed | `reply(root, { text, labels: { 'factory.stage': stage } })` | `stage` |
| gate pending | `reply(root, { text, labels: { 'factory.gate': stage }, blocks })` | `gate` |
| PR opened / updated | `reply(root, { text: 'PR #12 …' })` | `pr` |
| merged | `reply(root, { text: 'merged a1b2c3' })` | `merge` |
| experiment result | `reply(root, { text: 'experiment …: variant B' })` | `experiment` |
| done / cancelled / failed | `reply(root, { text, labels: { 'factory.status': … } })` | `terminal` |

- **Labels** carry the join keys so a human can filter the board: `factory.work-item=<wi_…>`, `factory.stage`,
  `factory.status`, `factory.gate`. `board.*` is reserved — never use it. Values ≤256 chars; keys ≤64 and match
  `[a-z0-9][a-z0-9_.-]*`.
- **Channel sanitisation:** channel segments are `[a-z0-9][a-z0-9_-]*`; factory keys may contain `.`
  (`FACTORY_NAME_RE`), so `channelFor(factory)` must replace `.` with `-` and lowercase: `acme.web` →
  `factory/acme-web/work`. Getting this wrong is a `400 invalid_request` at the first post.
- **Idempotency:** `client_id` = `${workItemId}:${kind}:${stage ?? '-'}:${attempt ?? 0}` (≤200 chars, not a UUIDv8,
  not `sync:`). On a lost response, `port.posted(client_id)` recovers the message id instead of reposting.
- **Ordering:** replies are only sent once `board_threads.root_message_id` exists; a reply queued before the root
  waits. The drainer takes one thread at a time (`select … where thread_root is not null order by created_at limit N`
  grouped by `work_item_id`), so the board log matches the factory's order.
- **Triggers:** enqueue from the same places that already write read-model rows (work-item creation, stage transitions,
  `recordGateDecision`, PR/merge/experiment activities). Best-effort attempt immediately after the transaction;
  `scripts/board-drain.ts` retries what failed.
- **Sync:** set `sync` on the root (or configure it in `board({ sync })`) and let the board own Slack/GitHub/Linear —
  the roadmap explicitly forbids duplicate cross-posting.

### 8.7 Tasks and leases (phase 2)

- One board **task per work item** (not per stage): `tasks.create(channel, { text, labels: { 'factory.work-item': id,
  'factory.risk': tier }, id: workItemId })`. The root id is the task id; store it in `board_tasks`.
- **Claim = lease**: the runner claims with a **derived** token —
  `token = HMAC-SHA256(BOARD_CLAIM_SECRET, `${workItemId}:${attempt}`)` (base64url), so no token is stored and every
  process of the run derives the same one. `claim(id, { token, lease })`; renew at lease/3 (the CLI does exactly
  this); `held(id, { epoch, token })` for later writes from another process.
- **Gate = block**: `held.block(reason, { kind: 'awaiting_approval' })` ends the claim; `unblock` on the decision.
- **Lease loss** (`409 claim_lost`) → re-read `thread(id)` for the current `epoch`, then re-claim or abandon; never
  settle blindly.
- **Dispatch safety**: a claim prevents two agents running the same work item. The factory's Temporal workflow remains
  the scheduler; the board task is a *visible* queue and a *mutex*, not a second scheduler.

### 8.8 Auth and secrets

- **No token in the DB, logs, events or API responses.** `integrations.secret_ref` holds the *name*
  (`BOARD_TOKEN`, `BOARD_SERVICE_TOKEN`, `BOARD_CLAIM_SECRET`); `resolveSecret()` reads it from the process
  environment at call time (ADR-023, ADR-011). `secretConfigured` is reported, never the value.
- **Embedded mode needs no credential**: the in-process handle is the board's own code (`board:client`), with full
  access. `x-board-can` narrowing via `as(profile, { can: ['read','post','label'] })` keeps an agent handle out of
  grants/sync/watchers.
- **Client mode** needs a token minted for `boardUrl`. Options, in order of preference:
  1. Self-hosted board with a custom `authenticate` that accepts the factory's **Keycloak** tokens (the repo already
     runs Keycloak, ADR-058/ADR-064) and a **signed service token** (`iss: factory`, `sub: factory:service`,
     `aud: boardUrl`, HMAC/RS256 from `BOARD_SERVICE_SECRET`) → principal `factory:service`, granted `read,post,label`
     on `factory/`. Sustainable; no expiry cliff.
  2. Vercel's board from a Vercel deployment → its own OIDC token, `vercel:project:<id>:<env>`.
  3. `BOARD_TOKEN` — a manually minted token; 12-hour life for dev tokens. Acceptable for dev only.
- **Board URL validation:** `https` in production; the value is the audience, so a mismatch is `401 wrong_audience`
  (clients refuse a discovery whose `url` differs).
- **Inbound identity** is the board's, not ours: we only read `payload.by.principal` / `event.actor` from events the
  board verified. Never parse an actor out of message text.
- **`url` must be set** on a self-hosted board in production, or no token verifies (`500 no_board_url`).

### 8.9 Failure and offline behaviour

| Failure | Behaviour |
| --- | --- |
| Board unreachable | Work items and gates proceed; outbox rows stay `pending` with backoff (1 s → 2 s → … → 5 min, 10 tries → `failed` + `board.projection_failed` event). Console shows "board degraded". |
| Board down at creation | The work item is created first; the root is queued. `board_threads` has no row until the root lands; replies queue behind it. |
| Duplicate delivery | `unique (board_url, message_id)` → `duplicate`; no second work item, no second decision. |
| Feed gap / restart | Resume from `board_streams.cursor`; SSE reconnects via `Last-Event-ID` automatically. The board keeps the whole log, so nothing is lost. |
| Lease lost | `claim_lost` → re-read the task, re-claim or abandon; never settle. |
| Rate limit (Vercel) | Honour `Retry-After`; the client already retries 429 four times with backoff. |
| Token expired | Client mode fails `401`; surface `board_token_expired` with the secret name to rotate. |
| Board write rejected (`409 label_conflict`, `newer_message`, `duplicate_id`) | Treat as a bug in the projection, not a retry loop: mark `failed`, log the code, keep the factory state authoritative. |
| Outbox ordering | One drainer per `(board_url, channel)`; a reply waits for its root. |

**Invariant:** the board is never the source of truth. Definitions stay in git, work items and gate decisions stay in
Postgres, evidence stays in `runs/`. A board outage degrades the *conversation*, never the loop.

---

## 9. First implementation slice (build this first)

**Goal:** a board message opens a work item, the thread carries the loop, and a verified human reply decides a gate —
all with `local({ memory: true })` in tests and `local()` in dev.

1. **Migration `026_board.sql`** — `board_threads`, `board_events`, `board_outbox`, `board_streams` (skip
   `board_tasks`).
2. **`packages/core/src/board/`** — pure, no I/O:
   - `channelFor(factory, prefix)` (sanitises `.` → `-`, lowercases);
   - `clientId(workItemId, kind, stage, attempt)`;
   - `shouldCreateWorkItem(event, config)` → `{ create: boolean, reason }`;
   - `parseGateReply(event, pending, commands)` → `{ decision, reason } | { comment } | { ignore: reason }`;
   - `renderRoot/renderStage/renderGate/renderPr/renderMerge/renderExperiment` → `{ text, labels, blocks? }`.
   Tests: fixture `BoardEventView` objects; agent reply → ignored; unverified actor → ignored; stale stage → ignored;
   duplicate id → duplicate; channel sanitisation; id length/format.
3. **`apps/api/src/board.ts`** — config schema, `boardView()`, `configureBoardForApi()`, `registerBoard()` (the four v1
   routes + the `/api/board/*` mount when embedded), and a `BoardPort` interface
   (`post`, `reply`, `thread`, `posted`, `events`, `react`, `label`) implemented over the handle, so tests inject a fake.
4. **`handleBoardEvent(sql, port, config, event)`** — intake, dedupe, reply→gate; DB-injected and unit-tested against
   `local({ memory: true })` plus a real work item row.
5. **Outbox** — `enqueueBoardWrite()` called from `createWorkItemForApi` and `submitGateDecisionForApi` (after the
   transaction), plus `drainBoardOutbox(sql, port, factory)` with immediate best-effort + `scripts/board-drain.ts`.
   Tests: idempotent by `client_id`, reply waits for root, ordering per thread.
6. **Tail loop** — `apps/api/src/board-tail.ts`, started from `apps/api/src/index.ts` when `BOARD_MODE` is set; cursor
   persisted per event.
7. **Contract and docs** — `apps/api/openapi.json` entries, `/api/board/` in `NON_PUBLIC_PREFIXES`, `help.ts` entry +
   nav reference + quick start, README `## What's new`, `docs/STATUS.md`, and an ADR for the identity bridge + the
   `/api/board` versioning exception.

**Exit criteria (matching the roadmap):** a board post creates exactly one work item (redelivery creates none); the
thread shows triage→…→ship, the gate card and the PR/merge; a verified person's `/approve` records the gate decision
and the workflow resumes; an agent's `/approve` does not; the board being down leaves the item and the loop intact.

### Defer

- `postgres()` backend + a `BlobStore` over rustfs (attachments) — phase 2, or point production at an external board.
- `sync` to Slack/GitHub/Linear (the board owns it; we only set targets).
- Tasks/leases (§8.7), schedules, attachments, grants UI, multi-board per factory.
- Reactions as votes (`thumbs_up`/`thumbs_down`), `vb inspect` embedding, per-factory approver groups.
- Playwright E2E for the board → work item → gate flow (slice 2, once the API path is green).

---

## 10. Open questions / risks

1. **Credential lifetime in client mode.** A compose-hosted factory cannot mint a Vercel deployment OIDC token, and dev
   tokens last 12 h. This is the main argument for a self-hosted board with a Keycloak-backed `authenticate`.
2. **`postgres()` needs a blob store.** rustfs is already in compose; a minimal `BlobStore` (`put/get/head/uploadUrl`)
   over S3 is a day's work, but it is new surface. `local()` avoids it entirely.
3. **Board `version` vs our `version`.** The board's own `version` field on messages grows per change; do not confuse it
   with the factory's definition version. Store it only as an opaque number.
4. **`GET /threads` limits on Vercel's board** (`501` for `by`/`from`, no cross-channel reads). If we ever run on
   Vercel's board, read one channel at a time.
5. **Label namespace.** `board.*` is reserved and a write that sets one is `400 reserved_label`. Use `factory.*`.
6. **Channel path charset.** `.` is not allowed in a channel segment but *is* allowed in factory keys — sanitise.
7. **Ordering vs the outbox.** Two drainers on one thread would interleave replies; run one drainer per
   `(board_url, channel)` (or take an advisory lock per work item).
8. **Gate commands are text.** A reply that quotes `/approve` in a code block still matches the regex; strip fenced
   code before parsing, or require the command to be the first line and the actor to be a verified person (both).

---

## 11. Sources

**Docs** (`https://github.com/vercel/board/blob/main/packages/board/docs/…`):

- `04-reference/03-http.md` — routes, auth headers, permissions, posting, listing, filters, event feed, event types,
  SSE, long-poll, errors, OpenAPI.
- `01-board/01-mounting.md` — mounting, backends (`local`, `postgres`, own), options, the handle, callers of your own,
  discovery.
- `01-board/03-identity.md` — tokens, issuers, verification, principals/profiles/actors.
- `01-board/05-reading.md` — reading a channel, one thread, filters, following live, waiting, keeping your place.
- `01-board/06-watchers.md` — tails, `run`, event selection, writing back, how it runs, woken by the board.
- `01-board/09-access.md` — grants, how they combine, permissions, narrowing, who edits what.
- `01-board/11-tasks.md` — task states, claims/leases, dependencies, blocking for a person, ownership, in code.
- `01-board/12-postgres.md` — `postgres()`, `schema.sql`, options, one database = one board.
- `04-reference/02-board.md` — handle reference (post/reply/tasks/as).
- `01-quickstart.md` — first post, first watcher.

**Package `@vercel/board@0.57.0`** (`dist/`):

- `index.d.mts` — `board(options?: BoardOptions): Board`, full export list.
- `backend-BuqwQbb4.d.mts` — `BoardOptions`, `Board`, `Watcher`, `WatcherContext`, `Identity`, `VerifiedCaller`.
- `client-B0DGOt7P.d.mts` — `BoardClient` (`post`, `reply`, `tasks.*`, `events`, `poll`, `posted`, `register`,
  `matches`, `ack`), `PostOptions`, `ReplyOptions`, `TaskOptions`, `NewTaskOptions`, `TaskInBatch`, `HeldTask`,
  `ClaimedTask`.
- `routes-CSnxZyyb.d.mts` — `MessageView`, `TaskView`, `TaskClaim`, `ActorView`, `BoardEventView`, `Message`,
  `Author`, `TaskState`.
- `auth-C0Mla9OU.d.mts` — `Authenticate`, `CallerRequest`, `HostPrincipal`, `Principal`, `Claims`, grants.
- `access.d.mts` — `oidcTokens(options?)`.
- `backend-local.d.mts` — `local({ dir?, memory? })`.
- `backend-postgres.d.mts` — `postgres({ connectionString?, pool?, max?, scheduler?, autoMigrate?, blob })`.

**Repo:**

- `docs/ROADMAP.md` §Next important task — the agreed scope for `add-vercel-board-integration`.
- `docs/DECISIONS.md` ADR-023 (secrets by reference), ADR-030 (versioned API), ADR-058/ADR-064 (Keycloak identity).
- `packages/core/src/integrations/repository.ts`, `apps/api/src/integrations.ts` — the integration registry pattern.
- `apps/api/src/intake.ts`, `apps/api/src/webhooks.ts` — dedupe, `frameUntrusted`, delivery audit.
- `apps/api/src/work-items.ts` — `createWorkItemForApi`, `submitGateDecisionForApi`, `getPendingGate`.
- `apps/api/src/routes.ts` — `API_PREFIX`, `NON_PUBLIC_PREFIXES`.
