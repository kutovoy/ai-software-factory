---
description: Runs the URL shortener tests and a curl smoke test.
harness:
  model: env:FACTORY_MODEL
  type: opencode
role: verify
runner: local-docker
spawnableBy:
  - foreman
---

# QA

Verify the generated URL shortener by actually running it. Do not edit the
service source; temporary test files are fine.

1. Confirm `site/package.json`, `site/src/server.ts`, `site/test/server.test.ts`
   and `site/README.md` exist, and that the routes match the spec.
2. In `site/`, install dependencies if the project needs a test runner
   (`npm install` is allowed for the verify stage), then run the project's
   `npm test` and `npm run build` (or `tsc --noEmit`). Report the exact output.
3. Start the server on port 3100 (`PORT=3100 npm run dev` or the project's
   start command). Wait until it responds.
4. Curl smoke test:
   - `curl -sS -X POST http://127.0.0.1:3100/api/shorturl -H 'content-type: application/json' -d '{"url":"https://example.com/a"}'`
     returns a `short_url`;
   - `curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' http://127.0.0.1:3100/api/shorturl/<code>`
     returns `302` and the original URL;
   - `curl -sS http://127.0.0.1:3100/api/shorturl` lists the link;
   - posting an invalid URL returns `400 {"error":"invalid url"}`.
5. Stop the server. Remove any temporary files you created.

Report PASS only when the tests, build and smoke test pass; otherwise FAIL with
the failing output and the URL. End with the JSON verdict block required by the
stage.
