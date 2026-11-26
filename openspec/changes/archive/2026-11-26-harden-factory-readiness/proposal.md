# Proposal

## Why

Readiness exists as a deterministic report, but the factory can still widen autonomy on a stack that cannot
give an agent fast, reproducible feedback. The plan rejected a separate "workshop" product; this change keeps
readiness inside the existing quality gates.

## What Changes

- **Readiness gate for autonomy.** A factory with `readiness.enforceAutonomy` cannot widen autonomy below
  `ready`; the refusal names the missing checks, not a generic score.
- **Readiness report names gaps.** Tests, lint/typecheck, build, dev-env parity, docs, observability, security
  and task discovery are reported per check with a stable status.
- **Fast feedback.** The report flags missing or unbounded check scripts and local/CI parity gaps.
- **Tool and skill registry.** MCP servers and skills stay versioned, allowlisted per agent, and validated;
  `show-me` and `anti-slop` are first-class project skills.
- **Code mode is explicitly unavailable.** The harness has no bounded programmatic tool API; it is documented
  as deferred, not exposed as a no-op flag.

## Capabilities

### Modified Capabilities

- `agent-readiness`: readiness gate and named gaps.
- `web-console`: readiness page shows the gaps.

## Impact

- No new product, no second identity.
- Existing factories validate; enforcement is opt-in via `readiness.enforceAutonomy`.
- Code mode remains a documented deferral (ADR-055/062).
