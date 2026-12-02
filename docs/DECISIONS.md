# Architecture decisions (ADR-lite)

One entry per decision that is expensive to reverse. Format: context → options → decision → consequences.
Status: `proposed` | `accepted` | `superseded`.

---

## ADR-001 — Durable orchestration engine

**Status:** accepted (2026-10-28)
**Context:** Agent runs are long-lived (minutes to hours), must survive restarts, need retries, timers,
human-in-the-loop waits, and per-run observability. Solo-on-Mac first, cloud multi-tenant later.
**Options:** Temporal · Inngest · Restate · DBOS · Trigger.dev · Windmill · plain Postgres queue.
**Decision:** **Temporal from day one**, using `temporal server start-dev` locally and the TS SDK.
One Workflow per work item, child Workflows per stage, Activities wrapping runner and model calls.
Postgres remains the read model for the UI (runs/work items/events index); Temporal event history is the
durable execution truth. Migrate to Temporal Cloud when multi-tenant (Phase 6).
**Consequences:** gates use Signals/Updates (native durable waits, days-long); timers give escalation SLAs;
replay gives auditability. Adds a local dev dependency and a worker process; every Activity must be
idempotent. Do not put artifacts in Postgres — object store/disk + references.

---

## ADR-002 — Harness abstraction

**Status:** accepted (2026-10-28)
**Context:** Must be harness-agnostic (opencode first, then Claude Code / Codex / Gemini / generic CLI),
model-agnostic (any OpenAI-compatible endpoint), and must stream tool calls into the web UI because the
UI *is* the harness front-end.
**Options:** embed opencode server in the UI · adapter interface per harness · adopt ACP/AG-UI as wire
protocol · CLI wrapper with structured stdout.
**Decision:** one internal `HarnessAdapter` interface + canonical `FactoryEvent` union. **New Chat always
goes through adapter + runner** — the UI never talks to a harness process directly. Every prompt becomes a
run on a runner, so chat and factory work share one code path, one audit trail, and one permission model.
opencode adapter talks to `opencode serve` (HTTP+SSE) as the reference implementation.
**Consequences:** slightly higher chat latency (runner lease per message); in exchange: full audit trail,
identical semantics for all harnesses, and the ability to move a chat session into a factory run and back.

---

## ADR-003 — Factory definition format & versioning

**Status:** proposed (strongly leaning accepted)
**Context:** Definitions must be diffable, cloneable, comparable across versions, editable by agents,
and exportable/importable as text.
**Options:** DB-first + export bundles · git-backed YAML + DB index · both with bidirectional sync.
**Leaning:** git-backed `factory.yaml` + directory tree, DB only indexes/caches; every run pins a commit
SHA; UI edits produce a commit (or PR) — never a DB-only mutation.
**Decision:** _pending schema confirmation from `research/warp-factories.md` §4._
**Consequences:** enables benchmarks per version, self-improvement as PRs, and rollback.

---

## ADR-004 — Gates model (lights on/off)

**Status:** proposed
**Context:** Humans should be optional but on by default; granularity needed per stage and per automation.
**Options:** global boolean · per-stage enum (`human` | `agent` | `policy`) · per-automation overrides
with global defaults.
**Decision:** gate policy object resolved as `automation override → factory default → global default`,
each gate being `human` | `agent` | `policy:<name>`. Default (lights on) = spec, plan, pr_review = human.
Target capability (lights off) = **every stage agent-gated**, including deploy, with `mergePolicy:
auto_on_green`. Build the full capability in Phase 3, but **enabling** all-agent gates requires a passing
benchmark non-regression gate (Phase 4) — the switch exists earlier, the guardrail ships with it.
**Consequences:** drives inbox semantics, escalation paths, and what "lights off" means for audit. A global
kill switch flips every gate back to `human` and pauses dispatch.

---

## ADR-005 — Self-improvement safety

**Status:** proposed
**Context:** Observer agents may propose changes to prompts/skills/model routes/scorers/automations.
Must not degrade quality or silently rewrite itself.
**Options:** propose-only PRs · auto-merge if eval improves · staged rollout with canary + rollback.
**Leaning:** propose → benchmark against current version on a fixed task set → if improved beyond a
threshold, open a PR (auto-merge only in lights-off mode with a benchmark gate + rollback on regression).
**Decision:** _pending — informed by Harness² mechanics (`research/ecosystem.md` §B)._
**Consequences:** requires benchmark infrastructure before self-improvement can ship.

---

## ADR-006 — Runner isolation

**Status:** proposed
**Context:** Tool execution must not happen in the web process; local Mac + remote workers later.
**Options:** Docker containers · macOS `sandbox-exec` · microVM (Firecracker/Lima) · git worktree +
process jail.
**Leaning:** local runner = Docker (or Lima) with a bind-mounted worktree; remote runner = same image on
a worker host; protocol identical.
**Decision:** _pending._
**Consequences:** affects secret injection, artifact capture, and macOS-specific tooling.

---

## ADR-007 — Definition schema v1alpha1

**Status:** accepted (2026-10-28, Phase 1)
**Context:** We need a format that is diffable, agent-editable, and expressive enough for gates and
model/harness routing — Warp's schema lacks gates, tool allowlists, and version comparison.
**Decision:** `schemaVersion: v1alpha1`. Path is identity (`agents/<name>/agent.md`); Markdown
frontmatter for config, body for instructions; exactly one of `model` or `harness` wherever inference is
selected; `gates` (stage → `human|agent|policy:<name>`) and `mergePolicy` live in `factory.yaml`;
`routing.yaml` collapses Warp's `routers/`; `packs.lock` reserves composition for later.
**Consequences:** schema changes require a version bump + codemod; unknown fields are rejected (no silent
typos); the loader is the only place that parses YAML, so migrations are single-point.

---

## ADR-008 — Canonical form and semantic diff

**Status:** accepted (2026-10-28, Phase 1)
**Context:** Version comparison and self-improvement PRs are only meaningful if formatting noise is absent
and diffs describe behaviour, not text layout.
**Decision:** `export` emits deterministic YAML (sorted keys, 2-space indent, trailing newline) and stable
frontmatter key order; `import → export` must be byte-identical (enforced by tests). `diff` compares parsed
documents and reports added/removed/changed with JSON pointers, plus a human unified rendering.
**Consequences:** agents can rewrite files without churn; `export --check` works as a CI lint; content
hashes are order-independent, so a factory version is stable regardless of filesystem order.

---

## ADR-009 — The harness runs inside the runner

**Status:** accepted (2026-10-28, Phase 2a)
**Context:** ADR-002 says chat always goes adapter → runner, and tools must execute in the sandbox.
**Decision:** `opencode serve` (and any future harness) starts **inside** the run container; the adapter
connects over HTTP+SSE to a mapped port. The API never spawns processes on the host.
**Consequences:** tool isolation is structural, not policy-based. Costs a readiness probe + port mapping
per run; the runner must expose the harness endpoint in its lease handle.

---

## ADR-010 — Postgres is a derived read model

**Status:** accepted (2026-10-28, Phase 2a)
**Context:** The UI needs fast list/detail queries; Temporal is the execution truth.
**Decision:** `runs`, `run_steps`, `events` are written by activities from workflow state and are safe to
rebuild. Losing Postgres loses no run. Blobs never go in Postgres — artifacts are referenced by path+hash.
**Consequences:** every persistence write must be idempotent (`runId+stepId`); a rebuild tool is needed
before we rely on the read model for benchmarks.

---

## ADR-011 — Inference proxy, not credentials in the sandbox

**Status:** accepted (2026-10-28, Phase 2a)
**Context:** The harness inside the runner needs to call models, but inference credentials must never enter
the sandbox (ADR-002/009 and the four-boundary model).
**Decision:** the API hosts an OpenAI-compatible proxy (`/v1/*`). Each run gets a scoped bearer token and a
model allowlist; the proxy injects the real provider credential, streams responses through, records every
attempt, and revokes the token at run end. The runner only ever sees `OPENAI_BASE_URL=<proxy>/v1` and
`OPENAI_API_KEY=<runToken>`.
**Consequences:** adds one hop of latency; the proxy becomes a security-critical component (must not log
prompts by default, must enforce allowlists, must fail closed). Enables per-run cost attribution and makes
provider swaps invisible to harnesses.

---

## ADR-012 — The web console consumes the API only; one event renderer for chat and runs

**Status:** accepted (2026-10-29, Phase 2b)
**Context:** The console could read Postgres, the definition files or a harness directly — all of which
would duplicate domain logic and create a second source of truth. It also has two surfaces that show
the same thing: New Chat and run detail.
**Decision:** `apps/web` is a pure projection of `apps/api`. Server components fetch `API_BASE_URL`
over HTTP; browser-side code only talks to same-origin `/api/*` route handlers, which proxy the API
(SSE included, un-buffered). No DB client, filesystem, harness or runner import exists in the web app.
One `EventStream` renderer + `useRunStream` hook draws both New Chat and run detail, so "chat is a run"
(ADR-002) is true in the code, not just in the docs. Factory pages are read-only: definitions are
edited in git and never written by the UI.
**Consequences:** the API is the only integration seam — no CORS, no duplicated schema knowledge, one
place to enforce auth. Every web feature needs an API projection, and a projection is not a place to
invent defaults: missing data renders as an explicit empty state naming its phase. When a page needs
more definition detail, extend a read-only projection (e.g. `doc` on `/factories/:name/resources`)
rather than reading files in the web process. Adding a second renderer would immediately violate
ADR-002's parity claim and double the streaming test surface.

---

## ADR-013 — Human gates are workflow-level durable waits, never activity-blocking

**Status:** accepted (2026-10-29, Phase 2b fix)
**Context:** Phase 2b E2E runs exposed a scalability defect: `pumpEvents` blocked inside the
activity while it polled Postgres for a permission decision. The worker ran 8 concurrent
activities, so eight abandoned permission-blocked runs consumed every slot and no new run could
start. ADR-001/ADR-004 and `openspec/specs/run-lifecycle` promise that human gates are durable
waits that cost nothing; an activity slot is a cost, and it is the wrong place for a human.
**Options:** keep polling inside the activity (status quo) · make the wait a Temporal Update/Signal
with `condition()` in the workflow · move the decision to a dedicated poller workflow/queue.
**Decision:** `pumpEvents` is a **segment**: it returns as soon as a `permission.requested` event is
emitted (persisted exactly once, in the same activity). The workflow registers a **Update**
(`submitPermissionDecision`, synchronous ack; **Signal** `permissionDecision` as fallback) at
workflow start, then `await condition(...)` on workflow state with no fixed timeout — only a
configurable SLA timer (`PERMISSION_TIMEOUT_MS`, auto-deny + `error`) and a slow cancellation probe
touch the DB. After the decision it runs `respondPermission` and resumes pumping from the last
`seq` against the cached adapter iterator. `POST /runs/:id/permissions/:requestId` keeps its exact
response shape; it records the decision in the read model (UI) and delivers the Update/Signal.
Worker concurrency is env-tunable (`WORKER_MAX_CONCURRENT_ACTIVITY_TASKS`,
`WORKER_MAX_CONCURRENT_WORKFLOW_TASKS`; code default 100/100).
**Consequences:** a permission-blocked run holds no activity slot, so blocked runs cannot starve
the queue; cancellation while waiting is immediate (Signal wakes `condition`, the run ends
`cancelled`, the sandbox is killed). Every future gate (Phase 3 `awaitGate`, child workflows) must
follow this shape. Cost: the decision path depends on Temporal being reachable (a failed delivery
leaves the run to the SLA timer), and a worker restart recreates the adapter session — the pump
re-forwards durable decisions best-effort and deduplicates events by `(runId, seq)`.

---

## ADR-014 — A work item is a durable workflow; the foreman is deterministic control flow

