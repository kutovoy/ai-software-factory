# Proposal

## Why

The factory can generate more change than humans can verify or understand. The previous hardening added slop
budgets, review capacity and a decision trail, but three gaps remain: a test that passes before the fix proves
nothing, comprehension debt is reported but does not gate autonomy, and an audit still means querying several
tables. This change closes those gaps with deterministic checks, not another dashboard.

## What Changes

- **Pre-patch test proof.** A `regression` validation tier; the forge records `regression.required` when the
  patch changes a test file; the verify gate requires `regression.evaluated` (fails before, passes after) and
  records `regression.missing` otherwise. `planRegressionProof`/`decideRegressionProof` reject a test that
  passes pre-patch, a test that still fails, and a command that cannot run.
- **Comprehension debt gate.** `ComprehensionMetrics` lists unreviewed top-level modules; enabling autonomy is
  refused while `modulesWithoutHumanTouch > 0` unless an audited override is recorded.
- **Capacity on dispatch.** The capacity check is applied before new mission features/automation work are
  dispatched, not only when autonomy is widened.
- **Unified decision graph.** `GET /api/v1/factories/{id}/decision-graph` reconstructs mission → work item →
  gates → pull request → merge → experiment from the read model; missing links are omitted, never inferred.

## Capabilities

### Modified Capabilities

- `validation-contract`: regression tier and pre-patch proof.
- `factory-loop`: regression gate, comprehension autonomy gate, dispatch capacity.
- `web-console`: decision-graph surface and help.

## Impact

- Additive event types; no DB migration.
- The verify run produces the two exit codes; the gate is deterministic. A runner-side executor is the next step.
- Existing contracts validate; the regression tier is opt-in until a patch changes a test file.
