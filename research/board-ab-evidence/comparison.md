# Board A/B comparison — URL shortener

Same project, same `url-shortener` factory, same prompt, model, stages and merge
policy. The only difference is how the work entered the factory and how the two
human gates (`triage`, `spec`) were decided.

| Metric | Board run | Console run |
|---|---|---|
| Entry | board message → signed watcher → work item | console API work item |
| Factory id | `fac_01M8V3WV6FXGPB8QXFKY2BG6SE` | `fac_01M8V91TWDVKGQ8399ZM7EFV1V` |
| Work item | `wi_01M8V3WXRSKXT36CCXSFD1J3X1` | `wi_01M8V91X0WYSC1JWPR6YR1NDKS` |
| Terminal | **escalated** at `review` | **escalated** at `implement` |
| Duration | 5232s | 4472s |
| PR | http://localhost:3000/extras/forgejo/acme/url-shortener/pulls/1 | http://localhost:3000/extras/forgejo/acme/url-shortener/pulls/2 |
| PR diff | 6 files, +500/-0 | 7 files, +506/-0 |
| Gate decisions | triage:board-reply, spec:board-reply, implement:agent, review:agent, implement:agent, review:agent, implement:agent, review:agent, verify:agent, review:agent, verify:agent | triage:console-api, spec:console-api, implement:agent, review:agent, implement:agent, review:agent, implement:agent, review:agent, implement:agent, review:agent |
| Gate actors | triage:board:factory:local:board, spec:board:factory:local:board, implement:implement, review:review, implement:implement, review:review, implement:implement, review:review, verify:qa, review:review, verify:qa | triage:ab-console, spec:ab-console, implement:implement, review:review, implement:implement, review:review, implement:implement, review:review, implement:implement, review:review |
| Review loops | 4 request_changes, 1 escalated | 4 request_changes, 1 escalated |
| Review verdicts | 12 | 12 |
| Review packet | 6 files, +500/-0, risk medium, slop 500/500 pass | 6 files, +505/-0, risk medium, slop 505/500 exceeded |
| Validation | evaluated (5 contract checks, 5 required, 2 evidence events) | not reached (5 contract checks, 5 required, 0 evidence events) |
| Events | 103 | 96 |
| Board thread | 58 messages (3 human/agent posts, 55 projections) | — (console inbox/event log) |

## Result quality

- Verify: board reached (request_changes); console not reached.
  Board QA verdict: URL shortener in site/ meets the spec: files present, 7/7 tests pass, tsc --noEmit clean, and the live curl smoke test on port 3100 returned 201+short_url, 302+original URL, the listed link, 400 invalid url and 404 not found. Server stopped and all temp artifacts (node_modules, lockfile, logs) removed without touching 
- PR diff: board 6 files, +500/-0; console 7 files, +506/-0.
- Review packet at the last review: board 6 files, +500/-0, risk medium, slop 500/500 pass; console 6 files, +505/-0, risk medium, slop 505/500 exceeded.
- Review committee verdict events: board 12, console 12.

## Human-gate latency

| Gate | Board | Console |
|---|---|---|
| triage | 7s (signed board reply) | 2s (console API) |
| spec | 8s (signed board reply) | 4s (console API) |

Latency is request → decision inside the run. It measures the harness, not a real
human; both were decided by the A/B script as soon as the gate appeared.

## What the board adds

- One human-readable thread carries the intake, each gate request with its bound
  token, the signed reply, the decision, PR commits/opens, slop and review packets,
  and every stage transition. The console run has the same facts split across the
  event log, inbox and work-item page.
- The board reply is authenticated by the HMAC token bound to
  `(workItemId, stage, attempt)` and by the board author identity; the console run
  uses the session-authenticated gate API. Both reach the same gate service.
- The board run records the human gate actor as `board:<board-user>`; the console run
  records `ab-console`. That identity is visible in the audit trail.
- The thread is a durable, append-only record outside the factory database: useful
  for stakeholders who do not have a console session.

## What the board does not change

The board is an intake/projection surface, not a second source of truth. Generation,
review, slop budgets, validation, merge policy and the patch itself run through the
same worker and agents in both runs. A difference in code, findings or QA verdict is
model variance, not the board. The board is worse only when it is unavailable: a
down board stops intake and projections, while the console API keeps working.

## Observations

- Final gate: board verify: request_changes (validation incomplete); console review: request_changes (slop budget exceeded).
- Slop: board 500/500 (pass); console 505/500 (exceeded).
  The board run converged on exactly the cap after two `request_changes` loops; that is
  budget-fitting, not necessarily less redundancy. The review packet should say which
  files were trimmed and why.
- The board thread is complete but verbose: every worker event becomes a reply, so
  one small run produced dozens of messages. Grouping stage transitions would help.
- The board gate request message exposes the token in plain text in the thread. That
  is convenient for a human reply but means anyone who can read the thread can decide
  the gate; scope the channel accordingly.

## Raw results

- [`board.json`](board.json) — board run: work item, gates, events, review packet and thread.
- [`console.json`](console.json) — console run: work item, gates, events and review packet.
- [`pr-1.diff`](pr-1.diff) — the board run's pull request.
- [`pr-2.diff`](pr-2.diff) — the console run's pull request.

The runs were produced against a local `@vercel/board@0.57.0` and a local Forgejo; the gate tokens in the
thread are derived from the checked-in development webhook secret, not a production credential.