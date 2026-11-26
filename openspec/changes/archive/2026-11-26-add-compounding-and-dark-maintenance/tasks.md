# Tasks

- [x] 1.1 `extractLessons` / `mergeLessons` deterministic module + tests.
- [x] 1.2 Record `lesson.proposed` on `request_changes`.
- [x] 2.1 `chooseRouteFromBenchmarks` deterministic module + tests.
- [x] 3.1 Dark maintenance recipe + risk/budget/revert boundaries documented.
- [x] 3.2 Opt-in maintenance automation template at `docs/templates/nightly-maintenance.md`.
- [x] 4.1 Experiment-driven routing recipe documented (uses Phase 1 guardrail/cleanup).
- [x] 5.1 Help/README/STATUS/ROADMAP/DECISIONS.
- [x] 5.2 `bun run ci`, `openspec validate --all`, Playwright.

## Deferred

- Wiring stored benchmark results into the routing resolver needs a per-factory result store;
  `chooseRouteFromBenchmarks` is implemented and tested, and the resolver keeps the existing
  risk-aware choice until that store lands. Tracked in `docs/ROADMAP.md`.
