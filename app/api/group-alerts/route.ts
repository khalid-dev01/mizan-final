import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Each space keeps at most this many alerts. Mirrors the DB trigger. */
const MAX_ALERTS = 10;

const respond = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status });

async function getUser(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !anonKey || !serviceKey) return { url, serviceKey, user: null as { id: string } | null, error: "not configured" };
  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) return { url, serviceKey, user: null, error: "no token" };
  const userClient = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await userClient.auth.getUser(token);
  if (error || !data?.user) return { url, serviceKey, user: null, error: "unauthorized" };
  return { url, serviceKey, user: { id: data.user.id }, error: null };
}

async function memberRole(admin: SupabaseClient, groupId: string, userId: string): Promise<string | null> {
  const { data } = await admin
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();
  return (data as { role?: string } | null)?.role ?? null;
}

async function isAdmin(admin: SupabaseClient, groupId: string, userId: string): Promise<boolean> {
  return (await memberRole(admin, groupId, userId)) === "admin";
}

/** The next calendar day (UTC) that falls on `day` (1–28), today included. */
function nextTargetDate(day: number): string {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const today = Date.UTC(year, month, now.getUTCDate());
  const thisMonth = Date.UTC(year, month, day);
  return new Date(thisMonth >= today ? thisMonth : Date.UTC(year, month + 1, day))
    .toISOString()
    .slice(0, 10);
}

function dayFromDate(value: string | null | undefined): number | null {
  if (!value) return null;
  const day = Number(value.slice(8, 10));
  return Number.isFinite(day) && day >= 1 && day <= 31 ? Math.min(day, 28) : null;
}

type ScheduleType = "once" | "weekly" | "monthly";

const isScheduleType = (value: unknown): value is ScheduleType =>
  value === "once" || value === "weekly" || value === "monthly";

