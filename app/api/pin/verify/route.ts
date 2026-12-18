import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { verifyPinWithSilentMigration } from "@/lib/pin-crypto";
import {
  evaluatePinRateLimit,
  recordPinFailure,
  resetPinFailures,
  type PinAttemptState,
} from "@/lib/pin-rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const respond = (status: number, body: Record<string, unknown>, headers?: Record<string, string>) =>
  NextResponse.json(body, { status, headers });

const MESSAGES = {
  config: {
    en: "PIN verification is not configured on the server.",
    ar: "التحقق من رمز PIN غير مهيأ على الخادم.",
  },
  unauthorized: { en: "Sign in again.", ar: "سجّل الدخول مجدداً." },
  invalid: {
    en: "Enter your 4-digit PIN.",
    ar: "أدخل رمز PIN المكوّن من ٤ أرقام.",
  },
  notSet: {
    en: "No PIN is set for this account.",
    ar: "لا يوجد رمز PIN لهذا الحساب.",
  },
  wrong: { en: "Wrong PIN. Try again.", ar: "رمز PIN خاطئ. حاول مجدداً." },
  server: {
    en: "Could not verify the PIN right now. Try again.",
    ar: "تعذّر التحقق من رمز PIN الآن. حاول مجدداً.",
  },
} as const;

function errorBody(message: { en: string; ar: string }, extra: Record<string, unknown> = {}) {
  return { error: message.en, errorEn: message.en, errorAr: message.ar, ...extra };
}

function rateLimitBody(retryAfterSeconds: number) {
  const minutes = Math.max(1, Math.ceil(retryAfterSeconds / 60));
  const en = `Too many wrong PIN attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`;
  const ar = `محاولات خاطئة كثيرة لرمز PIN. حاول مجدداً بعد ${minutes} دقيقة.`;
  return { error: en, errorEn: en, errorAr: ar, retryAfterSeconds };
}

/** Best-effort fallback when the SQL migration is not applied yet. */
const memoryAttempts = new Map<string, PinAttemptState>();

function pruneMemoryAttempts() {
  if (memoryAttempts.size < 5000) return;
  const oldest = memoryAttempts.keys().next().value;
  if (oldest !== undefined) memoryAttempts.delete(oldest);
}

interface RateStatusRow {
  allowed?: boolean;
  retry_after_seconds?: number;
}

interface FailureRow {
  failed_count?: number;
  retry_after_seconds?: number;
}

function firstRow<T>(data: unknown): T | null {
  if (Array.isArray(data)) return (data[0] as T | undefined) ?? null;
  return (data as T | null) ?? null;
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
  const pin = typeof body.pin === "string" ? body.pin.trim() : "";
  if (!/^\d{4}$/.test(pin)) return respond(400, errorBody(MESSAGES.invalid));

  const userClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return respond(401, errorBody(MESSAGES.unauthorized));

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const key = attemptKey(user.id, request);

  // 1. Check the persistent rate limit first.
  let rate = evaluatePinRateLimit(memoryAttempts.get(key) ?? null);
  const statusRes = await admin.rpc("pin_rate_limit_status", { p_key: key });
  if (!statusRes.error) {
    const row = firstRow<RateStatusRow>(statusRes.data);
    if (row) {
      rate = {
        allowed: row.allowed !== false,
        retryAfterSeconds: Number(row.retry_after_seconds ?? 0),
      };
    }
  }
  if (!rate.allowed) {
    const retry = Math.max(1, Math.ceil(rate.retryAfterSeconds));
    return respond(429, rateLimitBody(retry), { "Retry-After": String(retry) });
  }

  // 2. Load the stored hash for the authenticated user only.
  const { data: profile, error: profileError } = await admin
    .from("profiles")
    .select("pin_hash,pin_enabled")
    .eq("id", user.id)
    .maybeSingle();
  if (profileError) return respond(500, errorBody(MESSAGES.server));
  const storedPin = profile as { pin_hash?: string | null; pin_enabled?: boolean } | null;
  if (!storedPin?.pin_enabled || !storedPin.pin_hash) {
    return respond(400, errorBody(MESSAGES.notSet));
  }

  // 3. Verify scrypt, or verify legacy SHA-256 and silently upgrade the row.
  let result: { ok: boolean; migrated: boolean };
  try {
    result = await verifyPinWithSilentMigration(pin, storedPin.pin_hash, async (newHash) => {
      const { error } = await admin
        .from("profiles")
        .update({ pin_hash: newHash, pin_enabled: true })
        .eq("id", user.id);
      if (error) console.error("PIN migration failed:", error.message);
    });
  } catch (error) {
    console.error("PIN verification error:", error);
    return respond(500, errorBody(MESSAGES.server));
  }

  if (!result.ok) {
    // 4. Count the failure in Postgres, with memory as a fallback.
    const failureRes = await admin.rpc("register_pin_failure", { p_key: key });
    if (!failureRes.error) {
      const row = firstRow<FailureRow>(failureRes.data);
      const failedCount = Number(row?.failed_count ?? 0);
      const retryAfter = Number(row?.retry_after_seconds ?? 0);
      if (row) {
        memoryAttempts.set(key, {
          failedCount,
          windowStartedAt: Date.now() - (15 * 60 * 1000 - retryAfter * 1000),
        });
      }
    } else {
      pruneMemoryAttempts();
      const next = recordPinFailure(memoryAttempts.get(key) ?? null);
      memoryAttempts.set(key, next);
    }
    return respond(401, errorBody(MESSAGES.wrong));
  }

  // 5. Successful verify clears the failure counter.
  await admin.rpc("reset_pin_failures", { p_key: key });
  memoryAttempts.delete(key);

  return respond(200, { ok: true, migrated: result.migrated });
}
