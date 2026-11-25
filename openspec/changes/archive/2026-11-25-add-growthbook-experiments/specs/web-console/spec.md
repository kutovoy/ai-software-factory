# Spec Delta

## ADDED Requirements

### Requirement: External toolkit menu

The left rail SHALL group external tools (Forgejo and GrowthBook) under an "External toolkit"
submenu, each hidden when its tool is disabled.

#### Scenario: Both tools enabled
- **WHEN** the forge and GrowthBook are enabled
- **THEN** the menu shows an External toolkit group with Forgejo and GrowthBook
- **AND** each link opens the tool

#### Scenario: GrowthBook disabled
- **WHEN** `GROWTHBOOK_ENABLED=0`
- **THEN** the GrowthBook entry is absent
- **AND** Forgejo remains

### Requirement: Experiment evidence card

Work-item detail SHALL show the recorded experiment: provider, flag, evaluated value, environment
and a link to the feature in GrowthBook.

#### Scenario: Flag created and evaluated
- **WHEN** a work item has `experiment.flag_created` and `experiment.flag_evaluated`
- **THEN** the detail page shows the flag and its value
- **AND** it links to the provider's feature page

#### Scenario: Failure
- **WHEN** a work item has `experiment.failed`
- **THEN** the card shows the failure reason
- **AND** it does not show a fabricated value
