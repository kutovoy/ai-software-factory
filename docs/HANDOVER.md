# Handover

State as of 2026-12-02. `main` contains the Keycloak/Flipt SSO, Keycloak-first console sign-in, PR evidence
gates, experiment outcomes, readiness/compounding hardening, anti-slop quality loop, runner/platform work,
RustFS, retention/GC, quotas, promotion checkout, remote factory cycles and long-running missions. The **Vercel
Board integration** is merged to `main` (OpenSpec `add-vercel-board-integration`, migration 026, core board
module/client/projector, API routes, console settings + threads, unit tests and Playwright `board.spec.ts`,
`docs/BOARD-WATCHER.md`), together with the URL-shortener A/B verification and the greenfield-verify/board-gate
fixes. `main` is ahead of `origin/main` and not pushed (GitHub SSH currently fails with
`Permission denied (publickey)`). Public-release prep: `README.md`, `LICENSE` (MIT, © Nick
Kutovyy), `NOTICE` (attribution request), `SECURITY.md`, `CONTRIBUTING.md`. The historical sections below describe
earlier states; use `docs/STATUS.md` and `docs/ROADMAP.md` for the current picture.

**Next work:** the **ontology foundation** (`add-factory-ontology`, ONT-1..ONT-4 in `docs/ONTOLOGY-IDEAS.md`):
`ontology.yaml` beside `factory.yaml`, a canonical vocabulary with adapter aliases, a metric semantics registry
and a typed action registry with per-agent permission scopes. Then ONT-7 (requirement→spec→change→task→commit→PR
traceability) and ONT-8 (failure/lesson taxonomy), then the PR verification backlog. The reviewed source video
and its caveats are in `research/ontology-video-notes.md`; the grounded backlog is `docs/ONTOLOGY-IDEAS.md`. Do
not start with a W3C triple store or a Palantir-style operational ontology; the video names no formalism and no
maintenance story.

## Compaction handoff (read this first)

