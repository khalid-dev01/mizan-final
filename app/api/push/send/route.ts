import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import webpush from "web-push";
import crypto from "node:crypto";
import { translate, type TKey } from "@/lib/i18n";
import { canViewPrivateRecord, notificationRecipients } from "@/lib/privacy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const respond = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status });

// Missing rows, rows in another space and private rows hidden from the caller
// all return this exact response so a private record's existence never leaks.
const RECORD_NOT_FOUND = { error: "Record not found." } as const;

const KINDS = new Set(["expense.created", "settlement.requested", "settlement.confirmed"]);

interface TriggerBody {
  groupId?: string;
  kind?: string;
  entityType?: string;
  entityId?: string;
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

// In-memory per-user rate limit (max 15 push sends per user per minute).
const RATE_LIMIT = 15;
const RATE_WINDOW_MS = 60_000;
const rateBuckets = new Map<string, number[]>();

function checkRateLimit(userId: string): boolean {
  const now = Date.now();
  const recent = (rateBuckets.get(userId) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
  if (recent.length >= RATE_LIMIT) {
    rateBuckets.set(userId, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(userId, recent);
  return true;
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

  // Reject oversized payloads.
  const rawBody = await request.text().catch(() => "");
  if (rawBody.length > 16384) {
    return respond(413, { error: "Payload too large." });
  }
  const body = (JSON.parse(rawBody || "{}") as TriggerBody) ?? {};

  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) return respond(401, { error: "Sign in again." });

  const userClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) return respond(401, { error: "Your session expired. Sign in again." });

  if (!checkRateLimit(user.id)) {
    return respond(429, { error: "Too many push requests. Try again in a minute." });
  }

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
      .select("user_id,role,status")
      .eq("group_id", groupId)
      .eq("user_id", user.id)
      .maybeSingle();
    if (memberError) throw memberError;
    if (!membership) return respond(403, { error: "You are not a member of this space." });
    const callerIsAdmin = (membership as { role?: string }).role === "admin";

    const [{ data: group }, { data: me }, { data: memberRows, error: membersError }] = await Promise.all([
      admin.from("groups").select("id,name").eq("id", groupId).maybeSingle(),
      admin.from("profiles").select("display_name").eq("id", user.id).maybeSingle(),
      admin.from("group_members").select("user_id,role,status").eq("group_id", groupId),
    ]);
    if (membersError) throw membersError;
    if (!group) return respond(404, { error: "That space no longer exists." });

    // Resolve entity type + id, verify the record belongs to the target group.
    const entityType =
      body.entityType === "expense" || body.entityType === "settlement"
        ? body.entityType
        : kind.startsWith("expense")
          ? "expense"
          : "settlement";

    let entityId =
      typeof body.entityId === "string" && body.entityId.trim()
        ? body.entityId.trim()
        : typeof body.settlementId === "string" && body.settlementId.trim()
          ? body.settlementId.trim()
          : "";

    // If no id given, fetch the latest verified row belonging to the group.
    if (!entityId) {
      if (entityType === "expense") {
        const { data: latest } = await admin
          .from("expenses")
          .select("id")
          .eq("group_id", groupId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        entityId = (latest as { id?: string } | null)?.id ?? "";
      } else {
        const { data: latest } = await admin
          .from("settlements")
          .select("id")
          .eq("group_id", groupId)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        entityId = (latest as { id?: string } | null)?.id ?? "";
      }
    }

    if (!entityId || !/^[0-9a-f-]{36}$/i.test(entityId)) {
      return respond(400, { error: "A valid entityId is required." });
    }

    let billTitle = "—";
    let amountStr = "";
    let currency = typeof body.currency === "string" && body.currency ? body.currency : "";
    let actor = (me?.display_name as string | undefined) ?? "Member";
    let isPrivate = false;
    let involved: string[] = [];

    if (entityType === "expense") {
      const { data: expense, error: expErr } = await admin
        .from("expenses")
        .select("id,group_id,title,amount,currency,created_by,is_private,paid_by,participants")
        .eq("id", entityId)
        .maybeSingle();
      if (expErr) throw expErr;
      if (!expense) return respond(404, RECORD_NOT_FOUND);
      if ((expense as { group_id: string }).group_id !== groupId) {
        return respond(404, RECORD_NOT_FOUND);
      }
      const exp = expense as {
        is_private?: boolean | null;
        created_by?: string;
        paid_by?: string;
        participants?: string[] | null;
      };
      isPrivate = Boolean(exp.is_private);
      involved = [exp.created_by, exp.paid_by, ...(exp.participants ?? [])].filter(
        (id): id is string => Boolean(id),
      );
      if (!canViewPrivateRecord(user.id, callerIsAdmin, isPrivate, involved)) {
        return respond(404, RECORD_NOT_FOUND);
      }
      billTitle = (expense as { title: string }).title?.trim().slice(0, 80) || "—";
      const amt = (expense as { amount: number | string }).amount;
      const num = typeof amt === "number" ? amt : Number(amt);
      if (Number.isFinite(num)) {
        amountStr = num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      }
      currency = (expense as { currency: string }).currency || currency;
      const createdBy = (expense as { created_by: string }).created_by;
      if (createdBy) {
        const { data: creator } = await admin.from("profiles").select("display_name").eq("id", createdBy).maybeSingle();
        if (creator?.display_name) actor = creator.display_name as string;
      }
    } else {
      const { data: settlement, error: setErr } = await admin
        .from("settlements")
        .select("id,group_id,amount,currency,from_user,to_user,status,is_private")
        .eq("id", entityId)
        .maybeSingle();
      if (setErr) throw setErr;
      if (!settlement) return respond(404, RECORD_NOT_FOUND);
      if ((settlement as { group_id: string }).group_id !== groupId) {
        return respond(404, RECORD_NOT_FOUND);
      }
      const st = settlement as {
        is_private?: boolean | null;
        from_user?: string;
        to_user?: string;
      };
      isPrivate = Boolean(st.is_private);
      involved = [st.from_user, st.to_user].filter((id): id is string => Boolean(id));
      if (!canViewPrivateRecord(user.id, callerIsAdmin, isPrivate, involved)) {
        return respond(404, RECORD_NOT_FOUND);
      }
      const amt = (settlement as { amount: number | string }).amount;
      const num = typeof amt === "number" ? amt : Number(amt);
      if (Number.isFinite(num)) {
        amountStr = num.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      }
      currency = (settlement as { currency: string }).currency || currency;
      // For settlement.confirmed the actor is the confirming user (caller).
      if (kind === "settlement.requested") {
        const fromUser = (settlement as { from_user: string }).from_user;
        if (fromUser) {
          const { data: payer } = await admin.from("profiles").select("display_name").eq("id", fromUser).maybeSingle();
          if (payer?.display_name) actor = payer.display_name as string;
        }
      } else {
        actor = (me?.display_name as string | undefined) ?? "Member";
      }
    }

    const target =
      typeof body.targetUserId === "string" && body.targetUserId.trim()
        ? body.targetUserId.trim()
        : null;

    const settlementId =
      entityType === "settlement"
        ? entityId
        : typeof body.settlementId === "string" && body.settlementId.trim()
          ? body.settlementId.trim()
          : null;

    const members = ((memberRows ?? []) as { user_id: string; role: string; status: string }[]).map(
      (row) => ({
        userId: row.user_id,
        role: row.role === "admin" ? ("admin" as const) : ("member" as const),
        status: row.status === "paused" ? ("paused" as const) : ("active" as const),
      }),
    );

    // Private records notify only involved members and admins, never the group.
    if (target && isPrivate) {
      const allowed = members.some(
        (member) =>
          member.userId === target &&
          (member.role === "admin" || involved.includes(member.userId)),
      );
      if (!allowed) return respond(404, RECORD_NOT_FOUND);
    }

    const recipientIds = notificationRecipients({
      members,
      actorId: user.id,
      isPrivate,
      involved,
      targetUserId: target,
    });

    if (recipientIds.length === 0) return respond(200, { sent: 0, failed: 0, removed: 0 });

    const { data: subscriptions, error: subError } = await admin
      .from("push_subscriptions")
      .select("user_id,endpoint,p256dh,auth,locale")
      .in("user_id", recipientIds);
    if (subError) throw subError;

    const rows = (subscriptions ?? []) as PushRow[];
    if (rows.length === 0) return respond(200, { sent: 0, failed: 0, removed: 0 });

    const space = group.name as string;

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
        const vars = { space, actor, title: billTitle, amount: amountStr, currency };

        let actions: { action: string; title: string }[] = [];
        let data: Record<string, unknown> = { url: `/groups/${groupId}` };
        if (kind === "settlement.requested" && settlementId) {
          const issuedAt = Math.floor(Date.now() / 1000);
          const signature = crypto
            .createHmac("sha256", serviceKey)
            .update(`${settlementId}:${row.user_id}:${issuedAt}`)
            .digest("hex");
          const quickToken = `${issuedAt}.${signature}`;
          actions = [{ action: "confirm_settlement", title: "تأكيد الاستلام / Confirm" }];
          data = { url: `/groups/${groupId}`, settlementId, token: quickToken };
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