**Status:** accepted (2026-10-29, Phase 3a)
**Context:** Phase 2 proved a single run end-to-end. A factory is a loop over work items that must
survive worker restarts, days-long human waits and repeated stage attempts. Two shapes were possible:
a workflow variable carried in memory (lost on restart, impossible to inspect), or a persisted record
whose workflow is derived from it. Separately, the loop's control flow could be driven by a model
(flexible, nondeterministic, expensive, hard to replay) or by compiled policy.
**Options:** in-memory loop state · persisted work item + derived workflow id · model-driven foreman
that decides the next stage itself.
**Decision:** a work item is a **persisted record**, not a workflow variable: typed
(`task|bug|incident|pr_review`), sourced (`forge|slack|cron|manual`), with lineage (`parentId`) and a
current stage, persisted in Postgres with a stable `wi_<ulid>` id. The workflow id is derived from the
id (`factory-<workItemId>`), so a restart reattaches to the same item. The **foreman is workflow
control flow**, not a model: the stage graph is compiled from the definition (`stages:` or agent
roles) and the next stage is decided deterministically. The foreman *agent* is invoked only for
judgement calls (triage classification, `request_changes` interpretation), with schema-constrained
output, bounded retries, then escalation to a human. Each stage is a child workflow
(`StageWorkflow`), and the parent calls `continueAsNew` after N stages to bound history.
**Consequences:** loop control is replayable and cheap; a stage can be retried or replayed without
re-running the loop; work items are inspectable records the console can project (board, detail,
timeline). Cost: new stage behaviour is a workflow/definition change, not a prompt change; the
judgement model is an injectable boundary (deterministic today, a real model later) and an invalid
output can only escalate, never guess.

---

## ADR-015 — The review committee is advisory; only the ship gate merges

**Status:** accepted (2026-10-29, Phase 3a)
**Context:** A single reviewer is a weak signal and a self-approving agent would collapse the
four-boundary model: agents must never push to the default branch or merge (ADR-002/ADR-009). The
loop still needs structured review evidence to inform a human (or an agent gate under lights-off).
**Options:** one reviewer that approves · N reviewers that approve · N independent reviewers + a
judge producing an advisory verdict, with the gate as the only authority.
**Decision:** the `review` stage fans out to **at least two independent reviewer children** running on
the same commit; each returns a structured findings report (`reviewer`, `severity`, `summary`,
`file?`, `confidence`). A judge merges the reports into one `{verdict, findings[], confidence}`
(`approve|reject|needs_human`), always marked `advisory`. Disagreement, a reject, or fewer reports than
configured resolves to `needs_human` and escalates to the review gate. Nothing merges on a verdict and
no approval is posted to the forge: the **ship gate + merge policy** is the only merge authority, and a
`human` merge policy refuses an automatic ship decision.
**Consequences:** review costs more (≥2 runs + a judge per review stage) and is slower; verdicts are
audit evidence, not permission. The judge is deterministic today (injectable), so calibration against
real reviewers is a Phase 4 benchmark concern, not a Phase 3a claim.

---

## ADR-016 — Score provenance is mandatory; an uncalibrated judge cannot satisfy the benchmark gate

**Status:** accepted (2026-10-29, Phase 4a)
**Context:** Scores are only useful if they are comparable across time and trustworthy. Judge models
drift, rubrics change, and an LLM judge can silently map an output to a nearby label. Without
provenance a score cannot be re-derived; without calibration a judge is an unvalidated opinion. The
loop also needs a hard cost bound: judge calls are the expensive part of measurement.
**Options:** store only `{label, score}` · store model + version + rubric hash + prompt hash + usage ·
add a human-labelled golden set with an agreement threshold and refuse to certify below N.
**Decision:** every score stores `rubricHash` = sha256(rubric body + label set), `judgeModel`,
`judgeModelVersion`, `promptHash` = sha256(system + user prompt), token usage and cost. The rubric
hash is content-addressed: a body or label change produces a new hash and a new score row, while old
scores keep the hash they were produced with. Deterministic scorers run always and cost nothing; judge
scorers are sampled deterministically by `sha256(runId)` (stable across re-runs), gated by cadence, and
bounded by a per-factory daily cap — reaching the cap yields `skipped` with `budget_exhausted` while
deterministic scoring continues. Calibration is a first-class table: a golden set of hand-labelled
runs is re-judged, and the result reports exact agreement, within-tolerance agreement, a per-label
confusion matrix and a pass/fail verdict. Below the configured minimum size the result is
`insufficient_data`, never a lucky pass. A judge score with no passing calibration for its current
rubric hash + model is marked `uncalibrated: true` and is not benchmark-eligible; the scorers and
metrics responses expose the gate state. The `JudgeClient` boundary has a deterministic `stub` (CI,
tests, smoke) and an `openai` implementation for any OpenAI-compatible endpoint; the real path exists
but is unexercised in CI.
**Consequences:** scores are auditable and re-scorable; a rubric change is detectable instead of
silently mixing incomparable numbers. Calibration becomes a prerequisite for benchmark/autonomy
claims (Phase 4b), and the daily cap bounds spend. Cost: judge scoring needs a golden set before it
can be trusted; judge calls are a network dependency outside CI; calibration sets are small, so
verdicts are only as good as the examples.

---

## ADR-017 — Metrics are derived queries over the read model, not event-sourced counters

**Status:** accepted (2026-10-29, Phase 4a)
**Context:** The console needs throughput, cost per PR, cycle time, time to first human review,
touchpoints per PR, automation % and defect rate. Event-sourced counters drift under retries,
replays and backfills, and a counter is impossible to explain when a number looks wrong. The existing
read model (`runs`, `work_items`, `gate_decisions`, `work_item_events`, `run_permissions`) already
holds the raw facts.
**Options:** increment counters on every event · maintain materialized views · compute at read time
from the read model.
**Decision:** metrics are **derived SQL queries computed at read time**, with an explicit window
(`?window=7d|30d|90d`) echoed in the response. Every metric returns `{value, unit, sampleSize,
definition}`; a metric with no data returns `value: null` plus a `reason`, never zero. Cost is
attributed per stage by the stage-run id convention (`run_<workItemUlid>_<stage>_<attempt>`), and
unattributed cost (chat/ad-hoc runs) is reported separately rather than hidden. Defect rate counts
forge-recorded red checks per PR; human PR comments are only counted when the forge backend persists
them (the fake forge does not). No "savings vs human" estimate is produced. If read-time queries get
slow, materialized views are an implementation detail behind the same response shape.
**Consequences:** numbers are explainable and rebuildable from the read model; replaying or backfilling
cannot corrupt them. Cost: queries scan tables per request, so indexes and later materialization
matter at scale; metric definitions are part of the API/UI contract and must change deliberately.

---

## ADR-018 — A benchmark attestation binds definition commit + configuration hash + calibration

**Status:** accepted (2026-10-29, Phase 4b)
**Context:** The autonomy guardrail (`benchmarkGateRequired`) must be satisfiable by evidence, not by
a declaration. A benchmark result is only comparable if it replays the same tasks at the same pinned
revisions with the same model/harness mix; a result from another version or another matrix must not
unlock autonomy. Judges also drift, so a benchmark scored by an uncalibrated judge is an opinion.
**Options:** gate on "a benchmark ran" · gate on the latest pass rate · bind an attestation to
`(factory, definitionCommit, configHash)` and require `passed && calibrationOk`.
**Decision:** every benchmark run records `definitionCommit` (git SHA) and `configHash` = sha256 over
the normalized full (task × configuration) matrix plus `definitionCommit`. A run that passes its
calibrated pass-rate threshold on the **full matrix** writes one attestation keyed by
`(factory, definitionCommit, configHash)` with `{suite, passRate, calibrationOk, passed, createdAt}`.
The autonomy gate accepts only an attestation whose commit + hash match the running version; otherwise
it refuses with `benchmark_attestation_missing`. Changing a configuration, a task set or the definition
invalidates the attestation (a stale attestation never satisfies the gate). A partial matrix run reports
results but cannot attest. The explicit override `{actor, reason}` from Phase 3a remains as an audited
escape hatch, but it is no longer the only way through.
**Consequences:** autonomy claims are reproducible and version-scoped; a model swap or definition edit
requires a fresh benchmark before lights-off can be re-enabled. Cost: benchmarks are the most expensive
operation in the system, guarded by an estimate + confirmation threshold + hard `maxCostUsd` cap.
Attestations are a read-model projection; the definition stays in git.

---

## ADR-019 — Benchmarks report a Pareto frontier, not a single score

**Status:** accepted (2026-10-29, Phase 4b)
**Context:** Comparing configurations on one blended number hides the trade-off that actually matters:
quality versus cost. A cheap configuration that passes 70% may be the right choice for low-risk work,
while a 95% configuration at 4× the cost may be right for production. Collapsing that into a winner
invites overfitting to the benchmark's task set and hides uncertainty (small sample sizes).
**Options:** one weighted score + ranking · pass rate only · pass rate and cost as a two-axis Pareto
frontier with labels and a recommendation only on dominance.
**Decision:** each configuration reports `passRate`, `weightedScore`, `sampleSize`, `costUsd`, `errors`
and `uncalibrated`; results are rendered as a pass-rate-versus-cost scatter. Non-dominated
configurations form the **Pareto frontier**; labels `highest_performance`, `most_efficient` and
`lowest_cost` are assigned where applicable. A single recommendation is produced only when one
configuration dominates every other one on both axes (or when only one configuration has samples);
otherwise the API says `pareto_frontier` and the human chooses by the axis they care about. Errors and
skipped trials are always reported, and no configuration with zero samples gets a fabricated rate.
**Consequences:** the comparison is honest about trade-offs and small samples; the UI has to explain
three labels instead of one winner. The frontier is recomputed from the persisted trial/result rows, so
a re-run with more samples can move it without rewriting history.

---

## ADR-020 — Improvement authority is a definition field, not a runtime toggle

**Status:** accepted (2026-10-29, Phase 5a)
**Context:** The factory can measure itself (scores, calibration, benchmarks) but the authority to
apply a self-proposed change must be explicit, auditable and changeable per factory. A runtime toggle
stored only in the DB would let an operator widen the blast radius without a diff, and the factory's
own source/gates must never be edited by the loop. The reference product's "self-improvement" panel
implies a setting, but the definition is the source of truth (ADR-003).
**Options:** a DB setting per factory · a global constant · a manifest field changed through the
definition path.
**Decision:** `improvement.authority` (`propose_only` default, `auto_merge_on_benchmark`, `canary`) is
a `factory.yaml` field validated by the schema (canary requires `canaryPercent` 1–100 and
`rollbackThreshold`; unknown fields fail). Changing it computes a diff, requires an actor + reason +
`confirm: true`, and opens a PR against the definition repo — the console never writes the worktree
(ADR-012). The authority recorded on a proposal at creation governs how *that* proposal lands, so a
change takes effect for proposals created afterwards. Proposals are file-scoped to
`agents/*/agent.md`, `skills/*`, `routing.yaml`, `scorers/*`, `automations/*`; anything else is
rejected with `edit_out_of_scope` and recorded.
**Consequences:** every autonomy widening is a reviewable git change with provenance; no hidden
switch. Cost: changing authority is slower than a toggle (PR + merge), and the UI has to explain the
diff. Canary is accepted as a level; its rollout mechanics are ADR-021.

---

## ADR-021 — Canary routing uses a deterministic hash at work-item creation (Phase 5b)

**Status:** accepted, implemented (2026-10-29, Phase 5b)
**Context:** A canary must route a configured percentage of *new* work to a candidate version and
compare it with the stable version over an observation window, with automatic rollback on regression.
Random assignment would make runs irreproducible and could split one work item's stages across
versions; a shared mutable counter would drift under retries and replays.
**Options:** random assignment per stage · a database counter · a deterministic hash of the work-item
id at creation.
**Decision:** a work item is assigned to stable or candidate exactly once, at creation, by
`sha256(workItemId) % 100 < canaryPercent`; the assignment (`definition_version` +
`canary_rollout_id`) is persisted with the item so every stage of that item runs the same version.
Only one rollout per factory may be in flight (`pending` or `active`); a second start is refused with
`canary_active`. The candidate version is published by `CanaryWorkflow`: the composed definition is
materialised under `runs/canary/<rolloutId>/definition` (writable runs dir, ADR-012), committed on a
`canary/<rolloutId>` branch and opened as a draft PR on the definition repo; candidate items pin the
candidate commit and run from the materialised tree, stable items pin the current definition commit.
The observation window is a durable Temporal timer; metrics compare pass rate and incident
(error/cancelled run) rate per commit over the window. A regression beyond `rollbackThreshold` rolls
back automatically; otherwise the window ending promotes by merging the candidate PR. Manual promote
and rollback are synchronous in the read model (routing stops matching the active rollout at once) and
wake the workflow with a Signal. `canary.started`, `canary.promoted` and `canary.rolled_back` are
append-only, deduped events carrying the reason and the evidence snapshot; the previous version stays
recorded on the rollout for rollback.
**Consequences:** routing is reproducible and testable without randomness; a work item never straddles
versions. Cost: the assignment must be stored and honoured by every dispatch path, the candidate tree
must be materialised for every rollout, and promotion merges the definition repo but does not rewrite
the local checkout — the next checkout/deploy picks up the merged version. A rollout that cannot
publish is recorded `unavailable` and never routes work.

