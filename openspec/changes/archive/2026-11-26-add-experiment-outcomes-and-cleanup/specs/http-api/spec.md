# Spec Delta

## ADDED Requirements

### Requirement: Experiment ingest

The API SHALL accept app-facing exposure and outcome records for a flag, scoped by a factory experiment token
or an admin session, and hash the unit id before storing it.

#### Scenario: Exposure recorded
- **WHEN** a valid token posts `{variant, unitId}` to `/experiments/:flag/exposures`
- **THEN** the API appends `experiment.exposure` with a hashed unit id
- **AND** the raw unit id is not stored

#### Scenario: Outcome recorded
- **WHEN** a valid token posts `{variant, metric, value, unitId}` to `/experiments/:flag/outcomes`
- **THEN** the API appends `experiment.outcome`
- **AND** the value is finite

#### Scenario: Invalid token
- **WHEN** the token does not match `EXPERIMENT_INGEST_TOKEN`
- **THEN** the API returns `403 experiment_token_invalid`

#### Scenario: Unknown flag
- **WHEN** no work item owns the flag
- **THEN** the API returns `404 experiment_not_found`
