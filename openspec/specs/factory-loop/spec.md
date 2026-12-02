# factory-loop Specification

## Purpose
Defines the factory loop: work items moving through a stage graph, orchestrated by a foreman, pausing at
durable gates, reviewed by a committee, with an autonomy policy and a kill switch.

## Requirements

### Requirement: Work item record

A work item SHALL be a persisted, typed record with a stable id, source context, lineage, and current stage.

#### Scenario: Creation from a source
- **WHEN** a work item is created from a forge label, a Slack mention, a cron trigger, or a manual prompt
- **THEN** it records `id`, `type`, `source`, `sourceRef`, `title`, `stage`, and `factory`
- **AND** `sourceRef` is enough to reply to the original thread/issue

#### Scenario: Lineage
- **WHEN** a stage spawns a follow-up work item (e.g. a flaky test found during verify)
- **THEN** the child records `parentId`
- **AND** the parent's event log records the spawn

#### Scenario: Stage transition is recorded
- **WHEN** a work item moves from `spec` to `implement`
- **THEN** a `stage.changed` event records `from`, `to`, `by` (`foreman` or a human), and reason

### Requirement: Stage graph

The loop SHALL compile an ordered stage graph from the factory definition and SHALL reject unknown stages or
cycles.

#### Scenario: Default graph
- **WHEN** the definition declares `stages: [triage, spec, plan, implement, review, verify, ship]`
- **THEN** the compiled graph has those nodes in order with `needs` edges
- **AND** `review` may fan out to multiple reviewer children

#### Scenario: Invalid graph
- **WHEN** the definition references an unknown stage or creates a cycle
- **THEN** validation fails with `invalid_stage_graph` naming the offending node

### Requirement: Foreman dispatch

The foreman SHALL decide the next stage and dispatch it to the agent configured for that stage, enforcing
`spawnableBy`.

#### Scenario: Dispatch
- **WHEN** a stage is ready
- **THEN** the foreman starts a child `StageWorkflow` with the agent, model/harness, runner and tools
  declared for that stage
- **AND** the child run pins the work item's `definitionCommit`

#### Scenario: Unauthorized spawn
- **WHEN** an agent attempts to dispatch an agent not in its `spawnableBy` list
- **THEN** dispatch fails with `spawn_not_allowed`
- **AND** the attempt is recorded

#### Scenario: Judgement call
- **WHEN** triage must classify a work item
- **THEN** the foreman agent is invoked with a schema-constrained output (`implement|spec|wait|reject`)
- **AND** an invalid response is retried, then escalated to a human gate

### Requirement: Durable gates with SLA

Every stage SHALL have a gate resolved from policy; a gate SHALL be a durable wait that does not consume
worker capacity.

#### Scenario: Human gate
- **WHEN** a stage resolves to `human`
- **THEN** the loop waits for `submitGateDecision` (Update) without holding an activity slot
- **AND** the decision is one of `approve|reject|request_changes`
- **AND** the decision, actor and timestamp are recorded

#### Scenario: Request changes
- **WHEN** a gate returns `request_changes`
- **THEN** the work item returns to the previous stage with the feedback attached
- **AND** the loop count increments; exceeding the configured limit escalates to a human

#### Scenario: SLA
- **WHEN** a gate is undecided past its SLA
- **THEN** an escalation event is emitted and the item appears in the inbox with age
- **AND** the configured fallback applies: auto-reject when lights-on, auto-approve only when the autonomy
  policy and benchmark gate allow it

#### Scenario: Agent gate
- **WHEN** a stage resolves to `agent`
- **THEN** the stage's own verifier/scorer verdict satisfies the gate
- **AND** the event log records the verdict and its evidence

### Requirement: Review committee

The `review` stage SHALL run at least two independent reviewers when configured, plus a judge, and SHALL
produce an advisory verdict only.

#### Scenario: Two reviewers
- **WHEN** `reviewers >= 2`
- **THEN** two reviewer children run independently on the same commit
- **AND** a judge merges their findings into `{verdict, findings[], confidence}`

#### Scenario: Disagreement
- **WHEN** reviewers disagree
- **THEN** the verdict is `needs_human` and the item escalates to the review gate
- **AND** both reports are attached

#### Scenario: No approval authority
- **WHEN** the committee returns `approve`
- **THEN** no merge is performed and no approval is posted to the forge
- **AND** the verdict is recorded as advisory

