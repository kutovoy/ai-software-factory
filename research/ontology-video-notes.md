# Video notes — "Is Ontology the AI Breakthrough That Actually Threatens Jobs" (TechWithCorey)

Research artifact for the Software Factory project. Everything below is grounded in the video's
own captions and on-screen frames; nothing is inferred from outside sources unless explicitly marked
as *[my annotation]*.

## Metadata

| Field | Value |
|---|---|
| Title | Is Ontology the AI Breakthrough That Actually Threatens Jobs |
| Channel | TechWithCorey |
| Upload date | 2026-09-20 |
| Duration | 11:54 (714 s) |
| Views / likes at fetch | 457,440 / 6,133 |
| URL | https://www.youtube.com/watch?v=upVkmKSH2Ds |
| Format fetched | 1920x1080, 50 fps, VP9/Opus (yt-dlp `399+251`) |
| Captions | YouTube auto-generated English (`video.en.vtt`), 243 cues, complete 0:00–11:54 |
| Description tags | ontology, agentic AI, Palantir, Databricks, knowledge graphs, GraphRAG, RAG, MCP, agent skills |

Local artifacts (temp, not committed):

```
/private/var/folders/bg/wzyvwlr97y5992ghyhgrfzfw0000gn/T/opencode/ontology-video/
  video.webm            full video+audio
  video.en.vtt          auto captions with word-level timings
  transcript.txt        deduplicated timestamped transcript (41 paragraphs)
  frames/all/s-NNN.jpg  71 frames sampled every 10 s (s-NNN == NNN*10 seconds)
  frames/sheets/        6 contact sheets (4x3 tiles) used to spot slide changes
  frames/key/           selected frames re-extracted at full resolution
```

Scene-change detection (`select='gt(scene,0.3)'`, and again at `0.12`) produced **zero** frames —
the deck is a continuous animated explainer with fades and motion graphics, not hard cuts. Frames
were therefore sampled on a fixed 10 s grid and read individually.

---

## Thesis in one paragraph

LLMs know the world in general but nothing about *your* world. Each generation of tooling solved one
slice of that gap: prompt stuffing → RAG (retrieval) → grounding (verifiability) → knowledge graphs
(relationships) → MCP (connectivity to tools) → agent skills (procedural knowledge). Each layer fixed
its own problem and left *meaning* unsolved, and the layers live in different systems with different
vocabularies. An **ontology** — a shared model of what exists, what it means, how it connects, and
what can happen to it, including permitted actions and security — is the connective tissue that makes
those layers coherent. It stops being optional once AI moves from answering questions to taking
actions inside an organisation: two companies with the identical model differ only by whether the
model is given a coherent world model or a pile of disconnected tools.

---

## Timestamped outline (all 12 chapters)

