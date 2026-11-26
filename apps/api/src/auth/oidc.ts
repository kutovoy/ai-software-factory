import { createHash, randomBytes } from 'node:crypto';
import type { Context, Hono } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  createSession,
  upsertOidcUser,
  type User,
} from '@factory/core';
import { getSql } from '@factory/orchestration';
import type { ApiConfig } from '../config';
import { ApiError } from '../errors';
import { ensureForgeOrg } from '../forge-org';
import { log } from '../logger';

/**
 * Console OIDC sign-in through Keycloak (change `add-keycloak-sso-and-flipt-flags`, ADR-058).
 *
 * Authorization code + PKCE. `state`, `nonce` and the verifier live in a short-lived
 * HttpOnly cookie; the ID token is verified against the realm JWKS with `iss`/`aud`/`exp`
 * checks. Only a **verified** email may link or create an account. Local password sign-in
 * stays available as break-glass (`/auth/login`), and an OIDC-only account has no hash.
 *
 * Discovery is fetched from the compose-network URL (`OIDC_DISCOVERY_URL`) while the issuer
 * validated against the token is the browser-facing one (`OIDC_ISSUER`). Keycloak's
 * `KC_HOSTNAME_BACKCHANNEL_DYNAMIC` makes the discovered token/JWKS endpoints internal.
 */

export const OIDC_STATE_COOKIE = 'factory_oidc';
const STATE_TTL_MS = 10 * 60 * 1000;
const DISCOVERY_TTL_MS = 5 * 60 * 1000;

interface OidcDiscovery {
  issuer: string;
  authorization_endpoint: string;
  token_endpoint: string;
  jwks_uri: string;
  end_session_endpoint?: string;
}

interface PendingLogin {
  state: string;
  nonce: string;
  verifier: string;
  next: string | null;
  exp: number;
}

let discoveryCache: { url: string; at: number; doc: OidcDiscovery } | null = null;
let jwksCache: { url: string; set: ReturnType<typeof createRemoteJWKSet> } | null = null;

/** True when the operator configured OIDC with a client id and secret. */
export function oidcConfigured(config: ApiConfig): boolean {
  return Boolean(config.oidcEnabled && config.oidcClientId && config.oidcClientSecret);
}

/** Only same-origin absolute paths are valid `next` targets (no open redirect). */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next) return null;
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return null;
  return next;
}

/** S256 PKCE challenge for a verifier (RFC 7636). */
export function pkceChallenge(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url');
}

/** Encode the pending-login payload for the short-lived cookie. */
export function encodePendingLogin(pending: PendingLogin): string {
  return Buffer.from(JSON.stringify(pending), 'utf8').toString('base64url');
}

/** Decode and structurally validate the pending-login cookie; null when unusable. */
export function decodePendingLogin(value: string | undefined): PendingLogin | null {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, 'base64url').toString('utf8')) as unknown;
    if (!parsed || typeof parsed !== 'object') return null;
    const record = parsed as Record<string, unknown>;
    if (
      typeof record.state !== 'string' ||
      typeof record.nonce !== 'string' ||
      typeof record.verifier !== 'string' ||
      typeof record.exp !== 'number'
    ) {
      return null;
    }
    return {
      state: record.state,
      nonce: record.nonce,
      verifier: record.verifier,
      next: typeof record.next === 'string' ? record.next : null,
      exp: record.exp,
    };
  } catch {
    return null;
  }
}

/** `email_verified` must be explicitly true; a missing claim is not verified. */
export function isVerifiedEmailClaim(value: unknown): boolean {
  return value === true || value === 'true';
}

/** Group names from the token; Keycloak sends an array, some providers a space list. */
export function groupsFromClaims(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((item): item is string => typeof item === 'string');
  if (typeof value === 'string' && value.trim().length > 0) return value.trim().split(/\s+/);
  return [];
}

