---
description: Creates the tested URL shortener microservice in site/.
harness:
  model: env:FACTORY_MODEL
  type: opencode
role: implement
runner: local-docker
spawnableBy:
  - foreman
---

# Implement

Create the URL shortener microservice in the `site/` directory of the
workspace. Keep it small and dependency-free at runtime:

- `site/package.json` with `dev`, `test` and `build` scripts. Use TypeScript and
  `node:http`; do not add a web framework. `test` runs the Node test runner on
  the compiled or `tsx`-executed tests; `build` runs `tsc --noEmit`.
- `site/src/server.ts` exporting `createServer()`:
  - `POST /api/shorturl` accepts JSON `{ "url": "https://…" }`, validates it is
    an absolute `http:`/`https:` URL, stores it once (idempotent by URL), and
    returns `201 { "original_url": "…", "short_url": "<code>" }`.
  - `GET /api/shorturl/:code` returns `302` with `Location: <original_url>`, or
    `404 { "error": "not found" }` for an unknown code.
  - `GET /api/shorturl` returns `200 { "links": [{ "original_url", "short_url" }] }`.
  - Invalid JSON or an invalid URL returns `400 { "error": "invalid url" }`.
- `site/test/server.test.ts` covering create, idempotency, invalid URL, redirect,
  unknown code and list.
- `site/README.md` with run/test instructions.

Do not run `npm install`; just write the files. Keep everything inside `site/`.
