import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import webpush from "web-push";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const respond = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status });

function todayUtcDate(): string {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    .toISOString()
    .slice(0, 10);
}

function parseDate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

function addDays(dateStr: string, days: number): string {
  const d = parseDate(dateStr);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function addMonths(dateStr: string, months: number): string {
  const d = parseDate(dateStr);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

function diffDays(target: string, today: string): number {
  const ms = parseDate(target).getTime() - parseDate(today).getTime();
  return Math.round(ms / (1000 * 60 * 60 * 24));
}

function messageFor(daysLeft: number, title: string, locale: "en" | "ar"): { title: string; body: string } {
  if (locale === "ar") {
    if (daysLeft === 0) return { title: "MIZAN", body: `تنبيه: اليوم موعد ${title}` };
    if (daysLeft === 1) return { title: "MIZAN", body: `تذكير: غداً موعد ${title}` };
    if (daysLeft === 2) return { title: "MIZAN", body: `تذكير: متبقي يومان على ${title}` };
    return { title: "MIZAN", body: `تذكير: متبقي ${daysLeft} أيام على ${title}` };
  }
  if (daysLeft === 0) return { title: "MIZAN", body: `Alert: ${title} is due today` };
  if (daysLeft === 1) return { title: "MIZAN", body: `Reminder: ${title} is due tomorrow` };
  if (daysLeft === 2) return { title: "MIZAN", body: `Reminder: 2 days left until ${title}` };
  return { title: "MIZAN", body: `Reminder: ${daysLeft} days left until ${title}` };
}

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET?.trim();
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!secret || token !== secret) {
    return respond(401, { error: "Unauthorized." });
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:notifications@mizan.app";

  if (!url || !serviceKey) return respond(503, { error: "Supabase not configured." });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const today = todayUtcDate();

  const { data: alerts, error } = await admin
    .from("group_alerts")
    .select("id,group_id,title,target_date,notify_days_before,recurrence,is_active,last_sent_date")
    .eq("is_active", true);
  if (error) return respond(500, { error: error.message });

  // Master switch: skip every alert of a space that turned alerts off.
  const groupIds = [...new Set((alerts ?? []).map((alert) => alert.group_id as string))];
  const { data: groups } = groupIds.length
    ? await admin.from("groups").select("id,alerts_enabled").in("id", groupIds)
    : { data: [] as { id: string; alerts_enabled: boolean }[] };
  const offGroups = new Set(
    ((groups ?? []) as { id: string; alerts_enabled: boolean }[])
      .filter((group) => group.alerts_enabled === false)
      .map((group) => group.id),
  );

  let sent = 0;
  let failed = 0;

  for (const alert of alerts ?? []) {
    if (offGroups.has(alert.group_id)) continue;
    const daysLeft = diffDays(alert.target_date, today);
    if (daysLeft < 0 || daysLeft > alert.notify_days_before) continue;
    if (alert.last_sent_date === today) continue;

    // Get active group members.
    const { data: members } = await admin
      .from("group_members")
      .select("user_id,status")
      .eq("group_id", alert.group_id)
      .eq("status", "active");
    const recipientIds = (members ?? []).map((m: { user_id: string }) => m.user_id);
    if (recipientIds.length === 0) continue;

    const { data: subs } = await admin
      .from("push_subscriptions")
      .select("endpoint,p256dh,auth,locale")
      .in("user_id", recipientIds);
    const rows = (subs ?? []) as { endpoint: string; p256dh: string; auth: string; locale: string | null }[];

    if (publicKey && privateKey && rows.length > 0) {
      webpush.setVapidDetails(subject, publicKey, privateKey);
      await Promise.allSettled(
        rows.map(async (row) => {
          const locale = row.locale === "ar" ? "ar" : "en";
          const msg = messageFor(daysLeft, alert.title, locale);
          const payload = {
            title: msg.title,
            body: msg.body,
            url: `/groups/${alert.group_id}`,
            icon: "/icons/icon-192.png",
            badge: "/icons/icon-192.png",
            tag: `alert:${alert.id}`,
            locale,
            dir: locale === "ar" ? "rtl" : "ltr",
          };
          try {
            await webpush.sendNotification(
              { endpoint: row.endpoint, keys: { p256dh: row.p256dh, auth: row.auth } },
              JSON.stringify(payload),
              { TTL: 3600, timeout: 10000 },
            );
            sent += 1;
          } catch {
            failed += 1;
          }
        }),
      );
    }

    // Update alert state.
    const update: Record<string, unknown> = { last_sent_date: today };
    if (daysLeft === 0) {
      if (alert.recurrence === "weekly") {
        update.target_date = addDays(alert.target_date, 7);
      } else if (alert.recurrence === "monthly") {
        update.target_date = addMonths(alert.target_date, 1);
      } else {
        update.is_active = false;
      }
    }
    await admin.from("group_alerts").update(update).eq("id", alert.id);
  }

  return respond(200, { ok: true, sent, failed });
}