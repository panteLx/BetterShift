import { NextRequest } from "next/server";

/**
 * GET /api/auth/oauth2/callback/custom-oidc
 *
 * The callback URL every existing identity provider has registered. better-auth
 * 1.7 serves the callback under /api/auth/callback/:id, so hand the request on.
 */
export function GET(request: NextRequest) {
  // Relative on purpose: behind a reverse proxy, request.url carries the
  // internal origin.
  return new Response(null, {
    status: 302,
    headers: {
      Location: `/api/auth/callback/custom-oidc${request.nextUrl.search}`,
    },
  });
}