### Requirement: Autonomy policy and kill switch

The loop SHALL support full autonomy (all stages agent-gated) and SHALL expose a global kill switch.

#### Scenario: Lights-off
- **WHEN** every stage resolves to `agent` and `mergePolicy` allows unattended merge
- **THEN** the loop runs without human gates
- **AND** it records `benchmarkGateRequired` until Phase 4 benchmarks exist
- **AND** enabling autonomy is refused while that flag is unresolved and no override is recorded

#### Scenario: Kill switch
- **WHEN** autonomy is paused
- **THEN** new stage dispatch stops
- **AND** every gate resolves to `human`
- **AND** a `autonomy.paused` event records the actor

### Requirement: Forge abstraction

The loop SHALL interact with repositories only through a `CodeForge` interface, with a fake backend for
tests and demos.

#### Scenario: Branch and PR
- **WHEN** the implement stage completes
- **THEN** the forge creates a branch, commits the change, and opens a pull request referencing the work item
- **AND** the PR url is recorded on the work item

#### Scenario: Agents never push to main
- **WHEN** any stage attempts to write to the default branch
- **THEN** the forge rejects it with `protected_branch`
- **AND** the run fails with that code

#### Scenario: Fake backend
- **WHEN** the fake forge is used
- **THEN** it keeps an in-memory repo, PRs, comments and checks
- **AND** it can simulate red checks deterministically

### Requirement: Autonomy read model

The console SHALL read autonomy state from the API rather than deriving it from work-item events.

#### Scenario: Read
- **WHEN** `GET /autonomy?factory=` is called
- **THEN** it returns the declared policy, whether autonomy is enabled or paused, the last actor/reason/time
- **AND** it returns the newest `autonomy.*` event as evidence

#### Scenario: No state
- **WHEN** autonomy was never enabled
- **THEN** the response states `enabled: false` with a reason
- **AND** it does not invent a timestamp

### Requirement: Work-item cancellation

A work item SHALL be cancellable, idempotently and with an audit trail.

#### Scenario: Cancel
- **WHEN** `POST /work-items/:id/cancel` carries an actor and reason
- **THEN** the in-flight stage workflow is cancelled
- **AND** the item ends `cancelled` with a `work_item.cancelled` event

#### Scenario: Repeat
- **WHEN** cancel is called again
- **THEN** the same terminal state is returned
- **AND** no second event is emitted

#### Scenario: Terminal item
- **WHEN** the item is already done or failed
- **THEN** the request is refused with `invalid_state`

### Requirement: Automation attestation parity

Work items created by automations SHALL follow the same autonomy/attestation path as manual items.

#### Scenario: Missing attestation
- **WHEN** an automation creates a work item while autonomy requires a benchmark attestation
- **AND** no matching attestation exists
- **THEN** the item runs with human gates
- **AND** an `autonomy.attestation_missing` event records why (no silent downgrade)

### Requirement: Work-item retry

An escalated, failed or blocked work item SHALL be retryable without creating a duplicate item.

#### Scenario: Retry escalated
- **WHEN** `POST /api/v1/work-items/:id/retry` is called with actor and reason
- **THEN** the item returns to `active` at its current stage
- **AND** the stage is dispatched again under a new attempt workflow id
- **AND** a `work_item.retried` event records actor, reason and the previous status

#### Scenario: Not retryable
- **WHEN** the item is `active` or `done`
- **THEN** the request is refused with `work_item_not_retryable`
- **AND** the reason names the current status

#### Scenario: Idempotent
- **WHEN** retry is submitted twice within the dedupe window
- **THEN** the second call returns the existing dispatch
- **AND** no second workflow starts

#### Scenario: Cancelled item
- **WHEN** the item was cancelled and is retried
- **THEN** cancellation flags are cleared
- **AND** the audit keeps the prior cancellation as history

### Requirement: Intake sources

Work items SHALL accept the sources `forge`, `slack`, `cron`, `manual`, `sentry`, `posthog`,
`linear`, `jira` and `api`.

#### Scenario: Source persisted
- **WHEN** an intake provider creates a work item
- **THEN** its `source` is one of the allowed values
- **AND** the existing loop starts at the factory's first stage

### Requirement: Governance levels