---

## ADR-022 — The merge queue owns merges; no stage writes the default branch

**Status:** accepted, implemented (2026-10-29, Phase 3b)
**Context:** Phase 3a let the `ship` stage merge a pull request as soon as its own checks were
green. A PR can be green alone and red in combination (semantic conflict), and concurrent
merges race each other. The proposal requires that agents never push to `main` and that
multiple PRs land safely, with bisect and revert.
**Options:** keep the stage-level merge + rely on branch protection · GitHub auto-merge ·
a queue owned by our orchestration.
**Decision:** when a factory's GitHub integration declares `mergeQueue` (or a work item is
created with `mergeQueue: true`), the `ship` stage opens the PR and **enqueues** it; nothing in
the loop merges. `MergeQueueWorkflow` is one durable workflow per factory
(`merge-queue-<factory>`, `USE_EXISTING` on a second start), so at most one batch is in flight
(a unique partial index enforces it in Postgres too). A batch takes the oldest `batchSize`
(2) queued PRs and runs as a **merge train**: each PR is squash-merged, then the merged stack
is gated at the new head against required checks. Green keeps the merge; red reverts *just
that merge* (one revert commit) and marks the PR `needs_human` with the failing checks; the
rest of the batch still lands. A stack that never reports within `MERGE_CHECKS_TIMEOUT_MS`
fails `checks_timeout` and the whole batch is reverted (nothing merges). A human revert runs
as a one-shot `MergeRevertWorkflow` in the worker (the forge lives there) and is audited with
actor + reason (`merge.reverted`). The queue idempotency key is the branch
(`factory/<workItemId>`), not the PR number, so a reset forge cannot dedupe a fresh PR against
a stale merged row.
**Consequences:** merging is slower (serialized, gated) but safe; agents cannot push to the
default branch, and every merge/revert/bisect is an append-only `merge_events` row. Cost: a
merged PR cannot be merged twice, which is why bisect is a merge train rather than
"revert the batch and re-merge" — a requeued PR would need a new PR. The loop's Phase-3a
behaviour stays the default for factories that do not opt in, so existing flows and tests are
unchanged.

---

## ADR-023 — Webhooks are untrusted input by default

**Status:** accepted, implemented (2026-10-29, Phase 3b)
**Context:** Work now enters the factory from GitHub events. A webhook endpoint is
internet-facing: anyone can POST, redeliver, spoof a sender or embed instructions in an issue
body that an agent might follow. The payload is data, never a command.
**Options:** trust the network (GitHub only) · verify a shared secret · a GitHub App with
per-installation verification.
**Decision:** `POST /webhooks/:provider` verifies `X-Hub-Signature-256` (HMAC-SHA256, constant
time) against the secret referenced by the integration (`webhookSecretRef`, resolved from the
environment at request time; values never stored or logged) **before parsing**. A missing or
mismatched signature is rejected with `invalid_signature` (401) and no work item is created;
the rejection is recorded. Bodies above `WEBHOOK_MAX_BYTES` are rejected with
`payload_too_large` (413) before parsing. `X-GitHub-Delivery` is the idempotency key: a
redelivery is acknowledged and ignored (`duplicate_delivery`). Bot senders (`type: Bot` or
`[bot]` logins) are skipped by default (`skip_bots: all`), and the skip is recorded. Repository,
event, label and branch filters decide whether work is created; a non-matching event is
recorded with its reason (`repo_not_configured`, `event_not_configured`, `label_mismatch`,
`branch_mismatch`, `action_not_configured`, `no_matching_filter`) and ignored. Payload text
reaches an agent only inside an `[UNTRUSTED WEBHOOK DATA …]` frame, and `sourceRef.untrusted`
is `true` on the work item. When several factories watch the same repository the lowest
factory name wins, deterministically.
**Consequences:** spoofed and replayed deliveries are cheap to reject and fully audited
(`webhook_deliveries`). Cost: every integration must reference a webhook secret, and the
console has to show a secret *name* plus `configured: true/false` rather than the value. A
GitHub App installation flow (short-lived tokens, per-installation signatures) can replace the
PAT/secret pair behind the same interface.

---

## ADR-024 — Rebuild is replay, not repair

**Status:** accepted, implemented (2026-10-30, harden-runtime)
**Context:** Postgres is a projection of Temporal execution; the canonical per-run log is
`runs/<runId>/events.jsonl`. A drifted projection (a lost write, a restored database, a
schema experiment) had no recovery path short of deleting rows by hand.
**Options:** treat Postgres as the source of truth and back it up · regenerate rows from
Temporal history · replay the canonical JSONL log.
**Decision:** `factory rebuild --from runs/ [--dry-run]` reads every `events.jsonl`, validates
the sequence (it must start at 1 and be contiguous), and replays the logs in `(runId, seq)`
order. Runs, the boundary steps the workflow always writes (`persist-run`, `finish-run`) and
events are upserted idempotently; a second run reports no changes. Divergent rows are
overwritten from the log (the log wins) and reported. Rows that exist in Postgres but not in
the log are reported as `orphaned` and **never deleted** — a run whose directory was removed
is not silently resurrected or erased. A gap or duplicate `seq` fails the whole rebuild with
`event_log_corrupt` naming the run and sequence before any write. `--dry-run` reports the same
diff and writes nothing. The log does not carry the run's factory/definition commit (those
are API/Temporal inputs, not harness events): a run row that must be inserted inherits them
from the linked work item when the id encodes one, otherwise records `unknown` rather than
inventing a value.
**Consequences:** recovery is a command, and the diff is auditable. Cost: coarse steps other
than the two boundaries are not reconstructable from the log and stay reported as orphaned;
the rebuild does not repair Temporal history, only the read model.

---

## ADR-025 — sandbox-exec is an opt-in jail for the local runner

**Status:** accepted, implemented (2026-10-30, harden-runtime)
**Context:** the `local-process` runner executes the harness on the host with only env
filtering; the docker backend is the real isolation boundary, but cheap dev/CI runs use the
local one. macOS still ships `sandbox-exec`, which is deprecated but functional.
**Options:** leave the local backend unconfined · require Docker everywhere · generate an
SBPL profile for `sandbox-exec` behind a flag.
**Decision:** `RUNNER_SANDBOX=exec` makes the local backend run the harness (and its exec
commands) under a generated profile: `(deny default)`, reads allowed for system paths and the
workspace, writes allowed only to the workspace, the run directory and `/private/tmp`
(plus the `/dev` character devices), and `network*` denied unless the stage/factory grants
`networkPolicy: allowed`. A host without a sandbox backend (non-macOS, or no
`/usr/bin/sandbox-exec`) runs unconfined and records `runner.sandbox_unavailable` on the
runner step with the platform and reason. The default stays `none`, so existing behaviour is
unchanged.
**Consequences:** cheap runs can be confined without Docker; escapes fail at the OS level and
surface as tool errors, not crashed runs. Cost: sandbox-exec is deprecated (a replacement will
sit behind the same flag), the profile is macOS-only, and secrets still reach the process by
name — the sandbox is a filesystem/network boundary, not a credential boundary.

---

## ADR-026 — Secrets are names, never values

**Status:** accepted, implemented (2026-10-30, add-secrets-and-mcp)
**Context:** definitions already referenced secrets by name (ADR-011/ADR-023) but there was no
registry, no way to tell whether a referenced name resolves, and no audit of which runs used it. A
registry that stores values would become a second credential store with its own rotation, backup and
access story — exactly the surface the factory is trying to avoid.
**Options:** store encrypted values and return them masked · store metadata only and verify presence ·
keep names implicit in definitions with no registry.
**Decision:** `secrets` stores `{name, provider, scope, description, lastRotatedAt}` and nothing else.
A request carrying a `value` field is refused with `secret_value_rejected` *before* any query, and no
API projection ever includes a value (not even masked). Presence is checked through the env provider
at read time and reported as `resolved`/`unresolved`; a missing value registers fine and is surfaced,
not blocked. Usage is audited by **name**: the lease activity records the names a run resolved in
`run_secrets` (idempotent per `(runId, name)`) and increments `secret_usage` only for names that
actually resolved. Deleting a name still referenced by a definition is refused with `secret_in_use`
naming the resources — git stays the source of truth, so the guard reads definitions, not rows.
**Consequences:** no credential can leak from the registry because it never holds one, and rotation
is a metadata bump plus an out-of-band value change. Cost: the registry verifies *presence*, not
correctness — a typo in the value is only caught by the first real run (the UI says so), and a
managed secret provider (Vault/Supabase) needs a resolver behind the same `provider` field.

---

## ADR-027 — MCP permissions are per-agent globs

**Status:** accepted, implemented (2026-10-30, add-secrets-and-mcp)
**Context:** opencode supports MCP servers globally and per-agent tool globs; the factory needs
several agents with different tool surfaces, and a global "enable everything" default would give the
review agent the same write-capable tools as the implementer.
**Options:** enable every declared server for every agent · a separate permission file per harness ·
declare bindings on the agent and emit explicit allow/deny globs per agent.
**Decision:** a server is declared once on the factory (`mcp.servers`, transport + credential
*references*) and bound on the agent (`agents/<name>/agent.md` → `mcp: [server]`). The orchestrator
resolves the wiring from the definition the run is pinned to and hands the adapter only the bound
servers plus a permission map that states **both** sides: `"<server>*": "allow"` for each bound
server and `"<server>*": "deny"` for every declared-but-unlisted server. opencode merges agent
permissions over the global config, so the same globs are repeated on the agent override (the
explicit source of truth). An agent that declares no `mcp` gets no servers and an explicit deny for
every declared one — the resolved config says so rather than relying on a harness default. Harnesses
without MCP support receive the same wiring as canonical capability flags (`{supported: false, mode:
'recorded', servers, permissions}`), recorded on the session handle, never silently dropped.
Credentials reach the harness as `{env:NAME}` templates: the adapter payload contains names and globs
only, and a contract test asserts a value set in the environment never appears in it.
**Consequences:** the tool surface is declared in git and reviewable per agent, and an unbound agent
cannot reach a server by accident. Cost: globs are opencode-specific, so another harness only records
the intent (best effort) until it grows an equivalent; and adding a server is a two-file edit
(factory + agent) before it can be registered and tested.

---

## ADR-028 — Models are configuration references, resolved from the environment

**Status:** accepted, implemented (2026-10-30, fix-ui-audit-and-model-config)
**Context:** the example definitions hardcoded `openai/gpt-5`, a model that exists on one
vendor's account and not on the operator's LiteLLM proxy (which serves `best_llm`). A model
name is 12-factor configuration: baking it into a definition makes the definition portable
in schema but not in practice, and every operator has to edit git before the first run.
**Options:** hardcode the operator's model · add a per-provider model mapping file · allow an
environment reference on the existing `model` field.
**Decision:** `model` (and `harness.model`) accepts either a literal or `env:[A-Z_][A-Z0-9_]*`.
An invalid `env:` name is `invalid_value` at validation time. Resolution happens at load/run
time: the resolved config reports `{ref, value, source: literal|env}`, an unset variable is a
non-fatal warning (`model_env_unresolved`) so a fresh checkout still validates, and run
creation refuses an unresolved model with `model_unresolved` rather than sending the literal
`env:...` string upstream. The fake harness needs no model and falls back to
`fake/fake-model`. Example factories use `env:FACTORY_MODEL` (foreman/spec/implement),
`env:FACTORY_SMALL_MODEL` (triage/verify) and `env:FACTORY_REVIEW_MODEL` (review); `.env`
supplies the operator's values. The chat composer's default comes from the API's resolved
factory default, never a literal.
**Consequences:** the same definition runs against OpenAI, LiteLLM, or a local proxy by
changing environment, and the console shows the resolved value rather than the reference.
Cost: a run can fail late if the worker's environment differs from the API's (the refusal
names the variable), and benchmark suite configuration pins remain literals because a
benchmark compares named models.

