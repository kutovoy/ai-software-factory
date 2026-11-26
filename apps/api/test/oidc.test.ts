import { describe, expect, it } from 'bun:test';
import {
  decodePendingLogin,
  encodePendingLogin,
  groupsFromClaims,
  isVerifiedEmailClaim,
  oidcConfigured,
  pkceChallenge,
  safeNextPath,
} from '../src/auth/oidc';
import { loadApiConfig } from '../src/config';

describe('OIDC pending login cookie', () => {
  const pending = {
    state: 'state-1',
    nonce: 'nonce-1',
    verifier: 'verifier-1',
    next: '/runs',
    exp: Date.now() + 60_000,
  };

  it('round-trips the state, nonce, verifier and next target', () => {
    expect(decodePendingLogin(encodePendingLogin(pending))).toEqual(pending);
  });

  it('rejects missing or malformed cookies instead of guessing', () => {
    expect(decodePendingLogin(undefined)).toBeNull();
    expect(decodePendingLogin('')).toBeNull();
    expect(decodePendingLogin('not-base64-json')).toBeNull();
    expect(decodePendingLogin(Buffer.from('{"state":"x"}').toString('base64url'))).toBeNull();
  });
});

describe('PKCE', () => {
  it('produces a deterministic base64url SHA-256 challenge', () => {
    expect(pkceChallenge('abc')).toBe(pkceChallenge('abc'));
    expect(pkceChallenge('abc')).not.toBe(pkceChallenge('abd'));
    expect(pkceChallenge('abc')).not.toContain('=');
    expect(pkceChallenge('abc')).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });
});

describe('verified email claim', () => {
  it('requires an explicit true value', () => {
    expect(isVerifiedEmailClaim(true)).toBe(true);
    expect(isVerifiedEmailClaim('true')).toBe(true);
    expect(isVerifiedEmailClaim(false)).toBe(false);
    expect(isVerifiedEmailClaim('false')).toBe(false);
    expect(isVerifiedEmailClaim(undefined)).toBe(false);
    expect(isVerifiedEmailClaim(1)).toBe(false);
  });
});

describe('groups claim', () => {
  it('accepts an array or a space-delimited string', () => {
    expect(groupsFromClaims(['factory-admins', 'other'])).toEqual(['factory-admins', 'other']);
    expect(groupsFromClaims('factory-admins other')).toEqual(['factory-admins', 'other']);
    expect(groupsFromClaims(undefined)).toEqual([]);
    expect(groupsFromClaims([1, 'x'])).toEqual(['x']);
  });
});

describe('next target', () => {
  it('accepts only same-origin absolute paths', () => {
    expect(safeNextPath('/runs')).toBe('/runs');
    expect(safeNextPath('//evil.example')).toBeNull();
    expect(safeNextPath('https://evil.example')).toBeNull();
    expect(safeNextPath('/a\\b')).toBeNull();
    expect(safeNextPath(null)).toBeNull();
  });
});

describe('oidcConfigured', () => {
  it('is off by default and on only with a client id and secret', () => {
    const base = loadApiConfig({});
    expect(oidcConfigured(base)).toBe(false);
    expect(
      oidcConfigured({ ...base, oidcEnabled: true, oidcClientId: 'factory-console', oidcClientSecret: 's' }),
    ).toBe(true);
    expect(
      oidcConfigured({ ...base, oidcEnabled: false, oidcClientId: 'factory-console', oidcClientSecret: 's' }),
    ).toBe(false);
    expect(oidcConfigured({ ...base, oidcEnabled: true, oidcClientId: 'factory-console', oidcClientSecret: '' })).toBe(
      false,
    );
  });
});
