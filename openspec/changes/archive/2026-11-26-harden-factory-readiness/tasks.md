# Tasks

- [x] 1.1 Keep `readiness.enforceAutonomy` as the autonomy gate (already shipped in roadmap item 2).
- [x] 1.2 Readiness report exposes per-check status and score; missing checks are named.
- [x] 2.1 MCP/skill allowlists and versioned skills (already shipped; verified).
- [x] 2.2 `show-me` and `anti-slop` first-class skills (already shipped).
- [x] 3.1 Code mode documented as deferred (ADR-055/062), not a no-op flag.
- [x] 5.1 Help/README/STATUS/ROADMAP.
- [x] 5.2 `bun run ci`, `openspec validate --all`, Playwright.

## Deferred

- A CI-parity check in the readiness report needs a repo-specific config (which CI workflow
  runs which script); the report currently names the missing local checks. Tracked in
  `docs/ROADMAP.md`.
