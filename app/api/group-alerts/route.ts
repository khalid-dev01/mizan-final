import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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

async function isAdmin(admin: any, groupId: string, userId: string): Promise<boolean> {
  const { data } = await admin
    .from("group_members")
    .select("role")
    .eq("group_id", groupId)
    .eq("user_id", userId)
    .maybeSingle();
  return (data as { role?: string } | null)?.role === "admin";
}

export async function GET(request: Request) {
  const { url, serviceKey, user, error } = await getUser(request);
  if (error || !user) return respond(401, { error: "Sign in again." });
  const admin = createClient(url as string, serviceKey as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const groupId = new URL(request.url).searchParams.get("groupId")?.trim() ?? "";
  if (!groupId) return respond(400, { error: "groupId required." });
  if (!(await isAdmin(admin, groupId, user.id))) return respond(403, { error: "Admins only." });

  const { data, error: qErr } = await admin
    .from("group_alerts")
    .select("*")
    .eq("group_id", groupId)
    .order("created_at", { ascending: false });
  if (qErr) return respond(500, { error: qErr.message });
  return respond(200, { alerts: data ?? [] });
}

export async function POST(request: Request) {
  const { url, serviceKey, user, error } = await getUser(request);
  if (error || !user) return respond(401, { error: "Sign in again." });
  const admin = createClient(url as string, serviceKey as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = (await request.json().catch(() => ({}))) as {
    groupId?: string;
    title?: string;
    target_date?: string;
    notify_days_before?: number;
    recurrence?: string;
  };
  const groupId = typeof body.groupId === "string" ? body.groupId.trim() : "";
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const targetDate = typeof body.target_date === "string" ? body.target_date.trim() : "";
  const notify = typeof body.notify_days_before === "number" ? body.notify_days_before : 3;
  const recurrence = typeof body.recurrence === "string" ? body.recurrence : "once";
  if (!groupId || !title || !targetDate) return respond(400, { error: "Missing fields." });
  if (!(await isAdmin(admin, groupId, user.id))) return respond(403, { error: "Admins only." });

  const { data, error: insErr } = await admin
    .from("group_alerts")
    .insert({
      group_id: groupId,
      created_by: user.id,
      title,
      target_date: targetDate,
      notify_days_before: Math.min(10, Math.max(0, notify)),
      recurrence,
      is_active: true,
    })
    .select("*")
    .single();
  if (insErr) return respond(500, { error: insErr.message });
  return respond(200, { alert: data });
}

export async function PATCH(request: Request) {
  const { url, serviceKey, user, error } = await getUser(request);
  if (error || !user) return respond(401, { error: "Sign in again." });
  const admin = createClient(url as string, serviceKey as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const body = (await request.json().catch(() => ({}))) as { id?: string; is_active?: boolean };
  const id = typeof body.id === "string" ? body.id.trim() : "";
  if (!id) return respond(400, { error: "id required." });

  const { data: alert } = await admin.from("group_alerts").select("group_id").eq("id", id).maybeSingle();
  if (!alert) return respond(404, { error: "Not found." });
  if (!(await isAdmin(admin, (alert as { group_id: string }).group_id, user.id))) return respond(403, { error: "Admins only." });

  const patch: Record<string, unknown> = {};
  if (typeof body.is_active === "boolean") patch.is_active = body.is_active;

  const { data, error: updErr } = await admin
    .from("group_alerts")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (updErr) return respond(500, { error: updErr.message });
  return respond(200, { alert: data });
}

export async function DELETE(request: Request) {
  const { url, serviceKey, user, error } = await getUser(request);
  if (error || !user) return respond(401, { error: "Sign in again." });
  const admin = createClient(url as string, serviceKey as string, { auth: { persistSession: false, autoRefreshToken: false } });
  const id = new URL(request.url).searchParams.get("id")?.trim() ?? "";
  if (!id) return respond(400, { error: "id required." });

  const { data: alert } = await admin.from("group_alerts").select("group_id").eq("id", id).maybeSingle();
  if (!alert) return respond(404, { error: "Not found." });
  if (!(await isAdmin(admin, (alert as { group_id: string }).group_id, user.id))) return respond(403, { error: "Admins only." });

  const { error: delErr } = await admin.from("group_alerts").delete().eq("id", id);
  if (delErr) return respond(500, { error: delErr.message });
  return respond(200, { ok: true });
}