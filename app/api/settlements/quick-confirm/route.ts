import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import webpush from "web-push";
import crypto from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const respond = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status });

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:notifications@mizan.app";

  if (!url || !anonKey || !serviceKey) {
    return respond(503, { error: "Supabase service role key is required." });
  }

  const body = (await request.json().catch(() => ({}))) as { settlementId?: string; token?: string };
  const settlementId = typeof body.settlementId === "string" ? body.settlementId.trim() : "";
  const token = typeof body.token === "string" ? body.token.trim() : "";
  if (!settlementId || !token) return respond(400, { error: "settlementId and token are required." });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  // Load settlement.
  const { data: settlement, error: sErr } = await admin
    .from("settlements")
    .select("id,group_id,from_user,to_user,amount,currency,status")
    .eq("id", settlementId)
    .maybeSingle();
  if (sErr) return respond(500, { error: sErr.message });
  if (!settlement) return respond(404, { error: "Settlement not found." });

  // Verify signed token.
  const expected = crypto.createHmac("sha256", serviceKey).update(`${settlementId}:${settlement.to_user}`).digest("hex");
  if (token !== expected) return respond(403, { error: "Invalid token." });

  if (settlement.status !== "pending") {
    return respond(200, { ok: true, already: true });
  }

  // Mark confirmed via a SECURITY DEFINER RPC so the service role can pass the
  // settlements_before_write trigger (which requires auth.uid() = recipient).
  const { error: rpcErr } = await admin.rpc("confirm_settlement_service", {
    p_settlement: settlementId,
    p_recipient: settlement.to_user,
  });
  if (rpcErr) return respond(500, { error: rpcErr.message });

  // Send confirmation push back to the payer.
  if (publicKey && privateKey) {
    try {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      const { data: subs } = await admin
        .from("push_subscriptions")
        .select("endpoint,p256dh,auth,locale")
        .eq("user_id", settlement.from_user);
      const rows = (subs ?? []) as { endpoint: string; p256dh: string; auth: string; locale: string | null }[];
      await Promise.allSettled(
        rows.map(async (row) => {
          const locale = row.locale === "ar" ? "ar" : "en";
          const payload = {
            title: locale === "ar" ? "تم تأكيد التسوية" : "Settlement confirmed",
            body:
              locale === "ar"
                ? `${settlement.currency} ${settlement.amount} تم استلامها.`
                : `${settlement.currency} ${settlement.amount} received — the ledger is clear.`,
            url: `/groups/${settlement.group_id}`,
            icon: "/icons/icon-192.png",
            badge: "/icons/icon-192.png",
            tag: `settlement.confirmed:${settlement.group_id}`,
            locale,
            dir: locale === "ar" ? "rtl" : "ltr",
          };
          try {
            await webpush.sendNotification(
              { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
              JSON.stringify(payload),
              { TTL: 3600, timeout: 10000 },
            );
          } catch {
            /* ignore */
          }
        }),
      );
    } catch {
      /* push is best-effort */
    }
  }

  return respond(200, { ok: true });
}