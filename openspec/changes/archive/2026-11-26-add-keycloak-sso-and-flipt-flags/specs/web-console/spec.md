# Spec Delta

## MODIFIED Requirements

### Requirement: External toolkit menu

The left rail SHALL group external tools (Forgejo and Flipt) under an "External toolkit" submenu,
each hidden when its tool is disabled. GrowthBook SHALL no longer appear.

#### Scenario: Both tools enabled
- **WHEN** the forge and Flipt are enabled
- **THEN** the menu shows an External toolkit group with Forgejo and Flipt
- **AND** each link opens the tool
- **AND** no GrowthBook entry renders

#### Scenario: GrowthBook disabled
- **WHEN** `FLIPT_ENABLED=0`
- **THEN** the Flipt entry is absent
- **AND** Forgejo remains
- **AND** recorded experiment events stay readable
- **AND** no GrowthBook entry renders regardless of configuration

### Requirement: Experiment evidence card

Work-item detail SHALL show the recorded experiment: provider, flag, evaluated value, environment
and a link to the flag in Flipt.

#### Scenario: Flag created and evaluated
- **WHEN** a work item has `experiment.flag_created` and `experiment.flag_evaluated`
- **THEN** the detail page shows the flag and its value
- **AND** it links to the provider's flag page

#### Scenario: Failure
- **WHEN** a work item has `experiment.failed`
- **THEN** the card shows the failure reason
- **AND** it does not show a fabricated value

#### Scenario: No events
- **WHEN** the item carries no experiment events
- **THEN** the card is omitted
- **AND** nothing is inferred from the plan
