# Ontology ideas for the Software Factory — todo and implementation breakdown

Captured 2026-12-02. Companion to `research/ontology-video-notes.md` (the reviewed video) and
`research/software-factory-ideas.md` (the earlier research roadmap). This file is a **todo/ideas
backlog**, not a decision record: the accepted subset is promoted to `docs/ROADMAP.md` and, when a
change starts, to OpenSpec.

## Why this file exists

The video ["Is Ontology the AI Breakthrough That Actually Threatens Jobs"](https://www.youtube.com/watch?v=upVkmKSH2Ds)
(TechWithCorey, 2026-09-20) argues that the missing layer in agentic AI is not another model or tool
protocol but a **shared model of the world**: what exists, what it means, how it connects, and what can
happen (including permissions). The full transcript and slide table are in
`research/ontology-video-notes.md`; the short version is:

- RAG retrieves pieces; it does not understand structure.
- Knowledge graphs add relationships; they do not add meaning or allowed actions.
- MCP gives the agent "the phone numbers", not "the organisation chart".
- Skills give procedures; they do not ground the concepts the procedure acts on.
- Once an agent **acts**, a wrong definition is a different class of failure than a wrong answer.

The video is conceptual and vendor-level (Palantir, Databricks, GraphRAG, MCP, skills) and names no
formalism (no OWL/RDF/SHACL/SPARQL). That is a gap, not a blocker: for this repo the useful unit is a
**small, git-versioned, CI-validated ontology of the factory's own entities, relations, actions and
metrics**, expressed in YAML/JSON and validated with the existing Zod/TypeScript toolchain. It is the
same discipline as `factory.yaml`, not a W3C triple store.

## What "ontology" means here

For the factory, an ontology is four things:

1. **Entities** — WorkItem, Run, Stage, Gate, Agent, Scorer, Benchmark, Artifact, PR, Merge, Incident,
   Lesson, Decision, BoardThread.
2. **Relations** — `Run —produced→ Artifact`, `Gate —approves→ Run`, `Scorer —scores→ Run`,
   `WorkItem —parentOf→ WorkItem`, `Change —implements→ Spec`, `Lesson —derivedFrom→ GateDecision`.
3. **Actions** — `run_stage`, `open_pr`, `merge`, `deploy`, `approve_gate`, `request_changes`,
   `spawn_feature`, `claim_task`, `post_board_message`. Each has a permission scope and an
   authoritative store.
4. **Metrics** — named, defined measures (`tests_pass`, `gates_satisfied`, `cost_per_accepted_change`,
   `review_convergence_rounds`, `slop_budget_overage`) with a definition, a unit and an owner, so two
   benchmark runs cannot silently compare different things.

The factory already has most of the raw material: definitions as code, a durable work-item model, an
append-only event log, gates/evidence, scorers, benchmarks, lessons, merge queue and a review packet.
The ontology work is about **naming and validating the semantics** so those pieces compose, not about
adding a new database product.

## Priority summary

| ID | Idea | Priority | Effort | Primary payoff |
|---|---|---|---|---|
| ONT-1 | `ontology.yaml` as a versioned definition file | P0 | M | One schema for entities/relations/actions/metrics; diffable in PRs |
| ONT-2 | Canonical vocabulary + adapter alias map | P0 | S | Harness/adapter portability; kills event-name drift |
| ONT-3 | Metric semantics registry | P0 | S | Comparable scores/benchmarks; no "tests pass" ambiguity |
| ONT-4 | Typed action registry + per-agent permissions | P0 | M | Refuse undeclared actions; pre-flight safety |
| ONT-5 | Event log → ontology projection + query surface | P1 | M | Query run state instead of grepping JSONL |
| ONT-6 | Code ontology / semantic code graph | P1 | L | Blast radius, affected tests, smaller context packs |
| ONT-7 | Requirement→spec→change→task→commit→PR traceability graph | P1 | M | Acceptance criteria bound to evidence; less scope drift |
| ONT-8 | Failure/lesson taxonomy linked to evidence | P1 | M | Compounding lessons; fewer repeated slop patterns |
| ONT-9 | Ontology-aware gates + pre-flight resolution | P1 | M | Role-based approval; irreversible actions resolved first |
| ONT-10 | GraphRAG over specs/ADRs/change history | P2 | L | Better triage/spec retrieval; fewer unrelated chunks |
| ONT-11 | Authority + provenance declarations | P2 | S | Git remains source of truth; provenance chain explicit |
| ONT-12 | Ontology-driven context picker (human scopes inputs) | P2 | M | "Lights on" UX; bounded context before a run |

## P0 — Foundation (do these first)

### ONT-1 — `ontology.yaml` as a versioned definition file

**What:** add `factories/<name>/ontology.yaml` (or an `ontology:` block in `factory.yaml`) declaring the
entity types, typed relations, named actions and metric definitions the factory uses. It is loaded,
validated and hashed like every other definition resource, and exported canonically by the CLI. The DB
only indexes it; git is the source of truth.

**Why it matters:** it is the one change that makes the rest possible. It also fixes the video's
biggest omission — no maintenance/versioning story. Every later idea references these names instead of
inventing its own.

**Less slop:** a PR that adds an entity, action or metric must change the ontology file, so schema drift
becomes visible in review. Unknown action names, undefined metrics and dangling relations fail
`factory validate` instead of failing at runtime.

**Self-improvement:** the improvement loop can propose a *typed* definition change ("add
`review_convergence_rounds` metric", "split `implement` into `implement` + `refactor`") with a diff that
is reviewable and benchmarkable.

**Grounding:**
- Video 6:54 / 8:35 (ontology definition; Palantir's "functions, actions and security").
- [Ontologies as the Semantic Backbone of LLM-Driven Software Development](https://www.scitepress.org/PublishedPapers/2026/154726/) — a position paper arguing for a persistent domain ontology grounding the AI-assisted lifecycle.
- [Ontology Versioning: How to Manage Evolving Schemas](https://theconnectedlayer.com/posts/ontology-versioning-strategies-for-evolving-schemas) — versioning/publishing terms so other applications can cite them.
- [Top 5 Tips for Managing and Versioning an Ontology](https://enterprise-knowledge.com/top-5-tips-for-managing-and-versioning-an-ontology/).
- Existing repo rule: definitions are YAML/JSON in git, the DB only indexes them (`AGENTS.md`).

**Implementation sketch:**
- `packages/core/src/schema/ontology.ts` — Zod schemas for entity/relation/action/metric; `ontologySchema`.
- `packages/core/src/loader/load.ts` — load `ontology.yaml` as a definition resource; include it in the
  definition hash and canonical export.
- `packages/core/src/ontology/validate.ts` — referential integrity: every relation endpoint exists,
  every action target is an entity, every metric used by a scorer/gate is declared, no duplicate names.
- `packages/cli` — `factory validate` prints ontology errors; `factory export` round-trips it.
- `openspec/changes/add-factory-ontology` — spec delta, tasks, ADR.

**Acceptance criteria:**
- A factory without `ontology.yaml` validates unchanged (opt-in).
- A factory with a dangling relation or an undeclared metric fails `factory validate` with a stable code.
- `factory export --check` round-trips the ontology byte-for-byte.
- The definition hash changes when the ontology changes.

**Risks:** schema bikeshedding; keep v1 to 12 entities and 8 relation types. Do not model the whole
world; model what the factory already writes.

---

### ONT-2 — Canonical vocabulary + adapter alias map

**What:** a small canonical vocabulary for events, stages, actions and artifacts, plus an explicit alias
map per harness/adapter (`opencode` → `tool_call`, `claude-code` → `tool_use`, `codex` → `function_call`;
`run.succeeded` vs `run.completed`). The adapter normalizes at the boundary; the rest of the factory
speaks one vocabulary. CI checks that every adapter emits only canonical names.

**Why it matters:** the video's CLIENT / ACCOUNT / CUSTOMER_ID / BILLING ENTITY / ORGANISATION slide is
exactly our adapter problem. It also makes harness swaps and benchmark comparisons honest.

**Less slop:** no more "the UI shows a tool call but the scorer counts tool_use"; no duplicate event
handlers for the same semantic event.

**Self-improvement:** benchmark comparisons become apples-to-apples across harnesses; a lesson learned
on opencode transfers to Claude Code because the semantics are the same.

**Grounding:**
- Video 3:20 / 3:30 (synonyms across systems; retrieving information ≠ understanding structure).
- [How Should Agents See Code? Rethinking Code Representations for Agentic Software Engineering](https://arxiv.org/html/2611.07286v1) — representation families (AST, call graph, dependency graph, docs) and their trade-offs.
- [AI coding agents need context graphs, not just better search](https://www.webuild-ai.com/insights/why-ai-coding-agents-need-a-context-graph-not-better-search) — connecting code, tests, config, issues and decisions.
- [OwlPath: Ontology-Based Code Retrieval Cuts Agent Tokens 29%](https://www.developersdigest.tech/blog/owlpath-ontology-code-retrieval-coding-agents) — OWL2 + SPARQL structural queries reduce tokens.

**Implementation sketch:**
- `packages/core/src/ontology/vocabulary.ts` — canonical names and aliases.
- `packages/adapters/*` — map raw harness events to canonical names; a shared conformance test.
- `packages/core/src/read-model/rebuild.ts` — rebuild tolerates only canonical names; unknown names are
  reported as `vocabulary_unknown`, never silently dropped.
- CI: a fixture per adapter replays a recorded event stream and asserts the canonical projection.

**Acceptance criteria:** every adapter fixture produces the same canonical event sequence for the same
semantic action; an unknown event name is a test failure, not a runtime no-op.

---

### ONT-3 — Metric semantics registry

**What:** define every metric once, with a name, a plain-language definition, a unit, a source
(event/log/forge/runner), an owner and a version. Scorers, gates, benchmarks and dashboards reference
the metric by id instead of re-deriving a number. Add a `metric` block to the ontology.

**Why it matters:** the video's "inventory on hand vs stock available to sell" is our "tests pass" vs
"tests green on the merge commit", "done" vs "gates satisfied", "cost per run" vs "tokens billed". A
benchmark that compares two different definitions is worse than no benchmark.

**Less slop:** a scorer cannot invent a metric; a gate cannot compare a number with no definition; a
dashboard cannot show a metric with no sample size or window.

**Self-improvement:** the improvement loop can rank proposals by a defined metric and cite its
definition; a change that improves one metric but worsens another is visible instead of hidden.

**Grounding:**
- Video 5:20 ("A number still needs a business definition.").
- [Why metric definitions matter for reliable AI agents](https://www.getdbt.com/blog/metric-definitions-ai-agents) — ambiguity in metric definitions is a failure mode for agents.
- [Semantic Layer vs Metrics Layer](https://atlan.com/know/ai-agent/semantic-layer/semantic-layer-vs-metrics-layer/) — a metrics layer standardizes calculation; a semantic layer also standardizes entity meaning.
- [Best Semantic Layer for AI Agents in 2026: The Grounded-Answer Test](https://cube.dev/articles/semantic-layer-for-ai-agents-2026).
- [Semantic Layers: From Metric Chaos to Trustworthy Agentic AI](https://www.scalefree.com/knowledge/webinars/intermediate/semantic-layers-from-metric-chaos-to-trustworthy-agentic-ai/).

**Implementation sketch:**
- `packages/core/src/metrics/index.ts` — already has metric definitions; add a `MetricDefinition` with
  id/definition/unit/source/version and a registry.
- Scorers/gates reference `metric: <id>`; `factory validate` checks the reference.
- The dashboard and benchmark projections show the metric id and definition link.
- A "metric drift" test: the same metric id cannot change definition without a version bump.

**Acceptance criteria:** every scorer/gate metric resolves to a declared definition; an undeclared
metric fails validation; a definition change requires a new version and a migration note.

---

### ONT-4 — Typed action registry + per-agent permissions

**What:** every mutating operation an agent or the factory can perform is declared with an action id, a
target entity, a permission scope and an implementation binding (runner capability, forge call, API
route). The runner refuses an undeclared action; the governance layer can deny an action for an agent
or risk tier. The ontology's "what can happen" becomes executable.

**Why it matters:** the video's "PERMISSION DENIED — Required permission is missing. Request blocked, no
changes made" is the safety invariant we want: an agent cannot merge, deploy or force-push unless the
action is declared and allowed. This is also the cheapest way to make autonomy trustworthy.

**Less slop:** undeclared actions are impossible, so an agent cannot invent a new mutation path; the
action list is reviewable in a PR; permission checks are deterministic, not prompt-based.

**Self-improvement:** the improvement loop can propose a new action only by changing the ontology and
the permission policy; a benchmark can compare action success rates per agent; a failed action produces
a typed lesson.

**Grounding:**
- Video 5:41 / 8:31 / 10:52 (actions + security; "who is allowed to perform them").
- [Maintain approved tool registry with security assessments — AWS Agentic AI Lens](https://docs.aws.amazon.com/wellarchitected/latest/agentic-ai-lens/agentsec02-bp03.html) — tool authorization, Cedar policies, OAuth identity propagation.
- [The AI agent permissions checklist for SaaS apps (2026)](https://workos.com/blog/ai-agent-permissions-checklist) — testable controls for agents acting on user data.
- [AI Agent Governance: Registry, Ownership and What Frameworks Assume](https://www.kognitos.com/blog/ai-agent-governance/).
- [Agentic AI Permission Control Framework: Identity, Authorization, and Least Privilege](https://www.modernsecurity.io/pages/blog?p=agentic-ai-permission-control-framework).
- [How to Build an Allowlist of Approved AI Agent Skills](https://www.backslash.security/learning/how-to-build-an-allowlist-of-approved-ai-agent-skills-a-playbook-for-security).

**Implementation sketch:**
- `packages/core/src/ontology/actions.ts` — `ActionDefinition { id, target, permission, riskTier, binding }`.
- `packages/core/src/guard/*` — add an action-resolution check before mutating calls.
- `packages/runners/*` — expose only declared capabilities; an undeclared tool call is refused with
  `action_not_declared`.
- `packages/core/src/governance/policy.ts` — allow/deny by action id and risk tier.
- The review packet lists the resolved actions for the change.

**Acceptance criteria:** a run that tries an undeclared action fails deterministically; a declared but
denied action fails with `action_denied`; the same action id is used by the runner, forge and UI.

---

## P1 — High leverage

### ONT-5 — Event log → ontology projection + query surface

**What:** project the append-only `work_item_events` and run event log into ontology entities
(work item, stage transition, gate decision, artifact, PR, lesson) and expose a query surface. The JSONL
log remains the audit trail; the projection is a rebuildable read model, not a second source of truth.

**Why it matters:** the video's knowledge-graph argument applied to our own audit trail: agents and the
self-improvement loop should query "which high-risk changes had no test proof and later regressed?"
instead of string-matching logs.

**Less slop:** evidence queries are typed; a review packet can cite a graph path instead of a prose
summary; duplicate or contradictory events are visible.

**Self-improvement:** the improvement loop mines typed event patterns (gate → decision → outcome) and
proposes lessons with provenance; the benchmark can replay the same graph.

**Grounding:**
- Video 3:21 / 3:40 / 6:35 (entities + relations; layers live in different systems).
- [PROV-O: The PROV Ontology](https://www.w3.org/TR/prov-o/) — a W3C standard for provenance interchange.
- [Bridging the Scientific Knowledge Gap and Reproducibility: A Survey of Provenance, Assertion and Evidence Ontologies](https://pmc.ncbi.nlm.nih.gov/articles/PMC12376154/).
- [On the Provenance of Software Systems: Automating Software Traceability with Knowledge Graph and LLM Synergy](https://commons.erau.edu/edt/898/).
- [Why Provenance is the Key to AI Success: Knowledge Graph Ontology Design](https://odsc.medium.com/why-provenance-is-the-key-to-ai-success-knowledge-graph-ontology-design-8baa83554ccb).

**Implementation sketch:**
- `packages/core/src/ontology/project.ts` — deterministic event → entity/relation projection.
- Reuse `packages/core/src/read-model/rebuild.ts`; add `ontology_entities`/`ontology_relations` tables or
  a JSONB projection keyed by work item.
- `GET /api/v1/factories/{id}/ontology/query` — a bounded query API (entity type, relation, time window).
- A CLI `factory ontology query` for scripts.

**Acceptance criteria:** rebuilding from the event log produces the same projection; a query returns
provenance (event ids) for every fact; no fact is invented.

---

### ONT-6 — Code ontology / semantic code graph

**What:** build a typed graph of the repository: files, modules, symbols, imports, calls, tests,
ownership and API routes, with edges for `imports`, `calls`, `tests`, `owns`, `exposes`. Use it for
blast radius, affected tests, context packs and cross-repo impact. This is the code-side ontology, not
the factory-side one.

**Why it matters:** the video's "what exists / how it connects" is most concrete for code. A semantic
graph lets the factory answer "what breaks if I change this function?" and "which tests should run?"
without handing the agent the whole repo.

**Less slop:** smaller, more relevant context packs; fewer missed call sites; fewer unrelated files in a
diff; deterministic blast radius instead of an LLM guess.

**Self-improvement:** the review packet's blast radius becomes measured, not estimated; a lesson can
say "changes in this module need a contract test"; benchmark tasks can be routed by graph difficulty.

**Grounding:**
- Video 3:20 / 3:40 (synonyms; relationships).
- [CodeGraph builds a semantic graph of your codebase](https://github.com/codegraph-ai/CodeGraph) — blast radius, test coverage + gaps, affected modules, diff-aware analysis.
- [Your repo is a knowledge graph, you just don't query it yet](https://www.harness.io/blog/your-repo-is-a-knowledge-graph-you-just-dont-query-it-yet).
- [Software Dependency Graph for Engineering Teams](https://pharaoh.so/blog/software-dependency-graph/).
- [intuit/infigraph](https://github.com/intuit/infigraph) — AST-powered code intelligence, semantic diff, blast radius, affected tests.
- [How Should Agents See Code?](https://arxiv.org/html/2611.07286v1) — AST/call/dependency/documentation representations.
- [Code-Graph-RAG](https://docs.code-graph-rag.com/) — Tree-sitter code graph RAG.

**Implementation sketch:**
- `packages/core/src/ontology/code-graph.ts` — a language-agnostic graph builder from Tree-sitter or a
  simple import/call parser for TypeScript first.
- Store as JSONB per commit in the read model; rebuild on checkout.
- `packages/core/src/quality/pr-evidence.ts` — blast radius uses the graph, not a file count.
- Context packs include the graph neighborhood, not a fixed token window.

**Acceptance criteria:** for a changed symbol, the graph returns callers, affected tests and API routes;
a missing edge is reported, not guessed; the context pack shrinks versus the current baseline on a
fixture repo.

**Risks:** language coverage; start with TypeScript and the repo's own code. Do not build a general
multi-language product in v1.

---

### ONT-7 — Requirement→spec→change→task→commit→PR traceability graph

**What:** a typed traceability graph linking a requirement/acceptance criterion → OpenSpec spec delta →
change → task → work item → commit → PR → merge → outcome. The verify gate and review packet cite the
path, not just a prose summary.

**Why it matters:** TraceDev shows that a heterogeneous traceability graph improves repository-level
requirement-to-code generation. Our validation contract already records acceptance criteria; the graph
makes the links explicit and queryable.

**Less slop:** acceptance criteria cannot be silently dropped; a PR that implements a different spec is
visible; scope drift is a graph mismatch.

**Self-improvement:** a lesson can be tied to the requirement it came from; the improvement loop can
propose a spec clarification when the same criterion repeatedly fails.

**Grounding:**
- [TraceDev: A Traceability-Driven Multi-agent Framework for Requirement-to-Code Development](https://arxiv.org/abs/2607.18886) (ISSTA 2026) — a heterogeneous traceability graph linking requirements, design models and code.
- [Auxiliary Artifacts in Requirements Traceability: A Systematic Mapping Study](https://arxiv.org/html/2504.19658v1).
- [Requirements Traceability: A Practical Implementation Guide](https://www.sodiuswillert.com/en/blog/implementing-requirements-traceability-in-systems-software-engineering).
- [PROV-O](https://www.w3.org/TR/prov-o/).

**Implementation sketch:**
- `packages/core/src/ontology/traceability.ts` — node/edge types and a `trace(workItemId)` function.
- `validation.acceptanceCriteria` records the criterion id; the forge records `pr.commit`; the merge
  queue records `merge`.
- `GET /api/v1/factories/{id}/work-items/{wi}/trace` — the trace path for the review packet.
- The review packet shows "criterion → test → commit → PR".

**Acceptance criteria:** every acceptance criterion has a trace path or an explicit `missing` node; a
criterion with no evidence blocks an enforced verify gate; the trace is deterministic.

---

### ONT-8 — Failure/lesson taxonomy linked to evidence

**What:** a typed taxonomy of failure modes (context miss, wrong definition, missing test, scope creep,
dependency risk, flaky check, review convergence failure, tool misuse) and lessons linked to the
evidence that produced them. The improvement loop queries the taxonomy, not free-text.

**Why it matters:** the video's procurement example is the strongest argument for our risk profile: an
agent that misreads a definition and then acts is worse than one that misreads and reports. A taxonomy
makes "misread" a first-class, countable failure.

**Less slop:** repeated failure modes are counted and targeted; a lesson is approved only with evidence;
the same slop pattern cannot recur invisibly.

**Self-improvement:** this is the compounding loop's raw material: failure → taxonomy → lesson →
context pack → benchmark → definition PR. Lessons become typed and queryable.

**Grounding:**
- Video 9:34–10:03 (agent actions vs chatbot answers; shared meaning).
- [Self-Improvements in Modern Agentic Systems: A Survey](https://arxiv.org/html/2607.13104v1).
- [How to Build a Self-Improving AI Agent That Learns From Its Own Mistakes](https://www.mindstudio.ai/blog/self-improving-ai-agent-feedback-loop) — failure patterns and structured summaries.
- [Your Agent Memory Probably Needs an Ontology — Just Not the One You Think](https://pub.towardsai.net/your-agent-memory-probably-needs-an-ontology-just-not-the-one-you-think-f7ae28ca8325) — episodic vs semantic memory.
- [AriGraph: Learning Knowledge Graph World Models with Episodic Memory for LLM Agents](https://ijcai.org/proceedings/2025/0002.pdf).
- Existing repo: `packages/evals` lessons and `lesson.proposed` events.

**Implementation sketch:**
- `packages/core/src/ontology/failures.ts` — failure taxonomy and `classifyFailure(events)`.
- `packages/evals/src/lessons.ts` — lessons reference `failureKind` and evidence ids.
- The improvement observer ranks proposals by failure frequency × risk tier.
- A dashboard card "failure modes this week" with sample size.

**Acceptance criteria:** every lesson has a failure kind and at least one evidence id; an unknown
failure kind fails validation; the taxonomy is versioned.

---

### ONT-9 — Ontology-aware gates + pre-flight resolution

**What:** gate definitions reference ontology actions and approver roles instead of free text; before an
irreversible action (merge, deploy, force-push, external API write) the runner must resolve
`(entity, action, permission, target)` and emit the resolved tuple. A mismatch stops the action.

**Why it matters:** it turns the video's "actions + security" claim into a deterministic pre-flight
check. It is also the natural place to enforce "lights on by default": a human gate can require a
specific role for a specific action.

**Less slop:** irreversible actions are resolved, not improvised; the review packet shows exactly what
will happen; a wrong target is caught before mutation.

**Self-improvement:** gate outcomes are typed; a repeated pre-flight failure becomes a lesson; the
improvement loop can propose a stricter role or a narrower action.

**Grounding:**
- Video 8:31 / 9:34 / 10:00 / 10:52 (functions, actions, security; context picker; who may perform them).
- [Palantir — The Ontology system](https://palantir.com/docs/foundry/architecture-center/ontology-system/) — objects, relations, functions, actions and security.
- [AI agent governance: registry, ownership and what frameworks assume](https://www.kognitos.com/blog/ai-agent-governance/).
- [Agentic AI Permission Control Framework](https://www.modernsecurity.io/pages/blog?p=agentic-ai-permission-control-framework).
- [AI Agent Security Best Practices for Developers](https://www.jetbrains.com/pages/ai-agents/security/security-best-practices/).

**Implementation sketch:**
- `packages/core/src/ontology/preflight.ts` — resolve entity/action/permission/target from the ontology
  and the current diff.
- `packages/core/src/gates/*` — gate config may declare `requiresRole` and `action`.
- `packages/orchestration/src/activities/forge.ts` — call pre-flight before commit/merge/deploy.
- The review packet shows the resolved tuple.

**Acceptance criteria:** an unresolved action fails with `preflight_unresolved`; a role mismatch fails
with `role_required`; a resolved action is recorded in the event log.

---

## P2 — Experiments / later

### ONT-10 — GraphRAG over specs, ADRs and change history

**What:** build a graph of specs → change → task → commit → run → outcome and use graph retrieval for
triage/spec agents instead of chunk similarity. The graph is derived from `openspec/`, `docs/DECISIONS.md`
and run history.

**Why it matters:** the video cites GraphRAG; our corpus is a natural graph. A triage agent should answer
"what did we decide about X and which change implemented it" by following edges, not by retrieving five
unrelated paragraphs.

**Less slop:** fewer unrelated chunks; provenance for every claim; less context bloat.

**Self-improvement:** the improvement loop can query "which decisions preceded regressions" and propose a
spec clarification.

**Grounding:**
- Video 3:36 (Microsoft GraphRAG).
- [Microsoft GraphRAG](https://microsoft.github.io/graphrag/).
- [What is GraphRAG? — AWS](https://aws.amazon.com/what-is/graphrag/).
- [Towards Ontology-Guided and Traceable GraphRAG for Legal Knowledge in Industrial Maintenance](https://inria.hal.science/hal-05775660/document) — ontology-guided, traceable GraphRAG.
- [Code-Graph-RAG](https://docs.code-graph-rag.com/).

**Implementation sketch:** start with a read-only graph builder and a `graph_context` tool for triage/spec
agents; measure retrieval quality and token use before making it default.

**Acceptance criteria:** a triage question returns a cited graph path; token use is lower than the
baseline on a fixture; no un-cited claim is injected.

**Risk:** authoring/maintenance cost; keep it read-only and derived, never a second source of truth.

### ONT-11 — Authority + provenance declarations

**What:** each entity type declares its authoritative store (git, DB, forge, board, runner) and the
provenance chain for derived facts. The ontology says "definitions are authoritative in git; the DB is
an index; the board is a conversation; the forge is the code".

**Why it matters:** the video's "which system is authoritative?" is our ADR already. Making it explicit
prevents the UI from becoming the source of truth (the exact failure AGENTS.md warns about).

**Grounding:** video 5:24; [PROV-O](https://www.w3.org/TR/prov-o/); [provenance survey](https://pmc.ncbi.nlm.nih.gov/articles/PMC12376154/); AGENTS.md definitions-as-code rule.

**Implementation sketch:** add `authority` and `provenance` fields to the ontology schema; the read model
records `source` for every derived fact; a test asserts no write path bypasses the authority.

**Acceptance criteria:** every entity type names an authority; a derived fact carries its source; a UI
write that would change an authoritative definition is refused.

### ONT-12 — Ontology-driven context picker (human scopes inputs)

**What:** a console control that lets a human select which ontology entities/inputs an agent may see
before a run ("4 inputs selected"), mirroring the video's context-picker UX. The selection is recorded in
the work item and bounds the context pack.

**Why it matters:** it is a practical "lights on" control and a direct answer to context bloat. It also
makes the human's intent explicit, which is good evidence for a gate.

**Grounding:** video 10:00; [Context Engineering for AI Agents at Scale — DataHub](https://datahub.com/blog/context-engineering-for-ai-agents/); [Context Engineering for Commercial Agent Systems](https://www.jeremydaly.com/context-engineering-for-commercial-agent-systems/); [AI Ontology: The Missing Semantic Foundation](https://medium.com/@dewasheesh.rana/ai-ontology-the-missing-semantic-foundation-for-reliable-ai-agents-9233b96f728a).

**Implementation sketch:** a context-picker component on New Chat/work-item creation; persist the
selection; the context pack builder reads it; the review packet shows it.

**Acceptance criteria:** a run's context pack is a subset of the selected entities; an unselected entity
is not injected; the selection is visible at the gate.

## What NOT to do (from the video's gaps)

- **Do not adopt a W3C/OWL/RDF/SHACL triple store first.** The video names no formalism and gives no
  maintenance story. Start with YAML/JSON + Zod + Postgres JSONB; export JSON-LD later if a consumer
  needs it. OwlPath's OWL2 result is interesting but is a research prototype, not a reason to make OWL
  the factory's source of truth.
- **Do not build a Palantir-style operational ontology** (functions + security + simulation + actions)
  as a first move. It is four decisions (schema, action model, permission model, governance) and the
  video gives no cost/benefit evidence at our scale.
- **Do not make GraphRAG the default retrieval path** before measuring retrieval quality and token cost.
  Keep it a read-only experiment.
- **Do not let the ontology become a second database.** Git is the source of truth for definitions; the
  DB indexes and projects. The board is a conversation surface.
- **Do not model the whole world.** Model the entities the factory already writes and the actions it
  already performs. Expand only when a real query or gate needs it.

## Recommended first slice (one OpenSpec change)

`add-factory-ontology` — ONT-1 + ONT-2 + ONT-3 + ONT-4 in one change, because they share the schema and
the validation path:

1. `ontology.yaml` schema and loader; entity/relation/action/metric definitions.
2. Canonical vocabulary + adapter alias map with a conformance test.
3. Metric registry referenced by scorers/gates; validation + versioning.
4. Action registry with permission scopes; runner refuses undeclared actions.
5. `factory validate` / `factory export` round-trip; help + README + OpenSpec spec delta.

**Exit criteria:** a factory without the ontology validates unchanged; a factory with a dangling
relation/undeclared metric/undeclared action fails validation; an adapter fixture produces the same
canonical events; a run cannot perform an undeclared action; the ontology round-trips through export.

Then ONT-7 (traceability) and ONT-8 (failure taxonomy) as the next two changes, because they directly
feed the review packet and the improvement loop. ONT-5/ONT-6 are larger and should be measured against a
baseline before they become default.

## Mapping to existing factory pieces

| Ontology idea | Existing piece it extends |
|---|---|
| ONT-1 | `packages/core/src/schema/factory.ts`, `loader/`, `factory validate/export` |
| ONT-2 | `packages/adapters`, `read-model/rebuild`, event normalisation |
| ONT-3 | `packages/core/src/metrics`, scorers, benchmarks, dashboards |
| ONT-4 | `guard/`, `governance/policy`, runner capabilities, forge calls |
| ONT-5 | `work_item_events`, `read-model/rebuild`, JSONL audit trail |
| ONT-6 | `quality/pr-evidence`, context packs, review packet blast radius |
| ONT-7 | `validation.acceptanceCriteria`, forge `pr.commit`, merge queue, OpenSpec |
| ONT-8 | `packages/evals` lessons, `lesson.proposed`, improvement observer |
| ONT-9 | gates, autonomy policy, review packet, pre-flight |
| ONT-10 | `openspec/specs`, `docs/DECISIONS.md`, triage/spec agents |
| ONT-11 | AGENTS.md authority rule, read model, definition hash |
| ONT-12 | New Chat / work-item creation, context pack builder |

## Sources (serper-grounded)

Video and transcript: `research/ontology-video-notes.md` (full timestamped outline, 40-row slide table,
20 quotes, caveats). The links below are the grounding used above; they are not endorsements.

**Ontology / semantic layer**
- https://www.scitepress.org/PublishedPapers/2026/154726/ — ontologies as the semantic backbone of LLM-driven software development.
- https://theconnectedlayer.com/posts/ontology-versioning-strategies-for-evolving-schemas
- https://enterprise-knowledge.com/top-5-tips-for-managing-and-versioning-an-ontology/
- https://dlthub.com/blog/ontology-engineering
- https://www.dataengineeringweekly.com/p/an-ontology-for-ai-agents-is-a-system
- https://polymathik.medium.com/why-ontologies-are-the-missing-layer-in-ai-agent-architecture-3f6ba117b7f2
- https://blog.traversaal.ai/ontology-driven-ai-agents-shared-knowledge-graph-enterprise/
- https://www.progress.com/blogs/the-resurgence-of-ontologies-ontology-driven-ai
- https://palantir.com/docs/foundry/architecture-center/ontology-system/
- https://palantir.com/docs/foundry/ontology/why-ontology/
- https://medium.com/@kalingwu/palantir-ontology-vs-semantic-layer-6305e4c8cf98

**GraphRAG / retrieval**
- https://microsoft.github.io/graphrag/
- https://aws.amazon.com/what-is/graphrag/
- https://newsletter.systemdesign.one/p/graph-retrieval-augmented-generation
- https://inria.hal.science/hal-05775660/document
- https://docs.code-graph-rag.com/
- https://www.developersdigest.tech/blog/owlpath-ontology-code-retrieval-coding-agents
- https://arxiv.org/pdf/2607.27249 (OwlPath)

**Code graphs / context**
- https://arxiv.org/html/2611.07286v1
- https://github.com/codegraph-ai/CodeGraph
- https://github.com/intuit/infigraph
- https://www.harness.io/blog/your-repo-is-a-knowledge-graph-you-just-dont-query-it-yet
- https://www.webuild-ai.com/insights/why-ai-coding-agents-need-a-context-graph-not-better-search
- https://pharaoh.so/blog/software-dependency-graph/
- https://doubletapp.ai/en/blog/168/codegraph

**Provenance / traceability**
- https://www.w3.org/TR/prov-o/
- https://pmc.ncbi.nlm.nih.gov/articles/PMC12376154/
- https://commons.erau.edu/edt/898/
- https://odsc.medium.com/why-provenance-is-the-key-to-ai-success-knowledge-graph-ontology-design-8baa83554ccb
- https://monarchinitiative.org/ontologies/sepio
- https://arxiv.org/abs/2607.18886 (TraceDev)
- https://arxiv.org/html/2504.19658v1

**Actions / permissions / governance**
- https://docs.aws.amazon.com/wellarchitected/latest/agentic-ai-lens/agentsec02-bp03.html
- https://workos.com/blog/ai-agent-permissions-checklist
- https://www.kognitos.com/blog/ai-agent-governance/
- https://www.modernsecurity.io/pages/blog?p=agentic-ai-permission-control-framework
- https://www.jetbrains.com/pages/ai-agents/security/security-best-practices/
- https://www.backslash.security/learning/how-to-build-an-allowlist-of-approved-ai-agent-skills-a-playbook-for-security

**Metrics / semantic layer**
- https://www.getdbt.com/blog/metric-definitions-ai-agents
- https://atlan.com/know/ai-agent/semantic-layer/semantic-layer-vs-metrics-layer/
- https://cube.dev/articles/semantic-layer-for-ai-agents-2026
- https://www.scalefree.com/knowledge/webinars/intermediate/semantic-layers-from-metric-chaos-to-trustworthy-agentic-ai/
- https://answers.databricks.com/ai-agents-give-wrong-answers-company-data-semantic-layers-metric-views-cCb0WpQQE8Q

**Self-improvement / memory**
- https://arxiv.org/html/2607.13104v1
- https://www.mindstudio.ai/blog/self-improving-ai-agent-feedback-loop
- https://pub.towardsai.net/your-agent-memory-probably-needs-an-ontology-just-not-the-one-you-think-f7ae28ca8325
- https://ijcai.org/proceedings/2025/0002.pdf (AriGraph)
- https://safeguard.sh/resources/blog/self-improving-ai-agents-explained-reflection-skill-libraries-and-memory
