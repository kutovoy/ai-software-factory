---
description: Writes the acceptance criteria and file plan for the URL shortener API.
harness:
  model: env:FACTORY_MODEL
  type: opencode
role: spec
runner: local-docker
spawnableBy:
  - foreman
---

# Spec

Write a short spec for the URL shortener microservice in `site/`:

- `package.json` with `dev`, `test` and `build` scripts; TypeScript; no runtime
  dependencies (use `node:http`).
- `src/server.ts` exporting `createServer()` with these routes:
  - `POST /api/shorturl` with JSON `{ "url": "<http(s) url>" }` returns
    `201 { "original_url": "<url>", "short_url": "<code>" }`; a missing,
    malformed or non-http(s) URL returns `400 { "error": "invalid url" }`.
  - `GET /api/shorturl/:code` redirects with `302` and `Location: <original_url>`;
    an unknown code returns `404 { "error": "not found" }`.
  - `GET /api/shorturl` returns `{ "links": [{ "original_url", "short_url" }] }`.
- An in-memory store; the short code is deterministic and idempotent for the same
  URL (a stable hash encoded in base62 is fine).
- `test/server.test.ts` with tests for create, idempotency, invalid URL,
  redirect, unknown code and list.
- `README.md` with run/test instructions.

The checks the verify stage will apply are: `npm test` passes, `npm run build`
(or `tsc --noEmit`) passes, and a curl smoke test exercises create → redirect →
list. Do not write the implementation.
