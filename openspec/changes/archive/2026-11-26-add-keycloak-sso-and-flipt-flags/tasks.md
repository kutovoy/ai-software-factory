# Tasks

## 1. Keycloak

- [x] 1.1 Add `keycloak` service + `keycloak` database bootstrap; realm import.
- [x] 1.2 Realm `factory`: clients `factory-console`, `forgejo`, `flipt`; groups and seeded admin.
- [x] 1.3 Wire OIDC env into api/worker/web; healthcheck in smoke.

## 2. Console OIDC

- [x] 2.1 Migration `025_oidc_identity.sql` (nullable password hash, issuer/subject, auth method).
- [x] 2.2 `apps/api/src/auth/oidc.ts`: discovery, PKCE/state/nonce, JWKS verification.
- [x] 2.3 Routes `/auth/config`, `/auth/oidc/start`, `/auth/oidc/callback`, OIDC-aware logout.
- [x] 2.4 User upsert by verified email, role mapping, unique username derivation.
- [x] 2.5 Login page "Sign in with Keycloak"; password form as break-glass.
- [x] 2.6 Tests: token verification, state mismatch, unverified email, upsert/role.

## 3. Forgejo

- [x] 3.1 Bootstrap registers the Keycloak OAuth2 source idempotently.
- [x] 3.2 Fallback: reverse-proxy auto-registration + seeded admin + idempotent org.
- [x] 3.3 Keep `X-WebAuth-User` proxy identity working.

## 4. Flipt

- [x] 4.1 Compose `flipt` service + `config.yml` (SQLite, OIDC, static token).
- [x] 4.2 `scripts/flipt-bootstrap.sh` (health, namespace, env, secret registration).
- [x] 4.3 Flipt client: ensure boolean flag, evaluate by `entityId`.
- [x] 4.4 Activity: provider `flipt`, idempotent events, honest failures, `growthbook` →
  `provider_not_supported`.

## 5. Removal and console

- [x] 5.1 Remove GrowthBook from compose, bootstrap and `.env` docs.
- [x] 5.2 External toolkit: Forgejo + Flipt; remove GrowthBook.
- [x] 5.3 Experiment card and mission/settings help point at Flipt.

## 6. Proof

- [x] 6.1 `hello-nextjs` declares `flipt`; cycle asserts flag + `true`.
- [x] 6.2 Help, README, STATUS, ROADMAP, DECISIONS (ADR-057/058/059), GLOSSARY.
- [x] 6.3 `bun run ci`, `openspec validate --all`, `bash scripts/smoke.sh`, Playwright,
  hello-world cycle.
