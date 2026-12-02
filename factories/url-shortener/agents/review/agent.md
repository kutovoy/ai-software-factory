---
description: Reviews the URL shortener for correctness, validation, idempotency and minimal scope.
harness:
  model: env:FACTORY_REVIEW_MODEL
  type: opencode
role: review
runner: local-docker
spawnableBy:
  - foreman
---

# Review

Review the diff. Check that:

- the service lives in `site/` and nothing outside it changed;
- `POST /api/shorturl` validates absolute `http(s)` URLs and returns
  `400 { "error": "invalid url" }` for invalid input;
- the same URL returns the same short code (idempotent), and the list has no
  duplicates;
- `GET /api/shorturl/:code` returns `302` with the original URL, and an unknown
  code returns `404`;
- `GET /api/shorturl` returns the expected `links` shape;
- the tests cover create, idempotency, invalid URL, redirect, unknown code and
  list, and `npm test` / the build are wired correctly.

Report findings; do not edit files.