---

## ADR-029 — Integration tests use a separate database

**Status:** accepted, implemented (2026-10-30, fix-ui-audit-and-model-config)
**Context:** the integration suites and the compose smoke/e2e flows shared the `factory`
database. Smoke/e2e rows, nightly schedule syncs and demo proposals accumulated in the same
tables the tests queried, so a test could observe another flow's residue and a failed run
could leave parked work items behind.
**Options:** truncate tables before every suite · give tests their own schema · give tests
their own database.
**Decision:** integration suites default to `factory_test`, created by
`scripts/postgres-init.sql` when the compose Postgres volume is first initialised (an
existing volume needs `create database factory_test owner factory` once). A Bun test preload
(`scripts/test-preload.ts`) supplies that default when `DATABASE_URL` is absent, so
`RUN_INTEGRATION=1` alone is enough; an explicit URL still wins. `scripts/smoke.sh` prints the
database it targets and, on exit, pauses the nightly schedule it synced and deletes the
throwaway secret it registered. `scripts/reset-dev.sh` removes smoke/e2e/demo rows from the
demo database and refuses without `--yes`.
**Consequences:** a test run cannot corrupt demo data, and a failed smoke leaves no nightly
schedule firing work items. Cost: a fresh dev volume needs the init SQL (or one manual
`create database`) before integration tests run, and reset-dev is a destructive command that
must stay explicit.

---

## ADR-030 — Path-versioned API with an OpenAPI document as the source of truth

**Status:** accepted, implemented (2026-10-31, add-api-v1-and-help-scope)
**Context:** the HTTP surface grew phase by phase with no version marker and no document. Every
resource (`/runs`, `/work-items`, `/secrets`, `/webhooks/*`, …) sat at the root, so an
incompatible change would silently break the console's server fetches, the smoke scripts and
the copy-paste examples in help and docs. Nothing inside the product described the API, and
nothing enforced that a new route was documented.
**Options:** header-based versioning (`Accept: application/vnd.factory.v2+json`) · a
`?version=` query parameter · a path prefix `/api/v1` · stay unversioned and rely on an
additive-only rule.
**Decision:** one **path prefix**. Every public resource lives under `/api/v1`, applied by a
single constant (`API_PREFIX` in `apps/web/src/lib/api.ts` and the equivalent on the API
side); `GET /health` stays unversioned for probes, and `GET /api/v1/health` serves the same
check to versioned clients. A breaking change — a removed/renamed field, an incompatible
response shape, a newly required parameter — bumps the prefix, and the old prefix keeps
serving until it is removed deliberately. Additive changes stay in `v1`.
`apps/api/openapi.json` (OpenAPI 3.1) is the **source of truth**: it is served at
`GET /api/v1/openapi.json`, and a contract test compares the registered route table with the
document, failing in both directions with method + path. The console renders `/help/api`
from that document (through the web client, so the prefix stays server-side) instead of a
second hand-written list, and links to it for Swagger UI/Postman. Browser-facing same-origin
route handlers stay under `/api/*`; `apiUrl()` applies `/api/v1` only when talking to the
backend, so the two prefixes cannot be confused.
**Consequences:** the version is visible, cacheable and directly consumable by standard
tooling, and the document cannot drift from the routes without a red test. Cost: a version
bump is mechanical but wide (every caller, smoke script and help example), a route change
must edit `openapi.json` in the same commit, and a browser-facing handler cannot live at
`/api/v1/...` without colliding with the backend convention.

---

## ADR-031 — Executable API explorer through a same-origin catch-all proxy

**Status:** accepted, implemented (2026-10-31, add-live-api-explorer)
**Context:** `/help/api` rendered the OpenAPI document but could not execute it. Swagger UI's
"Try it out" runs in the browser, and the document declares `http://localhost:8080` as its
server — a cross-origin call that the browser blocks. Two options were on the table: enable CORS
on the API, or keep every request on the console origin and proxy it server-side.
**Options:** permissive CORS on `apps/api` · a browser-side rewrite to `/api/v1/...` plus a
catch-all route handler · a separate explorer service.
**Decision:** a **catch-all same-origin proxy**. `apps/web/src/app/api/v1/[...path]/route.ts`
forwards every method to `${API_BASE_URL}/api/v1/<path>` with query, body and headers, returns
status/content-type/body unchanged, streams the response (SSE stays incremental) and drops
hop-by-hop headers in both directions. Swagger UI itself is client-only
(`dynamic(..., { ssr: false })`) and rewrites the spec's absolute server URL to the console
origin through `requestInterceptor`; the server-rendered reference stays below as the no-JS
fallback. Because `swagger-ui-react`'s native `tree-sitter` transitive dependencies cannot build
in `oven/bun` (no Python, no libstdc++ for the prebuilds), the root `package.json` sets
`"trustedDependencies": []` so install-time lifecycle scripts are blocked — nothing in the repo
needs them, and the explorer uses Swagger UI's prebuilt browser bundle.
**Consequences:** no CORS surface on the API, one origin for the browser, and the explorer
executes exactly what the served document declares. Cost: the proxy accepts every method and
path under `/api/v1`, so it must stay a transparent forwarder (no console-side auth or
filtering), and a new backend route is reachable through the console the moment it is served.
Blocking dependency scripts means a future package that genuinely needs a postinstall must be
added to `trustedDependencies` deliberately.

---

## ADR-032 — The factory owns a local forge; identity is asserted by the console proxy

**Status:** accepted, implemented (2026-11-01, add-forgejo)
**Context:** Every factory PR was recorded against the fake backend, so links pointed at
`https://forge.local/...` and resolved nowhere. The factory needs a repository backend the
operator can actually open, and the identity design must not paint itself into a corner for
multi-user (Phase 6). The console has no auth yet, so any identity story is local/single-user
until then.
**Options:** keep the fake backend and rewrite links · point at public GitHub (needs an App,
internet, credentials) · run a self-hosted forge and serve it from the console origin · run a
separate reverse proxy in front of the forge.
**Decision:** a **Forgejo** service (pinned `codeberg.org/forgejo/forgejo:17.0.1`) owns the
forge, enabled by default, with its own database and volume. It is hosted on a **subpath**:
`ROOT_URL=http://localhost:3000/extras/forgejo/` and `STATIC_URL_PREFIX=/extras/forgejo`, so
every link and asset it generates stays on the console origin. The console serves that prefix
from a catch-all route handler (`apps/web/src/app/extras/forgejo/[[...path]]/route.ts`) that
strips the prefix, streams the request/response (git-over-HTTP included) and injects the
trusted `X-WebAuth-User` header; Forgejo runs `ENABLE_REVERSE_PROXY_AUTHENTICATION` with
`REVERSE_PROXY_AUTHENTICATION_USER=X-WebAuth-User`. A plain Next rewrite cannot add a request
header, which is why the proxy is a handler rather than a rewrite. The forge has **no
published host port**: it is reachable only from the compose network, so the header cannot be
spoofed from a browser (`REVERSE_PROXY_TRUSTED_PROXIES=*` is acceptable only because of that).
This is explicitly **single-user local mode**: the console asserts the seeded admin for every
request and says so in Settings and Help. **Multi-user (documented, not built):** Phase 6
console auth makes the proxy assert the signed-in user, and Forgejo OIDC group mappings place
each user in a per-user organization/team so users only see their own projects. Keycloak is
one option, not a requirement — Forgejo is itself an OAuth2 provider and any OIDC IdP fits.
The `CodeForge` GitHub client speaks the **Gitea-compatible dialect** when
`GITHUB_API_BASE_URL` is not `api.github.com`, behind the same contract: refs are read from
`git/refs`, branches are created with `POST /branches`, commits are written through the
contents API (Gitea has no write blob/tree/commit endpoints), checks come from commit
statuses (an empty status set is green — a forge with no CI has nothing red), merges use
`POST .../merge` with `Do`, and revert restores the target tree file by file. Which backend a
factory uses is decided by its stored integration: enabled + not a dry run + a secret that
resolves ⇒ the real forge; anything else ⇒ the fake backend, so smoke and CI stay
credential-free (`CODE_FORGE` overrides both).
**Consequences:** PR URLs resolve from the operator's laptop and `git clone
http://localhost:3000/extras/forgejo/<org>/<repo>.git` works through the console. SSH and
websockets are out of scope in v1. Cost: the proxy is a security-relevant hop (it must keep
asserting the header and must never forward a browser-supplied one), git pushes travel through
Next (a dedicated proxy can replace it later without changing URLs), and the Gitea dialect
needs maintenance as Forgejo's API drifts — the shared contract suite plus a live check
against a real instance are the guard.

## ADR-033 — MIT license with an attribution request; README is the public front door

**Status:** accepted (2026-11-01). **Context:** the project is being published publicly on
GitHub. MIT requires preserving the copyright and license notice; it does not require a
credit beyond that. The author wants a visible reference back to the original creator without
making the license non-standard or legally ambiguous.
**Decision:** ship the standard MIT text in `LICENSE` with `Copyright (c) 2026 Nick Kutovyy`,
and add a `NOTICE` that *requests* attribution ("credit Nick Kutovyy" on use, fork or
redistribution) while stating explicitly that it is not an additional license condition.
`README.md` follows the structure of a mature open-source project (header, links, badges,
introduction, features, getting started, security, contributing, creator, license) and keeps
a Creator/attribution section. `AGENTS.md` requires README updates in the same change as any
feature or install change. `SECURITY.md`, `CONTRIBUTING.md` and `CODE_OF_CONDUCT.md` are part
of the public surface.
**Consequences:** the license stays MIT-compatible and GitHub-detectable; attribution is a
social request rather than a restriction, so downstream use remains unencumbered. The README
becomes a maintained artifact, not a one-off.

## ADR-034 — Forge transport: SSH on the default stack, websockets as an opt-in proxy mode

**Status:** accepted, implemented (2026-11-01, polish-forge-and-public)
**Context:** ADR-032 shipped the forge behind the console's same-origin proxy: HTTP works, but
git over SSH is impossible through a route handler and websocket upgrades cannot be performed
by one either. Operators pushing real branches want `git push` over SSH, and Forgejo's live UI
uses websockets.
**Options:** keep HTTP-only · add SSH to the default stack and websockets behind an optional
proxy · make the proxy the only mode (single origin on :3001) · run a proxy in front of
everything.
**Decision:** SSH is **additive on the default stack**: Forgejo's built-in SSH server runs on
`:22` inside the container, published as `2222:22`, with `SSH_PORT=2222`, `SSH_DOMAIN=localhost`
so clone URLs are `ssh://git@localhost:2222/<org>/<repo>.git`. Host keys persist under
`/data/gitea/ssh` in `forgejo-data`. The image also ships an OpenSSH daemon as an s6 service on
`:22`, which collides with the built-in server, so that service directory is masked with a
`tmpfs` mount — one SSH server, one owner of the port. Keys are not seeded: the operator adds
one in Forgejo → Settings → SSH keys. Websockets are an **opt-in mode**: `compose.proxy.yaml`
adds Caddy on `:3001`, points `ROOT_URL` at `http://localhost:3001/` with an empty
`STATIC_URL_PREFIX`, and reverse-proxies everything (upgrades included). Auth is preserved by a
new `GET /api/v1/auth/forge-identity` route: a signed-in session answers `200` with
`X-WebAuth-User` (401 otherwise), and Caddy's `forward_auth` copies that header onto the
proxied request, so the forge keeps auto-login and the browser still cannot spoof the header.
The default single-origin setup (`:3000`, `/extras/forgejo`) is unchanged.
**Consequences:** `git clone`/`push` work over SSH without touching the console proxy, and
websockets are available where they matter without making a proxy mandatory. Costs: the host
publishes a port (SSH authenticates by key, not by the trusted header, so the spoofing argument
of ADR-032 still holds), the `tmpfs` mask is an image-specific workaround that must be revisited
if Forgejo changes its s6 layout, and in proxy mode the forge's own links leave the
`/extras/forgejo` subpath, so the console subpath proxy is not the primary path there
(documented in README/HANDOVER/help).