| Time | Section | What happens |
|---|---|---|
| 0:00–0:36 | Why ontology suddenly matters | Hook. Palantir and Databricks are pushing "ontology"; the concept is decades old, AI is what changed. "They knew an enormous amount about the world. But they knew almost nothing about yours." |
| 0:36–1:48 | AI's context problem | Example prompt "What orders are currently at risk of missing delivery this week?" — the model parses every word but knows nothing of your orders, inventory, warehouses, delivery rules, systems, or permissions. Named "the context problem". Then prompt-stuffing: documents, policies, product info, DB results, customer records — "that worked" until volume exploded. |
| 1:48–3:17 | RAG | Retrieval: rank chunks against the prompt, inject the top few. Introduces "grounding" (answers connected to verifiable sources). Then the limitation: 10M documents, 5 retrieved paragraphs are still *pieces*; "client", "account", "customer_id", "billing entity", "organisation" all denote the same thing and the AI has no idea. Key line: retrieving information ≠ understanding the structure of a business. |
| 3:17–4:46 | Knowledge graphs | Entities + relations: customer→order→product→warehouse→manufacturer. Cites Microsoft's GraphRAG work (graphs alongside retrieval, reason across relationships instead of nearest passages). But: knowing two things are connected doesn't say what they *mean* in the org or what you're allowed to do with them. |
| 4:46–5:52 | MCP (on-screen title card "PART 3 — MODEL CONTEXT PROTOCOL (MCP)") | AI moved from answering to acting (search DB, read file, call API, create ticket, run code). Per-integration bespoke connectors didn't scale → MCP standardises discovery of resources, tools, prompts. The subtle gap: "MCP can give the AI the phone numbers. But it doesn't necessarily give it the organisation chart." Salesforce vs SAP vs Snowflake vs inventory vs support: which customer maps to which account, which stock is sellable, what "active" means per system, which system is authoritative, which actions are permitted. |
| 5:52–6:51 | Agent skills (on-screen card "PART 04 — AGENT SKILL") | Reusable instructions/scripts/resources = procedural knowledge: "here is how we process a refund", "how we investigate an outage", "how we prepare a quarterly report". Then a recap of the stack that now exists: RAG, grounding, knowledge graphs, MCP, skills, databases, documents, APIs, permissions — "each solves an important problem, but they live in different layers, systems, teams, representations of the world." |
| 6:51–7:39 | Ontology: a shared model of the business | Definition: "a shared model of what exists in a particular world, what those things mean, how they relate to each other and, in more operational implementations, what can happen to them." Airline example: aircraft, flights, passengers, pilots, crew, airports, maintenance events, gates, baggage, weather. Relations carry meaning: flight *uses* aircraft; aircraft *has state* maintenance→unavailable; pilot *assigned to* flight; flight *departs from* airport; a delayed aircraft cascades to a later flight. |
| 7:39–8:31 | An AI agent inside an airline | Prompt: "Flight 284 has been delayed by three hours. What downstream problems will this create, and what should we do?" Without structure the agent must search scheduling, aircraft, crew, passenger systems and procedures and stitch them together. With an ontology it has "something closer to a map of the organisation" — this flight uses this aircraft, that aircraft flies again later, those passengers are affected, crew have max duty hours, these alternative aircraft exist — and crucially it knows the **actions**: reassign aircraft, notify operations, change gate, rebook passengers, request approval. |
| 8:31–9:03 | Why Palantir and Databricks are betting on it | Palantir: ontology is more than a data model — it connects real-world objects and relationships with **functions, actions and security**; "it isn't merely describing the business, it is creating a machine-readable version of how the business operates." Databricks "Genie Ontology" described as a map of a company's data and business to help AI understand the environment accurately. |
| 9:03–9:34 | Bringing the layers together | Ontology doesn't replace anything: it makes RAG more meaningful; knowledge graphs can be part of how relations are represented; MCP becomes the interface through which agents reach ontology-backed resources and actions; skills tell an agent how to run a process *using the concepts and actions defined in that world*. "The ontology becomes the connective tissue." |
| 9:34–11:04 | Why autonomous agents need shared meaning (on-screen card "PART 06") | Chatbot errors are recoverable because a human is driving; agent actions are not. Summarising an inventory report wrong is annoying; an autonomous procurement agent that misreads "available inventory" is a different class of problem. "The more AI moves from answering questions to making decisions and taking actions, the more important shared meaning becomes." Ontology didn't appear suddenly — the need did: text generation needed more information, retrieval needed grounding, tool use needed protocols/security/scalability, specialised work needed skills; active participation needs understanding of *your* world: what exists, what it means, how it connects, what can be trusted, what rules apply, what actions are possible, who may perform them. |
| 11:04–11:54 | Same intelligence, different understanding | Closing: the differentiator stops being the model. Same model + disconnected tools/docs/DBs vs same model + coherent organisational model = "same intelligence, completely different understanding". "The next generation of AI may not be defined by how much the model knows. It may be defined by how well the model understands the world we give it." |

Chapter markers match the description exactly (12 chapters, listed above).

---

## Key claims, definitions and named tooling

### Definitions used in the video

1. **Context problem** (1:02) — the model is intelligent but has no access to your orders, inventory,
   warehouses, delivery rules, systems or permissions.
2. **Grounding** (2:11) — "a grounded AI response is one connected to information we can actually
   verify"; grounding in documents, databases, search results, trusted sources.
3. **RAG** (1:55) — search for relevant information, retrieve a few pieces, place them in context.
4. **Knowledge graph** (3:21) — represents things *and the relationships between them*, versus isolated
   text chunks.
5. **MCP** (4:28) — Model Context Protocol, standardises how AI applications connect to external
   resources, tools and prompts; agents discover tools through a common interface.
6. **Agent skill** (5:52–6:02) — "reusable instructions, scripts and resources for performing a
   particular job… procedural knowledge".
7. **Ontology** (6:54) — "a shared model of what exists in a particular world, what those things mean,
   how they relate to each other and, in more operational implementations, what can happen to them."
   On-screen decomposition at 7:00 and 7:20: **what exists · what it means · how it connects · what can
   happen**.
8. **Operational ontology** (8:31) — Palantir's version: objects + relationships + **functions + actions
   + security**, i.e. a machine-readable model of how the business operates.