The factory loop SHALL respect the declared autonomy level when deciding unattended actions.

#### Scenario: Full autonomy
- **WHEN** `autonomyLevel` is `full` and the kill switch is enabled
- **THEN** non-denied actions may proceed unattended

#### Scenario: Assist
- **WHEN** `autonomyLevel` is `assist`
- **THEN** unattended actions are denied and recorded for human follow-up

### Requirement: Work-item runner override

A work item's explicit `runner` SHALL override the compiled stage node's runner for every
stage, while the fake harness still uses the ephemeral fake runner.

#### Scenario: Remote override
- **WHEN** a work item is created with `runner: remote`
- **THEN** every stage child run uses `remote`
- **AND** the stage node's declared runner does not silently replace it

#### Scenario: Retry
- **WHEN** an item created with a runner override is retried
- **THEN** the retry snapshot keeps the same runner override

#### Scenario: No override
- **WHEN** a work item has no explicit runner
- **THEN** the compiled stage node runner is used
- **AND** the factory default remains the final fallback

### Requirement: Mission feature work items

A work item MAY be created as a mission feature and SHALL link back to its mission and feature.

#### Scenario: Mission feature
- **WHEN** a mission dispatches a feature
- **THEN** the work item records `missionId` and `missionFeatureId`
- **AND** its source is `mission`
- **AND** it starts at `implement` because the mission plan supplies the feature spec and acceptance criteria

#### Scenario: Retry
- **WHEN** a mission feature work item is retried
- **THEN** it keeps its mission and feature links
- **AND** it resumes at its current stage under a new attempt

### Requirement: Slop stop conditions

A work item SHALL measure deterministic slop metrics after implementation and SHALL stop or escalate when
the risk-tiered budget is exceeded.

#### Scenario: Agent review overage
- **WHEN** an agent-gated review stage exceeds the budget
- **THEN** the gate resolves `request_changes`
- **AND** the feedback names the exceeded metrics

#### Scenario: Human review overage
- **WHEN** a human review gate exceeds the budget
- **THEN** the packet shows the overage
- **AND** approval requires an explicit waiver reason

### Requirement: Context pack

Every feature/work item SHALL receive a deterministic context pack before implementation.

#### Scenario: Pack contents
- **WHEN** a stage prompt is built
- **THEN** it includes relevant ADRs, architecture constraints, prior failures/PRs and test standards
- **AND** the pack is bounded and records its sources

### Requirement: Review packet v2

A review packet SHALL include budget vs actual, blast radius, proof artifacts, a deterministic read-first
list, decisions, reviewer roles and comprehension estimates.

#### Scenario: High-risk packet
- **WHEN** a high-risk work item reaches review
- **THEN** the packet lists high-risk paths, proof and the reviewer roles
- **AND** the human gate shows the packet before a decision

### Requirement: Review-capacity backpressure

Mission plan auto-approval SHALL refuse when the factory's review capacity is saturated.

#### Scenario: Saturated review queue
- **WHEN** open gates or unread diff lines exceed the configured capacity
- **THEN** auto-approval returns false with `review_capacity_exceeded`
- **AND** the reason names the exceeded cap

#### Scenario: Capacity available
- **WHEN** capacity is within bounds and the other autonomy conditions hold
- **THEN** a low-risk plan may auto-approve

### Requirement: Decision-linked pull requests

Pull request bodies SHALL link the work item, plan reference, risk tier, context pack and review packet so a
reviewer can reconstruct intent and evidence without leaving the forge.

#### Scenario: PR body
- **WHEN** a pull request is opened
- **THEN** the body names the work item and plan reference
- **AND** it names the risk tier, context pack and review-packet reference

### Requirement: Risk-aware routing

Routing SHALL consider the work item's risk tier. High-risk work SHALL use the deep inference tier even when
the prompt score is lower.

#### Scenario: High risk
- **WHEN** a high-risk work item is routed
- **THEN** the deep tier is selected
- **AND** the reason records the risk tier

#### Scenario: Low risk
- **WHEN** a low-risk work item is routed
- **THEN** the existing score-based tier selection applies

### Requirement: Standards stop condition

A review packet SHALL record public API/schema standards vs actual, and an exceeded standard SHALL stop an
agent review gate.

