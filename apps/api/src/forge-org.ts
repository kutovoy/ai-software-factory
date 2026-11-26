import { setForgeOrg, type User } from '@factory/core';
import { getSql } from '@factory/orchestration';
import type { ApiConfig } from './config';
import { log } from './logger';

/**
 * Forge-safe username for a console user.
 *
 * Forgejo reserves names that collide with its routes (`admin`, `api`, `login`, `user`,
 * …). A console user named `admin` cannot be auto-registered or linked as `admin`, so the
 * proxy and org provisioning assert a prefixed name for reserved identities. No password is
 * copied; this is only the local forge handle.
 */
const FORGE_RESERVED_USERNAMES = new Set([
  'admin',
  'api',
  'assets',
  'avatars',
  'explore',
  'issues',
  'login',
  'org',
  'repo',
  'root',
  'user',
  'users',
  'help',
  'debug',
  'devtest',
  'gitea',
  'forgejo',
]);

export function forgeUsername(username: string): string {
  return FORGE_RESERVED_USERNAMES.has(username) ? `factory-${username}` : username;
}

/**
 * Best-effort personal forge organization (`u-<username>`, design decision 6).
 *
 * Never fails login: a forge outage, a missing admin token or an org that already exists
 * all resolve to "no org recorded". The admin token is used only here and is never logged.
 *
 * Extracted from `auth.ts` so OIDC sign-in can share it without a module cycle.
 */
export async function ensureForgeOrg(config: ApiConfig, user: User): Promise<string | null> {
  if (!config.forgeApiBaseUrl || !config.forgeAdminToken) return user.forgeOrg ?? null;

  const forgeUser = forgeUsername(user.username);
  const org = `${config.forgeOrgPrefix}${user.username}`;
  const base = config.forgeApiBaseUrl.replace(/\/+$/, '');
  const headers = {
    'content-type': 'application/json',
    authorization: `token ${config.forgeAdminToken}`,
  };
  const timeout = () => AbortSignal.timeout(5_000);

  try {
    const created = await fetch(`${base}/orgs`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ username: org, visibility: 'private' }),
      signal: timeout(),
    });
    // 409/422: the org already exists (a previous login, or a race) — not an error.
    if (!created.ok && created.status !== 409 && created.status !== 422) {
      log('warn', 'forge_org_provision_failed', {
        userId: user.id,
        org,
        step: 'create',
        status: created.status,
      });
      return null;
    }

    const member = await fetch(
      `${base}/orgs/${encodeURIComponent(org)}/members/${encodeURIComponent(forgeUser)}`,
      { method: 'PUT', headers, signal: timeout() },
    );
    // Forgejo answers 405 for this membership call on some versions; the org creator is
    // already an owner, so it is not a failure. 409 is the same "already a member" case.
    if (!member.ok && member.status !== 409 && member.status !== 405) {
      log('warn', 'forge_org_provision_failed', {
        userId: user.id,
        org,
        step: 'membership',
        status: member.status,
      });
      return null;
    }

    await setForgeOrg(getSql(), user.id, org);
    log('info', 'forge_org_provisioned', { userId: user.id, org });
    return org;
  } catch (error) {
    log('warn', 'forge_org_provision_failed', {
      userId: user.id,
      org,
      step: 'request',
      message: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}
