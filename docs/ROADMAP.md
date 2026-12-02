# Roadmap

Long-running platform project, phased. Each phase ends with a demoable artifact and an OpenSpec change
that is validated + archived. Phases 1–3 are solo-on-Mac; phase 6 opens the cloud/multi-tenant path.

## Vercel Board integration — implemented (2026-12-02)

**Status:** implemented on `feat/vercel-board-integration` as `add-vercel-board-integration` (migration 026,
core board module + HTTP client + projector, API routes, console settings form and threads table, unit tests,
Playwright `board.spec.ts`, `docs/BOARD-WATCHER.md`). The board is a collaboration surface and intake source;
the factory remains the source of truth for definitions and evidence. The section below is the original scope,
kept for the record.

**Target:** [`vercel/board`](https://github.com/vercel/board) — a message board for people and coding agents
(channels, threads, tasks, watchers, and Slack/GitHub/Linear sync). The integration makes the board the
human/agent collaboration surface and an intake source; the factory stays the source of truth for definitions,
runs, gates and evidence.

**Why now:** the factory already has durable work items, gates, review packets and a commit-bound attestation.
Board supplies the missing conversation layer: a thread per work item, verified identities for people and
agents, task leases, and one log that can carry Slack/GitHub/Linear replies into the same discussion.

**Scope (one OpenSpec change, `add-vercel-board-integration`):**

1. **Intake.** A Board watcher (`message.posted` on configured channels) creates a work item with
   `source: board` and `sourceRef {channel, threadId, messageId, url}`. Deduplicate by Board message id; ignore
   replies, agent-authored messages unless explicitly allowed, and channels the factory did not opt into.
2. **Thread projection.** Triage/spec/plan/implement/review/verify/ship transitions, gate requests, validation
   and attestation status, PR links, merge and experiment results post as replies in the work item's thread.
   One thread per work item; no duplicate cross-posting to Slack/GitHub/Linear (Board sync owns that).
3. **Gate decisions.** Structured replies (`/approve`, `/request_changes`, `/reject` + reason) from a verified
   human identity record the gate decision. Board identity maps to the factory actor; an agent approval never
   fills a human slot. Decisions are idempotent by message id. High-risk work still requires the console gate.
4. **Tasks and leases.** Board tasks map to a work-item queue; `claim` is a lease that prevents double dispatch,
   `complete` records the outcome. Task labels map to channel/risk tier.
5. **Identity and secrets.** Hosted Board identity is Vercel identity; a local/self-hosted board uses the
   factory's Keycloak/OIDC or a signed token. No auto-created accounts; map to an existing factory user or keep
   the actor external and require a console approval for privileged gates. Board credentials live in Vercel
   Connect or a secret reference, never in definitions, logs or API responses. Verify message identity and
   webhook ids; never trust message text for the actor.
6. **Config.** `integrations.board` (`enabled`, `team`, `channel`, `gateCommands`, `agentProfile`, `secretRef`).
   Development uses a local board (`npx @vercel/board serve`, or `local({memory:true})` in tests); production may
   use the hosted team board. Node 22.18+ is required by `@vercel/board`.
7. **Events/API/UI.** Events `board.message.received`, `board.message.posted`, `board.task.claimed`,
   `board.task.completed`, `board.reply.linked`; a thread projection on work-item detail and Inbox; source badge
   `board`; help, README and OpenAPI updated.
8. **Tests.** Watcher idempotency, thread projection, gate-command parsing, lease conflict, identity/signature
   rejection, no secrets in logs; a Playwright flow (board message → work item → gate reply → thread update);
   smoke with the in-memory local board; a hello-world cycle.

**Guardrails:** Board must not become a second definition store; no board token in the DB/logs; no agent
self-approval; a Board outage must degrade to the console, not block the loop. Record the identity bridge as an
ADR (hosted vs local board) before implementation.

**Exit:** a Board message opens a work item, the thread carries the whole loop, a verified human reply decides a
gate, and the merge/experiment evidence is visible in the same thread.

## Recommended next sequence (2026-12-02)

The Keycloak/Flipt/PR-evidence work and the Vercel Board integration are on `main`. The highest-value order is
now:

1. **Ontology foundation** (`add-factory-ontology`, below) — the next important task. ONT-1..ONT-4 in one
   change: `ontology.yaml`, a canonical vocabulary, a metric registry and a typed action registry. It is the
   cheapest way to make scorer/benchmark comparisons honest and to refuse undeclared agent actions.
2. **Ontology traceability + failure taxonomy** — ONT-7 and ONT-8, because they feed the review packet and the
   compounding loop directly (criterion → test → commit → PR; failure → lesson → context pack).
3. **PR verification backlog** (below) — close the remaining review gaps in this order: cross-repo impact +
   contract tests, cross-PR collisions, review convergence (3-round cap + finding dedupe), ephemeral E2E for UI
   changes, mutation testing on changed lines, post-deploy observation + auto-rollback, scheduled maintenance,
   per-directory `REVIEW.md`, blast-radius scoring, secret scan on push and the explicit “dim, not dark” UI.
4. **Platform follow-ups** — runner metric retention + rollups (raw 1-minute for 7 days, 5-minute for 30),
   launchd/Windows service wrappers, and the forge proxy websocket E2E.
5. **Phase 6c** — Temporal Cloud, managed Postgres, multi-tenant isolation and Keycloak group→org mappings.
6. **Live forge/runner gaps** — live GitHub PAT path, Windows native live verification, mTLS issuance/rotation
   and macOS Tart.

## Ontology workstream (2026-12-02)

A reviewed video (["Is Ontology the AI Breakthrough That Actually Threatens Jobs"](https://www.youtube.com/watch?v=upVkmKSH2Ds))
argues that the missing layer in agentic AI is a shared model of what exists, what it means, how it connects
and what can happen (including permissions). The full transcript, slide table and caveats are in
`research/ontology-video-notes.md`; the grounded todo/breakdown is `docs/ONTOLOGY-IDEAS.md`.

The implementable subset for this repo is a small, git-versioned, CI-validated ontology of the factory's own
entities, relations, actions and metrics — YAML/JSON + Zod + Postgres JSONB, not a W3C triple store:

| ID | Idea | Priority | Why |
|---|---|---|---|
| ONT-1 | `ontology.yaml` beside `factory.yaml` | P0 | One schema for entities/relations/actions/metrics; diffable in PRs |
| ONT-2 | Canonical vocabulary + adapter alias map | P0 | Harness portability; kills event-name drift |
| ONT-3 | Metric semantics registry | P0 | Comparable scores/benchmarks; no "tests pass" ambiguity |
| ONT-4 | Typed action registry + per-agent permissions | P0 | Refuse undeclared actions; pre-flight safety |
| ONT-5 | Event log → ontology projection/query | P1 | Query run state instead of grepping JSONL |
| ONT-6 | Code ontology / semantic code graph | P1 | Blast radius, affected tests, smaller context packs |
| ONT-7 | Requirement→spec→change→task→commit→PR traceability | P1 | Acceptance criteria bound to evidence |
| ONT-8 | Failure/lesson taxonomy linked to evidence | P1 | Compounding lessons; fewer repeated slop patterns |
| ONT-9 | Ontology-aware gates + pre-flight resolution | P1 | Role-based approval; resolve irreversible actions |
| ONT-10 | GraphRAG over specs/ADRs/change history | P2 | Better triage/spec retrieval (read-only experiment) |
| ONT-11 | Authority + provenance declarations | P2 | Git stays source of truth; provenance chain explicit |
| ONT-12 | Ontology-driven context picker | P2 | "Lights on" UX; bounded context before a run |

**Recommended first slice:** `add-factory-ontology` — ONT-1 + ONT-2 + ONT-3 + ONT-4 in one change, because
they share the schema and validation path. Exit: a factory without the ontology validates unchanged; a
dangling relation, undeclared metric or undeclared action fails `factory validate`; an adapter fixture produces
the same canonical events; a run cannot perform an undeclared action; the ontology round-trips through export.
**Do not** start with a Palantir-style operational ontology, an OWL/RDF triple store or GraphRAG-by-default:
the video gives no maintenance story and no benchmark evidence at our scale.

## Phase 0 — Research & foundation ✅ (2026-10-28)
- OpenSpec initialized, `AGENTS.md`, brief, glossary, ADRs, research corpus.
- YouTube toolkit (`tools/yt`) + Warp talk analysis + UI nav map.
- **Exit:** we know the reference product's primitives and our differentiators.

## Phase 1 — Definitions as code (≈2 weeks) ✅
Build: `packages/core` schema (Zod) for `factory.yaml` + agents/automations/scorers/benchmarks/skills/
runners/routing; loader + validator; `export`/`import`/`diff` CLI; git round-trip (write files → commit →
read back identical); DB index tables; `factories/example` reference factory.
**Exit:** `factory export | diff | import` is byte-identical; schema validates the Warp example factory
(adapted); `openspec validate` passes. Nothing else is testable until this exists.

## Phase 2 — Chat → run → events → inbox (≈2–3 weeks) ✅
Build: `packages/adapters` canonical `FactoryEvent` union + **opencode adapter** (HTTP+SSE); `packages/runners`
local Docker runner (lease/exec/heartbeat/kill); **Temporal worker** with `RunWorkflow` (one per chat message)
and `RunnerActivity`s; `apps/api` sessions/runs/events (Postgres read model + SSE); `apps/web` New Chat +
Runs + Inbox with live streaming; append-only JSONL event log.
**Exit:** from the web chat, a prompt runs on a runner via Temporal, streams tool calls/diffs live, produces
a patch, and lands in the inbox. No terminal involved. Killing the worker mid-run and restarting resumes it.

## Phase 3 — The factory loop + gates (≈3–4 weeks) ✅
Build: work items, stage graph (triage → spec → plan → implement → review → verify → ship), foreman agent,
automations (GitHub label, Slack mention, cron), **`FactoryWorkflow`** (one per work item) with child
workflows per stage, gate primitive (typed decision via Temporal Update/Signal, durable wait, escalation
timer), gate policy resolution (automation → factory → global), merge policy + merge queue (agents never
push to main), review committee (≥2 reviewers + judge, advisory verdicts), **full lights-off capability**
(all stages agent-gated + `mergePolicy: auto_on_green` + kill switch).
**Exit:** label a GitHub issue `factory-ready` → spec PR → gate (human or auto) → implementation PR →
agent review → merge queue. Both lights-on and fully lights-off paths demoed. Lights-off stays behind a
benchmark gate until Phase 4 lands.

## Phase 4 — Measurement (≈3 weeks) ✅
Build: `packages/evals` scorer registry (deterministic checks + LLM-as-judge), sampling + cadence,
judge calibration golden set, dashboard metrics (throughput, cost/PR per stage, cycle time, autonomy),
benchmark suites with replay at pinned SHAs + `definitionCommit`, Pareto comparison.
**Exit:** two factory versions benchmarked side by side with a correctness-vs-cost scatter; cost per PR
attributable to stages.

## Phase 5 — Self-improvement + versioned releases (≈3–4 weeks) ✅
Build: observer agents, Harness²-style propose→probe→compose, experience library (`INDEX.md`/`EXPERIENCE.md`),
proposal dedupe + impact ranking, PR generation against the definition repo, benchmark non-regression gate,
`factory-vN` tags, canary rollout (route X% of work to vN+1), rollback.
**Exit:** a scored-run corpus produces a ranked proposal, it beats the baseline on the benchmark, merges as
a PR (or auto-merges in lights-off), and can be rolled back in one click.

## Phase 6 — Team & cloud (ongoing)
Build: auth/users/roles, remote runners (UI-enrolled outbound-mTLS host agents, central Temporal
scheduling, no Temporal/Postgres on remote hosts, Linux first, then Windows native/Windows containers,
then macOS native/Tart), runner host CPU/RAM/disk metrics and alerts, **Temporal Cloud** (namespaces +
search attributes; retire the local dev server), managed Postgres, cost/quota controls (daily/monthly
spend + concurrent-run admission), Teams/Jira/GitLab integrations, multi-tenant namespaces.
**Exit:** a second user and a remote Linux runner operate the same factory with per-tenant isolation,
and the console shows each runner's CPU/RAM/disk health with firing/resolved alerts.

**Remote-runner plan:** `docs/REMOTE_RUNNERS_PLAN.md`. Linux Docker, Windows native and macOS native
agents are implemented and merged to `main` (archived OpenSpec `2026-11-04-add-remote-runners`,
`2026-11-05-add-runner-platforms-and-artifacts` and `2026-11-05-harden-live-runner-platforms`):
enrollment, outbound command queue, central scheduling, agent-side sandbox/harness, host CPU/RAM/disk
metrics and alerts, and RustFS artifact upload/download. macOS M5 native (`sandbox-exec`) and Linux
Docker agent runs were live-verified end-to-end, including full `runner: remote` factory work items with
concurrent review and artifacts (PRs #13 and #14); Windows live verification, Windows containers, macOS
Tart VMs, mTLS certificate issuance, service-manager wrappers and a separate remote host remain
follow-ups.

**Operational follow-ups:** retention/GC, daily/monthly spend and concurrent-run quotas, and canary
promotion rewriting the local checkout are implemented (OpenSpec
`2026-11-05-add-retention-quotas-promotion`).

**Long-running missions (roadmap item 12):** implemented (OpenSpec `add-long-running-missions`, ADR-050).
`MissionWorkflow` plans or accepts a plan, gates it on human approval (auto-approved for full autonomy with a
satisfied benchmark gate), runs sequential feature work items through `FactoryWorkflow`, validates each
milestone with fresh scrutiny + user-testing runs, creates fix features from findings, checkpoints state
outside the model, enforces mission budget caps and uses `continueAsNew` at milestone boundaries. Feature
work items run implement → review → ship; verify is the milestone boundary, and an already-satisfied feature
can complete without a PR. Mission Control adds list/detail, plan approval, timeline, validation evidence,
budget and pause/resume/cancel; the Inbox shows plan gates and blocked missions. A live fully-unattended
`hello-nextjs` mission (`mis_01M6VSNQ3ZR06P3HBTEV9W40A1`) reached `done` with four features, passing build and
Playwright evidence, and PRs #27–#29.

## Software-factory quality & risk workstream (P0 shipped, 2026-11-07)

Research and live-mission evidence point to the same gap: generation is cheap, but verification and human
comprehension are scarce; test-pass evidence alone does not protect maintainability. The detailed analysis,
evidence and implementation plan are in [`docs/SOFTWARE_FACTORY_WEAKNESSES.md`](SOFTWARE_FACTORY_WEAKNESSES.md).
The archived OpenSpec change is `2026-11-07-harden-factory-quality` (ADR-052).

**P0 — shipped:**

1. **Risk-tiered autonomy.** Low/medium/high risk tiers with per-tier plan approval, review and merge policy;
   high-risk paths always require human plan/review/merge, even under `autonomyLevel: full`.
2. **Architecture + maintainability assertions.** `architecture`/`maintainability` validation tiers,
   deterministic checks where available, thresholds and evidence; medium/high-risk runnable goals must include
   them.
3. **Planning artifacts.** Mission plans gain product review, system architecture, program design and
   vertical-slice planning before features are dispatched.
4. **Vertical slices.** Features declare the end-to-end behavior they deliver (or justify an enabler); plans
   must contain at least one slice.
5. **Review packet + human review.** A compact deterministic review packet on work-item detail/Inbox; high-risk
   work items require a human review gate before ship.

**P1/P2:** longitudinal brownfield benchmark, comprehension-debt metric, review-capacity gate, safe dark
maintenance loops, feature-flag experiments, unified decision graph, session learning, code mode and
model/harness routing. See the weaknesses doc for the full backlog and acceptance criteria.

**Anti-slop P0 — shipped (2026-11-25, OpenSpec `2026-11-25-add-anti-slop-budgets-and-proof`, ADR-053):** risk-tiered
slop budgets with stop conditions, proof artifacts (screenshot/video/HTML/curl/report), review packet v2
(budget, blast radius, read-first, decisions, roles, comprehension), deterministic context packs, plan depth/
expected pain/leverage, and `show-me`/`anti-slop` skills.

**Anti-slop P1 — shipped (2026-11-25, OpenSpec `2026-11-25-add-review-capacity-and-compounding`, ADR-054):**
`quality.reviewCapacity` attention budget, autonomy refusal when saturated, comprehension projections on the
Gates page, PR decision links, work-item decision trail, mission experiment metadata, deterministic
longitudinal quality evals, and lesson-aware context packs.

**Keycloak SSO + Flipt flags — shipped (2026-11-26, OpenSpec `add-keycloak-sso-and-flipt-flags`, ADR-057/058):**
Keycloak is the single identity provider for the console, Forgejo and Flipt (OIDC + PKCE, verified email, admin
group, RP-initiated logout, local break-glass, no password sync). Flipt replaces GrowthBook for flag assignment
with a static service token and a Keycloak-`sub` entity id; `experiment.*` events, the stage prompt/PR body and
the work-item card carry the flag, and the **External toolkit** group links Forgejo + Flipt. Legacy
`growthbook` definitions validate but record `provider_not_supported`. `requireCleanup`/`cleanupAfterDays` are
recorded; enforcement and the factory-owned experiment statistics are Phase 1.

**Experiment outcomes + verification hardening — shipped (2026-11-26, OpenSpec
`add-experiment-outcomes-and-cleanup` and `harden-verification-and-review`, ADR-059/060/061):** deterministic
exposures/outcomes/result/cleanup events, Wilson CI + two-proportion/Welch tests, a sample and guardrail gate,
flag cleanup with a removal work item, a `regression` tier with pre-patch proof enforcement, comprehension debt
as an autonomy gate, capacity on dispatch, and a unified decision graph.

**Readiness + compounding — shipped (2026-11-26, OpenSpec `harden-factory-readiness` and
`add-compounding-and-dark-maintenance`, ADR-062):** readiness remains the autonomy gate and names missing checks;
code mode stays explicitly deferred. Session lessons, benchmark-driven routing and an opt-in dark-maintenance
recipe are implemented as deterministic modules; wiring benchmark results into the resolver and shipping the
maintenance template are follow-ups.

**Anti-slop P2 — shipped (2026-11-25, OpenSpec `2026-11-25-add-risk-aware-routing-and-standards`, ADR-055):**
risk-aware routing (high risk → deep tier), `quality.standards` public API/schema caps with a review-gate stop
condition and packet/Inbox UI. Gate waits already release the runner sandbox; code mode remains
harness-dependent and is deferred rather than shipped as a no-op flag.

## PR verification backlog (Safe Software Factory, 2026-11-29)

Source: Andrew Finch (Sonar), *Building a Safe Software Factory*, AI Engineer CODE 2026, 3:11:04–3:25:00;
research note `research/safe-software-factory-pr-checks.md`. The framing is that a merge gate consumes
**evidence**, not green job names, and that verification runs in four loops (PR, post-deploy, maintenance,
knowledge).

Implemented in OpenSpec `add-pr-evidence-gates` (2026-11-29):

1. **Test-change review.** Existing assertions/tests changed or deleted require a human approval or a
   bounded waiver; new tests are not blocked.
2. **Dependency allowlist + registry evidence.** Denylist/allowlist, minimum package age, minimum OpenSSF
   Scorecard and CVE evidence; version bumps are not treated as new dependencies.
3. **Functional validation against acceptance criteria.** Criterion → evidence → pass/fail/missing; a
   missing required criterion stops the verify gate.
4. **SHA-bound evidence attestation.** Commit, tool versions, validation/acceptance/test-change/dependency
   status, waivers, human vs agent approvals and a SHA-256 hash; the merge queue refuses a stale attestation.

Still to do, in rough priority order:

5. **Cross-repo impact + contract tests.** Dependency graph, `oasdiff`/Pact/Schemathesis on API/schema
   changes; flag consumer repos and require owner acknowledgement.
6. **Cross-PR collision analysis.** Overlapping files/symbols, same migration version, same dependency bump,
   stack order — before the merge queue sees the stack.
7. **Review convergence cap.** Stop agent review at three rounds, dedupe findings by stable id, review only
   the new diff after round one, tag Important/Nit/Pre-existing.
8. **Ephemeral environment + required E2E for UI changes.** Real dependencies, not mocks; screenshot/video
   evidence; preview URL on the PR.
9. **Mutation testing on changed lines.** Opt-in tier (Stryker/PIT/mutmut); coverage alone is weak.
10. **Post-deploy observation.** Error rate/latency/saturation vs baseline as evidence, auto-rollback on a
    guardrail breach.
11. **Scheduled maintenance loop.** New CVEs/rules, duplication/complexity drift, stale flags → one
    remediation work item.
12. **Knowledge loop curation.** Per-directory `REVIEW.md` (failure shape, nit cap, paths to skip, file+line
    evidence) and a `knowledge.curated` provenance marker.
13. **Blast-radius score.** Numeric score feeding the existing risk tier and auto-merge routing.
14. **Secret scan twice.** Push protection plus CI scan; never waive a confirmed secret.
15. **Dim, not dark.** Explicit autonomy UI/help statement that high-risk changes stop the factory for a
    human; agent approvals never fill a human slot.

## What's left (2026-11-07)

Done: Phases 0–5, roadmap items 1–12, remote runners on Linux/macOS (live-verified) and Windows native
(implemented, not live-verified), retention/GC, cost quotas, promotion checkout, a fresh `hello-nextjs`
lights-off cycle with zero human decisions, full `runner: remote` factory cycles on macOS native and
Linux Docker (PRs #13 and #14), and long-running missions with plan approval, milestones, validation,
checkpoints, fix features, budget and Mission Control (OpenSpec `add-long-running-missions`), plus console
connection recovery for API/web restarts (OpenSpec `harden-console-connectivity`) and the risk/quality P0
workstream: risk-tiered autonomy, architecture/maintainability assertions, planning artifacts, vertical
slices and deterministic review packets (archived OpenSpec `2026-11-07-harden-factory-quality`, ADR-052).

Remaining, in rough priority order:

1. **Runner metric retention + rollups.** Unblocked: raw 1-minute samples for 7 days, 5-minute
   rollups for 30 days.
2. **launchd + Windows service wrappers.** Unblocked: turn the generated agent start commands into
   managed services.
3. **mTLS certificate issuance/rotation.** Unblocked to prototype; production is blocked on a PKI
   decision.
4. **Live Windows native runner verification.** Blocked on a Windows host.
5. **Windows containers backend.** Blocked on a Windows host with a container runtime.
6. **macOS Tart VM backend.** Blocked on Tart/macOS VM infrastructure.
7. **Separate remote-host E2E.** Blocked on a second physical or VM host.
8. **Forge proxy websocket upgrade E2E.** Unblocked: exercise the Caddy upgrade path end to end.
9. **Benchmark replay beyond canonical events + patch.** Unblocked: replay arbitrary harness
   tool-response traces.
10. **Live GitHub forge path.** Blocked on a PAT, a real repository and a webhook secret.
11. **Teams/Jira/GitLab deep integrations.** Unblocked but lower priority; webhook + token clone
    already covers the basic path.
12. **Phase 6c — multi-tenant/cloud and group→org mappings.** Keycloak is now the IdP for console/Forgejo/Flipt
    (ADR-058); Keycloak group→Forgejo org mappings, Temporal Cloud and managed Postgres remain.
13. **Temporal Cloud.** Blocked on cloud account, namespace and cost decisions.
14. **Managed Postgres.** Blocked on provider/infrastructure decisions.
15. **Multi-tenant isolation + Phase 6 exit.** Blocked on items 12–14 and a real remote Linux host.
16. **Runner-side pre-patch executor.** The regression tier and gate are deterministic; running the two test
    commands automatically inside the runner (instead of the verify run) is the next step (ADR-060).
17. **Benchmark-result store wired into routing.** `chooseRouteFromBenchmarks` is implemented and tested; the
    routing resolver keeps the risk-aware choice until per-factory results are stored (ADR-061).
18. **Readiness CI-parity check.** Needs a repo-specific config for which CI workflow runs which script
    (ADR-062 / `harden-factory-readiness`).

## Cross-cutting, every phase
- OpenSpec change per phase; `docs/STATUS.md` updated; ADR added for every irreversible choice.
- Tests: schema round-trip, adapter contract tests (recorded fixtures), runner integration test.
- Keep the reference factory in `factories/` runnable at all times.

## Deliberately deferred
- Managed self-hosting backends, AWS/GCP federation, ECR credentials (Warp enterprise surface).
- GitLab/Azure DevOps/Teams deep integrations (webhook + token clone covers them).
- Fine-tuning / training anything. Harness² proves you don't need it.
- "Live-managed" definitions (API-only, no files) — contradicts files-as-truth.
