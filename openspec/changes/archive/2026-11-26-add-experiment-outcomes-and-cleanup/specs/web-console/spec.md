# Spec Delta

## ADDED Requirements

### Requirement: Experiment result card

Work-item detail SHALL show the deterministic experiment result and cleanup state from `experiment.*` events,
without inventing missing values.

#### Scenario: Result recorded
- **WHEN** the item carries `experiment.result`
- **THEN** the card shows sample status, minimum sample, p-value, significance, per-variant counts/rates/CI and
  the guardrail status

#### Scenario: No result
- **WHEN** the item carries no result event
- **THEN** the card says the result appears at the review gate
- **AND** no result is fabricated

#### Scenario: Cleanup
- **WHEN** the item carries `experiment.cleanup_due` or `experiment.cleaned`
- **THEN** the card shows the due date or the cleaned time and disabled state