### Named standards / products / work

| Thing | Mentioned at | How it is used |
|---|---|---|
| RAG | 1:55 | retrieval layer |
| Grounding | 2:11 | verifiability layer |
| Microsoft **GraphRAG** | 3:36 | knowledge graphs alongside retrieval to reason across relationships |
| **MCP** (Model Context Protocol) | 4:28–5:41 | tool/resource discovery; illustrated with a ByteByteGo diagram (Claude → MCP client → MCP servers) |
| **Agent skills** | 5:52–6:18 | procedural knowledge; on-screen `SKILL.md`-style frontmatter (`name: pr-review`, `description: Reviews pull requests for code quality…`) |
| **Palantir ontology** | 8:31–8:52 | objects + relations + functions + actions + security |
| **Databricks Genie Ontology** | 8:52–9:03 | "a map of a company's data and business" |
| Permissions / security | 1:02, 5:41, 8:31, 10:52 | access control as part of the model, not an afterthought |

**Not mentioned anywhere in the video:** OWL, RDF, RDFS, SHACL, SPARQL, JSON-LD, property graphs,
Cypher, semantic layers (dbt/Snowflake semantic layer), triple stores, entity resolution tooling,
ontology-authoring tools (Protégé), schema.org. The talk stays at the conceptual/vendor level. *[my
annotation: this is the single biggest gap for anyone trying to implement it — see Caveats.]*

### The concrete workflow shown (the only worked example)

The airline sequence (7:39–8:31) is the one end-to-end demo:

1. Ontology graph on screen: `FLIGHTS —uses→ AIRCRAFT —has state→ MAINTENANCE (UNAVAILABLE)`,
   `PILOTS —assigned to→ FLIGHTS`, `FLIGHTS —departs from→ AIRPORTS`, plus `PASSENGERS`, `CREW`,
   `LATER FLIGHT`, `ALTERNATIVE AVAILABLE`.
2. Operator prompt: *"Flight 284 has been delayed by three hours. What downstream problems will this
   create and what should we do?"*
3. Contrast shown first (7:55): without the ontology the assistant's trace is
   "Searching scheduling systems… / aircraft systems… / crew systems… / passenger systems… /
   Reading operating procedures…" — i.e. N independent searches and a manual join.
4. With the ontology (8:00–8:15): the assistant states "Flight 284 uses this aircraft. The same
   aircraft has a later flight. Connecting passengers are affected." then "Alternative available".
5. Actions surface (8:15, on-screen "PROPOSED ACTIONS"): **Reassign aircraft**. Earlier frame
   (5:45) shows a second action shape: "CHANGE INVENTORY — PERMISSION DENIED — Required permission is
   missing. Request blocked, no changes made."

Note the framing: the ontology's job is not to store data but to make the *join* and the *allowed
action set* explicit before the agent acts. The screen labels it "illustrative action request".

---

## Slide-by-slide table

Frames sampled every 10 s (`s-NNN` = NNN × 10 s). Only slides carrying content are listed; purely
decorative frames are grouped.