## ADR-035 — Console auth: hashed opaque sessions, env bootstrap, per-user scope

**Status:** accepted (2026-11-01). **Context:** the console and API were unauthenticated, the
Users page was a stub, and the forge proxy asserted one seeded admin for every visitor.
**Decision:** add `users` + `sessions` (migration 016). Passwords are argon2id via
`Bun.password`; sessions are 32-byte opaque tokens stored only as SHA-256 hashes, carried in
an HttpOnly `SameSite=Lax` cookie with a 7-day sliding expiry. `AUTH_REQUIRED` is the single
switch (off for unit/integration tests and local dev, on in compose); public routes are
`/health`, `/auth/login`, `/openapi.json`. The first admin is bootstrapped from
`FACTORY_ADMIN_EMAIL`/`FACTORY_ADMIN_PASSWORD` (random one-time password if unset); compose
ships documented local-development credentials. Roles are `admin` (all work, user management)
and `member` (only rows they created). Work items and chat runs carry `created_by`; stage runs
inherit their item's owner. The console forwards the session cookie server-side and copies
`Set-Cookie` through its proxy. The Forgejo proxy resolves `/auth/me` and asserts the user's
username; a best-effort personal org `u-<username>` is created on login.
**Consequences:** a database leak does not yield live sessions; auth-off keeps the old
single-user behaviour. OIDC/IdP and group→org mappings are deferred to Phase 6c (the
`FORGEJO_OIDC_GROUP_MAP` contract is reserved), and compose credentials must be rotated before
exposing the console.

## ADR-036 — Agent verdicts: JSON first, textual fallback, policy per factory

**Status:** accepted (2026-11-01). **Context:** agent gates approved whenever a stage run ended
`ok`; a reviewer that wrote “FAIL” still passed, which is unsafe for lights-off.
**Decision:** agent-gated stage prompts ask for a final fenced JSON block
`{"verdict":"approve|request_changes|reject","summary":…,"findings":[…]}`. The parser takes
the last structured block, accepts explicit textual signals (`VERDICT: FAIL`, a `FAIL` line,
`REQUEST_CHANGES`) as a fallback, and reports `structured | textual | none`. The factory field
`agentVerdict` is `advisory` (default: unknown → approve, preserving old behaviour) or
`required` (unknown → request_changes). `request_changes` feeds the existing loop/escalation
path; `reject` rejects. The parsed verdict (`decision`, `source`, `summary`, `findings`) is
stored on `gate_decisions.verdict` and surfaced in the inbox/API.
**Consequences:** a lights-off factory can make reviewer agents authoritative without a human,
while existing factories keep working until they opt in. A textual FAIL can no longer be
silently ignored.

## ADR-037 — Factory identity: committed `fac_` id, owner-scoped path, nested URLs

**Status:** accepted (2026-11-02). **Context:** factory identity was the global directory name; every URL was
`/factories/<name>/…`, the API was name-based, and two users could not own the same factory name. A member who
guessed a name could reach another user's factory pages unless every route was owner-checked.
**Decision:** each definition carries a committed `id: fac_<ulid>`. A `factories` registry maps id → owner, name,
key, path and alias. New factories live at `factories/<owner>/<name>`; legacy top-level directories stay in place
as admin-owned for compatibility. The internal DB `factory` text is the unique key (`owner/name` or legacy name);
work items and runs also carry `factory_id`. All factory resources are addressed by the opaque id:
`/factories/<id>/…` and `/api/v1/factories/:factoryId/…`, with work items and runs nested under the factory. The
old name/global routes are removed (no aliases or redirects). Members resolve only factories they own; admins
resolve all; anything else is 404. New factories default `repositories.owner` to `u-<owner>`; legacy factories keep
their declared owner.
**Consequences:** factory names can repeat per user, URLs are unguessable, renames do not break links, and a
database rebuild can recover ids from git. Costs: a breaking `/api/v1` shape (ADR-038), a registry/backfill
migration, and the CLI/console/OpenAPI/smoke/E2E all move together.

## ADR-038 — Factory purge v2; breaking nested API stays under `/api/v1`

**Status:** accepted (2026-11-02). **Context:** `delete-factory` silently skipped the DB purge when
`DATABASE_URL` was unset, paused Temporal schedules without deleting them, never terminated workflows and left
run directories; a reused factory name then showed old data.
**Decision:** purge is an API operation (`DELETE /api/v1/factories/:factoryId`, owner/admin). It fails closed if
DB/Temporal are unavailable, refuses active work unless forced, deletes all factory-scoped rows in one verified
transaction, deletes Temporal schedules, terminates running workflows and removes `runs/<id>/`. Git history and
the forge repository/PRs are kept by default. The CLI authenticates, resolves the id and calls the endpoint. The
nested-only API shape is a deliberate exception to the ADR-030 prefix-bump rule: it ships under `/api/v1` with
all clients updated in the same change, rather than maintaining a second version.
**Consequences:** deletion cannot silently leave rows behind; closed Temporal histories remain until retention;
the API break is recorded here and must be called out in release notes.

## ADR-039 — One factory path for every factory-scoped resource

**Status:** accepted (2026-11-02). **Context:** after the factory identity change, most resources were nested under
`/api/v1/factories/:factoryId/…`, but scores, calibration, scoring, benchmark/improvement detail, proposals,
lessons and webhook deliveries still used global paths with `?factory=`. The console also had global
`/scores/[id]` and `/mcps` pages.
**Decision:** every factory-scoped API resource is addressed through `/api/v1/factories/:factoryId/…`; no
factory query parameter remains. Work-item/run creation takes the factory from the path. Browser factory-scoped
pages live at `/factories/<id>/…`; only `/factories` (list), `/inbox` (cross-factory queue), `/chat`, `/secrets`,
`/users` and `/help` stay global. The shape is rewritten in place in `/api/v1` (a second explicit exception to the
ADR-030 prefix-bump rule), with all clients updated in the same change. No DB migration is needed.
**Consequences:** one predictable path shape, no factory query leakage in logs/links, and nested browser parity.
Cost: another breaking v1 rewrite; release notes must call it out and all API clients/smoke/E2E move together.

## ADR-040 — Forge PRs contain applied files, not patch artifacts

**Status:** accepted (2026-11-02). **Context:** `forgeOpenPullRequest` committed a single
`changes/<workItemId>.patch` file containing the implement diff instead of applying it. Forgejo PRs therefore
showed only that patch file (plus seeded README/probe files), while QA passed because it tested the runner
workspace, not the PR branch.
**Decision:** opening a factory PR checks out the new branch, applies `patch.diff` to a temporary copy of the base
snapshot with `git apply`, and commits the resulting add/modify/delete `FileChange[]`. A missing or empty patch
fails with `patch_missing`; an unapplicable patch fails with `patch_apply_failed`; binary patches are rejected
because the forge file API is text-only. The `.patch` artifact is never committed. The Forgejo bootstrap resolves
the factory id and posts the integration to `/api/v1/factories/:factoryId/integrations/github`.
**Consequences:** PRs and the default branch contain the real web code, and a PR cannot silently degrade into a
patch-only artifact. QA remains workspace-based, but a dedicated integration test asserts the PR branch files.

## ADR-041 — Validation contracts are persisted work-item artifacts

**Status:** accepted (2026-11-03). **Context:** a work item had free-text scope and a Playwright QA run, but no
machine-checkable definition of what “verified” meant. A QA agent could report success without covering the
acceptance criterion, and a human could approve a verify gate with no evidence.
**Decision:** a work item receives a deterministic validation contract at creation, persisted in
`work_items.input.validationContract`. The contract carries `id`, `title`, `tier`, `required`, `evidence` and an
optional command per check; tiers are `unit`, `component`, `integration`, `e2e` and `manual`. Checks come from the
factory's optional `validation` block or are inferred from repository scripts; a manual acceptance check is always
added. The verify stage receives a fenced-JSON evidence instruction; agent evidence and forge check results are
projected into `pass | fail | missing`. When `validation.enforce` is true, a verify gate cannot approve while a
required check is missing: a human approval is refused with `validation_incomplete`, an agent gate becomes
`request_changes`. Enforcement defaults to off so existing factories keep their current loop.
**Consequences:** “verified” becomes an explicit contract rather than a prose claim; QA can cover the QA pyramid
without a new agent; factories opt into stricter gates. The contract is additive to the work-item read model and
does not require a DB migration.

## ADR-042 — Readiness is deterministic, advisory by default, opt-in as an autonomy gate

**Status:** accepted (2026-11-03). **Context:** autonomy could be enabled without evidence that the repository or
the factory definition was ready for unattended work. A model-based readiness judgement would be another
non-deterministic gate on top of the benchmark attestation.
**Decision:** `scanReadiness` computes a 0–100 score from observable files and definition fields only: repository
style, build, tests, typecheck, docs, dev environment, observability, security and task discovery; factory QA
agent, two reviewers, gates, merge policy, required verdicts, scorers/benchmarks, secrets and MCP. Status is
`ready` ≥ threshold (default 80), `warn` ≥ threshold (default 60), otherwise `not_ready`. Every check carries
evidence and a remediation hint. Readiness is advisory by default; `readiness.enforceAutonomy: true` refuses
autonomy below `ready` with `readiness_not_ready` unless an explicit `{actor, reason}` override is recorded.
**Consequences:** readiness is inspectable and reproducible, not a model opinion. The scan targets the local
checkout (`REPO_ROOT`); a target-repo checkout is a later runner/forge concern, and the report names the root it
scanned so the mismatch is visible.

## ADR-043 — Guard hooks are pure, fail-closed pre-PR checks

**Status:** accepted (2026-11-03). **Context:** agents could prepare a PR containing a protected-branch write, a
path escape, a secret or an oversized change; the forge rejected some of these, but only after a commit/branch
existed, and the failure was not recorded as a factory decision.
**Decision:** `runGuardHooks` runs in `forgeOpenPullRequest` after the patch is applied and before the commit. It
is a pure function over the branch, applied files and the factory's optional `guard` block: protected branch,
path containment (absolute paths, `..`, `.git/`), narrow secret patterns, changed-file and patch-byte limits, and
a binary-file limit. A failure is non-retryable (`guard_failed`) and records `guard.failed`; a pass records
`guard.checked`. No shell command, network call or filesystem write is performed by a hook. The resolved config
and recent results are exposed at `GET /api/v1/factories/{factoryId}/guard-hooks`.
**Consequences:** obvious unsafe PRs fail before a branch is written and leave an audit event; the hooks cannot
execute arbitrary policy code. Secret patterns are deliberately narrow to avoid false positives; a factory can
disable the scan explicitly.

## ADR-044 — Runner cleanup is guaranteed and reconciled by a label-based reaper

**Status:** accepted (2026-11-04). **Context:** 29 detached `factory-runner-*` containers leaked because
`RunWorkflow` awaited `readTerminalState` outside its non-cancellable cleanup scope. A cancellation delivered there
skipped `finishRunActivity` and `killRunner`; lease-time cancellation and worker kills could also leave containers,
and nothing reconciled Docker against the run read model.
**Decision:** all post-run cleanup runs in one `CancellationScope.nonCancellable`, with `killRunner` last and
best-effort. `leaseRunner` heartbeats so cancellation can be observed while Docker is leasing; `killRunner` can
derive the deterministic container name when no lease handle exists. The worker periodically runs a label-based
reaper over `factory.runner`/`factory.run` containers: it removes containers for terminal or missing runs, closed
or missing workflows (after a grace period), and old containers; it marks orphaned `running` runs `error` with
`runner_orphaned`. If Temporal is unreachable, live-looking containers are skipped. `bun run reap:runners` exposes
the same logic with a dry-run default and `--apply`.
**Consequences:** a cancellation or worker crash cannot silently leave a sandbox forever. The reaper is conservative
and DB/Temporal-aware rather than a blanket `docker system prune`; a stale `running` row may briefly exist until the
next reaper pass, and its terminal error is explicit.

