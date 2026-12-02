# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
