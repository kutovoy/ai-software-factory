import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import './globals.css';
// Swagger UI's stylesheet is global; App Router only allows global CSS in the root layout.
// Loaded after the Tailwind layers so the explorer's own rules win where they overlap.
import 'swagger-ui-react/swagger-ui.css';
import { ContextHelp } from '@/components/help/ContextHelp';
import { Sidebar } from '@/components/nav/Sidebar';
import { ServerConnectionProvider } from '@/components/nav/ServerConnection';
import { getOrError, safeGet } from '@/lib/api';
import { getFactoryList } from '@/lib/factories';
import { authGateDecision, authRequired } from '@/lib/auth';
import type { UserWire } from '@/lib/types';

export const metadata: Metadata = {
  title: 'Software Factory',
  description: 'The harness front-end: chat, runs, inbox and factory definitions.',
};

export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: ReactNode }) {
  /**
   * Console auth gate (spec `console-auth` › Enforcement). The middleware already redirects
   * cookie-less page requests, but this server-side check is the authoritative one: it also
   * covers a stale/invalid cookie (the API answers 401, `safeGet` yields no user) and keeps
   * `/login` reachable, so there is no redirect loop. With `AUTH_REQUIRED` off the check is
   * skipped and the console keeps its implicit local user.
   */
  const requestHeaders = await headers();
  const pathname = requestHeaders.get('x-pathname') ?? '/';
  const authOn = authRequired();
  const auth = authOn
    ? await getOrError<{ user: UserWire | null }>('/auth/me')
    : { data: { user: null }, error: null };
  const session = auth.data ?? { user: null };
  const sessionUnavailable = Boolean(
    auth.error && auth.error.status !== 401 && auth.error.status !== 403,
  );

  if (
    authGateDecision({
      authRequired: authOn,
      pathname,
      user: session.user,
      error: auth.error,
    }) === 'redirect'
  ) {
    redirect(`/login?next=${encodeURIComponent(pathname)}`);
  }

  // `/login` is a clean, full-page form: no sidebar, no contextual help.
  if (pathname === '/login') {
    return (
      <html lang="en">
        <body className="min-h-screen bg-slate-50 text-slate-900">
          <ServerConnectionProvider>{children}</ServerConnectionProvider>
        </body>
      </html>
    );
  }

  const [factories, cookieStore] = await Promise.all([getFactoryList(), cookies()]);

  /**
   * Selected-factory persistence (`web-console` spec: "Stable factory selection"). The
   * cookie holds a factory **id** (change `add-factory-identity`); an id that no longer
   * resolves is ignored rather than shown as a phantom selection.
   */
  const raw = cookieStore.get('factory')?.value ?? null;
  let persisted: string | null = null;
  try {
    persisted = raw ? decodeURIComponent(raw) : null;
  } catch {
    persisted = null;
  }
  const initialFactory =
    persisted &&
    factories.factories.some((factory) => (factory.id ?? factory.key) === persisted)
      ? persisted
      : null;
  const forgejoEnabled = (process.env.FORGEJO_ENABLED ?? '1') !== '0';
  /**
   * External toolkit (`web-console` spec: "External toolkit menu"). GrowthBook is enabled by
   * default and opens in a new tab: unlike Forgejo it cannot be served under a subpath, so the
   * console links to its published front-end instead of proxying it.
   */
  const fliptEnabled = (process.env.FLIPT_ENABLED ?? '1') !== '0';
  // The menu entry starts Flipt's OIDC flow through a console redirect, so a browser with a
  // Keycloak session lands on the dashboard without the intermediate Flipt login page.
  const fliptUrl = '/extras/flipt/login';

  return (
    <html lang="en">
      <body className="min-h-screen bg-slate-50 text-slate-900">
        <ServerConnectionProvider>
          <div className="flex min-h-screen">
            <Sidebar
              factories={factories.factories}
              initialFactory={initialFactory}
              forgejoEnabled={forgejoEnabled}
              fliptEnabled={fliptEnabled}
              fliptUrl={fliptUrl}
              user={session.user}
              authRequired={authOn}
              sessionUnavailable={sessionUnavailable}
            />
            <div className="flex min-w-0 flex-1 flex-col">
              <ContextHelp />
              <main className="min-w-0 flex-1">{children}</main>
            </div>
          </div>
        </ServerConnectionProvider>
      </body>
    </html>
  );
}
