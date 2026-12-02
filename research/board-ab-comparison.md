# Board A/B comparison — URL shortener (2026-12-02)

**Status:** live verification note. One project built twice through the same factory: once with
the Vercel Board as the intake/gate surface, once through the console API. Both runs reached a
terminal state and produced a pull request; neither shipped (both hit the loop limit), for two
different reasons documented below.

**Goal:** prove the Vercel Board integration works end-to-end (board message → signed watcher →
work item → board gate reply → projections → PR) and compare the process/result with the same
run driven only through the console.

**Raw evidence:** [`research/board-ab-evidence/`](board-ab-evidence/) — `board.json`, `console.json`,
`comparison.md`, `pr-1.diff` and `pr-2.diff`. The gate tokens in the thread are derived from the
checked-in development webhook secret, not a production credential.

---

## 1. Test project

Grounded with serper (URL-shortener requirements and test stories), then reduced to a small,
verifiable service:

> Build a URL shortener microservice in `site/`: `POST /api/shorturl` (201 + idempotent
> deterministic code, 400 on invalid input), `GET /api/shorturl/:code` (302 or 404),
> `GET /api/shorturl` (list), unit tests and a README. No runtime dependencies (`node:http`).

The factory is `factories/url-shortener`, a copy of `hello-nextjs` with:

- `triage` and `spec` human gates (triage falls back to the global `human` default; `spec` is
  declared `human`), every other stage `agent`, `mergePolicy: auto_on_green`;
- risk tier `medium` (slop budget: 500 diff lines / 15 files / 10 new dependencies);
- a small `site/`-scoped implement/review/QA prompt set.

Both runs use the same definition, prompt, model (`best_llm`), stages and merge policy. The only
difference is the entry and the gate surface.

## 2. Setup

- **Board:** `@vercel/board@0.57.0` `local()` server on `http://127.0.0.1:4100/api/board`
  (Docker reaches it at `http://host.docker.internal:4100/api/board`), static bearer token.
- **Watcher:** tails channel `factory`, forwards `message.posted` / `task.created` to
  `POST /api/v1/factories/{id}/integrations/board/events` with
  `x-factory-signature: sha256=<hmac(rawBody, BOARD_WEBHOOK_SECRET)>`; skips events authored by
  the factory profile (`+factory`) so projections do not loop.
- **Factory:** compose stack (`api`, `worker`, `postgres`, `temporal`, `forgejo`), console at
  `http://localhost:3000`, Forgejo repo `acme/url-shortener` seeded with an initial commit.
- **Harness:** `scripts/board-ab-cycle.ts` (`--mode board|console|both|compare`, `--resume`,
  `--timeout-min`). It resets the factory to a fresh id, enables autonomy with an audited
  override, creates the work item, decides gates, and writes the JSON results and the report.
  When a run escalates before `ship`, `main` is still the seeded README, so the harness keeps the
  forge repository: both pull requests stay live for inspection.

## 3. Run A — board intake and board gate replies

**Work item:** `wi_01M8V3WXRSKXT36CCXSFD1J3X1` (source `board`), factory
`fac_01M8V3WV6FXGPB8QXFKY2BG6SE`, thread `bt_01M8V3WXZR22EF0MFBN3` on root message `10`.

**What the board did**

1. A root message labelled `factory-ready` was posted; the watcher signed and forwarded it; the
   ingress created exactly one work item (`reason: work_item_created`). A duplicate delivery
   returned `duplicate_delivery`; an unsigned delivery returned `401 invalid_signature` (tested
   separately).
2. The worker opened a thread and projected the intake, stage transitions, gate requests, gate
   decisions, PR commit/open, slop measurement, review packet, lessons and validation events.
3. The two human gates were decided by signed board replies:
   - `triage`: reply `13`, token bound to `(workItemId, triage, 1)` → `approve`, actor
     `board:factory:local:board`, 7 s after the request;
   - `spec`: reply `17` → `approve`, same actor, 8 s after the request.
   The ingress returned `202 gate_decided` for both; an old/forged token is ignored.
4. Agent gates (`implement`, `review`, `verify`) were decided by the worker; the projector still
   posted a "Gate `X` is waiting" message for them (see findings).

**Result**

