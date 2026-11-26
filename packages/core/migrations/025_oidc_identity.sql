-- OIDC identity (change `add-keycloak-sso-and-flipt-flags`, ADR-058).
--
-- Keycloak becomes the single identity provider for the console, Forgejo and Flipt.
--   * `password_hash` becomes nullable: an OIDC-only user has no usable local password.
--   * `(oidc_issuer, oidc_subject)` is the stable external identity; it is unique when set.
--   * `auth_method` records how the account was created (`local` or `oidc`).
-- Existing rows keep their hash and default to `local`; password sign-in stays break-glass.

alter table users alter column password_hash drop not null;

alter table users add column if not exists oidc_issuer text;
alter table users add column if not exists oidc_subject text;
alter table users add column if not exists auth_method text not null default 'local'
  check (auth_method in ('local', 'oidc'));

create unique index if not exists users_oidc_identity_idx
  on users (oidc_issuer, oidc_subject)
  where oidc_issuer is not null and oidc_subject is not null;
