# Spec Delta

## ADDED Requirements

### Requirement: Pre-patch test proof

A patch that adds or changes a test file SHALL carry a pre-patch proof: the test fails on the pre-patch tree
and passes after the patch. A missing or invalid proof SHALL stop the verify gate.

#### Scenario: Test proves the fix
- **WHEN** the patch changes a test file and the verify run reports a passing `regression` check whose evidence
  states the test failed before the patch
- **THEN** the verify gate records `regression.evaluated` with `ok: true`
- **AND** the gate may pass

#### Scenario: Test already passes
- **WHEN** the test passes on the pre-patch tree
- **THEN** the decision is `test_does_not_prove_fix`
- **AND** the gate stops

#### Scenario: Missing proof
- **WHEN** the patch changes a test file and no valid proof is recorded
- **THEN** the verify gate records `regression.missing`
- **AND** an agent gate requests changes; a human gate needs a recorded waiver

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
