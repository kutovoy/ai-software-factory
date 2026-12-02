# Software Factory

**The open-source software factory**: a team of AI agents runs the SDLC loop behind a web console —
triage → spec → implement → review → verify → ship — with human gates optional, model- and harness-agnostic.

[Status](docs/STATUS.md) | [Roadmap](docs/ROADMAP.md) | [Architecture](docs/ARCHITECTURE.md) | [Decisions](docs/DECISIONS.md) | [Contributing](CONTRIBUTING.md) | [Security](SECURITY.md)

[![CI](https://github.com/kutovoy/ai-software-factory/actions/workflows/ci.yml/badge.svg)](https://github.com/kutovoy/ai-software-factory/actions/workflows/ci.yml)
![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)
![TypeScript](https://img.shields.io/badge/TypeScript-5.x-3178C6)
![Bun](https://img.shields.io/badge/Bun-1.4-f9f1e1)
![Temporal](https://img.shields.io/badge/Temporal-durable%20workflows-000000)

![The factory console: a dashboard with autonomy state, work items, runs and deliverables](docs/assets/console-dashboard.png)

## Quick start

```bash
git clone <this-repo> && cd SoftwareFactory
cp .env.example .env       # set OPENAI_BASE_URL, OPENAI_API_KEY and FACTORY_MODEL
docker compose up -d --build
```

- **Console:** http://localhost:3000 — sign in with **Keycloak** (`admin@factory.local` / `factory-admin`
  in the local dev realm). One Keycloak session covers the console, Forgejo and Flipt.
- **API:** http://localhost:8080/api/v1.
- **Local forge:** http://localhost:3000/extras/forgejo/.
- **Flags:** http://localhost:3102.

Full setup, model/harness options and the first work item are in [Getting started](#getting-started).

## Status (2026-12-02)

The factory loop is implemented end to end: definitions as code, Temporal workflows, human/agent gates,
risk-tiered autonomy, a merge queue, review packets and PR evidence gates, long-running missions, remote
runners on Linux/macOS/Windows native, scoring, benchmarks, canary releases and self-improvement. Keycloak is
the single identity provider for the console, Forgejo and Flipt; the local password is break-glass only. A
Vercel Board connection turns a board channel into an intake source and a per-work-item collaboration thread.

**Recently verified (2026-12-02):** the Vercel Board path was exercised end to end with a serper-grounded
URL-shortener microservice built twice through the same factory — once from a board message with signed gate
replies, once through the console API. The board run created exactly one work item, rejected duplicate and
unsigned deliveries, decided both human gates from bound-token replies and projected the full loop into the
thread. Both runs produced a PR with a 7-test suite and escalated at the loop limit for different reasons
(greenfield regression proof vs slop budget); the two fixes that run exposed — added tests no longer require
a pre-patch proof, and board threads prompt only for human gates — are merged. The full comparison, raw
evidence and follow-ups are in [`research/board-ab-comparison.md`](research/board-ab-comparison.md).

**Next up:**

1. **Ontology foundation** — a small, git-versioned, CI-validated ontology of the factory's entities,
   relations, actions and metrics (`ontology.yaml`, canonical vocabulary, metric registry, typed action
   registry). It makes scorer/benchmark comparisons honest and lets the runner refuse undeclared actions. See
   [`docs/ONTOLOGY-IDEAS.md`](docs/ONTOLOGY-IDEAS.md).
2. **Ontology traceability + failure taxonomy** — requirement → spec → change → task → commit → PR evidence
   paths, and a typed failure/lesson taxonomy that feeds the compounding loop.
3. **PR verification backlog** — cross-repo and cross-PR impact, review convergence, ephemeral E2E, mutation
   testing, post-deploy observation, maintenance/knowledge loops, blast-radius scoring.
4. **Platform follow-ups** — runner metric retention/rollups, launchd/Windows service wrappers, forge proxy
   websocket E2E.
5. **Phase 6c** — Temporal Cloud, managed Postgres, multi-tenant isolation and group→org mappings.
6. **Live GitHub forge path** and remaining Windows/mTLS/Tart verification.
7. **Greenfield validation follow-up** — a `site/`-scoped validation contract for the URL-shortener factory
   (repo-level `bun` checks are still reported as missing even though `enforce: false`), then a board/console
   A/B re-run for a `done` and merged result.

See [`docs/ROADMAP.md`](docs/ROADMAP.md) for the full sequence and [`docs/STATUS.md`](docs/STATUS.md) for what is
verified.

## Introduction

Most "AI coding agent" setups are a chat box with a terminal behind it. A factory is different: work arrives as
an item, a durable workflow drives it through stages, gates decide whether to continue, and the result lands as a
pull request in a forge you own.

This project is that factory, built to be **self-hosted, inspectable and yours**:

- **Definitions as code.** Agents, gates, scorers, benchmarks and automations live in git
  (`factories/<owner>/<name>/`, with legacy top-level admin factories), versioned and diffable. Each definition
  carries a stable `fac_<ulid>` id; the console reads them and never writes your worktree.
- **Lights on or lights off, by risk.** Gates resolve `automation → factory → global`, each `human`, `agent` or
  `policy:<name>`. Full autonomy is possible, but enabling it requires a passing benchmark attestation — or an
  explicit, audited override. Autonomy is risk-tiered: low-risk loops may run dark; medium/high plans need a
  human, and high-risk changes (auth, billing, migrations, public APIs, security) always require human review
  and ship decisions. Every change also carries a **slop budget** and a **review packet** with proof, blast
  radius and comprehension estimates, so the factory cannot outrun the human review it needs.
- **Model- and harness-agnostic.** Any OpenAI-compatible endpoint (LiteLLM, OpenAI, local), any harness behind one
  adapter contract (opencode today). Provider credentials never enter the sandbox.
- **It measures and improves itself.** Scorers, judge calibration, benchmarks at pinned commits, then a
  propose → probe → compose loop with three authority levels: PR-only, auto-merge on a benchmark win, or canary.

## What's new

Short, dated highlights of user-visible changes. Full detail lives in `docs/STATUS.md`.

- **2026-12-02 — Greenfield verify and board thread fixes.** A patch that only adds test files no longer
  requires a pre-patch regression proof; only modified tests do, and the forge records accurate
  added/modified/deleted statuses against the branch base. Board threads project reply commands and tokens
  only for human gates, so agent/policy gates no longer appear as "waiting". Found by the URL-shortener A/B
  run (`research/board-ab-comparison.md`).
- **2026-12-02 — Vercel Board integration.** A board channel can now create work items, carry the loop's
  evidence in one thread, decide gates from verified replies and map tasks to advisory leases. Settings →
  Vercel Board stores secret *names* only (an OIDC token scoped to the board mount URL and a watcher HMAC key);
  the watcher snippet and signed-ingress contract are in `docs/BOARD-WATCHER.md`. A signed watcher event is
  deduped by event + message/task id + cursor; a gate reply must carry the token bound to the pending attempt.
  The worker projects stage/gate/PR/evidence events into the thread, and a terminal status completes the board
  task. The console lists threads and their leases; a board outage degrades to the console.
- **2026-12-02 — Ontology research review.** Reviewed a talk on ontologies for agentic AI and wrote
  `research/ontology-video-notes.md` (full transcript, timestamped outline, slide table, quotes, caveats) and
  [`docs/ONTOLOGY-IDEAS.md`](docs/ONTOLOGY-IDEAS.md) — a grounded, prioritized backlog (12 ideas, P0–P2) for a
  small, git-versioned, CI-validated factory ontology: entities, relations, typed actions, metric semantics,
  traceability and a failure/lesson taxonomy. The recommended first slice is `add-factory-ontology`; the repo
  deliberately does not adopt a W3C triple store or a Palantir-style operational ontology first.
- **2026-12-02 — Keycloak-first console sign-in and Flipt SSO.** The console login page now offers Keycloak as
  the default path; one Keycloak sign-in covers the console, Forgejo and Flipt. The local password form is
  break-glass at `/login?local=1` and does not create a Keycloak session. The External toolkit **Flipt** link
  starts the Keycloak OIDC flow directly through `/extras/flipt/login`, so a browser with a Keycloak session
  lands on the Flipt dashboard without the intermediate Flipt login page.
- **2026-11-29 — PR evidence gates.** Four merge-gate gaps closed: (1) a patch that deletes or rewrites an
  existing assertion/test records `test.change_review` and cannot auto-approve without a human approval or a
  bounded waiver; (2) `quality.dependencies` checks added packages against an allowlist/denylist, minimum age,
  OpenSSF Scorecard and CVE evidence (version bumps are not treated as new); (3) `validation.acceptanceCriteria`
  maps each criterion to evidence and stops the verify gate on a missing required criterion; (4) a
  commit-bound `evidence.attestation` (SHA-256 over validation, acceptance, test-change, dependency, waiver and
  approval facts) is verified by the merge queue against the branch head. `POST /work-items/{id}/waivers`
  records a bounded waiver; the review packet and Inbox render the new evidence.
- **2026-11-26 — Verification, readiness and compounding hardening.** A `regression` validation tier requires a
  pre-patch proof when a patch changes a test file: a test that already passes before the fix stops the verify
  gate (`regression.missing`), as does a test that still fails or a command that cannot run. Comprehension debt
  now gates autonomy: unreviewed modules must be cleared or explicitly overridden. Review capacity is applied
  to automation dispatch, not just autonomy widening. `GET /api/v1/factories/{id}/decision-graph` reconstructs
  mission → work item → gates → PR → merge → experiment. Failed gates propose deterministic `lesson.proposed`
  evidence; benchmark-driven routing ranks measured harness/model results by pass rate then cost; an opt-in
  nightly maintenance automation stays within the low-risk slop budget and is reverted by the merge queue on red.
- **2026-11-26 — Keycloak SSO and Flipt flags.** Keycloak is now the single identity provider for the console,
  Forgejo and Flipt: one login covers all three, with no password sync. The console supports OIDC sign-in
  (authorization code + PKCE, verified email, admin group), local password stays break-glass, and logout is
  RP-initiated. Flipt replaces GrowthBook for flag assignment: a factory declaring `experiments.provider: flipt`
  gets a real boolean flag before the loop, an evaluation by Keycloak `sub`, `experiment.*` events, the flag in
  the stage prompt/PR body and an experiment card linking into Flipt. Legacy `growthbook` definitions validate
  but record `provider_not_supported`. Forgejo auto-registers the console identity through the trusted proxy
  header and also offers native Keycloak OIDC. The `hello-nextjs` cycle asserts the Flipt flag evaluates `true`.
- **2026-11-25 — GrowthBook experiments, self-hosted.** Compose now runs GrowthBook next to the forge;
  `bash scripts/growthbook-bootstrap.sh` provisions its admin, API key, project, SDK connection and secret
  names. A factory that declares `experiments.provider: growthbook` gets a real boolean flag before the loop,
  an evaluation through the SDK payload, `experiment.flag_created` / `_evaluated` / `experiment.failed`
  events, the flag in the stage prompt and PR body, and an experiment card on work-item detail. Forgejo and
  GrowthBook are grouped under **External toolkit** in the left rail. The `hello-nextjs` cycle asserts the
  flag exists and evaluates to `true`.
- **2026-11-25 — Risk-aware routing and standards guard.** High-risk work items are routed to the deep
  inference tier even when the prompt score is lower; low-risk work keeps score-based routing. A
  `quality.standards` block caps public API and schema changes, the review packet records caps vs actual, and
  an exceeded standard stops an agent review gate (`request_changes`) or requires a human waiver. The review
  packet and Inbox show the standards result. Gate waits already release the runner sandbox, so no
  suspend flag was added; code mode remains harness-dependent and deferred.
- **2026-11-25 — Review capacity, comprehension and decision trails.** The factory now has a
  factory-level attention budget: `quality.reviewCapacity` caps open gates, unread diff lines, gate age and
  review hours. A saturated factory cannot auto-approve a plan or enable full autonomy without an audited
  override. The autonomy read model reports comprehension proxies (unread diff volume, items without human
  review, modules without human touch, review coverage). Pull requests carry plan/risk/context/review-packet
  links, work-item detail shows a decision trail, mission plans can declare experiments/rollout/cleanup, and
  deterministic longitudinal quality evals compare codebase degradation across checkpoints. Context packs
  now include approved experience lessons.
- **2026-11-25 — Slop budgets, proof artifacts and context packs.** Every work item now gets a
  risk-tiered slop budget (diff lines, changed files, new dependencies, duplication/complexity delta) and a
  deterministic context pack (ADRs, architecture constraints, test standards, prior failures). The review
  packet becomes a decision surface: budget vs actual, blast radius, proof artifacts (screenshots/video/HTML/
  curl/report), a read-first list, gate decisions, reviewer roles and comprehension estimates. A slop overage
  stops an agent review gate or requires a human waiver. Mission plans carry `planDepth`/`expectedPain`/
  `leverage` and visual plan artifacts. New `show-me` and `anti-slop` skills make visual alignment and
  deterministic anti-slop checks part of the loop.
- **2026-11-07 — Risk-tiered autonomy and review packets.** Missions now carry a `low`/`medium`/`high` risk
  tier with reasons; only low-risk plans can auto-approve under full autonomy, while medium/high plans always
  wait for a human. High-risk work items force human review and ship gates and never auto-merge. Validation
  contracts gain `architecture` and `maintainability` tiers with named thresholds; mission plans gain product
  review, architecture, program design and vertical-slice artifacts; features declare the end-to-end slice
  they deliver. A deterministic `review.packet` (intent, plan ref, diff stats, evidence, architecture impact,
  open questions, checklist) is shown on work-item detail and in the Inbox.
- **2026-11-07 — Console connection recovery.** A backend or web restart no longer leaves a white page or
  bounces to sign-in. The console distinguishes an unreachable API from a signed-out session, keeps the
  current route mounted, shows a “Server connection issue” banner with automatic 5s retry, pauses
  auto-refresh while offline, and provides route/root error boundaries with retry/reload. Server-side API
  reads are bounded by a timeout; a recovered backend refreshes the shell automatically.
- **2026-11-07 — Long-running missions.** A factory can now take a durable multi-feature goal: a planner
  writes a validation contract and milestones, the plan is human-approved by default (auto-approved for
  full autonomy with a satisfied benchmark gate), features run sequentially as work items, and fresh
  scrutiny + user-testing validators check each milestone. Findings become targeted fix features;
  checkpoints, events, budget and Mission Control keep the mission legible. Feature work items skip the
  factory's whole-app verify gate (milestone validation owns QA) and an already-satisfied feature can
  complete without a PR. Live `hello-nextjs` mission `mis_01M6VSNQ3ZR06P3HBTEV9W40A1` reached `done`
  fully unattended with four features, passing `npm run build` evidence and passing Playwright evidence
  (PRs #27–#29).
- **2026-11-06 — Remote-runner factory cycles.** Full `runner: remote` work items passed on macOS
  native and Linux Docker, including every stage, concurrent review, artifacts and ship (PRs #13 and #14).
  Work-item runner overrides now win over stage defaults, remote pumps heartbeat while queued, and the
  Linux agent joins the sandbox network.
- **2026-11-05 — Retention, quotas and promotion checkout.** The worker now sweeps terminal runs,
  run directories, artifact blobs and terminal canary trees on a configurable age/keep policy; the Runs
  page adds a manual GC with dry-run. Factories can cap daily/monthly spend and concurrent runs, shown
  on the dashboard and enforced at admission. Canary promotion now rewrites and commits the local
  definition checkout when it is clean, instead of leaving the next run on stale code.
- **2026-11-05 — Live runner verification + hardening.** macOS M5 native and Linux Docker remote
  runners completed real opencode jobs end-to-end. The tests fixed remote repo specs, native opencode
  config, sandbox ports/HOME, remote run directories, terminal-status fallback, agent shutdown reaping
  and split agent/browser artifact endpoints.
- **2026-11-05 — RustFS artifact store.** Replaced the archived AGPLv3 community object store with
  RustFS (Apache-2.0). Remote artifacts upload through short-lived presigned PUT grants; run detail
  downloads them through an authenticated presigned GET, with object keys and checksums recorded
  centrally.
- **2026-11-05 — Remote runners on Linux, Windows and macOS.** Linux uses Docker, Windows uses a
  native PowerShell process backend, and macOS uses a native `sandbox-exec` backend. Platform-specific
  preflight/install commands, CIM/sysctl host metrics and a Runners Playwright E2E cover enrollment,
  heartbeat, alerts and cleanup.
- **2026-11-04 — Remote runner control plane + observability.** UI enrollment, one-time token → bearer
  agent token, outbound command queue, central Temporal scheduling, CPU/RAM/disk/inode/heartbeat
  metrics and configurable alerts. Remote hosts get no Temporal/Postgres access and no provider
  credentials.
- **2026-11-04 — Runner cleanup hardening.** Long artifact collection now heartbeats instead of timing
  out, and the reaper tolerates concurrent `docker rm` races.
See `docs/STATUS.md` for the complete history and `docs/DECISIONS.md` for the architecture decisions.

## Features

### Definitions as code
Factories are directories, not database rows: `factory.yaml` plus `agents/`, `scorers/`, `benchmarks/`,
`runners/`, `routing.yaml`. The committed `id` is the canonical identity; the path is owner-scoped and the CLI
exports canonical YAML, diffs semantically and pins a commit per run.
`factory validate | export | import | diff | fmt | version`. Factories are private to their owner unless the
caller is an admin; URLs use the opaque id, never the directory name.

### Gates and autonomy
Six policy stages (`spec`, `plan`, `implement`, `review`, `pr_review`, `deploy`) resolve per automation, per factory
and globally. Human gates are durable workflow waits (no worker slot held). A kill switch pauses autonomy; a
benchmark attestation binds commit + configuration hash before lights-off can be enabled.

### Harness and model agnosticism
One canonical `FactoryEvent` stream, one `HarnessAdapter` contract. opencode is the first native adapter; a generic
CLI adapter follows. The model is a resolved reference (`model: env:FACTORY_MODEL`), so the same definition runs
against any endpoint.

### Runners and the inference boundary
Harness execution happens in a sandbox leased by the worker (Docker; local process with an optional macOS
`sandbox-exec` jail). The sandbox gets a per-run proxy token, never the provider key; the API revokes it at run end.
Cancellation and lease failure clean up the sandbox in a non-cancellable scope, and a worker-side label reaper
reconciles orphaned `factory-runner-*` containers against the run read model and Temporal.
Workspace modes support containerised workers.

A **remote runner agent** enrolls from the console, polls an outbound command queue and runs the
sandbox and harness adapter on its own host. Linux uses Docker; Windows and macOS use native process
backends (PowerShell / `sandbox-exec`). It never receives Temporal or Postgres credentials. The console
shows each host's CPU, RAM, disk/inode usage, leases and alerts; configurable rules cover thresholds,
missing heartbeats and queue wait. Run artifacts upload directly to RustFS through short-lived presigned
grants, so logs, screenshots and test reports remain downloadable after the host is gone. The agent
uses a bearer token behind TLS; mTLS certificate fingerprinting, Windows containers and macOS Tart are
follow-ups.

### Measurement
Deterministic scorers and LLM judges, sampling and budgets, rubric hashes, full provenance, and calibration against
a golden set. Metrics are derived queries (throughput, cost per PR and per stage, cycle time, autonomy, human
interactions per PR, cost per accepted change, signal-to-production cycle time, incident MTT and merged-code age),
with `null` + reason rather than fabricated numbers.

### Experiments
Factories may declare a self-hosted **Flipt** provider (`experiments.provider: flipt`) with a secret name for
its service token. Before the loop the factory ensures a boolean flag exists in the configured namespace,
evaluates it with a stable entity id (the Keycloak `sub`, else a user/work-item id) and records
`experiment.flag_created` / `experiment.flag_evaluated` / `experiment.failed`. The flag and value are carried
into the stage prompt and the pull-request body, and work-item detail shows the flag with a link into Flipt. A
declared provider with an unresolvable token fails honestly instead of inventing a flag. Flipt runs as a
compose service, signs humans in through Keycloak and is linked from the **External toolkit** menu next to
Forgejo. Legacy `growthbook` definitions still validate but are not called: the loop records
`provider_not_supported`.

### Retention and quotas
Run evidence has a bounded lifecycle: the worker sweeps terminal runs older than a configurable age beyond the
newest N per factory, removing their rows, `runs/<id>/` directories, RustFS artifact blobs and terminal canary
trees; active runs are protected and dry-run reports the plan. The Runs page also exposes a manual GC. Factories
can cap lifetime, daily and monthly spend plus concurrent runs; admission refuses work with
`factory_budget_exhausted` or `factory_quota_exhausted`, and the dashboard shows live usage against each cap.

### Factory engineering
The factory is measurable, verifiable and explainable, not just autonomous:

- **Validation contract + QA pyramid.** Every work item carries a persisted contract with
  `unit`/`component`/`integration`/`e2e`/`manual` checks, inferred from repository scripts or declared in
  `factory.yaml`. The verify stage reports fenced-JSON evidence; an enforced contract refuses a verify approval
  with `validation_incomplete` while required evidence is missing.
- **Agent readiness.** A deterministic 0–100 score for the checkout and the definition (tests, linters,
  typecheck, docs, dev environment, observability, security, task discovery, QA agent, reviewers, gates,
  scorers, secrets and MCP). Advisory by default; `readiness.enforceAutonomy` can block autonomy with an audited
  override.
- **Guard hooks.** Pure, fail-closed checks run before a PR is committed: protected branch, path containment,
  narrow secret patterns, changed-file/patch-byte limits and binary-file limits. Results are recorded as
  `guard.checked` / `guard.failed`.
- **Factory stack.** The help centre explains the 00–06 layers from factories-as-code to access, so the console's
  projections have a place in the architecture.
- **Trace scoring.** Deterministic trace checks (`redundant_tests`, `verbosity`, `scope`, `review_usefulness`)
  read the event log and review verdict; run detail shows the metrics and failures feed self-improvement.
- **Routing + spend caps.** `routing.yaml` can opt into a deterministic cheap/standard/deep classifier, and
  `factory.yaml` can cap spend per run, stage, day, month and lifetime plus concurrent runs; crossing a cap
  stops the run with `budget_exhausted` or refuses admission with `factory_budget_exhausted` /
  `factory_quota_exhausted`.
- **Intake from anywhere.** Generic, Sentry, PostHog, Slack, Linear and Jira intake endpoints verify signatures,
  dedupe deliveries, frame untrusted payloads and create normal work items.
- **Progressive context.** `mcp.discovery` selects the relevant MCP servers for a task prompt, records discovered
  tools and reports schema-size savings instead of handing every server to every run.
- **Governance.** Optional autonomy levels, model allowlists, deny/human-required action policies, `policy` audit
  steps and a governance/audit API. Keycloak OIDC is the default console sign-in; the local password is
  break-glass, and Keycloak groups map to admin/member.
- **CLI surface.** `factory run` starts a chat run through the same API/runner path; `factory intake` creates work
  through the intake contract for CI and scripts.

### Benchmarks
Suites pin tasks at commit SHAs and a definition version; `configHash = sha256(matrix + definitionCommit)`. Trials
run hermetically, results aggregate into a Pareto frontier, and a passing, calibrated, non-partial attestation is
what unlocks autonomy.

### Self-improvement
Observer agents read scored runs, propose file-scoped edits (agents, skills, routing, scorers, automations only),
probe them contrastively on the same work, compose the winners and land the candidate according to the factory's
authority: **propose-only PR**, **auto-merge on benchmark win**, or **canary** with deterministic hash routing and
automatic rollback. Lessons live per factory, with opt-in promotion.

### Local forge
The stack ships **Forgejo** at `/extras/forgejo` so PR links resolve. The console proxy asserts the signed-in
user (admin fallback when auth is off), and each user gets a personal organization `u-<username>`. Forgejo also
accepts a native Keycloak OIDC source; reserved route-like names (`admin`, `login`, …) are mapped to
`factory-<name>` so auto-registration works. Git also works over SSH on `localhost:2222` (host keys persist in
the `forgejo-data` volume), and an optional Caddy mode serves the forge on `:3001` with websocket upgrades.
Forgejo and Flipt share an **External toolkit** group in the left rail, and Keycloak provides the shared login.

### Console
One event renderer for chat and factory runs, runs and work items with live SSE, an inbox for gates,
permissions and mission waits, factory dashboards (state, work, deliverables), scorers, MCPs and benchmarks,
Mission Control (plan approval, milestones/features, checkpoints, validation evidence, budget, pause/resume/
cancel), a live Swagger UI at `/help/api`, and an in-product help centre. Every factory page is nested under
`/factories/<factory-id>/…` (dashboard, readiness, agents, automations, scorers, MCPs, self-improvement,
benchmarks, gates, merge queue, missions, settings, work items, runs and score detail); only chat, inbox,
secrets, users and help are global. The inbox is one batch projection (`GET /api/v1/inbox`) and the
work-items board uses a single `view=board` read, so a page render does not fan out into per-item detail
calls.

### Collaboration (Vercel Board)
A factory can connect to a [`vercel/board`](https://github.com/vercel/board) instance as a collaboration
surface and intake source. A signed watcher event for a matching root message or task creates a normal work
item (`source: board`), deduped by event + message/task id + cursor. The worker replies in the work item's
thread with deterministic projections of stage, gate, PR and evidence events; a verified reply carrying the
gate token bound to `(workItemId, stage, attempt)` decides a pending gate through the same validation,
evidence and autonomy checks as the console. A board task maps to an advisory lease so two agents never claim
the same work; a terminal status completes the task. Credentials are secret *names* only (an OIDC token scoped
to the board mount URL and a watcher HMAC key), and a board outage degrades to the console. Settings → Vercel
Board configures the connection and lists threads; the watcher snippet and ingress contract are in
[`docs/BOARD-WATCHER.md`](docs/BOARD-WATCHER.md). The path is verified end to end by the URL-shortener A/B
run ([`research/board-ab-comparison.md`](research/board-ab-comparison.md)); the worker projects reply
commands and tokens only for **human** gates, so agent/policy gates are recorded by their decision rather
than a misleading "waiting" prompt.

## Architecture

```
mission ──► MissionWorkflow (Temporal, one per mission)
              │  plan + validation contract ──► human plan gate
              │  milestones ──► features (sequential MVP)
              │  milestone validators: fresh scrutiny + user-testing
              │  findings ──► fix features; checkpoints + continueAsNew
              └─► feature = work item
work item ──► FactoryWorkflow (Temporal, one per item)
                 │  deterministic foreman dispatch
                 ├─► StageWorkflow: run → gate → transition
                 │      run = harness in a runner sandbox
                 │      gate = human | agent | policy (durable wait)
                 ├─► review committee (≥2 independent reviewers + judge, advisory)
                 └─► ship: PR ─► merge queue ─► forge
validation contract ──► QA evidence ──► verify gate
readiness ──► autonomy policy
guard hooks ──► PR commit ──► forge
scores ──► calibration ──► benchmarks ──► attestation ──► autonomy
scored corpus ──► improvement: propose → probe → compose ──► PR | merge | canary
```

Postgres is the read model; the append-only JSONL event log is the audit trail and can rebuild it. The console
talks only to the API (ADR-012); the browser never reaches a harness or the database directly.

## Getting started

You can simply point your harness (Claude/OpenCode/etc) to this repository and ask it to start it locally. Follow up with asks to create a project in the factory.

Or you can do it manually:

Prerequisites: Docker (with Compose), Git. Bun 1.4+ only if you run things outside containers.

```bash
git clone <this-repo> && cd SoftwareFactory
cp .env.example .env
```

Set the inference endpoint and model in `.env`:

```dotenv
OPENAI_BASE_URL=http://your-litellm:4000/v1
OPENAI_API_KEY=sk-...            # stays in api/worker; never enters a sandbox
FACTORY_MODEL=your-model-name    # resolved from env:FACTORY_MODEL in definitions
FACTORY_SMALL_MODEL=your-model-name
FACTORY_REVIEW_MODEL=your-model-name
```

Start the stack:

```bash
docker compose up -d --build
```

The console redirects to `/login`, which is **Keycloak-first**: one Keycloak sign-in covers the console,
Forgejo and Flipt. Compose imports the realm admin `admin@factory.local` / `factory-admin`; the same
credentials bootstrap the local break-glass account at `/login?local=1`. These are **local development
credentials**, checked into git for the demo — override both and set `AUTH_COOKIE_SECURE=1` before exposing
the console. Set `AUTH_REQUIRED=0` to run as the implicit local user, or `OIDC_ENABLED=0` to hide OIDC and
use the password form only. The local password does not create a Keycloak session, so external SSO tools
ask for Keycloak credentials until you sign in with Keycloak.

| Service | URL |
|---|---|
| Console | http://localhost:3000 |
| API (versioned) | http://localhost:8080/api/v1 |
| OpenAPI + Swagger UI | http://localhost:3000/help/api |
| Local forge | http://localhost:3000/extras/forgejo/ |
| Local forge (SSH) | `ssh://git@localhost:2222/<org>/<repo>.git` |
| Keycloak (identity) | http://keycloak.localhost:8081 |
| Flipt (flags) | http://localhost:3102 |
| Temporal UI | http://localhost:8233 |

Verify without credentials (fake harness + fake forge):

```bash
bash scripts/smoke.sh
```

Use a real forge with resolving PR links:

```bash
bash scripts/forgejo-bootstrap.sh
```

It provisions the admin, an API token (written to `.env` only), and the `acme/hello-nextjs` repository, then
restarts the API and worker.

Provision the self-hosted flag provider:

```bash
bash scripts/flipt-bootstrap.sh
```

It waits for Flipt, ensures the `factory` namespace, writes `FLIPT_API_URL` / `FLIPT_PUBLIC_URL` /
`FLIPT_NAMESPACE` / `FLIPT_ENVIRONMENT` / `FLIPT_API_TOKEN` to `.env` only, registers the `FLIPT_API_TOKEN`
secret name, and restarts the API and worker. Both scripts are idempotent. Keycloak and Flipt are
local-development infrastructure: rotate the realm client secrets and the static token, and put them behind
TLS before exposing them.

Git over SSH works out of the box on the published port — clone URLs are
`ssh://git@localhost:2222/acme/hello-nextjs.git`. No key is seeded: add yours in
**Forgejo → Settings → SSH keys** first, then clone (the host key lives in the `forgejo-data` volume, so the
fingerprint survives restarts).

#### Optional: websocket proxy mode

A Next route handler cannot upgrade websockets, so if you need them (Forgejo's live UI updates), run the
optional Caddy overlay instead of the default single-origin setup:

```bash
docker compose -f compose.yaml -f compose.proxy.yaml up -d
```

The console stays on http://localhost:3000; the forge moves to http://localhost:3001, where Caddy reverse-proxies
everything (including upgrades) to Forgejo. Auth is preserved: Caddy asks `GET /api/v1/auth/forge-identity`, which
returns the signed-in username in `X-WebAuth-User` (401 when signed out), and forwards it to the forge. This mode
is opt-in — the default `docker compose up -d` keeps the single origin at :3000.

Create your first work item from the factory's **Work items → New work item** page, or via the API (sign in
once and keep the session cookie when `AUTH_REQUIRED=1`). Factories are addressed by their committed
`fac_<ulid>` id — discover it from `GET /api/v1/factories`. Every factory-scoped resource is nested under
`/api/v1/factories/<factory-id>/…` (work items, runs, scores, calibration, scoring, benchmarks, improvement,
proposals, lessons, canary, MCPs, merge queue, automations); there is no `?factory=` query:

```bash
curl -sS -c /tmp/factory-cookies.txt -X POST localhost:8080/api/v1/auth/login \
  -H 'content-type: application/json' \
  -d '{"email":"admin@factory.local","password":"factory-admin"}'
curl -sS -b /tmp/factory-cookies.txt localhost:8080/api/v1/factories   # id + owner + key
curl -sS -b /tmp/factory-cookies.txt -X POST localhost:8080/api/v1/factories/<factory-id>/work-items \
  -H 'content-type: application/json' \
  -d '{"type":"task","title":"Hello world","prompt":"Create a minimal Next.js hello-world site in site/"}'
```

The bundled `hello-nextjs` factory is fully lights-off (after an audited autonomy override) and has produced a
merged PR end to end.

### Development

```bash
bun run ci                              # typecheck + unit tests + factory validation
cd apps/web && bunx playwright test     # browser flows (stack must be up)
bash scripts/e2e.sh                     # compose up → smoke → Playwright
```

Integration suites are opt-in and use the separate `factory_test` database.

## Repository layout

```
apps/web            Next.js console (reads the API only)
apps/api            Hono API, versioned under /api/v1, OpenAPI contract
packages/core       definition schema, loader, gates, work items, migrations
packages/adapters   harness adapters + canonical FactoryEvent
packages/runners    docker / local runner backends, sandbox profiles
packages/orchestration  Temporal workflows (run, factory, stage, scoring, benchmarks, improvement, canary, merge)
packages/forge      CodeForge contract, fake + GitHub/Gitea backends
packages/merge      merge queue with bisect and revert
packages/evals      scorers, calibration, benchmarks, self-improvement
packages/cli        factory validate | export | import | diff | fmt | version
factories/          example factories (hello-nextjs) and the url-shortener A/B test factory
openspec/           living specs and change proposals
research/           grounded research notes (board A/B comparison, ontology, ecosystem, talks)
docs/               STATUS, DECISIONS (ADRs), ARCHITECTURE, ROADMAP, HANDOVER
```

## Open source vs paid

There is no paid tier: everything in this repository is MIT licensed. If you build on it, please credit the
original creator (see [NOTICE](NOTICE)) — a link back or a mention in your README is enough.

## Security

Please report vulnerabilities privately (see [SECURITY.md](SECURITY.md)). Compose enables console auth
(`AUTH_REQUIRED=1`) with a checked-in local-development bootstrap admin; override `FACTORY_ADMIN_EMAIL` /
`FACTORY_ADMIN_PASSWORD`, set `AUTH_COOKIE_SECURE=1` behind HTTPS, and do not expose the default ports
publicly with the demo credentials.

## Contributing

Contributions are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Changes go through OpenSpec, tests are
mandatory, and help/README stay current with the code.

If you use, fork or redistribute this project, please keep the attribution:

> Software Factory — originally created by Nick Kutovyy.

## License

[MIT](LICENSE) © 2026 Nick Kutovyy. Attribution is requested via [NOTICE](NOTICE); it is not an additional
license condition.
