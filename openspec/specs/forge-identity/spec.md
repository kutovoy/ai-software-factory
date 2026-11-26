# forge-identity Specification

## Purpose
The local forge attributes requests to the signed-in console user.

## Requirements

### Requirement: Proxy identity

The forge proxy SHALL assert the session user's forge username, and Forgejo SHALL accept a human
identity through either a native OIDC source or the trusted `X-WebAuth-User` header, never a
password copied from the console.

#### Scenario: Signed in
- **WHEN** a request reaches `/extras/forgejo/*` with a valid session
- **THEN** the proxy sets `X-WebAuth-User` to that user's username

#### Scenario: Auth disabled
- **WHEN** auth is not required
- **THEN** the proxy falls back to `FORGEJO_ADMIN_USER`

#### Scenario: Personal organization
- **WHEN** a user signs in for the first time
- **THEN** the API best-effort creates organization `u-<username>` and makes the user an owner

#### Scenario: Native OIDC
- **WHEN** the Keycloak OAuth2 source is registered and the user signs in through the console
- **THEN** Forgejo accepts the Keycloak identity without a second password prompt

#### Scenario: Trusted header fallback
- **WHEN** native OIDC discovery is unavailable
- **THEN** the proxy asserts `X-WebAuth-User` for the signed-in console user
- **AND** `ENABLE_REVERSE_PROXY_AUTO_REGISTRATION` creates the Forgejo user on first request
- **AND** the seeded console admin exists in Forgejo

#### Scenario: Forge unreachable
- **WHEN** the forge cannot be reached
- **THEN** the console reports `forge_unavailable`
- **AND** the console session is not invalidated
