import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { hashPin } from "@/lib/pin-crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const respond = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status });

const MESSAGES = {
  config: {
    en: "PIN setup is not configured on the server.",
    ar: "إعداد رمز PIN غير مهيأ على الخادم.",
  },
  unauthorized: { en: "Sign in again.", ar: "سجّل الدخول مجدداً." },
  invalid: {
    en: "Enter your 4-digit PIN.",
    ar: "أدخل رمز PIN المكوّن من ٤ أرقام.",
  },
  server: {
    en: "Could not save the PIN right now. Try again.",
    ar: "تعذّر حفظ رمز PIN الآن. حاول مجدداً.",
  },
} as const;

function errorBody(message: { en: string; ar: string }) {
  return { error: message.en, errorEn: message.en, errorAr: message.ar };
}

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return request.headers.get("x-real-ip")?.trim() || "unknown";
}

function attemptKey(userId: string, request: Request): string {
  const ipHash = crypto.createHash("sha256").update(clientIp(request), "utf8").digest("hex");
  return `${userId}:${ipHash.slice(0, 32)}`;
}

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !anonKey || !serviceKey) {
    return respond(503, errorBody(MESSAGES.config));
  }

  const authHeader = request.headers.get("authorization") ?? "";
  const token = authHeader.toLowerCase().startsWith("bearer ")
    ? authHeader.slice(7).trim()
    : "";
  if (!token) return respond(401, errorBody(MESSAGES.unauthorized));

  const body = (await request.json().catch(() => ({}))) as { pin?: unknown };
  if (!("pin" in body) || (body.pin !== null && typeof body.pin !== "string")) {
    return respond(400, errorBody(MESSAGES.invalid));
  }
  const rawPin = body.pin === null ? null : body.pin.trim();
  if (rawPin !== null && !/^\d{4}$/.test(rawPin)) {
    return respond(400, errorBody(MESSAGES.invalid));
  }

  const userClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return respond(401, errorBody(MESSAGES.unauthorized));

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  let update: { pin_hash: string | null; pin_enabled: boolean };
  try {
    update =
      rawPin === null
        ? { pin_hash: null, pin_enabled: false }
        : { pin_hash: await hashPin(rawPin), pin_enabled: true };
  } catch (error) {
    console.error("PIN hashing error:", error);
    return respond(500, errorBody(MESSAGES.server));
  }

  const { error } = await admin.from("profiles").update(update).eq("id", user.id);
  if (error) return respond(500, errorBody(MESSAGES.server));

  // A new or removed PIN clears any stale lockout for this user + IP.
  const key = attemptKey(user.id, request);
  const reset = await admin.rpc("reset_pin_failures", { p_key: key });
  void reset;

  return respond(200, { ok: true, enabled: update.pin_enabled });
}
