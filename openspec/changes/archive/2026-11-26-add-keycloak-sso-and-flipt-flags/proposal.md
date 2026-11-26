# Proposal

## Why

GrowthBook requires a password and its OIDC SSO is Enterprise-only. That left the console with
one identity and the flag tool with another, and Forgejo still fell back to a login page because
reverse-proxy auto-registration was disabled and the console admin was never seeded. The factory
needs one identity across the console, the forge and the flag service, and a flag provider whose
SSO is available without a license.

## What Changes

- **Keycloak as the single identity provider.** Compose runs Keycloak 26 with a `factory` realm,
  a `keycloak` database in the existing Postgres, and three confidential clients:
  `factory-console`, `forgejo` and `flipt`. Groups `factory-admins` / `factory-members` map to
  console roles.
- **Console OIDC sign-in.** `GET /api/v1/auth/oidc/start` and `/callback` implement authorization
  code + PKCE, state/nonce, ID-token verification through the realm JWKS (`iss`, `aud`, `exp`,
  `email_verified`), and user upsert by verified email. Local password sign-in stays as
  break-glass. A `/auth/config` route tells the login page whether OIDC is available.
- **Forgejo native OIDC.** A bootstrap step registers a Keycloak OAuth2 source with Forgejo's
  admin CLI. If discovery/backchannel fails, the fallback is trusted-header auth with
  `ENABLE_REVERSE_PROXY_AUTO_REGISTRATION`, a seeded console admin and idempotent personal-org
  creation. No password is ever copied between systems.
- **Flipt replaces GrowthBook.** Compose runs Flipt v1 (SQLite storage, OIDC via Keycloak, a static
  service token for the factory). The factory's flag client creates/reads/evaluates a boolean flag
  through the Flipt REST API using the Keycloak `sub` (or a stable app user id) as `entityId`.
- **GrowthBook removed.** The service, bootstrap, menu entry and SDK path are removed. The
  `growthbook` provider value stays accepted by the schema for old definitions, but the loop
  records `experiment.failed` with `provider_not_supported` instead of calling it.
- **Hello-world proof.** `hello-nextjs` declares `experiments.provider: flipt`; the cycle script
  asserts the flag exists in Flipt and evaluates to `true`.

## Capabilities

### Modified Capabilities

- `console-auth`: OIDC sign-in, config route, user upsert and role mapping, local break-glass.
- `forge-identity`: native OIDC source with a trusted-header fallback.
- `factory-definition`: `flipt` provider; `growthbook` accepted but unsupported.
- `factory-loop`: Flipt flag lifecycle, honest `provider_not_supported` failure.
- `web-console`: External toolkit shows Forgejo + Flipt; experiment card links to Flipt.

## Impact

- Compose adds Keycloak and Flipt, removes GrowthBook + MongoDB.
- One DB migration (`025_oidc_identity.sql`): nullable password hash, `oidc_issuer`,
  `oidc_subject`, `auth_method`, unique index.
- New dependency: `jose` in `apps/api` for JWKS/ID-token verification.
- Secrets stay in `.env`; realm client secrets are local-development values documented as such.
- Tests: OIDC verifier, user upsert, Flipt client, schema compatibility, nav/experiment projection.
