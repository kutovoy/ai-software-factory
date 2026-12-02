'use client';

import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { safeNextPath } from '@/lib/auth';

/**
 * Sign-in form (spec `console-auth` › Sign-in and sessions). Posts to the console's
 * same-origin `/api/v1/auth/login` proxy, which forwards the API's HttpOnly
 * `factory_session` cookie to the browser. The page never holds or displays a credential.
 *
 * When Keycloak OIDC is configured, a "Sign in with Keycloak" button starts the authorization
 * code flow; the password form stays as break-glass.
 */
export function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get('next'));
  const oidcError = params.get('error');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [oidcEnabled, setOidcEnabled] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetch('/api/v1/auth/config', { cache: 'no-store' })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: { oidcEnabled?: boolean } | null) => {
        if (!cancelled && body?.oidcEnabled === true) setOidcEnabled(true);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const errorMessages: Record<string, string> = {
    invalid_state: 'The sign-in attempt expired. Try again.',
    invalid_token: 'Keycloak returned an invalid identity token.',
    email_unverified: 'Your Keycloak email is not verified; ask an administrator.',
    user_not_provisioned: 'No console account matches that verified email.',
    user_disabled: 'This account is disabled.',
    oidc_denied: 'Keycloak sign-in was cancelled.',
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setError(null);
    if (!email.trim() || !password) {
      setError('Enter your email and password.');
      return;
    }

    setBusy(true);
    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const body = (await response.json().catch(() => ({}))) as {
        code?: string;
        message?: string;
      };
      if (!response.ok) {
        if (body.code === 'invalid_credentials') {
          setError('Invalid email or password.');
        } else {
          setError(body.message ?? body.code ?? `sign-in failed (${response.status})`);
        }
        return;
      }
      router.replace(next ?? '/');
      router.refresh();
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : String(submitError));
    } finally {
      setBusy(false);
    }
  };

  const field =
    'mt-1 block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-slate-500 focus:outline-none focus:ring-2 focus:ring-slate-200';

  return (
    <form
      data-testid="login-form"
      onSubmit={(event) => void submit(event)}
      className="space-y-4"
      aria-describedby={error ? 'login-error' : undefined}
    >
      {oidcEnabled ? (
        <div className="space-y-3">
          <a
            href={`/api/v1/auth/oidc/start${next ? `?next=${encodeURIComponent(next)}` : ''}`}
            data-testid="login-oidc"
            className="block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-center text-sm font-semibold text-slate-800 hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-slate-300"
          >
            Sign in with Keycloak
          </a>
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-wide text-slate-400">
            <span className="h-px flex-1 bg-slate-200" />
            or use a local password
            <span className="h-px flex-1 bg-slate-200" />
          </div>
          <p data-testid="login-oidc-note" className="text-xs text-slate-500">
            Flipt uses your Keycloak session. The local password is break-glass and does not
            create one; sign in with Keycloak for passwordless external tools.
          </p>
        </div>
      ) : null}

      {oidcError ? (
        <p
          data-testid="login-oidc-error"
          role="alert"
          className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800"
        >
          {errorMessages[oidcError] ?? `Keycloak sign-in failed (${oidcError}).`}
        </p>
      ) : null}

      <div>
        <label htmlFor="login-email" className="block text-xs font-medium text-slate-600">
          Email
        </label>
        <input
          id="login-email"
          data-testid="login-email"
          type="email"
          name="email"
          autoComplete="username"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className={field}
        />
      </div>

      <div>
        <label htmlFor="login-password" className="block text-xs font-medium text-slate-600">
          Password
        </label>
        <input
          id="login-password"
          data-testid="login-password"
          type="password"
          name="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={field}
        />
      </div>

      {error ? (
        <p
          id="login-error"
          data-testid="login-error"
          role="alert"
          className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
        >
          {error}
        </p>
      ) : null}

      <button
        type="submit"
        data-testid="login-submit"
        disabled={busy}
        className="w-full rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-slate-300 disabled:opacity-60"
      >
        {busy ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}