| Time | Slide text / diagram | Significance |
|---|---|---|
| 0:00 | Databricks logo, white on black | Opens on the vendor that is pushing ontology; establishes the frame "this is a data-platform story". |
| 0:20 | "If it's so important…" | Rhetorical setup — why now, if the idea is decades old. |
| 0:30 | "TO UNDERSTAND WHY," | Transition. |
| 0:40 | "BUT NOT YOURS." | The core asymmetry: general world knowledge vs your world. |
| 0:50 | "ASK AN EARLY LANGUAGE MODEL: What orders are currently at risk of missing delivery this week?" + atom icon labelled "General knowledge", "It understands every word." | Establishes that parsing ≠ knowing. |
| 1:00 | "But it has no idea about your business. / Company context: missing" with red ✗ against "Your orders" | The missing-context motif (✗ marks) that recurs all video. |
| 1:10 | Same, with ✗ against Your orders, Inventory, Warehouse, Customer, Delivery rules, Business systems | Enumerates the six things an agent needs and doesn't have. |
| 1:20 | "THE CONTEXT PROBLEM" — atom icon between two dots, "Intelligence / Without context, it isn't useful." | Names the problem the whole video is an answer to. |
| 1:30 | "GIVE IT MORE CONTEXT." — MODEL CONTEXT box → Language model | Prompt stuffing. |
| 1:40 | Same, context box now lists Documents, Company policies, Product information, Database results, Customer records + green ✓ "That worked." | Prompt stuffing worked, then broke on volume. |
| 1:50 | "THE NEXT IDEA / Retrieval" | Section card. |
| 2:00 | "CHUNKS RANKED AGAINST THE PROMPT" — Warehouse stock: awaiting arrival (1), Late-arrival rule: flag delivery risk (2), Order 284: delivery due Friday (3); "Selected chunks enter the model's context" + chat panel answering "Order 284 may miss Friday's delivery: the required stock has not arr…" | The RAG loop, concretely. |
| 2:30 | "GROUNDING" — same answer panel, footnote markers [1][2] | Grounding = citations back to verifiable sources. |
| 2:40 | "GROUNDING / Connected to information we can verify." with paragraph 1/2 source cards | Explicit definition on screen. |
| 2:50 | "10 MILLION DOCUMENTS" — wall of document icons | Scale argument for why stuffing fails. |
| 3:00 | "WHAT DO THESE PIECES MEAN?" — 5 paragraph cards labelled Paragraph 1…5 | RAG returns pieces, not meaning. |
| 3:10 | "ISOLATED PIECES OF TEXT" — 5 grey cards | Same point, restated. |
| 3:20 | Five boxes: CLIENT / ACCOUNT / Database: CUSTOMER_ID / Finance system: BILLING ENTITY / CRM: ORGANISATION, all pointing at a centre node "AI — Meaning unresolved" | **The synonym/entity-resolution slide.** The strongest concrete argument in the video. |
| 3:30 | "RETRIEVING INFORMATION" (stacked text cards) **≠** "UNDERSTANDING STRUCTURE" (connected node graph), centre node "Meaning unresolved"; the five synonym boxes ghosted behind | The thesis in one image. |
| 3:40 | Graph: CUSTOMER —placed→ ORDER —contains→ PRODUCT —stored at→ WAREHOUSE —supplied by→ (manufacturer node) | Knowledge-graph modelling, labelled edges. |
| 3:50 | "KNOWLEDGE GRAPHS / Relationships between things" + right-hand stack list RAG, GROUNDING, **KNOWLEDGE GRAPHS** (highlighted red) | Stack metaphor introduced: each new layer is added to a growing list. |
| 4:10 | GraphRAG-style screenshot: "UPLOAD ARTIFACTS / DOWNLOAD GRAPHRAG / DATA TABLES", 3D/2D toggle, "Show Labels", "Include Documents / Text Units / Entities / Communities", dense coloured node cloud | The Microsoft GraphRAG visual reference (3:36 in speech). |
| 4:30 | "Database" box → AI "using tools" | Tools era. |
| 4:40 | ByteByteGo "What is Model Context Protocol": MCP Host (Claude / IDE / AI app) → MCP Clients → MCP Servers (Resources, Tools, Prompts) | The MCP architecture; credited to ByteByteGo on screen. |
| 4:50 | Same diagram, servers resolving to logos (Google Drive, GitHub etc.) | MCP as universal adapter. |
| 5:00 | "THE PHONE NUMBERS" (blank list) vs "THE ORGANISATION CHART" (nodes with ✗) — "Not automatically provided by connectivity." | **Best metaphor in the video** for the MCP gap. |
| 5:10 | AI AGENT → Salesforce, SAP, Snowflake, Inventory system, Customer support; "Tools discovered through a common interface." | Five-tool reality. |
| 5:20 | Same + chat panel: "Which stock can actually be sold? / Inventory on hand / **?** / Stock available to sell" and caption "A number still needs a business definition." | **The metric-semantics slide**: same number, two meanings. |
| 5:30 | Same + red panel "CHANGE INVENTORY — Illustrative action request — 🔒 PERMISSION DENIED — Required permission is missing. Request blocked, no changes made." | Actions need permissions; the model must know them. |
| 5:50 | "PART 04 / AGENT SKILL" | Section card. |
| 6:00 | "AGENT SKILLS / REUSABLE PROCEDURAL KNOWLEDGE" — "PROCESS A REFUND" row with progress bar | Skills = procedures. |
| 6:10 | Code editor showing a skill file: `name: pr-review`, `description: Reviews pull requests for code quality. Use when reviewing PRs or checking code changes.` followed by markdown sections (When to use, What to check, How to report) | Concrete artifact format: frontmatter + procedural markdown. |
| 6:20 | Stack recap: RAG, GROUNDING, KNOWLEDGE GRAPHS, MCP (left column) / SKILLS, DATABASES, DOCUMENTS, APIS (right column) / PERMISSIONS (centre) | The nine-layer inventory the ontology has to unify. |
| 6:30 | Icon cards cycling: "MCP — Access to resources and tools", "APIs — Actions in other systems", "KNOWLEDGE GRAPHS — Relationships between things" | Animated recap of each layer. |
| 7:00 | "A SHARED MODEL OF YOUR WORLD" | Section title. |
| 7:20 | Four nodes on a zig-zag: **WHAT EXISTS · WHAT IT MEANS · HOW IT CONNECTS · WHAT CAN HAPPEN** | **The operative definition of ontology** used for the rest of the talk. |
| 7:30 | "A SHARED MODEL OF YOUR WORLD" + aircraft at centre with PILOTS, FLIGHTS, PASSENGERS, CREW, AIRPORTS, MAINTENANCE around it | Domain inventory for the airline example. |
| 7:40 | Aircraft graph with labelled edges: PILOTS —assigned to→ FLIGHTS —uses→ AIRCRAFT —has state→ MAINTENANCE (UNAVAILABLE), FLIGHTS —departs from→ AIRPORTS | Relations carry operational meaning. |
| 8:00 | "Operations assistant" panel, prompt being typed: "Flight 284 has been delay…", graph at left with FLIGHT 284, MAINTENANCE, LATER FLIGHT, "DELAYED BY 3 HOURS" | The worked example begins. |
| 8:10 | Assistant trace: "Thinking: checking separate systems… / Searching scheduling systems… / Searching aircraft systems…" (no-ontology baseline) | Shows the cost the ontology removes. |
| 8:20 | "Connected through the ontology" + "Searching scheduling systems… aircraft… crew… passenger… Reading operating procedures…" | Contrast: same trace, but now driven by the model rather than by ad-hoc search. |
| 8:30 | "Connected through the ontology · Flight 284 uses this aircraft. The same aircraft has a later flight. Connecting passengers are affected." + graph with "ALTERNATIVE AVAILABLE" | The reasoning result. |
| 8:40 | "PROPOSED ACTIONS" + "Connected through the ontology · **Reassign aircraft**", alternative aircraft shown in green | Actions as first-class ontology citizens. |
| 9:00 | Palantir-style diagram: "ONTOLOGY: ENERGY / The Ontology: 'Scalable Ops' Data Infrastructure" with SIMULATION (Option 01/02), ANALYTICS (charts), WORKFLOWS (checklists + ACTION) above a data plane | Vendor illustration of ontology-as-operating-surface: simulation, analytics, workflow actions all sit on one model. |
| 9:10 | Same diagram, data plane only, labelled "DATA" | Layer separation: data → ontology → apps. |
| 9:20 | DATA plane + chip labels: Sensor Data, ERP Data, Maintenance Data, Real-time Drill Data, Seismic Data, Production Volumes, SCADA, Completion Data, Digital Well Files, Well Test Data, Financial Data, Model Outputs, Emissions Data, Land Data, Commodity Pricing, "+ More" | Heterogeneous sources an ontology has to unify (oil & gas example, vendor footage). |
| 9:30 | "ONTOLOGY / Shared meaning" single node | Ontology as the hub. |
| 9:40 | "ONTOLOGY / Shared meaning" + RAG "More meaningful retrieval" and KNOWLEDGE GRAPHS "Representing relationships" | Ontology doesn't replace retrieval or graphs; it contextualises them. |
| 9:50 | Full hub: RAG, KNOWLEDGE GRAPHS, **MCP "Access to resources and actions"**, **SKILLS "Processes using shared concepts"** all pointing into ONTOLOGY | The complete integration diagram — the most reusable artifact in the video. |
| 9:55 | "PART 06" | Section card. |
| 10:00 | Context-picker UI: "Hold ⌘ and click on a node to add or remove it from your selection. / ✨ Extract the cost data from the invoice PDFs, and add … / Connecting to AI Assist / What can the AI assistant access? **4 inputs selected**" | Practical governance UX: the human scopes what the agent may see before it runs. |
| 10:10 | NVIDIA AI-stack style diagram: ANALYTICS & WORKFLOWS / AUTOMATIONS (NVIDIA) / PRODUCTS & SDKs on top; **ONTOLOGY** as a green horizontal bar in the middle with typed object nodes (Vendor object with fields Name, Status, Risk Level, Lead time, Changeover LT(hr), Fill rate, Vendor footprint) and typed links (HAS_INVENTORY, PRODUCES, HAS_FACILITY, PART_OF, LOCATED_IN, OFFERS); MODELS (NeMo, NIM, cuOpt, PyTorch, RAPIDS) and DATA / SYSTEMS OF ACTION below | **The clearest architectural claim in the video**: ontology is a layer between raw data/models and analytics/automation/actions, with typed objects and typed relations carrying business fields. |
| 10:20 | Lowe's storefront, then Lowe's truck | Stock footage: "real business world". |
| 10:30 | Shipping-route map with green/red lanes, port nodes | Illustrative logistics optimisation. |
| 10:40 | Supply Chain Optimization dashboard: "Event alerts / Suggested: Reroute Shipping Lanes to Increase Supply by 40% / Predicted Ports / Event Analysis / Option 1" + bar chart + "Identified Lanes of Interest", "Cost Summary: 225 TEU / $11,250,000", "Recommendations", "Review" | Agent-facing ops console grounded in a business model — the "actions + approval" surface. |
| 10:50 | Same dashboard, "Option 3", alternative lanes, per-lane cost cards ($150,000 / $90,000 / $240,000 / 50 FEU $1,080,000 …) | Scenario comparison over the model. |
| 11:00 | AIP logo tile surrounded by prompt tiles ("How can I optimise a…", "How can I monitor a…", "Help me plan f…", "Show me fut…", "Automate", "Help") | Vendor UI: ontology-backed assistant entry points. |
| 11:10 | Two panels: "AI / Same model" with red ✗ to TOOLS, DOCUMENTS, DATABASES ‖ "AI / Same model" wired to TOOLS, DOCUMENTS, DATABASES with green connectors | **The closing argument as a diagram.** |
| 11:20 | Right panel only, all-green connectors, "That difference could be enormous." | Payoff. |
| 11:40 | "Thanks for watching / Like / Subscribe" | Outro. |