| | |
|---|---|
| Terminal | `escalated` at `review` |
| Duration | 5 232 s (~87 min) |
| PR | `http://localhost:3000/extras/forgejo/acme/url-shortener/pulls/1` |
| Patch | 6 files, +500/−0, risk `medium`, slop `pass` (500/500) |
| Review | 2 `request_changes` loops for slop (527, 526 lines), then `500/500` approved |
| Verify | QA passed `npm test` 7/7, `tsc --noEmit`, and a live curl smoke test (201/302/200/404/400); the gate still returned `request_changes` because repo-level `bun` checks were unavailable and the pre-patch regression proof was missing |
| Loop limit | 4 `request_changes` → `loop.escalated` (limit 3) |
| Board thread | 58 messages: root + 57 replies (3 human/agent posts, 55 projections) |

The PR contains a working, dependency-free service (`site/src/server.ts`, 213 lines) with a
deterministic base62 SHA-256 code, collision salt, idempotency, URL validation, body limit, JSON
errors, 302 redirect and list, plus 7 Node test-runner tests and a README. The QA agent flagged
one cosmetic mismatch: codes are 11 characters because `padStart(7)` is a no-op for an 8-byte
hash, while the README example shows 7.

## 4. Run B — console intake and API gate decisions

**Work item:** `wi_01M8V91X0WYSC1JWPR6YR1NDKS` (source `manual`), factory
`fac_01M8V91TWDVKGQ8399ZM7EFV1V`. No board thread; the same facts live in the event log, inbox
and work-item page.

| | |
|---|---|
| Terminal | `escalated` at `implement` |
| Duration | 4 472 s (~75 min) |
| PR | `http://localhost:3000/extras/forgejo/acme/url-shortener/pulls/2` |
| Patch | 7 files, +506/−0, risk `medium`, slop `505/500 exceeded` at the last review |
| Review | 4 `request_changes` loops, all for slop (505/500 at attempt 3; the final implement attempt produced 506 and was not reviewed before the loop limit) |
| Verify | never reached; no QA evidence |
| Human gates | `triage` 2 s, `spec` 4 s, both via the console API (`ab-console`) |
| Events | 96 |

The console PR adds `site/.gitignore` (absent from the board PR) and a 7-test suite with the same
coverage as the board PR. Its server implementation is 195 lines, using an FNV-1a 64-bit hash
instead of SHA-256, a 16 KB body limit instead of 1 MB, and stricter URL trimming/hostname
validation.

## 5. Comparison

| Metric | Board run | Console run |
|---|---|---|
| Entry | board message → signed watcher → work item | console API work item |
| Terminal | escalated at review | escalated at implement |
| Duration | 87 min | 75 min |
| PR | #1, 6 files, +500 | #2, 7 files, +506 |
| Slop | 500/500 pass | 505/500 exceeded |
| Verify | reached; QA passed 7/7 + tsc + curl | not reached |
| Human gates | board replies (7 s / 8 s) | API (2 s / 4 s) |
| Human-gate actor | `board:factory:local:board` | `ab-console` |
| Review loops | 2 slop + 2 validation = 4 | 4 slop = 4 |
| Thread | 58 messages | none (console surfaces) |
| Final blocker | validation: regression pre-patch proof | slop: 505/500 |

**Code quality:** comparable. Both PRs implement the same routes with the same 7-test coverage;
both are dependency-free; both passed the review committee every time (12 verdict events each).
The board PR uses SHA-256 and a collision salt; the console PR uses FNV-1a and a stricter body
limit, plus a `.gitignore`. Neither is clearly better; the differences are model variance.

**Result quality:** the board run produced the better-verified patch because it reached verify
and the QA agent actually ran the service (7/7 tests, `tsc`, curl). The console run never reached
verify, so its patch has review evidence but no execution evidence. That difference is not caused
by the board: it follows from the board run converging to exactly 500 diff lines while the
console run stalled at 505–506. The board changes the collaboration surface, not generation.

## 6. Findings

### 6.1 The board integration works end-to-end

The full path is proven: signed intake creates exactly one work item, duplicates and unsigned
deliveries are rejected, two human gates are decided by bound-token board replies, the actor is
recorded as `board:<user>`, and the worker projects every stage/gate/PR/evidence event into the
thread. The factory remains the source of truth; the board is a durable, human-readable
projection and an intake surface.

### 6.2 Agent gates produce misleading "waiting" messages

