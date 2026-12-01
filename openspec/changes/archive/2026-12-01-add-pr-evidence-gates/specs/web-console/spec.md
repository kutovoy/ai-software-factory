# Spec Delta

## ADDED Requirements

### Requirement: PR evidence on the review packet

The review packet SHALL surface test-change review, dependency policy, acceptance criteria and the
commit-bound attestation so a reviewer can see the evidence behind a gate.

#### Scenario: Evidence section
- **WHEN** a review packet is rendered for a work item with recorded PR evidence
- **THEN** the card shows test-change status, dependency status, criterion status and attestation commit/hash
- **AND** a pending review or violation is visually marked

#### Scenario: Older packet
- **WHEN** a packet was recorded before this change
- **THEN** the missing sections are omitted
- **AND** no evidence is invented