---

## Direct quotes (short, verbatim from captions)

- **0:31** "They knew an enormous amount about the world. But they knew almost nothing about yours."
- **1:02** "The AI might be intelligent. But intelligence without context isn't particularly useful."
- **2:11** "A grounded AI response is one connected to information we can actually verify."
- **3:04** "We had become very good at retrieving information. But retrieving information and understanding
  the structure of a business are not the same thing."
- **3:55** "Knowing that two things are connected doesn't necessarily tell an AI what those things mean
  inside an organisation. Or what it is allowed to do with them."
- **5:04** "MCP can give the AI the phone numbers. But it doesn't necessarily give it the organisation chart."
- **5:24** "Which customer in Salesforce corresponds to which account in SAP? … Which system is authoritative?"
- **5:41** "Connectivity solved one problem but created many more. However, meaning remained."
  *(auto-caption wording; the intended sense is that meaning stayed the unsolved problem)*
- **6:35** "Every one of these solves an important problem. But historically, they have often lived in
  different layers. Different systems. Different teams. Different representations of the world."
- **6:54** "An ontology is essentially a shared model of what exists in a particular world, what those
  things mean, how they relate to each other and, in more operational implementations, what can happen
  to them."
- **8:31** "This is why Palantir talks about ontology as more than a data model. Their implementation
  connects real-world objects and relationships with functions, actions and security."
