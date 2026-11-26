# Spec Delta

## MODIFIED Requirements

### Requirement: Experiment provider configuration

Factory definitions SHALL declare an optional `experiments` block naming a provider and the secret
names that hold its API and SDK keys. `flipt` SHALL be a supported provider; `growthbook` SHALL
remain accepted for compatibility but SHALL NOT be called at run time.

#### Scenario: Flipt factory
- **WHEN** a factory declares `experiments.provider: flipt` with `apiKeySecret`
- **THEN** the manifest validates
- **AND** the secret value is resolved by name at run time, never stored in the definition

#### Scenario: GrowthBook factory
- **WHEN** a factory declares `experiments.provider: growthbook` with `apiKeySecret` and
  `projectKeySecret`
- **THEN** the manifest validates for backward compatibility
- **AND** the loop records `provider_not_supported` instead of calling GrowthBook

#### Scenario: Existing definitions
- **WHEN** a factory omits `experiments`
- **THEN** it validates unchanged
- **AND** no experiment provider is called

#### Scenario: Partial overrides
- **WHEN** a factory declares only a provider and prefix
- **THEN** host, namespace, environment and owner fall back to environment configuration
- **AND** the resolved values are reported honestly