async function getDiscovery(config: ApiConfig): Promise<OidcDiscovery> {
  const now = Date.now();
  if (
    discoveryCache &&
    discoveryCache.url === config.oidcDiscoveryUrl &&
    now - discoveryCache.at < DISCOVERY_TTL_MS
  ) {
    return discoveryCache.doc;
  }

  const response = await fetch(config.oidcDiscoveryUrl, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(5_000),
  });
  if (!response.ok) {
    throw new ApiError(
      'oidc_unavailable',
      503,
      `OIDC discovery failed (${response.status})`,
    );
  }
  const body = (await response.json()) as Partial<OidcDiscovery>;
  if (
    typeof body.authorization_endpoint !== 'string' ||
    typeof body.token_endpoint !== 'string' ||
    typeof body.jwks_uri !== 'string'
  ) {
    throw new ApiError('oidc_unavailable', 503, 'OIDC discovery document is incomplete');
  }
  const doc: OidcDiscovery = {
    issuer: typeof body.issuer === 'string' ? body.issuer : config.oidcIssuer,
    authorization_endpoint: body.authorization_endpoint,
    token_endpoint: body.token_endpoint,
    jwks_uri: body.jwks_uri,
    ...(typeof body.end_session_endpoint === 'string'
      ? { end_session_endpoint: body.end_session_endpoint }
      : {}),
  };
  discoveryCache = { url: config.oidcDiscoveryUrl, at: now, doc };
  return doc;
}

function jwksFor(url: string): ReturnType<typeof createRemoteJWKSet> {
  if (jwksCache && jwksCache.url === url) return jwksCache.set;
  const set = createRemoteJWKSet(new URL(url));
  jwksCache = { url, set };
  return set;
}

function setStateCookie(c: Context, config: ApiConfig, pending: PendingLogin): void {
  setCookie(c, OIDC_STATE_COOKIE, encodePendingLogin(pending), {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(STATE_TTL_MS / 1000),
    secure: config.authCookieSecure,
  });
}

function setSessionCookie(c: Context, config: ApiConfig, token: string): void {
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'Lax',
    path: '/',
    maxAge: Math.floor(SESSION_TTL_MS / 1000),
    secure: config.authCookieSecure,
  });
}

function loginError(c: Context, code: string): Response {
  const target = new URL('/login', 'http://localhost');
  target.searchParams.set('error', code);
  return c.redirect(`${target.pathname}?${target.searchParams.toString()}`);
}

/** Build the authorization redirect and remember state/nonce/verifier. */
export async function startOidcLogin(c: Context, config: ApiConfig): Promise<Response> {
  if (!oidcConfigured(config)) {
    throw new ApiError('oidc_disabled', 404, 'OIDC sign-in is not configured');
  }
  const discovery = await getDiscovery(config);
  const pending: PendingLogin = {
    state: randomBytes(24).toString('base64url'),
    nonce: randomBytes(24).toString('base64url'),
    verifier: randomBytes(32).toString('base64url'),
    next: safeNextPath(c.req.query('next')),
    exp: Date.now() + STATE_TTL_MS,
  };
  setStateCookie(c, config, pending);

  const url = new URL(discovery.authorization_endpoint);
  url.searchParams.set('client_id', config.oidcClientId);
  url.searchParams.set('redirect_uri', config.oidcRedirectUri);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', 'openid email profile');
  url.searchParams.set('state', pending.state);
  url.searchParams.set('nonce', pending.nonce);
  url.searchParams.set('code_challenge', pkceChallenge(pending.verifier));
  url.searchParams.set('code_challenge_method', 'S256');
  return c.redirect(url.toString());
}

interface TokenResponse {
  id_token?: string;
}

async function exchangeCode(
  config: ApiConfig,
  discovery: OidcDiscovery,
  code: string,
  verifier: string,
): Promise<TokenResponse> {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    code,
    redirect_uri: config.oidcRedirectUri,
    client_id: config.oidcClientId,
    client_secret: config.oidcClientSecret,
    code_verifier: verifier,
  });
  const response = await fetch(discovery.token_endpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      accept: 'application/json',
    },
    body: body.toString(),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    throw new ApiError('oidc_token_exchange_failed', 502, `token exchange failed (${response.status})`);
  }
  return (await response.json()) as TokenResponse;
}