- **8:35** "It isn't merely describing the business. It is creating a machine-readable version of how the
  business operates."
- **8:52** Databricks' Genie Ontology "is described as a map of a company's data and business, designed to
  help AI understand that environment more accurately."
- **9:27** "The ontology becomes the connective tissue."
- **9:34** "A chatbot can afford to misunderstand something occasionally, as the human driving it can
  correct its mistake. However, an agent automatically taking actions inside a company cannot."
- **9:48** "If you ask an AI to summarise an inventory report and it misunderstands one field, that is
  annoying. But if you give an autonomous procurement agent permission to place orders and it
  misunderstands what 'available inventory' means, then that becomes a very different problem."
- **10:03** "The more AI moves from answering questions to making decisions and taking actions, the more
  important shared meaning becomes."
- **10:52** "What things exist. What they mean. How they connect. Which information can be trusted.
  What rules apply. What actions are possible. And who is allowed to perform them."
- **11:12** "Two companies might use exactly the same underlying model. But one gives that model a
  collection of disconnected tools, documents and databases. The other gives it a coherent model of the
  organisation those systems represent. They have the same intelligence. But completely different
  understanding."
- **11:28** "The next generation of AI may not be defined by how much the model knows. It may be defined
  by how well the model understands the world we give it."

---

## What might be useful for a software factory

Ideas are ordered roughly by leverage. Each is a *candidate*, not a decision; each cites the timestamp it
came from. *[my annotation]* marks the mapping from the video's enterprise framing to our domain.

