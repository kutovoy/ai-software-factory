# Tasks

- [x] 1.1 Add migration 026: `board` provider/source checks and `board_threads`.
- [x] 1.2 Add core board config, event normalization, work filter, gate command/token, projections and
      lease rules + unit tests.
- [x] 1.3 Add the board HTTP client (posts, replies, threads, tasks, claims) + unit tests.
- [x] 1.4 Add the worker projector (`projectBoardFactory` / `projectAllBoardFactories`) and start it in
      the worker loop.
- [x] 2.1 Add `apps/api/src/board.ts`: config view, signed ingress, work creation, gate decision, thread
      list/create, claim/release and manual projection.
- [x] 2.2 Register the routes; keep the signed ingress on the root app so `AUTH_REQUIRED=1` does not lock
      the watcher out.
- [x] 2.3 Update `apps/api/openapi.json` (7 paths, `board` tag) and pass the OpenAPI parity test.
- [x] 3.1 Add the console Board settings form, threads table and types.
- [x] 3.2 Update help (`factories/settings`).
- [x] 4.1 Add `docs/BOARD-WATCHER.md` (watcher snippet, gate reply format, tasks/leases, failure,
      security, local testing).
- [x] 4.2 Update README (feature + What's new), STATUS, ROADMAP, HANDOVER and DECISIONS (ADR-065).
- [x] 5.1 Unit tests: `packages/core/test/board.test.ts`, `apps/api/test/board.test.ts`.
- [x] 5.2 Playwright: `apps/web/e2e/board.spec.ts` (settings, signed ingest, duplicate, unsigned).
- [x] 5.3 `bun run ci` passed (1364 tests across 134 files).
- [x] 5.4 `openspec validate --all`.
- [x] 5.5 Smoke against the rebuilt compose stack (passed).
- [x] 5.6 Archive the change after verification.
