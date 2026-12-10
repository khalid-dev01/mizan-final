import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import webpush from "web-push";
import { translate, type TKey } from "@/lib/i18n";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * External Web Push fan-out.
 *
 * 1. Verifies the caller's Supabase access token.
 * 2. Checks that the caller is an active member of the target space.
 * 3. Builds the notification text on the server (English or Arabic per device).
 * 4. Sends to every other active member's saved devices and drops dead
 *    subscriptions (404/410 from the push service).
 *
 * Uses the service role key: RLS only lets a user read their own rows, and the
 * push service needs every recipient's endpoint.
 */

const respond = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status });

const KINDS = new Set(["expense.created", "settlement.requested", "settlement.confirmed"]);

interface TriggerBody {
  groupId?: string;
  kind?: string;
  title?: string;
  amount?: number;
  currency?: string;
  targetUserId?: string;
  settlementId?: string;
}

interface PushRow {
  user_id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  locale: string | null;
}

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:notifications@mizan.app";

  if (!url || !anonKey || !serviceKey) {
    return respond(503, { error: "Push needs a Supabase project with SUPABASE_SERVICE_ROLE_KEY on the server." });
  }
  if (!publicKey || !privateKey) {
    return respond(503, {
      error: "Web Push keys are missing. Add NEXT_PUBLIC_VAPID_PUBLIC_KEY and VAPID_PRIVATE_KEY.",
    });
  }

  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) return respond(401, { error: "Sign in again." });

  const userClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return respond(401, { error: "Your session expired. Sign in again." });

  const body = (await request.json().catch(() => ({}))) as TriggerBody;
  const groupId = typeof body.groupId === "string" ? body.groupId.trim() : "";
  const kind = typeof body.kind === "string" ? body.kind : "";

  if (!/^[0-9a-f-]{36}$/i.test(groupId)) return respond(400, { error: "A valid groupId is required." });
  if (!KINDS.has(kind)) return respond(400, { error: "Unknown notification kind." });

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  try {
    const { data: membership, error: memberError } = await admin
      .from("group_members")
      .select("user_id,status")
      .eq("group_id", groupId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (memberError) throw memberError;
    if (!membership) return respond(403, { error: "You are not a member of this space." });

    const [{ data: group }, { data: me }, { data: memberRows, error: membersError }] = await Promise.all([
      admin.from("groups").select("id,name").eq("id", groupId).maybeSingle(),
      admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
      admin.from("group_members").select("user_id,status").eq("group_id", groupId),
    ]);
    if (membersError) throw membersError;
    if (!group) return respond(404, { error: "That space no longer exists." });

    const target =
      typeof body.targetUserId === "string" && body.targetUserId.trim()
        ? body.targetUserId.trim()
        : null;

    const settlementId =
      typeof body.settlementId === "string" && body.settlementId.trim()
        ? body.settlementId.trim()
        : null;

    const recipientIds = (memberRows ?? [])
      .filter((row: { user_id: string; status: string }) => row.status === "active")
      .map((row: { user_id: string }) => row.user_id)
      .filter((id: string) => id !== user.id && (!target || id === target));

    if (recipientIds.length === 0) return respond(200, { sent: 0, failed: 0, removed: 0 });

    const { data: subscriptions, error: subError } = await admin
      .from("push_subscriptions")
      .select("user_id,endpoint,p256dh,auth,locale")
      .in("user_id", recipientIds);
    if (subError) throw subError;

    const rows = (subscriptions ?? []) as PushRow[];
    if (rows.length === 0) return respond(200, { sent: 0, failed: 0, removed: 0 });

    const currency =
      typeof body.currency === "string" && body.currency ? body.currency : "";
    const amount =
      typeof body.amount === "number" && Number.isFinite(body.amount)
        ? body.amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : "";
    const space = group.name as string;
    const actor = (me?.display_name as string | undefined) ?? "Member";
    const billTitle =
      typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 80) : "—";

    const titleKey: TKey =
      kind === "expense.created"
        ? "push.expenseTitle"
        : kind === "settlement.requested"
          ? "push.settlementRequestTitle"
          : "push.settlementConfirmedTitle";
    const bodyKey: TKey =
      kind === "expense.created"
        ? "push.expenseBody"
        : kind === "settlement.requested"
          ? "push.settlementRequestBody"
          : "push.settlementConfirmedBody";

    webpush.setVapidDetails(subject, publicKey, privateKey);

    const results = await Promise.allSettled(
      rows.map(async (row) => {
        const locale = row.locale === "ar" ? "ar" : "en";
        const vars = { space, actor, title: billTitle, amount, currency };

        // For settlement requests, attach a confirm action + signed token so the
        // recipient can confirm from the notification without opening the app.
        let actions: { action: string; title: string }[] = [];
        let data: Record<string, unknown> = { url: `/groups/${groupId}` };
        if (kind === "settlement.requested" && settlementId) {
          const cryptoMod = await import("node:crypto");
          const token = cryptoMod
            .createHmac("sha256", serviceKey)
            .update(`${settlementId}:${row.user_id}`)
            .digest("hex");
          actions = [{ action: "confirm_settlement", title: "تأكيد الاستلام / Confirm" }];
          data = { url: `/groups/${groupId}`, settlementId, token };
        }

        const payload = {
          title: translate(titleKey, locale, vars),
          body: translate(bodyKey, locale, vars),
          url: `/groups/${groupId}`,
          icon: "/icons/icon-192.png",
          badge: "/icons/icon-192.png",
          tag: `${kind}:${groupId}`,
          locale,
          dir: locale === "ar" ? "rtl" : "ltr",
          actions,
          data,
        };

        try {
          await webpush.sendNotification(
            { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
            JSON.stringify(payload),
            // TTL: deliver within the hour. timeout: one dead push service must
            // not hold the whole fan-out until the platform kills the request.
            { TTL: 3600, timeout: 10000 },
          );
          return { endpoint: row.endpoint, ok: true };
        } catch (error) {
          const status = (error as { statusCode?: number }).statusCode;
          return { endpoint: row.endpoint, ok: false, gone: status === 404 || status === 410 };
        }
      }),
    );

    const dead = results
      .filter(
        (item): item is PromiseFulfilledResult<{ endpoint: string; ok: boolean; gone?: boolean }> =>
          item.status === "fulfilled" && !item.value.ok && Boolean(item.value.gone),
      )
      .map((item) => item.value.endpoint);

    if (dead.length > 0) {
      await admin.from("push_subscriptions").delete().in("endpoint", dead);
    }

    const sent = results.filter((item) => item.status === "fulfilled" && item.value.ok).length;

    return respond(200, {
      sent,
      failed: rows.length - sent,
      removed: dead.length,
    });
  } catch (error) {
    return respond(500, {
      error: error instanceof Error ? error.message : "Could not send the push notifications.",
    });
  }
}