## ADR-045 — Roadmap items 6–11: trace scores, routing/budgets, intake, context, governance, surfaces

**Status:** accepted (2026-11-04). **Context:** the factory had scoring, benchmarks, self-improvement,
canary, merge queue, MCP wiring and auth, but no trace-level scoring, runtime routing, spend caps, external
intake, capability discovery, per-action governance or CLI/CI surface.
**Decision:** implement each as a separate OpenSpec change:
(6) deterministic trace evidence + four trace checks feed the existing scorer/proposal path;
(7) an opt-in deterministic `routing.classifier` (cheap/standard/deep) and hard per-run/stage/factory
budgets enforced in the event pump and at creation;
(8) one nested intake endpoint with provider adapters, HMAC verification, delivery dedupe and untrusted
framing;
(9) an opt-in `mcp.discovery` selector plus a persisted `mcp_tools` capability index with discover/promote;
(10) an optional `governance` block (autonomy level, model allowlist, deny/human-required actions) with
`policy` audit steps; SSO/OIDC stays out of scope;
(11) CLI `run`/`intake` surfaces that call the same API/runner path as the console, with Slack/CI reusing
intake.
**Consequences:** the factory can be tuned, capped and audited without adding a second execution path.
Keyword routing/context selection is intentionally explainable and replaceable; budgets are guardrails, not
sandboxes; OIDC/IdP, remote runners, Temporal Cloud and multi-tenant isolation remain Phase 6c blockers.

## ADR-046 — Remote runner control plane + host observability

**Status:** accepted (2026-11-04, Linux/Windows/macOS native agents merged to `main`; archived as
`2026-11-04-add-remote-runners` plus `2026-11-05-add-runner-platforms-and-artifacts`; mTLS certificate issuance,
Windows containers, macOS Tart and service-manager wrappers are follow-ups).
**Context:** local Docker runners work, but remote hosts need UI-driven enrollment, platform-specific
sandboxes and host health visibility. GPUSTACK’s Add Worker flow is the reference: preflight command,
generated install command, agent registration/heartbeat, and local workload spawning.
**Decision:**
- Use a GPUSTACK-style **runner host agent** enrolled from the console: preflight → generated install
  command → agent registers over outbound TLS. One-time enrollment token exchanged for a hashed bearer
  agent token; no long-lived token in the command line. mTLS certificate fingerprinting is reserved for
  hardening.
- Keep **central Temporal** as the durable scheduler. Remote hosts get **no Temporal or Postgres
  access**; the agent is an executor over an agent-initiated control stream.
- Central scheduler selects hosts by platform, pool, labels, tenant and capacity; no match is
  `no_matching_runner`.
- Platform order: Linux Docker first; Windows native process (MSBuild/dotnet) with optional Windows
  containers; macOS native Xcode process with optional Tart VM.
- Host observability is part of the workstream: CPU, RAM, disk/inodes, load, heartbeat, leases; alerts
  with configurable thresholds, dedupe, acknowledge/silence, console inbox + webhook.
- Merged to `main`; archived OpenSpec changes `2026-11-04-add-remote-runners` and
  `2026-11-05-add-runner-platforms-and-artifacts` cover the control plane, host observability, Linux/Windows/macOS
  native agents and RustFS artifact transfer. The agent runs the harness adapter locally and streams
  canonical events back to the central writer; the MVP uses a bearer agent token behind TLS, with mTLS
  certificate fingerprinting reserved for hardening. Artifact blobs upload directly to RustFS through
  short-lived presigned grants; `patch.diff` also stays inline for downstream stages.
**Consequences:** the current security model stays intact (secrets and provider keys central, no DB on
remote hosts), but the runner protocol becomes a network protocol with mTLS, lease TTLs and resumable
event streams. Windows/macOS native runners are weaker isolation than Linux containers and need
dedicated hosts/VMs for untrusted code. Plan: `docs/REMOTE_RUNNERS_PLAN.md`.

## ADR-047 — RustFS as the S3-compatible artifact store for remote runners

**Status:** accepted (2026-11-04; revised 2026-11-05 from MinIO to RustFS).
**Context:** the remote-runner MVP returns only `patch.diff`; other artifact blobs are collected into
a temporary directory on the agent and deleted, so the central run has metadata but no bytes. Review
and verify gates, console inspection, benchmarks and audit need durable evidence. The store must be
reachable from runner hosts over outbound HTTPS, support presigned upload/download and checksums, and
must not require long-lived object-store credentials on hosts. The original choice, MinIO Community
Edition, was archived in 2026, its Docker Hub images were removed, and it no longer receives security
updates; its AGPLv3 licence also complicates redistribution in a bundled product.
**Decision:** use **RustFS** as the default S3-compatible artifact store, accessed through the standard
S3 API. RustFS is Apache-2.0, actively maintained, S3-compatible and ships a MinIO-like console. Compose
runs `rustfs/rustfs` and creates the bucket with a signed `curl` request; the central control plane owns
bucket configuration and credentials, and agents receive short-lived, run-scoped presigned PUT grants
(never long-lived object-store credentials). Store per-tenant/run prefixes, record object key, SHA-256,
size and content type in Postgres, verify checksums before marking artifacts available, and serve
downloads through short-lived presigned GETs or the API. `S3_ENDPOINT` is the agent-facing upload URL;
`S3_PUBLIC_ENDPOINT` is the browser-facing download URL and defaults to it, so a Linux agent can upload
via `host.docker.internal` while the console redirects to `localhost`. Keep storage behind an interface
so S3/R2 can be swapped by configuration.
**Consequences:** RustFS becomes part of the compose/dev stack and a deployment dependency; artifact
transfer stays outbound-only and does not traverse Temporal. Retention/GC, quotas and encryption at
rest become control-plane responsibilities. RustFS is younger than MinIO or Ceph, so pin a version,
run backup/restore and security drills, and validate upgrades before production. Apache-2.0 avoids the
AGPLv3 redistribution obligations that made MinIO unsuitable for a bundled product. The API still serves
presigned downloads after a run-access check.

## ADR-048 — Native Windows and macOS runner backends

**Status:** accepted (2026-11-05, implemented in `2026-11-05-add-runner-platforms-and-artifacts`;
macOS and Linux live verification 2026-11-05).
**Context:** the remote-runner MVP was Linux-only even though the host registry and wire protocol
already carry a `platform` field. Windows and macOS hosts need to execute runs without Docker, and
the agent must keep the same lease/exec/events/artifacts/kill contract.
**Decision:** add native process backends for Windows and macOS on top of the existing local backend.
Windows uses PowerShell for command execution, PowerShell quoting, `taskkill /t /f` for process-tree
termination and CIM/performance counters for host metrics. macOS uses the host shell with optional
`sandbox-exec` confinement, `sysctl`/`ps` for swap and process metrics. `RUNNER_BACKEND` defaults to
`docker` on Linux and `local` on Windows/macOS. Enrollment generates platform-appropriate preflight and
install commands; native runners are documented as weaker isolation than Linux containers.
**Consequences:** Windows/macOS hosts can enroll and run without Docker, but they need dedicated
hosts/users or VMs for untrusted code. Native agents receive the runner `opencode.json` inline through
`OPENCODE_CONFIG_CONTENT` (the Docker image bakes the same file), and macOS `sandbox-exec` leases get a
per-run writable HOME/XDG tree so opencode can keep its session DB and cache inside the jail. Windows
containers, macOS Tart VMs, launchd/Windows service wrappers and live Windows-host verification remain
follow-ups. The protocol and provider-key boundary stay unchanged.

## ADR-049 — Retention, quotas and promotion rewrite the local checkout

**Status:** accepted (2026-11-05, implemented in `2026-11-05-add-retention-quotas-promotion`).
**Context:** run directories, event rows, artifact blobs and canary trees had no lifecycle; spend caps
were lifetime-only with no concurrency bound; and a promoted canary merged the forge repo while the
local checkout stayed on the old definition, so the next run executed stale code.
**Decision:** (1) Retention is conservative and worker-owned: only terminal runs older than
`RETENTION_DAYS`, beyond the newest `RETENTION_KEEP_RUNS` per factory, are removed; pending/running runs
are protected; DB rows are deleted before files/blobs, artifact deletion is best-effort, and the same
core runs from the manual `POST /factories/{id}/runs/gc` route with `dryRun`. (2) `budget` gains
`maxCostUsdPerDay`, `maxCostUsdPerMonth` and `maxConcurrentRuns`; spend windows are calendar windows in
Postgres and admission refuses with `factory_budget_exhausted` or `factory_quota_exhausted`. (3) After a
successful canary merge, promotion rewrites the local factory tree from the candidate and commits it on
the definition repo when the worktree is clean; a dirty/non-git checkout is never overwritten and records
`promotion_pending_deploy`. The optional `deployHook` still runs afterwards.
**Consequences:** evidence has a bounded lifetime and operators get an auditable manual path; quotas are
admission guards, not distributed locks, so concurrent creates can still race (the worker bounds actual
execution); local promotion now depends on a clean git worktree and leaves a local commit, which makes
`definitionDirty` false for the next run. Temporal history retention remains Temporal's responsibility.

## ADR-050 — Missions are a durable parent workflow over work items

**Status:** accepted (2026-11-07, implemented in `add-long-running-missions`; live `hello-nextjs` mission verified).
**Context:** the factory loop is durable and well-suited to one bounded work item, but a multi-feature goal still
requires a human to decompose it, create work items, sequence them and decide when the project is done. External
missions implementations converge on a three-role architecture (orchestrator, workers, validators), a validation
contract written before code, fresh context per feature, and durable state outside the model.
**Decision:** add a mission layer above work items. A mission has a goal, a pinned definition version, a plan with
milestones/features/dependencies, a mission-level validation contract, checkpoints, events, gates, validations and
an optional budget. `MissionWorkflow` is the durable parent: it plans or accepts a plan, waits for plan approval,
runs one feature at a time through the existing `FactoryWorkflow`, validates each milestone with fresh scrutiny and
user-testing validators, creates fix features from actionable findings, and checkpoints after each meaningful state
change. Features are work items that start at `implement`; the plan supplies the spec and acceptance assertions.
Fresh context is rebuilt from the goal, relevant assertions, feature spec and checkpointed shared state, never from
the full mission history. Temporal history is bounded with `continueAsNew` at milestone boundaries and only ids and
indices are carried across. The MVP is sequential; parallel features/worktrees are a later phase.
**Consequences:** missions reuse work items, stage gates, review/verify, forge/merge, scoring, budgets and remote
runners instead of building a second stage engine. Mission data is owner-scoped and factory-purged. The planner is a
boundary (deterministic for tests, OpenAI-compatible when configured); validators are separate agents and never edit
code. Mission validation runs against the integrated forge repository, not the central factory checkout. Mission
spend/run/duration caps are admission guards, not distributed locks. Parallel feature execution, cross-repo missions,
mission templates, mission-level canaries/benchmarks and multi-tenant isolation remain follow-ups.

## ADR-051 — Mission feature lifecycle and full-autonomy plan approval