#### Scenario: Exceeded standard
- **WHEN** public API or schema changes exceed the configured cap
- **THEN** the packet reports `standards.status: exceeded`
- **AND** an agent review gate resolves `request_changes`

#### Scenario: Human gate
- **WHEN** a human review gate has an exceeded standard
- **THEN** the packet shows the counts
- **AND** approval requires an explicit waiver reason

### Requirement: Experiment flag lifecycle

When a factory declares `experiments.provider: flipt`, the loop SHALL ensure a boolean flag exists
before the first stage and SHALL evaluate it for a stable entity id. A provider failure SHALL be
recorded honestly and SHALL NOT block the loop or invent a value.

#### Scenario: Flag creation
- **WHEN** a work item starts and the provider is Flipt
- **THEN** the loop creates the flag if absent, or reuses it
- **AND** records `experiment.flag_created` with the provider, flag, namespace and environment

#### Scenario: Evaluation
- **WHEN** the flag exists and the service token resolves
- **THEN** the loop records `experiment.flag_evaluated` with the evaluated value
- **AND** the flag and value appear in the stage prompt and the pull-request body
- **AND** `entityId` is the Keycloak `sub` or a stable app user id, never an email

#### Scenario: Unresolvable secret
- **WHEN** the declared API token secret is missing
- **THEN** the loop records `experiment.failed` with the missing name
- **AND** it does not fabricate a flag or an evaluated value

#### Scenario: Unsupported provider
- **WHEN** a legacy definition declares `growthbook`
- **THEN** the loop records `experiment.failed` with `provider_not_supported`
- **AND** never calls GrowthBook

### Requirement: Idempotent experiment evidence

Re-running a stage or resuming after `continueAsNew` SHALL NOT duplicate the experiment events for
the same work item and flag.

#### Scenario: Replay
- **WHEN** the experiment activity runs again for the same work item and flag
- **THEN** it reuses the existing flag and does not append a second `experiment.flag_created`

### Requirement: Experiment outcomes and guardrails

A factory experiment SHALL record exposures and outcomes, compute a deterministic result at the review gate,
and stop the gate when the sample is insufficient or a numeric guardrail is breached.

#### Scenario: Result at the gate
- **WHEN** a Flipt flag has exposures and metric outcomes for its variants
- **THEN** the loop records `experiment.result` with per-variant counts, CI, p-value, sample status and guardrail
- **AND** the result is deterministic for the same input

#### Scenario: Insufficient sample
- **WHEN** any variant has fewer than the declared minimum sample
- **THEN** the result is `insufficient`
- **AND** an agent approval is refused; a human can waive with a reason

#### Scenario: Guardrail breach
- **WHEN** a numeric guardrail is outside its min/max
- **THEN** the result is `breached`
- **AND** the gate stops

#### Scenario: Missing guardrail data
- **WHEN** the guardrail metric has no observations
- **THEN** the status is `unknown`
- **AND** it is never reported as zero or ok

#### Scenario: Legacy advisory guardrail
- **WHEN** a plan carries only the legacy string `guardrail`
- **THEN** it is reported as advisory text
- **AND** no numeric threshold is invented

### Requirement: Experiment cleanup

A due experiment SHALL disable its flag, record `experiment.cleaned`, and open one removal work item.

#### Scenario: Cleanup due
- **WHEN** `cleanupAfterDays` elapses for a flag
- **THEN** the flag is disabled
- **AND** `experiment.cleaned` records the time and whether the disable succeeded
- **AND** a removal work item is started

#### Scenario: Cleanup not due
- **WHEN** the cleanup window has not elapsed
- **THEN** no cleanup runs
- **AND** the due date remains visible

### Requirement: Pre-patch test proof

A patch that modifies an existing test file SHALL carry a pre-patch proof: the test fails on the pre-patch
tree and passes after the patch. A missing or invalid proof SHALL stop the verify gate. A test file that is
newly added by the patch SHALL NOT require a pre-patch proof because it has no pre-patch version; it MAY be
recorded in the regression plan for visibility. A deleted test SHALL NOT require proof.

#### Scenario: Test proves the fix
- **WHEN** the patch modifies a test file and the verify run reports a passing `regression` check whose evidence
  states the test failed before the patch
- **THEN** the verify gate records `regression.evaluated` with `ok: true`
- **AND** the gate may pass

