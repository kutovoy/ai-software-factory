import { NextResponse, type NextRequest } from 'next/server';

/**
 * Starts the Flipt OIDC flow from the console origin (spec `experiments` / `console-auth`).
 *
 * Flipt's UI login page is a dead end when the browser already has a Keycloak session: the
 * user still has to click "Sign in with Keycloak". This route asks Flipt for the Keycloak
 * authorize URL, forwards Flipt's short-lived state cookie to the browser, and redirects
 * straight to Keycloak. With a Keycloak session the browser lands on Flipt's dashboard
 * without a password; without one, Keycloak asks once.
 *
 * The internal URL is used server-side (`http://flipt:8080` in compose); the public URL is
 * only the fallback for `next dev` outside Docker.
 */
export const dynamic = 'force-dynamic';

function internalBase(): string {
  return (
    process.env.FLIPT_INTERNAL_URL ??
    process.env.FLIPT_PUBLIC_URL ??
    'http://localhost:3102'
  ).replace(/\/+$/, '');
}

function errorRedirect(request: NextRequest): NextResponse {
  return NextResponse.redirect(new URL('/help/flipt?flipt=unavailable', request.url));
}

export async function GET(request: NextRequest): Promise<NextResponse> {
  try {
    const response = await fetch(`${internalBase()}/auth/v1/method/oidc/keycloak/authorize`, {
      cache: 'no-store',
      headers: { accept: 'application/json' },
    });
    if (!response.ok) return errorRedirect(request);

    const body = (await response.json()) as { authorizeUrl?: unknown };
    if (typeof body.authorizeUrl !== 'string' || body.authorizeUrl.length === 0) {
      return errorRedirect(request);
    }

    const redirect = NextResponse.redirect(body.authorizeUrl);
    // Flipt sets `flipt_client_state` with a callback path; forwarding it to the browser is
    // what lets the callback validate the state after Keycloak redirects back to Flipt.
    const cookies =
      typeof response.headers.getSetCookie === 'function'
        ? response.headers.getSetCookie()
        : [response.headers.get('set-cookie')].filter((value): value is string => Boolean(value));
    for (const cookie of cookies) redirect.headers.append('set-cookie', cookie);
    return redirect;
  } catch {
    return errorRedirect(request);
  }
}
