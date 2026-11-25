# Design

## Deployment shape

GrowthBook runs as two services on the compose network:

- `growthbook` — front-end `:3000` and API `:3100`, one image.
- `growthbook-db` — MongoDB for organizations, keys and flag metadata.

GrowthBook requires the app and API on unique ports of the same site, so both are published on
localhost (`3100` and `3101`) and the console links to the front-end directly. Unlike Forgejo it
cannot be served under a subpath (its assets and API host are absolute), so the "External toolkit"
menu opens it in a new tab rather than proxying it.

The factory calls the API on the compose network at `http://growthbook:3100`; the browser uses
`http://localhost:3101`. Cookies stay on the `localhost` site.

## Bootstrap

`scripts/growthbook-bootstrap.sh` is idempotent:

1. wait for `/healthcheck` and the front-end;
2. register the first admin via `POST /auth/firsttime` (or log in when the org exists);
3. read the organization from `GET /user` (the API needs `X-Organization`);
4. reuse a valid `GROWTHBOOK_API_KEY` from `.env`, else create an admin secret key via `POST /keys`;
5. read the default project and `production` environment, or create them;
6. reuse or create a `factory` SDK connection (language `nodejs`) and take its client key;
7. write `GROWTHBOOK_API_HOST`, `GROWTHBOOK_API_KEY`, `GROWTHBOOK_SDK_KEY`,
   `GROWTHBOOK_PROJECT`, `GROWTHBOOK_ENVIRONMENT`, `GROWTHBOOK_OWNER` to `.env` without printing
   values, register the secret names, then recreate api + worker.

Feature creation needs an `owner` when the caller is a system API key; the bootstrap records the
admin email as `GROWTHBOOK_OWNER`.

## Flag lifecycle

The manifest block:

```yaml
experiments:
  provider: growthbook
  apiKeySecret: GROWTHBOOK_API_KEY
  projectKeySecret: GROWTHBOOK_SDK_KEY
  flagPrefix: hello_nextjs_
  requireCleanup: true
```

Optional `apiHost`, `project`, `environment`, `owner` override the environment defaults. Missing
values fall back to `GROWTHBOOK_*`; a declared provider with an unresolvable secret records
`experiment.failed` and does not invent a flag.

Before the first stage the factory calls `ensureExperimentFlagActivity`:

- flag id = plan `experiment.flag` or `<flagPrefix><slug(title)>`;
- `GET /api/v2/features/:id`; create a boolean, enabled-in-environment flag when absent;
- evaluate through `GET /api/features/:clientKey` and read the flag's default value;
- record `experiment.flag_created` and `experiment.flag_evaluated` (idempotent per item + flag).

The flag and value go into the stage prompt and the PR body (`Experiment: <flag> = <value>`), so a
reviewer can see the rollout control without leaving the forge.

## UI

The left rail groups Forgejo and GrowthBook under **External toolkit** (hidden when both are off).
Work-item detail projects the experiment events into a card: provider, flag, evaluated value,
environment, and a link to `${GROWTHBOOK_PUBLIC_URL}/features/<flag>`.

## Cleanup

`requireCleanup` and `cleanupAfterDays` are recorded on the flag event as `cleanupDueAt` when a
plan supplies a window. Enforcement (archive/removal gate) is a follow-up; the factory does not
pretend to clean up a flag it has not scheduled.