#### Scenario: Test already passes
- **WHEN** the test passes on the pre-patch tree
- **THEN** the decision is `test_does_not_prove_fix`
- **AND** the gate stops

#### Scenario: Missing proof
- **WHEN** the patch modifies a test file and no valid proof is recorded
- **THEN** the verify gate records `regression.missing`
- **AND** an agent gate requests changes; a human gate needs a recorded waiver

#### Scenario: New test file
- **WHEN** the patch adds a test file that did not exist on the base branch
- **THEN** no pre-patch proof is required
- **AND** the test file is recorded in the regression plan for visibility

#### Scenario: No test changed
- **WHEN** the patch changes no test file
- **THEN** no pre-patch proof is required

### Requirement: Comprehension debt gate

When a factory opts into `quality.reviewCapacity.maxUnreviewedModules`, enabling autonomy SHALL be refused while
the number of unreviewed top-level modules exceeds that cap, unless an audited override is recorded.

#### Scenario: Unreviewed modules above the cap
- **WHEN** `modulesWithoutHumanTouch` exceeds the configured cap and autonomy is enabled without an override
- **THEN** the request is refused with `comprehension_debt`
- **AND** the response names the modules

#### Scenario: No cap declared
- **WHEN** the factory does not declare `maxUnreviewedModules`
- **THEN** comprehension debt is reported, not enforced
- **AND** existing factories keep their behaviour

#### Scenario: Override
- **WHEN** an operator supplies `{actor, reason}` and enables autonomy
- **THEN** the override is recorded
- **AND** autonomy may widen

### Requirement: Review capacity on dispatch

New mission feature and automation work SHALL be refused while review capacity is saturated, unless an
audited override is recorded.

#### Scenario: Saturated factory
- **WHEN** a factory is saturated and a new feature is dispatched without an override
- **THEN** the dispatch is refused with `review_capacity_saturated`

### Requirement: Unified decision graph

The API SHALL expose a read-only decision graph that reconstructs a change from mission through gates, pull
request, merge and experiment.

#### Scenario: Change reconstruction
- **WHEN** `GET /factories/{id}/decision-graph` is called
- **THEN** the response links the mission, work item, gates, pull request and experiment nodes
- **AND** missing links are omitted, never inferred

### Requirement: Session lessons

A failed gate SHALL produce bounded, deterministic lesson proposals with provenance. A lesson SHALL enter a
context pack only after a human approval.

#### Scenario: Failed gate
- **WHEN** a gate resolves `request_changes` with feedback
- **THEN** the loop records one or more `lesson.proposed` events
- **AND** each lesson carries its run/work item/stage provenance

#### Scenario: No lesson invented
- **WHEN** the failure carries no structured evidence
- **THEN** no lesson is proposed

### Requirement: Benchmark-driven routing

Routing SHALL be able to choose a harness/model from measured benchmark results, requiring a minimum sample
and preferring pass rate then cost.

#### Scenario: Measured winner
- **WHEN** a stage has eligible results with sample >= the minimum
- **THEN** the highest pass rate wins
- **AND** cost breaks a tie

#### Scenario: No measurement
- **WHEN** no result meets the minimum sample
- **THEN** the decision reports an honest reason
- **AND** no configuration is promoted

### Requirement: Safe dark maintenance

A factory MAY declare an opt-in nightly maintenance automation that opens one small PR, stays within the
low-risk slop budget and is reverted by the merge queue when checks fail.

#### Scenario: Over budget
- **WHEN** the maintenance diff exceeds the low-risk budget
- **THEN** the change stops and needs a human waiver

#### Scenario: Red checks
- **WHEN** the merge queue checks fail
- **THEN** the change is reverted, not merged

### Requirement: Experiment-driven routing

A canary model/prompt variant SHALL be gated by the experiment success metric and guardrail; a breached
guardrail stops the variant and cleanup disables its flag.

#### Scenario: Guardrail breach
- **WHEN** the canary variant breaches the guardrail
- **THEN** the experiment result blocks the rollout
- **AND** cleanup is recorded

### Requirement: Test-change review

A patch that removes or rewrites an existing assertion or test declaration SHALL require an explicit
test-change review before the verify gate can auto-approve.

