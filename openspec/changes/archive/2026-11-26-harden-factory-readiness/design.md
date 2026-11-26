# Design

## Readiness

`scanReadiness` reads the local checkout and definition and returns per-check statuses plus a score. The
existing `readiness.enforceAutonomy` gate already refuses autonomy below `ready`; this change keeps that as the
single enforcement point and makes the refusal carry the missing check ids.

## Fast feedback

The report flags a repo that has no `test`/`typecheck`/`lint`/`build` script, a check with no bounded command,
or a CI config that does not run the same command as the local script. It does not run the checks (that stays in
the runner); it reports what an agent would have to guess.

## Tool and skill registry

MCP servers are registered per factory with an allowlist per agent (already enforced). Skills are versioned
files; `show-me` and `anti-slop` are first-class project skills. A skill without a version/provenance is
reported, not silently loaded.

## Code mode

The harness adapter exposes streaming, tool calls and permissions, not a bounded programmatic tool API. Code
mode stays deferred and is documented; a UI toggle would be a lie.
