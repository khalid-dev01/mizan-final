import { createServerClient } from "@supabase/ssr";
import type { EmailOtpType } from "@supabase/supabase-js";
import { NextResponse, type NextRequest } from "next/server";
import { sanitizeNextPath } from "@/lib/auth-redirect";

const ALLOWED_OTP_TYPES: EmailOtpType[] = [
  "signup",
  "invite",
  "magiclink",
  "recovery",
  "email_change",
  "email",
];

const failRedirect = (origin: string, code: string) =>
  NextResponse.redirect(new URL(`/auth/error?code=${encodeURIComponent(code)}`, origin));

/**
 * Handles both Google OAuth and email links (password recovery / confirmation).
 * The `next` parameter is validated so only relative paths stay on this origin.
 */
export async function GET(request: NextRequest) {
  const { searchParams, origin } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const rawType = searchParams.get("type");
  const oauthError = searchParams.get("error");
  const isRecovery = rawType === "recovery";
  const next = sanitizeNextPath(
    searchParams.get("next"),
    isRecovery ? "/auth/update-password" : undefined,
  );

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();

  if (!supabaseUrl || !anonKey) return failRedirect(origin, "config");
  if (oauthError) {
    return failRedirect(origin, oauthError === "access_denied" ? "cancelled" : "oauth");
  }
  if (!code && !tokenHash) return failRedirect(origin, "missing_code");

  let response = NextResponse.redirect(new URL(next, origin));

  const client = createServerClient(supabaseUrl, anonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.redirect(new URL(next, origin));
        cookiesToSet.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  try {
    if (code) {
      const { error } = await client.auth.exchangeCodeForSession(code);
      if (error) return failRedirect(origin, "exchange");
    } else if (tokenHash) {
      const type = ALLOWED_OTP_TYPES.includes(rawType as EmailOtpType)
        ? (rawType as EmailOtpType)
        : "recovery";
      const { error } = await client.auth.verifyOtp({ type, token_hash: tokenHash });
      if (error) return failRedirect(origin, "verify");
    }
  } catch {
    return failRedirect(origin, "exchange");
  }

  return response;
}