1. **Make the ontology a versioned definition file, like `factory.yaml`** (from 6:54, 8:35).
   The factory already stores agents, automations, scorers, benchmarks and routing as git-versioned code.
   Add `factories/<name>/ontology.yaml` declaring entity types (Run, WorkItem, Gate, Agent, Scorer,
   Benchmark, Artifact, PR, Incident), typed relations (`Run —produced→ Artifact`, `Gate —approves→ Run`,
   `Scorer —scores→ Run`) and named actions (`merge_pr`, `deploy`, `approve_gate`, `reassign_agent`).
   This is the one change that makes the rest of these ideas possible, and it fits the existing
   "definitions are code, DB only indexes them" rule in AGENTS.md.

2. **A typed action registry with per-agent permissions** (from 5:41, 8:15, 8:31, 10:52).
   The airline example's payload is "it can understand the actions that exist: reassign aircraft, notify
   operations, change a gate, rebook passengers, and request approval" — plus Palantir's "functions,
   actions and security" and the on-screen "PERMISSION DENIED — Required permission is missing. Request
   blocked, no changes made." For us: every mutating operation an agent can perform (write file, run
   shell, push branch, merge, deploy, call an external API) is declared in the ontology with a permission
   scope, and the runner refuses undeclared actions. That is a concrete, testable safety invariant.

3. **Resolve synonyms across adapters and tools into one vocabulary** (from 3:20, 3:30).
   The CLIENT / ACCOUNT / CUSTOMER_ID / BILLING ENTITY / ORGANISATION slide is exactly our problem:
   opencode, Claude Code and Codex adapters all emit slightly different event names ("tool call",
   "tool_use", "function_call"), and the web UI, scorers and benchmarks each invent their own. A small
   canonical vocabulary with explicit aliases, checked in CI, kills a whole class of integration bugs.

4. **Define metric semantics, not just metric names** (from 5:20 "A number still needs a business
   definition.").
   "Inventory on hand" vs "stock available to sell" is our "tests pass" vs "tests green on the merge
   commit", "done" vs "gates satisfied", "cost per run" vs "tokens billed". Every scorer and gate should
   reference a named, defined metric from the ontology rather than re-deriving it, otherwise benchmark
   comparisons silently compare different things.

5. **Model the event log as entities, and query it — not grep it** (from 3:21, 3:40, 6:35).
   Runs already emit append-only JSONL. Projecting those events into ontology entities (a work item, its
   stage transitions, its gate decisions, its artifacts) gives agents and the self-improvement loop a
   structured query surface instead of string-matching logs. This is the "knowledge graph" layer applied
   to our own audit trail.

6. **GraphRAG over specs, ADRs and change history for triage/spec agents** (from 3:36).
   The video cites Microsoft's GraphRAG explicitly. Our corpus (openspec/specs, changes, docs/DECISIONS,
   research/, past run logs) is a natural graph: change → spec delta → task → commit → run → scorer
   result. Retrieval over that graph would let a triage agent answer "what did we decide about X and
   which change implemented it" instead of retrieving five unrelated paragraphs.