const isIsoDate = (value: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T00:00:00.000Z`).getTime());

/** The next calendar day (UTC), today included, that falls on weekday `day` (0–6). */
function nextWeekdayDate(day: number): string {
  const now = new Date();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const current = new Date(today).getUTCDay();
  return new Date(today + ((day - current + 7) % 7) * 86_400_000).toISOString().slice(0, 10);
}

type AlertRow = {
  id?: string;
  target_date: string;
  day_of_month?: number | null;
  day_of_week?: number | null;
  due_date?: string | null;
  schedule_type?: string | null;
  recurrence?: string | null;
};

/**
 * Fills the schedule fields for the client. Old rows only carry `recurrence`,
 * and a monthly row may only carry `day_of_month` — both keep working.
 */
function withSchedule<T extends AlertRow>(row: T) {
  const scheduleType: ScheduleType = isScheduleType(row.schedule_type)
    ? row.schedule_type
    : isScheduleType(row.recurrence)
      ? row.recurrence
      : "monthly";
  return {
    ...row,
    schedule_type: scheduleType,
    due_date: row.due_date ?? (scheduleType === "once" ? row.target_date : null),
    day_of_week:
      typeof row.day_of_week === "number"
        ? row.day_of_week
        : scheduleType === "weekly"
          ? new Date(`${row.target_date}T00:00:00.000Z`).getUTCDay()
          : null,
    day_of_month: row.day_of_month ?? dayFromDate(row.target_date),
  };
}

export async function GET(request: Request) {
  const { url, serviceKey, user, error } = await getUser(request);
  if (error || !user) return respond(401, { error: "Sign in again." });
  const admin = createClient(url as string, serviceKey as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const groupId = new URL(request.url).searchParams.get("groupId")?.trim() ?? "";
  if (!groupId) return respond(400, { error: "groupId required." });
  if (!(await memberRole(admin, groupId, user.id))) return respond(403, { error: "Members only." });

  const [{ data: alerts, error: qErr }, { data: group }] = await Promise.all([
    admin
      .from("group_alerts")
      .select("id,title,target_date,day_of_month,day_of_week,due_date,schedule_type,notify_days_before,recurrence,is_active")
      .eq("group_id", groupId)
      .order("created_at", { ascending: false }),
    admin.from("groups").select("alerts_enabled").eq("id", groupId).maybeSingle(),
  ]);
  if (qErr) return respond(500, { error: qErr.message });
  return respond(200, {
    alerts: (alerts ?? []).map(withSchedule),
    enabled: (group as { alerts_enabled?: boolean } | null)?.alerts_enabled !== false,
  });
}

export async function POST(request: Request) {
  const { url, serviceKey, user, error } = await getUser(request);
  if (error || !user) return respond(401, { error: "Sign in again." });
  const admin = createClient(url as string, serviceKey as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = (await request.json().catch(() => ({}))) as {
    groupId?: string;
    title?: string;
    day_of_month?: number;
    day_of_week?: number;
    due_date?: string;
    target_date?: string;
    notify_days_before?: number;
    recurrence?: string;
    schedule_type?: string;
  };
  const groupId = typeof body.groupId === "string" ? body.groupId.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!groupId || !title) return respond(400, { error: "Missing fields." });
  if (title.length > 120) return respond(400, { error: "Title is too long." });
  if (!(await memberRole(admin, groupId, user.id))) return respond(403, { error: "Members only." });

  const scheduleType: ScheduleType = isScheduleType(body.schedule_type)
    ? body.schedule_type
    : isScheduleType(body.recurrence)
      ? body.recurrence
      : "monthly";

  const day =
    typeof body.day_of_month === "number" && Number.isFinite(body.day_of_month)
      ? Math.min(28, Math.max(1, Math.round(body.day_of_month)))
      : null;
  const weekday =
    typeof body.day_of_week === "number" && Number.isFinite(body.day_of_week)
      ? Math.min(6, Math.max(0, Math.round(body.day_of_week)))
      : null;
  const dueDate = typeof body.due_date === "string" ? body.due_date.trim() : "";

  let targetDate: string;
  if (scheduleType === "once") {
    if (!isIsoDate(dueDate)) return respond(400, { error: "Pick a valid date.", code: "date" });
    targetDate = dueDate;
  } else if (scheduleType === "weekly") {
    if (weekday === null) return respond(400, { error: "Pick a weekday.", code: "weekday" });
    targetDate = nextWeekdayDate(weekday);
  } else {
    targetDate = nextTargetDate(day ?? 1);
  }

  const { count } = await admin
    .from("group_alerts")
    .select("id", { count: "exact", head: true })
    .eq("group_id", groupId);
  if ((count ?? 0) >= MAX_ALERTS) {
    return respond(400, { error: `Each space can keep ${MAX_ALERTS} alerts at most.`, code: "limit" });
  }

  const notify = typeof body.notify_days_before === "number" ? body.notify_days_before : 3;

  const { data, error: insErr } = await admin
    .from("group_alerts")
    .insert({
      group_id: groupId,
      created_by: user.id,
      title,
      target_date: targetDate,
      schedule_type: scheduleType,
      due_date: scheduleType === "once" ? dueDate : null,
      day_of_week: scheduleType === "weekly" ? weekday : null,
      day_of_month: scheduleType === "monthly" ? day ?? 1 : null,
      notify_days_before: Math.min(10, Math.max(0, notify)),
      recurrence: scheduleType,
      is_active: true,
    })
    .select("id,title,target_date,day_of_month,day_of_week,due_date,schedule_type,notify_days_before,recurrence,is_active")
    .single();
  if (insErr) {
    if (insErr.message.includes("MZN_ALERT_LIMIT")) {
      return respond(400, { error: `Each space can keep ${MAX_ALERTS} alerts at most.`, code: "limit" });
    }
    return respond(500, { error: insErr.message });
  }
  return respond(200, { alert: withSchedule(data as AlertRow) });
}

export async function PATCH(request: Request) {
  const { url, serviceKey, user, error } = await getUser(request);
  if (error || !user) return respond(401, { error: "Sign in again." });
  const admin = createClient(url as string, serviceKey as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = (await request.json().catch(() => ({}))) as {
    id?: string;
    is_active?: boolean;
    groupId?: string;
    enabled?: boolean;
  };

  // Master switch for the whole space: admins only.
  if (typeof body.groupId === "string" && typeof body.enabled === "boolean") {
    const groupId = body.groupId.trim();
    if (!(await isAdmin(admin, groupId, user.id))) return respond(403, { error: "Admins only." });
    const { error: updErr } = await admin
      .from("groups")
      .update({ alerts_enabled: body.enabled })
      .eq("id", groupId);
    if (updErr) return respond(500, { error: updErr.message });
    return respond(200, { ok: true, enabled: body.enabled });
  }

  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return respond(400, { error: "id required." });

  const { data: alert } = await admin.from("group_alerts").select("group_id").eq("id", id).maybeSingle();
  if (!alert) return respond(404, { error: "Not found." });
  if (!(await memberRole(admin, (alert as { group_id: string }).group_id, user.id))) {
    return respond(403, { error: "Members only." });
  }

  const patch: Record<string, unknown> = {};
  if (typeof body.is_active === "boolean") patch.is_active = body.is_active;

  const { data, error: updErr } = await admin
    .from("group_alerts")
    .update(patch)
    .eq("id", id)
    .select("id,title,target_date,day_of_month,day_of_week,due_date,schedule_type,notify_days_before,recurrence,is_active")
    .single();
  if (updErr) return respond(500, { error: updErr.message });
  return respond(200, { alert: withSchedule(data as AlertRow) });
}

export async function DELETE(request: Request) {
  const { url, serviceKey, user, error } = await getUser(request);
  if (error || !user) return respond(401, { error: "Sign in again." });
  const admin = createClient(url as string, serviceKey as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!id) return respond(400, { error: "id required." });

  const { data: alert } = await admin.from("group_alerts").select("group_id").eq("id", id).maybeSingle();
  if (!alert) return respond(404, { error: "Not found." });
  if (!(await memberRole(admin, (alert as { group_id: string }).group_id, user.id))) {
    return respond(403, { error: "Members only." });
  }

  const { error: delErr } = await admin.from("group_alerts").delete().eq("id", id);
  if (delErr) return respond(500, { error: delErr.message });
  return respond(200, { ok: true });
}
