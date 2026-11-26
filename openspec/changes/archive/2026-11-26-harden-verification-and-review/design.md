# Design

## Pre-patch proof

The forge applies the patch and records `regression.required` with `testFiles`, `command` and `baseRef` when a
changed path matches a test layout. The verify stage reads the status:

- no `regression.required` → no extra requirement;
- required and `regression.evaluated.ok === true` → pass;
- otherwise `regression.missing` → `validationFailed` (agent gate `request_changes`, human gate needs a waiver).

`planRegressionProof` ignores deleted tests and reports `no_regression_test` or `base_ref_missing` instead of
guessing. `decideRegressionProof` accepts only `prePatchExitCode != 0` and `patchedExitCode == 0`; exit 127 is
`test_command_unavailable`, not a pass. The verify run (runner sandbox) executes the two commands; the gate never
trusts a prose claim.

## Comprehension gate

`comprehensionForFactory` already counts unreviewed modules. The metric now carries the sorted module list.
`setAutonomyForApi` refuses enabling autonomy when the list is non-empty unless `{actor, reason}` override is
recorded. Pausing always works. The read model exposes the list for the autonomy page.

## Capacity on dispatch

The mission feature creation and automation fire paths read `reviewCapacityForFactory` before creating a work
item. A saturated factory refuses with `review_capacity_saturated`; an explicit override is recorded. The check
does not run for pausing, cancellation or read paths.

## Decision graph

`getDecisionGraphForApi` projects:

- mission → work item (`contains`);
- work item → gate (`waits_on`), approved gate → pull request (`approved`);
- work item → pull request (`opened`);
- work item → experiment (`experiment.flag_created` / `experiment.result` / `experiment.cleaned`).

Every node carries the row/event it came from; a missing PR or experiment is omitted. The graph is read-only and
bounded (500 items, 2000 gates/events).