7. **Skills reference ontology concepts and actions, not raw tool names** (from 9:08–9:27 "Skills can
   tell an agent how to perform a process using the concepts and actions defined within that world").
   Our skills (`code-review-and-quality`, `test-driven-development`, `shipping-and-launch`, …) currently
   speak in tool names. Binding them to ontology actions (`run_tests`, `open_pr`, `request_approval`)
   makes a skill portable across harnesses and lets the permission layer validate it statically.

8. **Pre-flight resolution before irreversible actions** (from 9:34–10:03, 8:15).
   The procurement example is the strongest argument in the video for *our* risk profile: an agent that
   misreads a definition and then acts is categorically worse than one that misreads and reports. A gate
   in the runner that requires the agent to resolve (entity, action, permission, target) and emit the
   resolved triple before any mutating call — merge, deploy, force-push — would catch exactly the failure
   the video describes.

9. **Ontology-aware gates with role-based approval** (from 8:31 "functions, actions and security",
   10:52 "who is allowed to perform them", 10:00 context picker "What can the AI assistant access?
   4 inputs selected").
   Gate definitions should reference ontology actions and approver roles rather than free-text
   descriptions, so "who may approve this gate" is machine-checkable. The context-picker frame is a good
   UX precedent: the human scopes the agent's accessible inputs before the run, which maps directly onto
   our "lights on by default" checkpoint model.

10. **One ontology, many harnesses** (from 11:12 "same model, different understanding" — inverted).
    If every adapter emits events in the same ontology terms, then swapping opencode for Claude Code or
    Codex changes the harness but not the semantics of a run. That is a precondition for the benchmark
    comparability the project wants, and it is a much cheaper claim to defend than "our agents are
    smarter".

11. **Authority resolution: git is the source of truth for definitions, the DB only indexes** (from 5:24
    "Which system is authoritative?").
    The video's question is our ADR already: definitions live in files + commits, the UI must round-trip.
    Making that authority explicit *in the ontology* (each entity type declares its authoritative store)
    prevents the UI from silently becoming the source of truth — the exact failure mode AGENTS.md warns
    about.

12. **Treat "what can happen" as part of the schema from day one** (from 7:20, the four-node slide).
    Most "knowledge graph" efforts stop at *what exists / how it connects* and then bolt actions on later.
    The video's operative definition includes **what can happen**, which for a software factory means the
    action set is part of the definition file, versioned and diffable alongside agents and automations —
    and therefore reviewable in a PR like everything else.

---

## Caveats: hype vs. implementable

**What is solid and implementable**

- The layered-gap diagnosis (RAG → grounding → KG → MCP → skills → ontology) is accurate and matches
  observable reality; each layer did solve its own problem and did leave meaning unsolved.
- The synonym/entity-resolution argument (3:20) and the metric-definition argument (5:20) are concrete,
  cheap to act on, and don't require any vendor.
- "Actions and permissions belong in the model" (8:31) is a genuinely useful architectural claim, and it
  is testable: you can assert that an undeclared action is refused.
- The "same model, different understanding" framing (11:12) is a defensible way to talk about value that
  isn't model-dependent.

**What is hype, hand-waving or unverified**

- **No formalism is named.** OWL, RDF, SHACL, SPARQL, property graphs, JSON-LD, semantic layers — none
  appear. "Ontology" is used in the loose Palantir/Databricks sense (data model + actions + security),
  which is *not* the W3C/description-logic sense. Anyone implementing from this video still has to choose
  a representation, a query language and a validation story. The video gives none.
- **No maintenance story.** The hardest real problem — who authors the ontology, how it stays in sync with
  drifting schemas, how you version it, how you detect when the model and reality diverge — is not
  mentioned once. The video presents the ontology as an achieved artifact, not as a program.
- **Vendor claims are taken at face value.** Palantir's and Databricks' descriptions are quoted from
  marketing ("a map of a company's data and business") with no benchmark, no cost, no failure case, no
  customer evidence. No numbers anywhere in the video.
- **No LLM+ontology mechanics.** How does an agent actually *use* the ontology — schema injection into the
  prompt, tool-mediated queries, constrained decoding, validation of outputs against shapes? Unaddressed.
  The agent trace shown ("Connected through the ontology…") is a mock UI, not a demonstrated system.
- **The worked example is explicitly illustrative.** The airline graph and the "CHANGE INVENTORY —
  Illustrative action request" panel are hand-built mockups; the Palantir oil & gas, NVIDIA stack, Lowe's
  logistics and AIP screens are vendor/stock footage (the MCP diagram is credited to ByteByteGo on
  screen). Nothing in the video is a live end-to-end demo.
- **The title's jobs claim is never argued.** Despite "Actually Threatens Jobs" in the title, there is no
  labour-market evidence, no automation-risk analysis, no discussion of which roles change. It is a
  clickbait hook; the body is purely architectural. Do not cite this video for job-impact claims.
- **"Ontology makes RAG more meaningful" is asserted, not measured.** No retrieval-quality comparison, no
  before/after eval. In practice, ontology-augmented retrieval often costs more (authoring, latency,
  drift) than it saves, and the video does not engage with that trade-off.
- **Scope creep risk.** By bundling data model + relations + functions + actions + security + semantics
  under one word, the video makes "adopt an ontology" sound like one decision when it is at least four
  (schema, action model, permission model, governance). For a small team this is the main practical trap.

**Net assessment for the Software Factory**

Adopt the *discipline*, not the *product*: a small, git-versioned, CI-validated ontology of the factory's
own entities, actions and metrics (ideas 1–5), because those pay off immediately in scorer comparability,
adapter portability and action safety. Treat GraphRAG-over-history (idea 6) and role-based gates (idea 9)
as next-step experiments with measurable outcomes. Do **not** attempt a Palantir-style operational
ontology with functions, security and simulation as a first move — the video gives no evidence that the
cost is justified at our scale, and the maintenance burden is exactly what it omits.