/**
 * Validate the callback: state, code exchange, ID token signature/claims, verified email,
 * user upsert and session creation. Every failure redirects to `/login?error=<code>`.
 */
export async function handleOidcCallback(c: Context, config: ApiConfig): Promise<Response> {
  const error = c.req.query('error');
  if (error) {
    log('warn', 'auth_oidc_error', { error });
    return loginError(c, 'oidc_denied');
  }

  const pending = decodePendingLogin(getCookie(c, OIDC_STATE_COOKIE));
  deleteCookie(c, OIDC_STATE_COOKIE, { path: '/', secure: config.authCookieSecure });
  if (!pending || pending.exp < Date.now()) return loginError(c, 'invalid_state');

  const state = c.req.query('state');
  if (!state || state !== pending.state) return loginError(c, 'invalid_state');

  const code = c.req.query('code');
  if (!code) return loginError(c, 'invalid_request');

  const discovery = await getDiscovery(config);
  const tokens = await exchangeCode(config, discovery, code, pending.verifier);
  if (!tokens.id_token) return loginError(c, 'invalid_token');

  let claims: Record<string, unknown>;
  try {
    const verified = await jwtVerify(tokens.id_token, jwksFor(discovery.jwks_uri), {
      issuer: config.oidcIssuer,
      audience: config.oidcClientId,
      clockTolerance: 10,
    });
    claims = verified.payload as Record<string, unknown>;
  } catch (error) {
    log('warn', 'auth_oidc_invalid_token', {
      message: error instanceof Error ? error.message : String(error),
    });
    return loginError(c, 'invalid_token');
  }

  const subject = typeof claims.sub === 'string' ? claims.sub : '';
  const email = typeof claims.email === 'string' ? claims.email : '';
  if (!subject || !email) return loginError(c, 'invalid_token');
  if (!isVerifiedEmailClaim(claims.email_verified)) return loginError(c, 'email_unverified');

  const name =
    typeof claims.name === 'string'
      ? claims.name
      : [claims.given_name, claims.family_name].filter((part) => typeof part === 'string').join(' ') ||
        null;

  let user: User;
  try {
    user = await upsertOidcUser(getSql(), {
      issuer: config.oidcIssuer,
      subject,
      email,
      name,
      groups: groupsFromClaims(claims.groups),
      adminGroup: config.oidcAdminGroup,
      autoProvision: config.oidcAutoProvision,
    });
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String((error as { code: unknown }).code) : '';
    log('warn', 'auth_oidc_user_rejected', { code, email });
    return loginError(c, code === 'user_disabled' ? 'user_disabled' : 'user_not_provisioned');
  }

  const created = await createSession(getSql(), user.id);
  setSessionCookie(c, config, created.token);
  log('info', 'auth_login_oidc', { userId: user.id, username: user.username, role: user.role });

  // Best effort and after the cookie is set: a forge outage must not fail login.
  await ensureForgeOrg(config, user);

  return c.redirect(pending.next ?? '/');
}

/** Keycloak RP-initiated logout URL, or null when discovery is unavailable. */
export async function oidcLogoutUrl(config: ApiConfig): Promise<string | null> {
  if (!oidcConfigured(config)) return null;
  try {
    const discovery = await getDiscovery(config);
    if (!discovery.end_session_endpoint) return null;
    const url = new URL(discovery.end_session_endpoint);
    url.searchParams.set('client_id', config.oidcClientId);
    url.searchParams.set('post_logout_redirect_uri', config.oidcPostLogoutRedirectUri);
    return url.toString();
  } catch {
    return null;
  }
}

/** Registers the public OIDC routes on the versioned router. */
export function registerOidc(
  api: Hono<{ Variables: { user: User | null } }>,
  config: ApiConfig,
): void {
  api.get('/auth/config', (c) =>
    c.json({ oidcEnabled: oidcConfigured(config), localLoginEnabled: true }),
  );
  api.get('/auth/oidc/start', (c) => startOidcLogin(c, config));
  api.get('/auth/oidc/callback', (c) => handleOidcCallback(c, config));
}
