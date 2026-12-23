import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC_PATHS = new Set([
  "/",
  "/login",
  "/reset-password",
  "/auth/callback",
  "/auth/update-password",
  "/auth/error",
  "/privacy",
  "/terms",
]);

/** A recovery link creates a session; it must not bounce to /hub. */
const RECOVERY_PATHS = new Set(["/reset-password", "/auth/update-password"]);

const STATIC_PREFIXES = ["/_next", "/icons"] as const;
const STATIC_FILES = new Set(["/sw.js", "/manifest.webmanifest", "/favicon.ico", "/offline.html"]);

/** True for API routes, Next internals, icons and any file with an extension. */
const isPassthroughPath = (pathname: string): boolean =>
  pathname.startsWith("/api") ||
  STATIC_PREFIXES.some((prefix) => pathname.startsWith(prefix)) ||
  STATIC_FILES.has(pathname) ||
  /\.[a-z0-9]{1,8}$/i.test(pathname);

/**
 * Supabase stores the session in `sb-<ref>-auth-token` (split into
 * `.0`, `.1`, … chunks for large tokens). When none of those cookies exist,
 * the visitor is anonymous and there is no reason to touch the network.
 */
const hasAuthCookie = (request: NextRequest): boolean =>
  request.cookies.getAll().some((cookie) => /^sb-.+-auth-token(\.\d+)?$/.test(cookie.name));

const redirectWithCookies = (response: NextResponse, target: URL): NextResponse => {
  const redirect = NextResponse.redirect(target);
  response.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie.name, cookie.value));
  return redirect;
};

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // API routes and static assets never need a session check.
  if (isPassthroughPath(pathname)) {
    return NextResponse.next({ request });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  let response = NextResponse.next({ request });

  // Without a configured project we cannot verify a session; let the client
  // (demo mode) handle routing itself.
  if (!url || !anonKey) return response;

  const isPublic = PUBLIC_PATHS.has(pathname);
  // A live-demo session is browser-only and has no Supabase cookie. The page
  // shell guards itself client-side, so let the visitor reach the demo routes.
  const isDemo = request.cookies.get("mizan_demo")?.value === "1";

  // Anonymous visitor: no auth cookie means no session. Skip the network.
  if (!hasAuthCookie(request)) {
    if (isPublic || isDemo) return response;
    return redirectWithCookies(response, new URL("/", request.url));
  }

  const supabase = createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // getClaims verifies the JWT locally when the project uses asymmetric
  // signing keys, so a normal navigation no longer waits on a network round
  // trip just to learn who the user is.
  let userId: string | null = null;
  try {
    const { data, error } = await supabase.auth.getClaims();
    if (!error) {
      const sub = data?.claims?.sub;
      userId = typeof sub === "string" && sub ? sub : null;
    }
  } catch {
    // A failed verification must not crash the navigation: treat it as a
    // missing session and let the client show the login screen.
    userId = null;
  }

  if (userId && isPublic && !RECOVERY_PATHS.has(pathname) && pathname !== "/privacy" && pathname !== "/terms") {
    return redirectWithCookies(response, new URL("/hub", request.url));
  }

  if (!userId && !isPublic) {
    return redirectWithCookies(response, new URL("/", request.url));
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
