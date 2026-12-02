# Spec Delta

## ADDED Requirements

### Requirement: Board integration declaration

A factory definition MAY declare `board` in its `integrations` list, alongside the existing forge/chat
providers. The declaration says the factory uses a Vercel Board connection; the connection itself is
configured through the API by secret reference, not in the manifest. Existing definitions SHALL validate
unchanged.

#### Scenario: Board declared
- **WHEN** a factory declares `integrations: [board]`
- **THEN** the manifest validates
- **AND** the connection is still configured through the API, not the manifest

#### Scenario: Existing definition
- **WHEN** a factory omits `integrations`
- **THEN** it validates unchanged
- **AND** no board connection is implied
