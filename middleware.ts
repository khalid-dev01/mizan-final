import { createServerClient } from "@supabase/ssr";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

const PUBLIC_PATHS = new Set(["/", "/login"]);

export async function middleware(request: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  let response = NextResponse.next({ request });

  // Without a configured project we cannot verify a session; let the client
  // (demo mode) handle routing itself.
  if (!url || !anonKey) return response;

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

  const { pathname } = request.nextUrl;

  // Never touch auth callbacks, API routes, or static assets.
  const isAuthPath = pathname === "/auth" || pathname.startsWith("/auth/");
  const isApi = pathname.startsWith("/api");
  const isStatic =
    pathname.startsWith("/_next") ||
    pathname.startsWith("/icons") ||
    pathname === "/sw.js" ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/favicon.ico" ||
    /\.[a-z0-9]{1,8}$/i.test(pathname);

  if (isAuthPath || isApi || isStatic) {
    // Still run getUser so refreshed cookies can be written back.
    try {
      await supabase.auth.getUser();
    } catch {
      /* ignore */
    }
    return response;
  }

  // Only redirect after getUser succeeds cleanly.
  let user: { id: string } | null = null;
  let authOk = false;
  try {
    const { data } = await supabase.auth.getUser();
    // A missing session is a normal, successful "no user" result, not a crash.
    user = data.user ? { id: data.user.id } : null;
    authOk = true;
  } catch {
    authOk = false;
  }

  const isPublic = PUBLIC_PATHS.has(pathname);

  if (authOk && user && isPublic) {
    const redirect = NextResponse.redirect(new URL("/hub", request.url));
    response.cookies.getAll().forEach((cookie) => {
      redirect.cookies.set(cookie.name, cookie.value);
    });
    return redirect;
  }

  if (authOk && !user && !isPublic) {
    const redirect = NextResponse.redirect(new URL("/", request.url));
    response.cookies.getAll().forEach((cookie) => {
      redirect.cookies.set(cookie.name, cookie.value);
    });
    return redirect;
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};