**Status:** accepted (2026-11-07, implemented in `add-mission-plan-auto-approval` and
`fix-mission-feature-lifecycle`; live `hello-nextjs` mission verified).
**Context:** live missions exposed that a partial feature (for example, "add package.json") could not pass
the factory's whole-app verify gate before the rest of the milestone existed, and that a feature already
satisfied by the integrated forge repo captured an empty patch and failed at PR opening. The planner could
also emit a static-only validation contract for a runnable-site goal, letting a mission pass while the app
build was broken.
**Decision:** mission feature work items run `implement → review → ship`; `verify` belongs to the milestone
validation boundary, where fresh scrutiny and user-testing validators run after all features merge. Mission
features may produce an empty implement patch when the integrated branch already satisfies them: the forge
returns `skipped`, `FactoryWorkflow` records `work_item.no_changes`, and the item is marked done without a
PR. Normal work items still fail `patch_missing` on an empty patch. For runnable-software goals the planner
must include an install/build assertion and an e2e assertion. A mission plan is auto-approved only when
autonomy is enabled and unpaused, the factory declares `autonomyLevel: full`, and the benchmark gate is
satisfied by an attestation or an audited override; every other factory keeps the human plan gate.
**Consequences:** partial features can ship without false QA failures; milestone validation remains the
quality gate. Empty mission features have no PR/review, so milestone validators are the backstop. The live
`hello-nextjs` mission `mis_01M6VSNQ3ZR06P3HBTEV9W40A1` completed with four features, an automatic plan
approval, passing scrutiny build evidence and passing Playwright user-testing evidence (PRs #27–#29).

## ADR-052 — Risk-tiered autonomy, quality assertions and review packets

**Status:** accepted (2026-11-07, implemented in archived `2026-11-07-harden-factory-quality`).
**Context:** a factory-wide `autonomyLevel: full` switch is too coarse. Generation is cheap, but verification
and human comprehension are scarce; test-pass evidence alone can pass while coupling, duplication or
comprehension debt worsens. High-blast-radius changes (auth, billing, migrations, public APIs, security) need
human judgment even when a low-risk loop can run dark. The `hello-nextjs` greenfield mission is evidence for a
small goal, not for long-lived brownfield maintainability.
**Decision:** (1) factories may declare `governance.risk` with `low`/`medium`/`high` tiers, per-tier
`planApproval`/`review`/`merge` policy and `highRiskPaths`. Plans and features carry a derived `riskTier` and
reasons. Auto-approval is limited to low-risk plans under full autonomy with a satisfied benchmark gate;
medium/high plans require a human plan gate. High-risk work items force human review and human ship gates and
never auto-merge. (2) `architecture` and `maintainability` become validation tiers with optional named
thresholds; medium/high-risk runnable plans must include at least one of each, and missing required evidence
blocks verify. (3) mission plans gain optional product review, architecture, program design and vertical-slice
artifacts; features declare a `verticalSlice` and `slice`/`enabler` kind, and a plan must contain at least one
real slice. (4) before a review gate, the orchestrator records a deterministic `review.packet` event (intent,
plan reference, diff stats, assertion evidence, architecture impact, open questions, checklist); high-risk
items use it as the human review surface.
**Consequences:** autonomy is bounded by blast radius and verification capacity, not by a global switch.
Old factories and plans remain valid because the risk block and artifacts are optional and the plan schema
defaults `riskTier` to `low`. The review packet is assembled from stored evidence and diff data, never model
prose, so it is auditable. Human review for high risk reduces throughput by design. The packet is generated at
review-gate time, so verify evidence may arrive after the first packet; the raw diff and events remain the
source of truth. Brownfield maintainability still needs a longitudinal benchmark (P1), not a single greenfield
mission.

## ADR-053 — Slop budgets, proof artifacts and context packs

**Status:** accepted (2026-11-25, implemented in `2026-11-25-add-anti-slop-budgets-and-proof`).
**Context:** the review packet v1 made review auditable but still asked a human to reconstruct intent from a
diff. Production is cheap, review and comprehension are constant-cost, and a large diff can pass every gate.
The factory needed a deterministic way to cap change size, force proof for behavioral claims, give the agent
the repo context a senior engineer would have, and make the packet a decision surface rather than a status card.
**Decision:** (1) factories may declare `quality.slopBudget` with per-risk-tier caps for diff lines, changed
files, new dependencies, duplication delta and complexity delta. Metrics come from the captured patch and
validation evidence; an overage records `slop.measured`/`slop.budget_exceeded`, makes an agent review gate
resolve `request_changes`, and requires an explicit human waiver on a human gate. (2) UI/behavioral changes
require run-scoped proof artifacts (screenshot, video, HTML explainer, curl transcript or report) bound to the
commit; missing required proof blocks verify. (3) every work item gets a deterministic, bounded context pack
(relevant ADRs, architecture constraints, test standards, prior failures, relevant files) passed into the
stage prompt. (4) the review packet carries budget vs actual, blast radius, proof, read-first ordering,
decisions, reviewer roles and comprehension estimates; an optional `review.explainer` may carry model prose but
never replaces deterministic facts. (5) mission plans carry `planDepth`/`expectedPain`/`leverage` and visual
artifact references. (6) project-local `show-me` and `anti-slop` skills make visual alignment and deterministic
anti-slop checks part of the loop.
**Consequences:** small, low-risk changes stay cheap; large changes stop or need a human waiver. Reviewers get
a smaller, evidence-backed surface and a reading order. Context packs reduce first-pass slop but must stay
bounded and provenance-aware; a stale pack is shown as stale, never hidden. Proof artifacts must be run-scoped
so a stale screenshot cannot approve a new commit. The factory still cannot buy verification: budgets and
packets raise the floor, while repo-specific checks and human judgment remain the source of truth.

## ADR-054 — Review capacity, comprehension proxies and longitudinal quality

**Status:** accepted (2026-11-25, implemented in `2026-11-25-add-review-capacity-and-compounding`).
**Context:** slop budgets cap individual changes, but the factory can still start more work than humans can
review. Review and comprehension are the scarce resources; a green queue can hide an unread backlog. The
factory also lacked a single decision trail from plan to PR and a way to compare codebase quality across
checkpoints.
**Decision:** (1) factories may declare `quality.reviewCapacity` caps for open gates, unread diff lines, gate
age and review hours. A saturated factory cannot auto-approve a mission plan or enable full autonomy without
an explicit audited override; pausing always works. (2) `GET /autonomy` reports capacity plus aggregate
comprehension proxies (unread diff volume, items without human review, modules without human touch, review
coverage); these are aggregate, never per-person. (3) PR bodies link the work item, plan, risk tier, context
pack and review packet; work-item detail shows a chronological decision trail. (4) mission plans may declare
experiment/rollout/cleanup metadata; runtime provider wiring is deferred. (5) `packages/evals` adds
deterministic longitudinal quality comparison across checkpoints. (6) context packs include approved
experience lessons.
**Consequences:** autonomy is bounded by the team's review capacity, not just a benchmark gate. The capacity
check can throttle throughput; teams can raise caps or override with an audit trail. Comprehension proxies are
honest estimates and must not be used as individual surveillance. Longitudinal evals need checkpoint data;
missing metrics are reported unknown, never zero. Experiments are explicit and auditable even before provider
wiring.

## ADR-055 — Risk-aware routing and public API/schema standards

**Status:** accepted (2026-11-25, implemented in `2026-11-25-add-risk-aware-routing-and-standards`).
**Context:** a deterministic routing score based on the prompt and stage does not know the work item's blast
radius; a high-risk auth or migration change could be sent to a cheap model. The review packet counted public
API/schema changes but did not stop a gate. The `12 Rules` talk argues for routing by stakes and deterministic
standards checks.
**Decision:** (1) `chooseRouting` accepts the work item's risk tier; `high` forces the deep inference tier when
a classifier block exists, while low/absent risk keeps score-based routing. The risk tier is threaded through
work-item creation/retry and mission stage configs. (2) factories may declare `quality.standards` caps for
public API and schema changes (default 5/3). The review packet records caps vs actual and `standards.exceeded`;
an agent review gate resolves `request_changes`, and a human gate shows the counts and requires a waiver.
(3) gate waits release the runner sandbox because a stage run ends before its gate; code mode is a deferred,
harness-dependent capability and is not exposed as a no-op flag.
**Consequences:** high-stakes work gets a stronger model and a structural stop condition, at higher cost and
latency. Low-risk work keeps cheap routing. Standards counts are deterministic file/path heuristics; a repo
can tune the caps. `requireMigrationForSchemaChange` is recorded for a future enforcement step, not enforced
yet. Code mode remains a roadmap item rather than a misleading toggle.

## ADR-056 — Self-hosted GrowthBook for experiment flags

**Status:** accepted (2026-11-25, implemented in `2026-11-25-add-growthbook-experiments`).
**Context:** mission plans could declare an experiment, but the factory never created a flag or proved the change
was behind one. The block was metadata, not a rollout control. The factory needs a provider it can run itself,
with a small operational footprint, and a flag lifecycle that fits the loop: create before implement, evaluate,
carry into the PR, clean up later.
**Decision:** (1) GrowthBook is the first real experiment provider, self-hosted in compose (front-end `:3100`,
API `:3101`, MongoDB) next to the forge. (2) An idempotent bootstrap provisions the admin, org, admin API key,
project, `production` environment, `nodejs` SDK connection and the secret names; values live in `.env` only.
(3) A factory declaring `experiments.provider: growthbook` gets a deterministic boolean flag
(`<flagPrefix><slug(title)>`, ISO timestamps stripped) ensured before the loop and evaluated through the SDK
payload, with `experiment.flag_created` / `_evaluated` / `experiment.failed` events. (4) The flag and value are
carried into the stage prompt and the PR body; work-item detail shows an experiment card linking to GrowthBook.
(5) Forgejo and GrowthBook share an **External toolkit** menu group; GrowthBook opens on its own localhost
origin because it does not support subpath hosting.
**Consequences:** the factory can prove a change is flag-gated and a reviewer can see the rollout control without
leaving the PR. GrowthBook adds a MongoDB and two ports to local dev; it is local-development infrastructure and
must be hardened before exposure. Provider failures are recorded honestly (`experiment.failed`) and never block
the loop or fabricate a value. Cleanup enforcement is recorded (`cleanupDueAt`) but not yet a gate; that remains
the follow-up. Adding another provider means implementing the same two-call interface, not changing the loop.

## ADR-057 — Flipt v1 replaces GrowthBook for flag assignment

**Status:** accepted (2026-11-26, implemented in `add-keycloak-sso-and-flipt-flags`).
**Context:** GrowthBook's OIDC SSO is Enterprise-only, so the flag tool needed a second password while the
console and forge had an identity. Flipt offers OIDC in the OSS edition. Flipt v2 is git-native and its write
API is environment-scoped, revision/Any-based and more complex than the factory needs; v1 has a stable REST
flag API, SQLite storage and OIDC in OSS.
**Decision:** (1) Flipt v1.48 is the supported flag provider, self-hosted in compose on `:3102` (HTTP/UI) and
`:9100` (gRPC), with SQLite in a named volume. (2) Humans sign in through Keycloak OIDC; the factory uses a
static service token (`FLIPT_API_TOKEN`) resolved by name. (3) `ensureBooleanFlag` creates or reuses a boolean
flag through `/api/v1/namespaces/:ns/flags`; `evaluateBooleanFlag` calls `/evaluate/v1/boolean` with a stable
`entityId` (Keycloak `sub` → creator id → work-item id). (4) GrowthBook is removed from compose, bootstrap and
the menu; the `growthbook` provider value stays accepted for old definitions but the loop records
`experiment.failed` with `provider_not_supported`.
**Consequences:** one identity covers console, forge and flags without a license; flags persist in SQLite.
Flipt v1 is in maintenance while v2 evolves; migrating later means changing the client, not the loop. The
static token is local-development infrastructure and must be rotated and scoped before exposure. Flipt assigns
variants; it does not compute experiment statistics, so the factory owns exposures, outcomes and guardrails
(Phase 1).

## ADR-058 — Keycloak is the single identity provider; no password sync

**Status:** accepted (2026-11-26, implemented in `add-keycloak-sso-and-flipt-flags`).
**Context:** Forgejo showed a login page because reverse-proxy auto-registration was off and the console admin
was never seeded. GrowthBook required a password. Copying passwords would require plaintext, break on either
side's change and duplicate identity. Keycloak gives one session for console, forge and flags.
**Decision:** (1) Keycloak 26.4 runs in compose with the `factory` realm, its own Postgres database and three
confidential clients: `factory-console`, `forgejo`, `flipt`. Groups `factory-admins`/`factory-members` map to
console roles. (2) The console implements authorization code + PKCE, state/nonce and ID-token verification via
the realm JWKS (`iss`, `aud`, `exp`), and requires a verified email before linking or creating an account. (3)
`KC_HOSTNAME=http://keycloak.localhost:8081` with `KC_HOSTNAME_BACKCHANNEL_DYNAMIC=true`: browsers resolve
`*.localhost` to loopback; containers reach token/JWKS by service name. Flipt needs the public issuer to match
its discovery document, so it reaches the published port through the host gateway. (4) Forgejo gets a native
Keycloak OAuth2 source; the trusted `X-WebAuth-User` header stays as the fallback with
`ENABLE_REVERSE_PROXY_AUTO_REGISTRATION`. Reserved Forgejo names (`admin`, `login`, …) are mapped to
`factory-<name>`, because Forgejo reserves route-like usernames. (5) No password is copied: local password
sign-in stays break-glass, and an OIDC-only user has a null password hash.
**Consequences:** one login covers all three tools; logout is RP-initiated. The split-hostname setup depends on
`*.localhost` resolution and the host gateway in local development; a production deployment should use one
DNS name for all services. Forgejo OIDC can be bypassed by the header path if discovery breaks; the header path
is trusted only because the forge HTTP port is unpublished and the console proxy strips client-supplied
identity headers.

## ADR-059 — The factory owns the experiment layer, Flipt owns assignment

**Status:** accepted (2026-11-26, planned in `add-experiment-outcomes-and-cleanup`).
**Context:** Flipt assigns variants but is not an experiment statistics engine. GrowthBook's statistics engine
and SSO are licensed; PostHog and other engines also gate SSO. The factory already has an append-only event
log, deterministic scorers and longitudinal evals.
**Decision:** (1) Flipt assigns variants; the factory records `experiment.exposure` and `experiment.outcome`,
computes deterministic per-variant counts, Wilson intervals and two-proportion/Welch tests, and enforces a
minimum sample and guardrail. (2) A guardrail breach or insufficient sample stops an agent gate with
`request_changes` and requires a human waiver on a human gate. (3) `cleanupAfterDays` archives (disables) the
Flipt flag and opens a removal work item; no stale flags. (4) Missing data is reported `unknown`, never zero.
(5) Exposures store a hashed unit id, never an email or raw user id.
**Consequences:** no third-party experiment engine or license; the statistics are fixed-horizon and auditable,
not a sequential-testing platform. Teams that need a full statistics UI can point BI at the event store without
changing the loop. The minimum sample and guardrail are explicit in the definition, so a result is never
declared on too little data.

## ADR-060 — Pre-patch test proof is a regression tier and a deterministic gate

**Status:** accepted (2026-11-26, implemented in `harden-verification-and-review`).
**Context:** a new or changed test that passes on the pre-patch tree proves nothing about the fix. The
FrontierCode talk names this directly. The factory already runs tests in a runner sandbox, but the worker cannot
re-create the target repo's dependency graph on the host, so a host-side worktree is not a reliable executor.
**Decision:** (1) add a `regression` validation tier. (2) When the implement patch changes a test file, the forge
records `regression.required` with the test files, command and base ref. (3) The verify stage records
`regression.evaluated` only when the verify run supplies a passing `regression` check whose evidence states that
the test failed before the patch; a missing proof records `regression.missing` and stops the gate. (4) The
deterministic decision module (`planRegressionProof` / `decideRegressionProof`) rejects a test that passes
pre-patch, a test that still fails after the patch, and a command that could not run (exit 127).
**Consequences:** a test-changing patch cannot pass on prose alone. The execution stays in the runner (where the
target repo's dependencies exist); the gate is deterministic and auditable. A patch that changes tests without a
declared regression check is stopped; a human can waive it with a reason. The next step is a runner-side executor
that runs the two commands automatically, not an agent claim.

## ADR-061 — Comprehension debt, benchmark routing and session learning are deterministic

**Status:** accepted (2026-11-26, implemented in `harden-verification-and-review` and
`add-compounding-and-dark-maintenance`).
**Context:** aggregate comprehension proxies existed but did not gate autonomy; routing used prompt score and
risk tier, not measured harness/model results; failed gates produced no durable lesson.
**Decision:** (1) `ComprehensionMetrics` carries the sorted list of unreviewed top-level modules. A factory may opt
into `quality.reviewCapacity.maxUnreviewedModules`; enabling autonomy is refused while the list exceeds that cap
unless an audited override is recorded (omitted means report-only, so existing factories keep their behaviour). (2)
`chooseRouteFromBenchmarks` filters results by a minimum sample and optional cost cap, then ranks by pass rate,
cost and a stable harness/model tie-break; a configuration with no measured result is never promoted. (3)
`extractLessons` derives bounded lessons from structured gate/validation/tool/context evidence; the workflow
records `lesson.proposed` on `request_changes`; only a human-approved lesson enters a context pack.
**Consequences:** autonomy is bounded by comprehension, not just gate count. Routing can cite evidence instead of
intuition once benchmark results are available. Lessons are proposals, not policy; the provenance stays attached.
A missing measurement is reported, never guessed.

## ADR-062 — Safe dark maintenance is a bounded automation, not a new product

**Status:** accepted (2026-11-26, documented in `add-compounding-and-dark-maintenance`).
**Context:** the factory can run low-risk work dark, but there is no bounded nightly maintenance loop with a
budget and an automatic revert. A separate "workshop" product was explicitly rejected; the hardening must stay
inside the factory.
**Decision:** (1) dark maintenance is a cron automation that opens one small PR per run for lint/anti-pattern
fixes, with a `quality.slopBudget` cap and a low risk tier. (2) it uses the existing merge queue; a red check or
an over-budget diff stops the PR and the queue reverts it. (3) the automation is opt-in per factory; no global
nightly job is enabled by default. (4) code mode remains deferred because the harness does not expose a bounded
programmatic tool API; it is not exposed as a no-op flag.
**Consequences:** teams can run a small maintenance loop without a second product or a second identity. The
automation can still produce noise if the repo's lint signal is weak; the slop budget and red-check revert are the
brakes. A full code-mode implementation waits for a harness capability, not for a UI toggle.

## ADR-063 — PR evidence gates: test changes, dependencies, criteria and a commit-bound attestation

**Status:** accepted (2026-11-29, OpenSpec `add-pr-evidence-gates`).
**Context:** the loop can generate a passing PR that weakens a test, adds an unvetted dependency, misses the
ticket's acceptance criteria, or merges after a push invalidated the evidence. Green check names are not evidence.
**Decision:** (1) a test file that loses an assertion/test declaration records `test.change_review`; an agent gate
stops, a human verify approval is the approval, and a bounded `test.change_waived` waiver can clear it. (2)
`quality.dependencies` is opt-in and deterministic: deny/allow (exact or `@scope/*`), minimum age, minimum
Scorecard and required registry evidence; a package present in both added and removed lines is a version bump.
(3) `validation.acceptanceCriteria` is opt-in; the verify report carries a `criteria` array and a missing required
criterion stops the gate. (4) `evidence.attestation` binds the commit, definition commit, tool versions,
validation/acceptance/test-change/dependency status, waivers, human vs agent approvals and open findings under a
SHA-256 hash; the merge queue checks the current branch head and refuses a missing, stale or invalid attestation.
(5) waivers are append-only, owner/reason/expiry bounded, and an expired waiver is ignored.
**Consequences:** the merge gate consumes recorded evidence instead of job names. New gates are opt-in, so old
factories validate unchanged. A push after verify invalidates the attestation by design; the next verify run must
re-attest. Registry evidence is supplied by the verify run or an integration; a missing value is never guessed.

## ADR-064 — Console sign-in is Keycloak-first; local password is break-glass

**Status:** accepted (2026-12-02).
**Context:** Keycloak is the single IdP for the console, Forgejo and Flipt, but the console login page also
offered a local password form as a peer option. A local-password session does not create a Keycloak session, so
a user who logged in once could still be asked for Keycloak credentials when opening Flipt. The expectation is
one sign-in for every SSO-enabled service.
**Decision:** when OIDC is enabled, `/login` is Keycloak-only and starts the authorization-code + PKCE flow. The
local password form moves to `/login?local=1` and is explicitly labelled break-glass; it never creates a
Keycloak session. `POST /api/v1/auth/login` stays available for scripts, smoke tests and emergency access, but
it is not the default browser path. The Flipt menu entry starts Flipt's OIDC flow directly through
`/extras/flipt/login`.
**Consequences:** a normal console sign-in creates the Keycloak session that Forgejo and Flipt reuse. Break-glass
is one explicit link away and remains usable when Keycloak is unavailable. E2E password-form tests opt in with
`?local=1`; the API login path is unchanged.

## ADR-065 — Vercel Board is a conversation and intake surface, not a second source of truth

**Status:** accepted (2026-12-02, OpenSpec `add-vercel-board-integration`).
**Context:** the factory needs a human/agent collaboration layer and a place where a non-console user can see
the loop and decide a gate. `@vercel/board` supplies channels, threads, verified actors, tasks/leases and an
event feed, but the board never calls a URL handed to it at runtime and its OIDC token is audience-bound to the
board mount URL. A second definition store or a second identity system would fragment the factory.
**Decision:** (1) the board is a conversation and intake surface; definitions, runs, gates and evidence stay in
the factory. (2) A small watcher deployed beside the board forwards matching events to
`POST /api/v1/factories/{id}/integrations/board/events`, signed with a factory HMAC key. The ingress is
server-to-server and bypasses the console session; the HMAC is the authentication. (3) A root message or task
creates a normal work item (`source: board`), deduped by event + message/task id + cursor in
`webhook_deliveries`; a reply decides a gate only when it carries an HMAC token bound to
`(workItemId, stage, attempt)`. The decision goes through the existing `submitGateDecisionForApi`, so validation,
evidence and autonomy checks still apply. (4) The worker owns the outbound direction: it projects deterministic
`work_item_events` into the thread, with an idempotency key per event; a terminal status closes the thread and
completes the board task. (5) Credentials are secret *names* only (an OIDC token scoped to the board URL and a
watcher HMAC key); the board token never enters a projection, event or log. (6) A board outage degrades to the
console; the projector retries and the loop never blocks on the board.
**Consequences:** one thread per work item carries the loop, and a board task lease prevents double dispatch.
The board cannot silently become the definition store or a gate bypass: the token and the existing gate path are
the brakes. A self-hosted board still needs a long-lived watcher process (Vercel deployments are woken by the
board); the watcher snippet and ingress contract are `docs/BOARD-WATCHER.md`. Projection is at-least-once, so a
crash can duplicate one reply; the marker and idempotency key make it visible rather than silent.

## ADR-066 — Adopt the ontology discipline, not a triple store or a Palantir-style operational ontology

**Status:** accepted (2026-12-02, research review; first change `add-factory-ontology`).
**Context:** a reviewed talk argues that the missing layer in agentic AI is a shared model of what exists, what
it means, how it connects and what can happen (including permissions). The talk names no formalism (no OWL/RDF/
SHACL/SPARQL), gives no maintenance story and no benchmark evidence; a Palantir-style ontology bundles schema,
actions, permissions and governance, which is four decisions at our scale.
**Decision:** (1) adopt a small, git-versioned, CI-validated ontology of the factory's own entities, relations,
actions and metrics, expressed in YAML/JSON and validated with Zod, with Postgres JSONB as the projection — not a
W3C triple store. (2) Start with `add-factory-ontology`: `ontology.yaml` beside `factory.yaml`, a canonical
vocabulary with adapter aliases, a metric semantics registry and a typed action registry with per-agent
permission scopes. (3) Every metric and action has one definition and one authoritative store; scorers, gates,
benchmarks and the runner reference them by id. (4) GraphRAG over specs/ADRs/history stays a read-only
experiment until it is measured against a baseline. (5) A factory without an ontology validates unchanged.
**Consequences:** scorer/benchmark comparisons become honest and undeclared agent actions are refused, which is
the cheapest step toward trustworthy autonomy. The maintenance burden is explicit (versioned schema, CI
validation, authority per entity) rather than hidden in a vendor product. The repo does not get a second
database or a new identity system; the ontology is a definition resource like agents and automations. Expanding
to code graphs, traceability and a failure taxonomy is sequenced in `docs/ONTOLOGY-IDEAS.md`, not bundled into
the first change.