#### Scenario: Existing assertion removed
- **WHEN** the captured patch deletes an assertion/test declaration from an existing test file
- **THEN** the forge records `test.change_review` with the test files, deleted count and owner
- **AND** an agent gate reports `request_changes` until a human approval or waiver is recorded

#### Scenario: New tests only
- **WHEN** the patch adds a new test file or only adds assertions
- **THEN** no test-change review is required
- **AND** the normal validation path continues

#### Scenario: Waiver
- **WHEN** a `test.change_waived` waiver with an owner, reason and unexpired `expiresAt` is recorded
- **THEN** the gate may pass
- **AND** the review packet reports the waiver instead of a pending review

### Requirement: Dependency policy

A factory MAY declare `quality.dependencies`. When it does, every added dependency SHALL be checked against
the allowlist, denylist, package age, Scorecard and registry evidence before the verify gate passes.

#### Scenario: Denied or not allowlisted
- **WHEN** an added package is on the denylist or outside a non-empty allowlist
- **THEN** the forge records `dependency.changed` with a `violations` status
- **AND** an agent gate reports `request_changes`

#### Scenario: Registry evidence required
- **WHEN** `requireRegistryEvidence` is on and an added package has no evidence
- **THEN** the package is listed as `missing_evidence`
- **AND** the gate stops until evidence or a waiver is recorded

#### Scenario: Version bump
- **WHEN** a package appears in both the added and removed lines of the same `package.json`
- **THEN** it is treated as a version change, not a new dependency
- **AND** it does not require allowlist approval

### Requirement: Evidence attestation

The verify stage SHALL record an `evidence.attestation` bound to the pull request commit, and the merge
queue SHALL refuse a pull request whose branch head has no valid attestation.

#### Scenario: Attestation recorded
- **WHEN** the verify gate completes
- **THEN** `evidence.attestation` records the commit, definition commit, tool versions, validation and
  acceptance status, test-change and dependency status, waivers, approvals and a SHA-256 hash
- **AND** the review packet links the attestation

#### Scenario: Stale attestation
- **WHEN** the pull request branch head no longer matches the attested commit
- **THEN** the merge queue marks the item `needs_human` with an attestation reason
- **AND** nothing merges

#### Scenario: Invalid hash
- **WHEN** the stored payload does not hash to its recorded digest
- **THEN** the attestation is invalid
- **AND** the merge queue refuses the merge

### Requirement: Board-sourced work items

A work item MAY enter with `source: board`, carrying a `sourceRef` with the board message, channel and
URL. Its prompt SHALL frame the board text as untrusted data. A board-sourced item SHALL run through the
same stage graph, gates, review and merge path as any other item.

#### Scenario: Created from a board message
- **WHEN** a matching board root message creates work
- **THEN** the item has `source: board`
- **AND** its `sourceRef` identifies the board message and channel
- **AND** its prompt frames the text as untrusted data

#### Scenario: Normal loop
- **WHEN** a board-sourced item runs
- **THEN** it uses the factory's stage graph, gates and evidence rules unchanged

### Requirement: Board gate decisions

A board reply SHALL be able to decide a pending gate when it carries the bound token. The decision SHALL
record the actor as `board:<actor>` and SHALL be subject to the same validation, evidence and autonomy
checks as a console decision.

#### Scenario: Approve
- **WHEN** a verified reply carries a valid approve command and token
- **THEN** the gate is approved with actor `board:<actor>`

#### Scenario: Reject
- **WHEN** a verified reply carries a valid reject command and token
- **THEN** the gate is rejected with actor `board:<actor>`

#### Scenario: Invalid token
- **WHEN** the token does not match the pending attempt
- **THEN** the decision is refused
- **AND** the gate stays pending

### Requirement: Patch file status

The forge SHALL classify each file in a patch as `added`, `modified` or `deleted` against the branch base
snapshot. Downstream gates SHALL use the status to distinguish a new test from a changed test; a file
absent from the base is `added`, a file present in the base and changed is `modified`, and a file removed
by the patch is `deleted`.

#### Scenario: Added file
- **WHEN** the patch creates a file that is absent from the branch base
- **THEN** the forge records its status as `added`

#### Scenario: Modified file
- **WHEN** the patch changes a file that exists in the branch base
- **THEN** the forge records its status as `modified`

#### Scenario: Deleted file
- **WHEN** the patch removes a file that exists in the branch base
- **THEN** the forge records its status as `deleted`