`projectWorkItemEvent` emits a gate request (with reply commands and a token) for **every**
`gate.requested`, including `gate: 'agent'`. Agent gates are decided immediately by the worker,
so the thread shows "Gate `review` is waiting" followed seconds later by "Gate `review` decided".
A human reading the thread is invited to reply to a gate that is not waiting.

**Fixed** in `fix-greenfield-verify-and-board-gate-noise`: only `human` gate requests are
projected with reply commands and a token; `agent`/`policy:*` requests are skipped and their
decision is still projected.

### 6.3 Gate tokens are readable in the thread

The gate request message prints the token in plain text. That is convenient for a human reply,
but anyone who can read the channel can decide the gate. The token is bound to
`(workItemId, stage, attempt)`, so it cannot be replayed on another gate, but the channel must
still be scoped to the people who are allowed to approve.

### 6.4 The verify gate blocks greenfield projects on a regression proof

The QA agent did the real verification (7/7 tests, typecheck, live curl smoke test) and returned
`approve`, but the deterministic verify gate returned `request_changes`:

```
validation incomplete: missing typecheck, lint, test, e2e, regression: pre-patch proof missing
```

Two causes:

1. The factory's validation contract defaults to repo-level `bun` checks that do not apply to a
   `site/` subproject and cannot run in the runner image (`bun` absent). Because `enforce: false`
   those checks do not fail the gate by themselves, but they still appear in the feedback.
2. `planRegressionProof` requires a pre-patch proof for **any** test file in the patch, and
   `forgeOpenPullRequest` passes every changed file with `status: 'modified'` (it has no status
   from `applyPatch`). A brand-new test file therefore demands a pre-patch run that cannot exist.
   That missing proof is a hard stop (`validationFailed = true`) and drove the escalation.

Fix direction: derive `added`/`modified`/`deleted` from the base snapshot in the forge, and
require the pre-patch proof only for `modified` tests (a new test is the normal greenfield case).
A `site/`-scoped validation contract (run `npm test`/`tsc` in `site/`) would also remove the
irrelevant repo-level feedback.

**Fixed** in `fix-greenfield-verify-and-board-gate-noise`: `classifyChangedFiles` derives the
status from the branch base, and `planRegressionProof` requires proof only for modified tests
(added tests are recorded but not required). The `site/`-scoped validation contract remains a
separate factory-definition improvement.

### 6.5 Slop budget fitting

The board implement agent converged on exactly the cap (500/500) after two `request_changes`
loops; the console agent stalled at 505–506 and escalated. The budget is doing its job as a stop
condition, but the agent optimises to the number, and the review packet does not say which files
were trimmed or why.

### 6.6 Thread volume

One small run produced 58 messages. Every worker event becomes a reply. Grouping stage
transitions and suppressing agent-gate requests would cut the volume roughly in half without
losing evidence.

### 6.7 A/B harness caveat

The board run's harness timed out at 45 minutes while the run was still in review/implement; it
was resumed with `--resume <factoryId>:<workItemId>` and the final result was captured. The local
board server also hit a 1-hour shell timeout and was restarted; the watcher resumed from its
persisted cursor and the projector caught up (the thread grew from 51 to 58 messages after the
harness captured the terminal state). The JSON result was refreshed with the final thread.

## 7. Reproduce

```bash
# local board + watcher: follow docs/BOARD-WATCHER.md; serve the board at
# http://127.0.0.1:4100/api/board and expose it to Docker as host.docker.internal:4100

# A/B (both runs)
bun scripts/board-ab-cycle.ts --mode both --timeout-min 180

# rebuild the report from the saved JSON
bun scripts/board-ab-cycle.ts --mode compare
```

The board run can be resumed after a harness timeout with
`--mode board --resume <factoryId>:<workItemId>`. The console run resets the factory to a fresh
id and keeps the forge repository when `main` is still the seeded README, so both PRs stay live.

## 8. Sources

- `docs/BOARD-WATCHER.md` — watcher, HMAC ingress, gate reply format.
- `research/vercel-board-integration.md` — board API/protocol research.
- `packages/core/src/integrations/board.ts` — projections and gate token.
- `packages/core/src/integrations/board-projector.ts` — worker projector.
- `apps/api/src/board.ts` — API routes and signed ingress.
- `packages/orchestration/src/workflows/stage.ts` — verify/validation gate.
- `packages/evals/src/regression-proof.ts` — regression proof plan.
- `packages/orchestration/src/activities/forge.ts` — PR creation and file statuses.
