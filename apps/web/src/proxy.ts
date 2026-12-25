import { type NextRequest, NextResponse } from "next/server";
import { resolveLocaleRedirect } from "./lib/locale";
import {
  buildCsp,
  buildSecurityHeaders,
  classifySurface,
  createNonce,
  type Surface,
  staticHashesForPath,
} from "./lib/security";
import cspManifest from "./lib/security/csp-hashes.generated.json";

function localeRedirect(request: NextRequest): NextResponse | null {
  const redirect = resolveLocaleRedirect({
    pathname: request.nextUrl.pathname,
    search: request.nextUrl.search,
    cookieHeader: request.headers.get("cookie"),
    acceptLanguage: request.headers.get("accept-language"),
  });
  if (redirect === null) return null;
  const location = new URL(redirect.location, request.url).toString();
  if (redirect.status === 307) {
    return new NextResponse(null, {
      status: 307,
      headers: {
        Location: location,
        Vary: "Accept-Language, Cookie",
        "Cache-Control": "private, no-store",
      },
    });
  }
  return new NextResponse(null, { status: 308, headers: { Location: location } });
}

function cleanRequestHeaders(request: NextRequest): Headers {
  const headers = new Headers(request.headers);
  headers.delete("x-nonce");
  headers.delete("content-security-policy");
  headers.delete("x-middleware-subrequest");
  return headers;
}

function applySecurityHeaders(response: NextResponse, surface: Surface, csp: string): NextResponse {
  const securityHeaders = buildSecurityHeaders(surface, csp);
  for (const [name, value] of Object.entries(securityHeaders)) {
    response.headers.set(name, value);
  }
  return response;
}

function nextWithHeaders(
  request: NextRequest,
  headers: Headers,
  surface: Surface,
  csp: string,
): NextResponse {
  const response =
    request.nextUrl.pathname === "/_global-error"
      ? NextResponse.rewrite(new URL("/__muejam_not_found__", request.url), {
          request: { headers },
        })
      : NextResponse.next({ request: { headers } });
  return applySecurityHeaders(response, surface, csp);
}

export function proxy(request: NextRequest): NextResponse {
  const redirect = localeRedirect(request);
  if (redirect !== null) return redirect;
  const { pathname } = request.nextUrl;
  const surface = classifySurface(pathname);
  const headers = cleanRequestHeaders(request);
  if (surface === "asset") {
    return nextWithHeaders(request, headers, surface, "");
  }
  if (process.env.NODE_ENV === "development") {
    const nonce = createNonce();
    const csp = buildCsp({ surface, mode: "development", nonce });
    headers.set("x-nonce", nonce);
    headers.set("content-security-policy", csp);
    return nextWithHeaders(request, headers, surface, csp);
  }
  const hashes = surface === "site" ? staticHashesForPath(cspManifest, pathname) : null;
  if (hashes !== null) {
    const csp = buildCsp({ surface, mode: "static", scriptHashes: hashes });
    return nextWithHeaders(request, headers, surface, csp);
  }
  const nonce = createNonce();
  const csp = buildCsp({ surface, mode: "dynamic", nonce });
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp);
  return nextWithHeaders(request, headers, surface, csp);
}

export const config = {
  matcher: ["/((?!api(?:/|$)|_next/static/|robots\\.txt$).*)"],
};
