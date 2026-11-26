# Design

## Identity topology

```
Browser
  |-- console  localhost:3000  --OIDC--> Keycloak localhost:8081
  |-- forgejo  /extras/forgejo --OIDC--> Keycloak   (fallback: trusted X-WebAuth-User)
  |-- flipt    localhost:3102  --OIDC--> Keycloak

api / worker
  |-- Keycloak discovery + JWKS at http://keycloak:8080
  |-- Flipt REST at http://flipt:8080 with a static service token
```

Keycloak is imported from `keycloak/realm-factory.json`. The browser issuer is
`http://localhost:8081/realms/factory`; containers reach the same realm at
`http://keycloak:8080/realms/factory`. `KC_HOSTNAME_BACKCHANNEL_DYNAMIC=true` makes discovery
return internal token/JWKS endpoints while the issuer stays public, so the API can validate
`iss` against the public issuer and still call the internal endpoints.

Realm clients (confidential, local-development secrets in the import file):

| client | redirect URI |
|---|---|
| `factory-console` | `http://localhost:3000/api/v1/auth/oidc/callback` |
| `forgejo` | `http://localhost:3000/extras/forgejo/user/oauth2/keycloak/callback` |
| `flipt` | `http://localhost:3102/auth/v1/method/oidc/keycloak/callback` |

Groups `factory-admins` (admin) and `factory-members` (member). The seeded Keycloak user
`admin` has email `admin@factory.local`, is in `factory-admins`, and uses the same local
break-glass password as the console bootstrap (`factory-admin`). No password is synchronised
at run time; this is a seed only.

## Console OIDC

`apps/api/src/auth/oidc.ts`:

1. `start`: generate state, nonce and PKCE verifier; store them in a short-lived HttpOnly
   `factory_oidc` cookie; redirect to the discovered authorization endpoint.
2. `callback`: compare `state`, exchange the code at the discovered token endpoint with the
   verifier, verify the ID token with `jose` `jwtVerify` against the realm JWKS and
   `OIDC_ISSUER` / `OIDC_CLIENT_ID`.
3. Require `email_verified` (or the realm's verified-email claim) and a non-empty email.
4. Upsert by verified email:
   - existing user: link `oidc_issuer` / `oidc_subject`; promote to `admin` when the token
     carries `OIDC_ADMIN_GROUP` and the user is currently `member`;
   - new user: derive a unique username, insert with a `null` password hash, role from groups.
5. Create a console session exactly like local sign-in, so every existing route and the forge
   proxy keep working.

Config: `OIDC_ENABLED`, `OIDC_ISSUER`, `OIDC_DISCOVERY_URL`, `OIDC_CLIENT_ID`,
`OIDC_CLIENT_SECRET`, `OIDC_REDIRECT_URI`, `OIDC_POST_LOGOUT_REDIRECT_URI`,
`OIDC_ADMIN_GROUP`, `OIDC_AUTO_PROVISION`.

`GET /auth/config` is public and reports `{ oidcEnabled, localLoginEnabled }`; the login page
renders "Sign in with Keycloak" only when OIDC is enabled and keeps the password form as
break-glass.

Logout revokes the console session, clears the cookie and returns the Keycloak
`end_session_endpoint` URL when OIDC is configured; the browser follows it.

## Forgejo

Preferred: a Keycloak OAuth2 source registered by `scripts/forgejo-bootstrap.sh`:

```bash
forgejo admin auth add-oauth --name keycloak --provider openidConnect \
  --key "$FORGEJO_OIDC_CLIENT_ID" --secret "$FORGEJO_OIDC_CLIENT_SECRET" \
  --auto-discover-url "http://keycloak:8080/realms/factory/.well-known/openid-configuration" \
  --scopes "openid email profile"
```

The source is idempotent (list first, add when absent). The console proxy keeps injecting the
trusted `X-WebAuth-User` header for git-over-HTTP and the console identity, so both paths agree.

Fallback when discovery rejects the split issuer or the callback host: enable
`ENABLE_REVERSE_PROXY_AUTO_REGISTRATION`, seed the console admin in Forgejo, and keep
`ensureForgeOrg` idempotent. The fallback and its reason are recorded in the ADR.

## Flipt

Flipt v1.48 is used rather than v2: v2 is git-native and its write API is revision/protobuf-Any
based, while v1 offers a stable REST flag API, SQLite storage and OIDC in the OSS edition. This
is a deliberate deviation from the plan and is recorded in ADR-057.

- `config.yml`: SQLite at `/var/opt/flipt/flipt.db`, `authentication.required: true`,
  `session.domain: localhost`, OIDC provider `keycloak`, static token method enabled.
- Ports `3102:8080` (HTTP/UI) and `9100:9000` (gRPC).
- The factory uses a static token from `.env` (`FLIPT_API_TOKEN`). The browser uses OIDC.
- `scripts/flipt-bootstrap.sh` waits for `/health`, ensures namespace `factory` and writes
  `FLIPT_API_URL`, `FLIPT_PUBLIC_URL`, `FLIPT_NAMESPACE`, `FLIPT_ENVIRONMENT`,
  `FLIPT_API_TOKEN` to `.env` without printing secrets.

Flag lifecycle (`packages/orchestration/src/experiments/flipt.ts`):

- `ensureBooleanFlag`: `GET /api/v1/namespaces/{ns}/flags/{key}`, create with
  `POST /api/v1/namespaces/{ns}/flags` when 404, treat 409 as already existing.
- `evaluateBooleanFlag`: `POST /evaluate/v1/boolean` with `{ namespaceKey, flagKey, entityId }`.
- The activity keeps the existing `experiment.flag_created` / `_evaluated` / `experiment.failed`
  events, provider `flipt`, and an idempotent replay path.
- `entityId` is the Keycloak `sub` when present; otherwise a stable app user id. It is never an
  email or other PII.

## GrowthBook removal

Compose services, volumes, bootstrap script, menu entry and client are deleted. The schema keeps
`growthbook` in `EXPERIMENT_PROVIDERS` so old definitions still validate; the activity returns
`experiment.failed` with `provider_not_supported` and the loop continues without a flag.

## Compatibility

- Additive schema; old factories validate.
- Local password sign-in keeps working when OIDC is disabled (tests and single-user dev).
- The forge proxy path is unchanged; OIDC only changes how Forgejo authenticates the human.
