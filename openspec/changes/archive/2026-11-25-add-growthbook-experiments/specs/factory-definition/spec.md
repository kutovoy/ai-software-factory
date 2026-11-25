# Spec Delta

## ADDED Requirements

### Requirement: Experiment provider configuration

Factory definitions SHALL declare an optional `experiments` block naming a provider and the secret
names that hold its API and SDK keys. `growthbook` SHALL be a supported provider.

#### Scenario: GrowthBook factory
- **WHEN** a factory declares `experiments.provider: growthbook` with `apiKeySecret` and
  `projectKeySecret`
- **THEN** the manifest validates
- **AND** the secret values are resolved by name at run time, never stored in the definition

#### Scenario: Existing definitions
- **WHEN** a factory omits `experiments`
- **THEN** it validates unchanged
- **AND** no experiment provider is called

#### Scenario: Partial overrides
- **WHEN** a factory declares only a provider and prefix
- **THEN** host, project, environment and owner fall back to environment configuration
- **AND** the resolved values are reported honestly