The GrowthBook experiments change is **implemented** on `feat/anti-slop-quality-loop` (OpenSpec
`2026-11-25-add-growthbook-experiments`, ADR-056): self-hosted GrowthBook in compose with an idempotent
bootstrap, a real flag lifecycle before the loop (`experiment.flag_created` / `_evaluated` / `experiment.failed`),
the flag in the stage prompt and PR body, a work-item experiment card, and an **External toolkit** menu group for
Forgejo + GrowthBook. `bun run ci` 1066 pass / 193 skip; full Playwright 67/67; smoke passed (GrowthBook health +
API); the `hello-nextjs` cycle reached `done` (PR #38) with flag
`hello_nextjs_build_the_hello-world_next.js_site` created and evaluated `true` in `production`, and the PR body
carrying the experiment line. The fresh hello-nextjs factory is `fac_01M89T46XCV46ST2Y2QCESJK6N`.
GrowthBook UI: http://localhost:3100 (API http://localhost:3101); bootstrap writes the keys to `.env` only.

The anti-slop workstream is also **implemented** on the same branch:
- P0 (OpenSpec `2026-11-25-add-anti-slop-budgets-and-proof`, ADR-053): risk-tiered slop budgets with stop conditions,
  proof artifacts, review packet v2, deterministic context packs, plan depth/expected pain/leverage and
  `show-me`/`anti-slop` skills.
- P1 (OpenSpec `2026-11-25-add-review-capacity-and-compounding`, ADR-054): `quality.reviewCapacity` attention budget,
  autonomy refusal when saturated, comprehension proxies, PR decision links, work-item decision trail, mission
  experiment metadata, longitudinal quality evals and lesson-aware context packs.
- P2 (OpenSpec `2026-11-25-add-risk-aware-routing-and-standards`, ADR-055): risk-aware routing (high risk → deep tier) and
  `quality.standards` public API/schema caps with a review-gate stop condition. Gate waits already release the
  runner sandbox; code mode remains deferred.

`bun run ci` 1037 pass / 193 skip; full Playwright 66/66; smoke passed; the hello-nextjs cycle reached `done`.
The fresh hello-nextjs factory is `fac_01M893XQW6058BCH0FM9K4R9F5`. Its work item carried
`riskTier=low`, slop `pass`, standards `pass` (0 public API / 0 schema changes vs 5/3), a context pack and a
packet v2; the autonomy read model reports `reviewCapacity {saturated:false, openGates:0, unreadDiffLines:0}`
and `comprehension {unreadDiffLines:104, itemsWithoutHumanReview:1, reviewCoveragePercent:0}`.

The earlier P0 software-factory quality/risk workstream is **implemented and archived** at `81be27f` in
`openspec/changes/archive/2026-11-07-harden-factory-quality/` (ADR-052). It adds risk-tiered autonomy
(low/medium/high; only low-risk plans auto-approve under full autonomy), architecture/maintainability
assertions with thresholds, upstream planning artifacts, vertical-slice features and deterministic
`review.packet` events with human review/ship gates for high-risk work. Read
`docs/SOFTWARE_FACTORY_WEAKNESSES.md` for evidence, failure modes and the P1/P2 backlog.

Next work is **Vercel Board integration** ([`vercel/board`](https://github.com/vercel/board), OpenSpec
`add-vercel-board-integration`): Board becomes the human/agent collaboration and intake surface (a thread per
work item, verified human gate replies, task leases), while the factory remains the source of truth for
definitions and evidence. See `docs/ROADMAP.md` §Next important task and §Recommended next sequence. After that,
the PR verification backlog (cross-repo/cross-PR impact, review convergence, ephemeral E2E, mutation testing,
post-deploy/maintenance/knowledge loops), then the platform list in `docs/ROADMAP.md` §What's left, starting
with runner metric retention + rollups, service wrappers and the forge proxy websocket E2E. Keep the current
guarantees: runner-only tool execution, model/harness agnosticism, provider-key boundary, no
Temporal/Postgres/provider credentials on remote hosts. Do not treat the greenfield `hello-nextjs` mission as
brownfield maintainability evidence; the longitudinal brownfield benchmark is P1.

Known live caveat: the configured OpenAI mission planner timed out at 10 minutes on the larger high-risk
artifact prompt. The deterministic planner was used for the live high-risk gate check. Re-run with a faster
model or raise `MISSION_PLANNER_TIMEOUT_MS` before treating high-risk planning as fully live-verified.

**Latest (2026-11-05):** live macOS M5 native and Linux Docker remote-runner verification. Real opencode
chat runs completed on both backends: macOS with `RUNNER_BACKEND=local` + `RUNNER_SANDBOX=exec`
(`run_mw3t7g4i_265452a4`) and Linux Docker on Docker Desktop (`run_mw3u0k5g_a1024e73`), with RustFS
artifact upload/download, no provider key on the agent and no leaked sandbox. The live tests fixed remote
repo specs, native opencode config, sandbox port/HOME, remote run directories, terminal-status fallback,
agent shutdown reaping and the upload/download endpoint split. `bun run ci` 799 pass / 172 skip; Runners
Playwright 3/3; `openspec validate --all` 34/34. OpenSpec
`2026-11-05-harden-live-runner-platforms` archived.

**Also (2026-11-05):** retention/GC, cost quotas and promotion checkout. The worker sweeps terminal
runs/artifacts/canary trees; the Runs page has a manual GC with dry-run. `budget` now supports daily and
monthly spend caps plus `maxConcurrentRuns`, enforced at admission and shown on the dashboard. Canary
promotion rewrites and commits the local definition checkout when clean, and records
`promotion_pending_deploy` instead of overwriting a dirty worktree. OpenSpec
`2026-11-05-add-retention-quotas-promotion`.

**Remote factory cycles (2026-11-06):** full `runner: remote` work items passed on macOS native
(`wi_01M6QNBWD32RBR54WJXZ29MN15`, PR #13) and Linux Docker (`wi_01M6QSJCFF0BSWWPQTZHKXY0X7`, PR #14),
including every stage run, concurrent review, artifacts and ship. Fixes: work-item `runner` override
precedence, remote pump heartbeat while waiting on the serial command queue (120s minimum), and the
Linux agent joining `factory-runners` so it can probe sandbox IPs. OpenSpec
`2026-11-06-harden-remote-factory-runs`.

**Fresh cycle (2026-11-06):** deleted and recreated `hello-nextjs` as
`fac_01M6QCY01B28JHAMTGNHZRHRRR` (all gates `agent`, `auto_on_green`, autonomy `full`). Work item
`wi_01M6QCY2JBB2RYBGEK980GBPC8` reached `done` with zero human decisions; PR #12 merged with
`site/app/page.tsx` containing `<h1>Hello, world!</h1>`. No managed runner containers remained. The
rebuilt stack also passed a budget read and a manual run GC dry-run.

**Long-running missions (2026-11-07):** OpenSpec `add-long-running-missions` adds a durable mission above
work items: plan + validation contract, human plan gate with full-autonomy auto-approval, sequential feature
work items, fresh scrutiny + user-testing milestone validators, fix features, checkpoints/events, mission
budget and Mission Control (list/detail, plan approval, pause/resume/cancel, inbox waits). Features run
implement → review → ship; verify is owned by the milestone boundary, and an already-satisfied feature can
complete without a PR. After deleting and recreating `hello-nextjs` fully lights-off, live mission
`mis_01M6VSNQ3ZR06P3HBTEV9W40A1` reached `done` with no human decisions, four features, passing `npm install`
+ `npm run build` scrutiny evidence and passing Playwright user-testing evidence (8 tests; HTTP 200 with
`<h1>Hello, world!</h1>`), with PRs #27–#29 merged. Earlier runs exposed and fixed planner timeouts/blocking,
validator-kind filtering, integrated-forge-repo validation, NUL-byte JSONB sanitisation, a progress watchdog,
partial-feature verify ownership and empty mission-feature patches. `bun run ci` and `openspec validate` pass;
Playwright mission smoke covers list/detail/cancel; `scripts/smoke.sh` passes including the rebuild dry run.

**P0 quality/risk shipped (2026-11-07):** the archived OpenSpec `2026-11-07-harden-factory-quality`
implements risk-tiered autonomy, architecture/maintainability assertions, planning artifacts, vertical
slices and review packets. `bun run ci` is 915 pass / 192 skip, full Playwright is 66/66 and `scripts/smoke.sh`
passes. The live `hello-nextjs` mission is still a greenfield success, not brownfield maintainability evidence;
the longitudinal brownfield benchmark remains P1. Next platform work is `docs/ROADMAP.md` §What's left.

## What exists

| Layer | Location | Notes |
|---|---|---|
| Definition schema + CLI | `packages/core`, `packages/cli` | `factory validate/export/import/diff/fmt/version`, canonical YAML, semantic diff, git version pinning |
| Harness adapters | `packages/adapters` | canonical `FactoryEvent`, `FakeAdapter`, opencode adapter (installed v2 API, v1-tolerant) |
| Runners | `packages/runners` | Docker + local backends, remote Linux/Windows/macOS agents; macOS/Linux live-verified; harness runs *inside* the sandbox; RustFS artifact upload/download; secret boundary |
| Orchestration | `packages/orchestration` | Temporal: `MissionWorkflow`, `RunWorkflow`, `FactoryWorkflow`, `StageWorkflow`, `ScoringWorkflow`, `BenchmarkWorkflow`, `ImprovementWorkflow`, `CanaryWorkflow`, `MergeQueueWorkflow` |
| Code forges | `packages/forge` | `CodeForge` contract, fake + GitHub (token by ref, dry-run, offline contract tests) |
| Merge queue | `packages/merge` | serialized merge train, bisect on red, single-commit revert, manual revert |
| Evals | `packages/evals` | scorers (deterministic + judge), calibration, benchmarks, Pareto, self-improvement, lessons |
| API | `apps/api` | path-versioned under `/api/v1` (ADR-030); OpenAPI 3.1 at `GET /api/v1/openapi.json`; every factory-scoped resource nested under `/api/v1/factories/<factoryId>/…` (runs/SSE, permissions, chat, work items, gates, autonomy, governance, budget, readiness, guard hooks, scores, calibration, scoring, benchmarks, improvement, proposals, lessons, canary, MCPs, capabilities, intake, merge queue, automations, missions); global factories/auth/secrets/integrations/webhooks |
| Web console | `apps/web` | full nav parity; global chat/inbox/secrets/users/help; factory pages nested under `/factories/<id>/…` including readiness, score detail, MCPs and Mission Control; work-item validation contract panel; Factory Stack help |
| Examples | `factories/example`, `factories/example-lights-off`, `factories/hello-nextjs` | lights-on (spec/plan/PR human) vs canary authority; `hello-nextjs` is the lights-off verification factory |

## Run it

```bash
docker compose up -d --build      # postgres + temporal + api + worker + web
bash scripts/smoke.sh             # full credential-free smoke (16 sections)
cd apps/web && bunx playwright test   # 61 E2E flows
bun run ci                        # typecheck + unit/integration-off + factory validation

# the API surface: one version prefix, /health stays unversioned
curl -s localhost:8080/health                 # liveness probe
curl -s localhost:8080/api/v1/health          # same body, versioned
curl -s localhost:8080/api/v1/openapi.json    # the contract (Swagger UI / Postman)
curl -s localhost:8080/api/v1/factories       # factory list (id + owner + key)
curl -s localhost:8080/api/v1/factories/<factory-id>/runs   # factory-scoped resources are nested
```

Forge transport (spec `forge-transport`): HTTP through the console proxy, git over SSH on the published port,
and an opt-in websocket proxy.

```bash
# HTTP: the console proxy (auto-login as the signed-in user)
git clone http://localhost:3000/extras/forgejo/acme/hello-nextjs.git
# SSH: built-in server, host keys persisted in forgejo-data; add a key in Forgejo → Settings → SSH keys
git clone ssh://git@localhost:2222/acme/hello-nextjs.git
ssh -p 2222 git@localhost                     # reaches the forge's SSH server (auth fails without a key)
# optional websocket mode: console on :3000, forge on http://localhost:3001 via Caddy
docker compose -f compose.yaml -f compose.proxy.yaml up -d
curl -s -b /tmp/factory-cookies.txt localhost:8080/api/v1/auth/forge-identity  # 200 + X-WebAuth-User
```

Integration suites (need compose up) default to the separate `factory_test` database
(created by `scripts/postgres-init.sql`; on an existing volume run
`create database factory_test owner factory` once):
```bash
TEMPORAL_ADDRESS=localhost:7233 RUN_INTEGRATION=1 bun test <file>
# DATABASE_URL=postgres://... overrides the factory_test default.
```
`scripts/smoke.sh` prints its target database, pauses the nightly schedule it syncs and
deletes the throwaway secret it registers. `bash scripts/reset-dev.sh --yes` clears
smoke/e2e/demo rows explicitly.

## Point it at your own model

The sandbox never sees provider credentials (ADR-011). Set in `.env`:

```
OPENAI_BASE_URL=http://host.docker.internal:4000/v1   # your LiteLLM
OPENAI_API_KEY=sk-...                                 # provider key, stays in api/worker
FACTORY_MODEL=best_llm                                # foreman/spec/implement
FACTORY_SMALL_MODEL=best_llm                          # triage/verify
FACTORY_REVIEW_MODEL=best_llm                         # review
```

The example definitions declare `model: env:FACTORY_*` (ADR-028), so the concrete model is
configuration. `factory validate` prints every resolved model; an unset variable is a warning,
and starting a run with it is refused with `model_unresolved`.

The API mints a per-run `rsk_…` token, injects the real key only outside the sandbox, and revokes it at run
end. Harnesses receive `OPENAI_BASE_URL=<proxy>/v1` + the run token.

## Real GitHub

Set `GITHUB_TOKEN` (fine-grained PAT: repo, pull_request, checks) and enable the integration via
`POST /api/v1/integrations/github` or the Settings page; configure the webhook URL + secret name. `GITHUB_DRY_RUN=1`
lets you validate wiring without touching a repo. GitHub delivers to
`${WEBHOOK_PUBLIC_URL}/api/v1/webhooks/github` (the Settings page shows the exact URL).

## Known gaps / next

**P0 quality/risk workstream — shipped:** risk-tiered autonomy, architecture/maintainability assertions,
upstream planning artifacts, vertical slices, and review packet/high-risk human review. Archived OpenSpec
`2026-11-07-harden-factory-quality`, ADR-052. P1/P2 remains in `docs/SOFTWARE_FACTORY_WEAKNESSES.md`.

The full numbered platform list is in `docs/ROADMAP.md` §What's left. Highest-priority remaining:

1. **Runner metric retention + rollups.** Unblocked: raw 1-minute samples for 7 days, 5-minute rollups for
   30 days.
2. **launchd + Windows service wrappers.** Unblocked.
3. **mTLS certificate issuance/rotation.** Unblocked to prototype; production blocked on a PKI decision.
4. **Windows live verification, Windows containers and macOS Tart.** Blocked on a Windows host/container
   runtime and Tart/macOS VM infrastructure.
5. **Separate remote-host E2E.** Blocked on a second physical or VM host.
6. **Forge proxy websocket upgrade and benchmark replay scope.** Unblocked.
7. **Live GitHub path.** Blocked on a PAT, real repository and webhook secret.
8. **Phase 6c OIDC/IdP, Temporal Cloud, managed Postgres and multi-tenant isolation.** Blocked on
   IdP/infrastructure and cloud-account decisions.
9. **Teams/Jira/GitLab deep integrations.** Unblocked but lower priority.

Full `runner: remote` factory cycles on macOS native and Linux Docker are done (work items
`wi_01M6QNBWD32RBR54WJXZ29MN15` and `wi_01M6QSJCFF0BSWWPQTZHKXY0X7`; PRs #13 and #14), including
the stage/work-item path, remote artifacts and concurrent review runs.

Remote runners now ship Linux Docker, Windows native and macOS native agents (archived OpenSpec
`2026-11-04-add-remote-runners`, `2026-11-05-add-runner-platforms-and-artifacts` and
`2026-11-05-harden-live-runner-platforms`): console enrollment, one-time token → bearer agent token,
outbound command queue, central Temporal scheduling, agent-side sandbox + harness adapter, central
CPU/RAM/disk/heartbeat metrics with alerts, and RustFS artifact upload/download through short-lived
presigned grants. macOS M5 native (`sandbox-exec`) and Linux Docker runs were live-verified; remote hosts
never get Temporal/Postgres, provider credentials or long-lived object-store credentials. Promotion/GC and
quotas are implemented in `2026-11-05-add-retention-quotas-promotion`.

6. **Read-path performance**: implemented. `/inbox` went from ~7s to ~0.02s, `/work-items` from
   ~3.5–4s to ~0.016s and `/chat` from ~0.5–0.9s to ~0.008s on the compose stack. Registry read model,
   async git, batch inbox/board projections, React request memoization, session touch throttling,
   read-path indexes and loading skeletons are in `docs/PERFORMANCE.md`.

## Version tags

`factory-v0` (definition schema) · `phase-2a` (runtime) · `phase-2b` (console) · `phase-3a` (loop) ·
`phase-3b` (GitHub + merge queue) · `phase-4a` (scoring) · `phase-4b` (benchmarks) · `phase-5` (self-improvement) ·
`harden-runtime` · `secrets-mcp` · `api-v1-help` · `help-center` · `live-api-explorer` · `api-explorer-parity` ·
`fix-ui-audit` · `fix-run-failures` · `run-actions` · `readiness-hello-nextjs` · `console-ops` · `forgejo` ·
`agent-verdicts` · `console-auth` · `harden-runners` · `forge-ssh-public` · `factory-identity` · `factory-purge` ·
`readiness-identity` · `unify-factory-api` · `fix-forge-pr-files` · `readiness-forge-files`.

## Latest state (2026-11-03)

- **Factory engineering foundation**: work items get a persisted validation contract (unit/component/
  integration/e2e/manual); the verify gate refuses approval while enforced evidence is missing; readiness
  scores the checkout and definition; metrics add human interactions per PR, autonomy ratio, cost per accepted
  change, signal-to-production cycle time, incident MTT and merged-code age; pure guard hooks run before a PR
  commit; Help explains the 00–06 factory stack. Train-game opts into enforced validation and guard hooks.

## Previous state (2026-11-01)

- **Readiness PASS**: `hello-nextjs` (six agents, all gates `agent`, `auto_on_green`, audited autonomy override)
  took `wi_01M6B5097TGHK0KKZQN9BB3C4G` to `done` with zero human decisions and a merged PR containing the five
  `site/` files. Fixes: prompt delivery, factory-agent identity, patch capture for untracked files, downstream
  patch application, work-item retry, contextual run actions.
- **Agent verdicts**: agent-gated stages ask for a fenced JSON verdict; structured and textual FAIL signals can
  request changes/reject without a human, and `agentVerdict: required` makes a missing verdict a request-changes.
  Verdicts are stored on `gate_decisions` and shown in the inbox.
- **Console auth**: users/sessions (migration 016), argon2id, hashed opaque tokens, HttpOnly `factory_session`,
  `AUTH_REQUIRED=1` in compose, bootstrap admin, `/login`, real Users page (create, role, disable, delete with
  self/last-admin guards), admin/member roles, per-user work-item/run scope. The Forgejo proxy asserts the
  signed-in username; each user gets org `u-<username>`.
- **Console connection recovery**: an API/web restart no longer redirects to `/login` or leaves a white page.
  The auth gate treats network/5xx `/auth/me` failures as degraded, a `/api/v1/health` banner retries every 5s,
  auto-refresh pauses offline, and route/root error boundaries offer retry/reload. Server reads time out at 10s.
- **Runner hardening**: Linux `bwrap` sandbox (ro-root, rw workspace, optional network unshare), explicit
  `runner.sandbox_unavailable` when missing; recorded replay for benchmark trials (`replayFrom: run_…`); hydration
  mismatch fixed via `TimeAgo`.
- **Second lights-off run (2026-11-02)**: `hello-nextjs` recreated with a Playwright QA verify agent. Runner image
  bakes `@playwright/test@1.64.1` + Chromium; work item `wi_01M6D66NASJ95RN86JVTZKTBF0` reached `done` with zero
  human decisions and merged PR #4. The opencode adapter now carries the last assistant message as the run
  summary, so `agentVerdict: required` gates can parse the structured verdict.
- **Factory identity + purge v2 (2026-11-02)**: committed `fac_<ulid>` IDs, owner-scoped paths, nested-only
  `/factories/<id>/…` URLs and `/api/v1/factories/:factoryId/…` API; members are scoped to their own factories
  (404 otherwise). `DELETE /api/v1/factories/:factoryId` is a verified hard purge (DB rows, Temporal schedules,
  running workflows, run dirs; git/forge kept). A fresh run `wi_01M6DF5HG9EMWWPKN4JB4YGCDG` merged PR #5 with
  Playwright QA passing (`1 passed (687ms)`).
- **Unified factory paths (2026-11-02)**: every factory-scoped API resource (scores, calibration, scoring,
  benchmark/improvement detail, proposals, lessons, webhook deliveries) now lives under
  `/api/v1/factories/:factoryId/…`; no `?factory=` remains. Browser score detail and MCPs moved to
  `/factories/<id>/scores/<id>` and `/factories/<id>/mcps`. No DB migration; breaking `/api/v1` rewrite recorded
  in ADR-039.
- **Forge PR content fix (2026-11-02)**: `forgeOpenPullRequest` now applies the implement patch to the base
  branch snapshot and commits the resulting files; it no longer commits `changes/<workItem>.patch`. The clean
  Forgejo repo's PR #1 contains the actual `site/` Next.js code and QA Playwright passed (`1 passed (635ms)`).
- **Graphite Command shell (2026-11-03)**: the sidebar is a dark graphite rail with teal active states and
  icon + label rows; it starts expanded and collapses to an 80px icon strip. The nav has no visible scrollbar,
  API/Help live in the main menu, and the unclear “Usage available” placeholder is gone. The sticky header is
  dark with a breadcrumb, auto-refresh, and Help at the top right. The account block (role, sign-out, GitHub
  link) stays in the sidebar footer.
- **Local forge**: Forgejo at `http://localhost:3000/extras/forgejo/`, enabled by default, proxied by the console
  and asserting the signed-in user (admin fallback when auth is off). Bootstrap:
  `bash scripts/forgejo-bootstrap.sh` (admin, token to `.env`, org/repo). The forge client speaks Gitea's dialect;
  PR URLs resolve.
  - **SSH** (spec `forge-transport` › SSH access): the built-in server listens on `:22` in the container, published
    as `localhost:2222`; `SSH_PORT=2222`/`SSH_DOMAIN=localhost` make clone URLs
    `ssh://git@localhost:2222/<org>/<repo>.git`. Host keys live under `/data/gitea/ssh` in `forgejo-data`.
    The image's own OpenSSH s6 service is masked (`tmpfs: /etc/s6/openssh`) so the two servers do not fight for
    port 22. Keys are not seeded: add one in Forgejo → Settings → SSH keys.
  - **Optional websocket proxy**: `docker compose -f compose.yaml -f compose.proxy.yaml up -d` adds Caddy on
    `http://localhost:3001` (`Caddyfile`), points the forge's ROOT_URL at that origin with an empty static prefix,
    and reverse-proxies everything including upgrades. Auth stays: Caddy's `forward_auth` calls
    `GET /api/v1/auth/forge-identity` (200 + `X-WebAuth-User`, 401 when signed out) and copies the header to the
    forge. The console stays on `:3000`; this mode is opt-in, the default single-origin setup is unchanged.
  - Multi-user OIDC group mapping is still deferred.
- **Console**: auto-refresh (15s, off on help), operational dashboard (state/work/runs/deliverables), persisted
  factory selection by `fac_<ulid>` id, factory-scoped work-items board and runs list with status filters and
  timestamps. URLs are `/factories/<id>/…` only; the old `/work-items` and `/runs` pages are gone.
- **API**: everything under `/api/v1`, OpenAPI 3.1 at `/api/v1/openapi.json`, live Swagger UI at `/help/api`.

### Run it with a real model and forge

```bash
cp .env.example .env
# OPENAI_BASE_URL / OPENAI_API_KEY, FACTORY_MODEL / FACTORY_SMALL_MODEL / FACTORY_REVIEW_MODEL
docker compose up -d --build
bash scripts/forgejo-bootstrap.sh   # provisions the local forge and writes GITHUB_TOKEN to .env
```

Then open http://localhost:3000, pick a factory, and create a work item. `hello-nextjs` is lights-off.

### Known gaps

The full numbered remaining roadmap is in `docs/ROADMAP.md` §What's left. In short:

1. Runner metric retention/rollups, service wrappers and mTLS prototype (unblocked).
2. Windows live verification, Windows containers, macOS Tart and a separate remote host (blocked on hosts).
3. Forge proxy websocket upgrade and benchmark replay scope (unblocked).
4. Live GitHub path (blocked on PAT/repository/webhook secret).
5. Phase 6c OIDC/IdP, Temporal Cloud, managed Postgres and multi-tenant isolation (blocked on infrastructure).
6. Teams/Jira/GitLab deep integrations (unblocked, lower priority).

## Specs

34 living capabilities in `openspec/specs/` (`openspec list --specs`): factory-definition, run-lifecycle,
harness-adapter, runner-protocol, runner-sandbox, remote-runners, runner-observability, artifact-store,
retention, quotas, event-stream, web-console, factory-loop, measurement, benchmarks, self-improvement,
code-forge, merge-queue, automations and the remaining API/help/governance capabilities.
