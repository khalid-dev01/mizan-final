import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sqlPath = path.resolve(__dirname, "../supabase/mizan_plus_manual.sql");
const sql = fs.readFileSync(sqlPath, "utf8");
const lower = sql.toLowerCase();

const myProfileStart = sql.indexOf("create function public.my_profile()");
const myProfileEnd = myProfileStart === -1 ? -1 : sql.indexOf("$$;", myProfileStart);
const myProfileBlock =
  myProfileStart === -1 || myProfileEnd === -1 ? "" : sql.slice(myProfileStart, myProfileEnd);

const upgradeTableStart = sql.indexOf("create table if not exists public.upgrade_requests");
const upgradeTableEnd =
  upgradeTableStart === -1 ? -1 : sql.indexOf(");", upgradeTableStart);
const upgradeTableBlock =
  upgradeTableStart === -1 || upgradeTableEnd === -1
    ? ""
    : sql.slice(upgradeTableStart, upgradeTableEnd);

describe("mizan_plus_manual.sql static sanity", () => {
  it("adds plan columns idempotently", () => {
    expect(lower).toContain("add column if not exists plan text not null default 'free'");
    expect(lower).toContain("add column if not exists plan_expires_at timestamptz");
    expect(lower).toContain("check (plan in ('free', 'plus'))");
  });

  it("protects plan and plan_expires_at from client updates", () => {
    expect(lower).toContain("create trigger profiles_protect_plan");
    expect(lower).toMatch(/before update on public\.profiles/);
    expect(lower).toContain("new.plan is distinct from old.plan");
    expect(lower).toContain("new.plan_expires_at is distinct from old.plan_expires_at");
    // service_role and SQL editor sessions (auth.uid() is null) stay allowed.
    expect(lower).toMatch(/if auth\.uid\(\) is not null/);
    expect(lower).toContain("'service_role'");
    expect(lower).toMatch(/revoke update \(plan, plan_expires_at\) on public\.profiles from authenticated/);
    // Safe profile columns stay writable and malformed JWT claims are handled.
    expect(lower).toContain("grant update (username, display_name, avatar_url, avatar_tone, base_currency,");
    expect(lower).toMatch(/exception when others then\s+v_role := '';/);
    expect(lower).not.toMatch(/revoke update \([^)]*display_name/);
  });

  it("creates upgrade_requests with RLS and no client update/delete", () => {
    expect(lower).toContain("create table if not exists public.upgrade_requests");
    expect(lower).toMatch(/user_id\s+uuid not null references public\.profiles \(id\) on delete cascade/);
    expect(upgradeTableBlock).toMatch(/method\s+text not null check \(method in \('mtn_momo', 'local_transfer', 'whatsapp'\)\)/);
    expect(upgradeTableBlock).toMatch(/status\s+text not null default 'pending'/);
    expect(upgradeTableBlock).toContain("check (status in ('pending', 'approved', 'rejected'))");
    expect(lower).toContain("alter table public.upgrade_requests enable row level security");
    expect(lower).toContain("create policy upgrade_requests_select_own");
    expect(lower).toContain("using (user_id = auth.uid())");
    expect(lower).toContain("create policy upgrade_requests_insert_own_pending");
    expect(lower).toContain("with check (user_id = auth.uid() and status = 'pending')");
    expect(lower).not.toMatch(/create policy[^;]*on public\.upgrade_requests[\s\S]{0,200}for update/);
    expect(lower).not.toMatch(/create policy[^;]*on public\.upgrade_requests[\s\S]{0,200}for delete/);
  });

  it("grant_plus_plan is definer-only and extends from GREATEST(expiry, now)", () => {
    const start = lower.indexOf("create function public.grant_plus_plan");
    const end = lower.indexOf("$$;", start);
    const block = lower.slice(start, end);
    expect(block).toContain("security definer");
    expect(block).toContain("set search_path = public, pg_temp");
    expect(block).toContain("greatest(coalesce(p.plan_expires_at, now()), now())");
    expect(block).toContain("set plan = 'plus'");
    expect(block).toContain("set status = 'approved'");
    expect(block).toContain("and r.status = 'pending'");
    expect(lower).toContain("revoke all on function public.grant_plus_plan(uuid, integer) from public");
    expect(lower).toContain("revoke all on function public.grant_plus_plan(uuid, integer) from anon");
    expect(lower).toContain("revoke all on function public.grant_plus_plan(uuid, integer) from authenticated");
    expect(lower).toContain("grant execute on function public.grant_plus_plan(uuid, integer) to service_role");
  });

  it("my_profile keeps pin_enabled, exposes plan fields and never returns pin_hash", () => {
    expect(myProfileBlock).not.toBe("");
    expect(myProfileBlock).toContain("p.pin_enabled");
    expect(myProfileBlock).toContain("pin_enabled boolean");
    expect(myProfileBlock).not.toMatch(/pin_hash/);
    expect(myProfileBlock).toContain("plan text");
    expect(myProfileBlock).toContain("plan_expires_at timestamptz");
    expect(myProfileBlock).toContain("is_plus boolean");
    expect(myProfileBlock).toContain("p.plan_expires_at > now()");
    expect(lower).toContain("grant execute on function public.my_profile() to authenticated");
    expect(lower).toContain("revoke all on function public.my_profile() from public");
    expect(lower).toContain("revoke all on function public.my_profile() from anon");
    // Safe upgrade on an existing DB: old return signature is dropped first.
    expect(lower).toContain("drop function if exists public.my_profile();");
    const dropAt = lower.indexOf("drop function if exists public.my_profile();");
    const createAt = lower.indexOf("create function public.my_profile()");
    expect(dropAt).toBeGreaterThan(-1);
    expect(createAt).toBeGreaterThan(dropAt);
  });

  it("enforces the Free space limit in create_space without blocking joins", () => {
    expect(lower).toContain("create or replace function public.create_space");
    expect(lower).toContain("mzn_plan_limit");
    expect(lower).toContain("where g.created_by = auth.uid()");
    expect(lower).toMatch(/if v_owned >= 1 then/);
    // Active Plus expiry only, not plan = 'plus' alone.
    expect(lower).toMatch(/p\.plan = 'plus'\s+and \(p\.plan_expires_at is null or p\.plan_expires_at > now\(\)\)/);
    // Per-user transaction lock before counting owned spaces.
    expect(lower).toContain("perform pg_advisory_xact_lock(hashtext('mizan:create_space:' || auth.uid()::text));");
    expect(lower).toMatch(/where p\.id = auth\.uid\(\)\s+for update;/);
    const createStart = lower.indexOf("create or replace function public.create_space");
    const createBlock = createStart === -1 ? "" : lower.slice(createStart, lower.indexOf("$$;", createStart));
    expect(createBlock.indexOf("pg_advisory_xact_lock")).toBeGreaterThan(-1);
    expect(createBlock.indexOf("for update")).toBeGreaterThan(-1);
    const countAt = createBlock.indexOf("select count(*)");
    expect(countAt).toBeGreaterThan(-1);
    expect(createBlock.indexOf("pg_advisory_xact_lock")).toBeLessThan(countAt);
    expect(createBlock.indexOf("for update")).toBeLessThan(countAt);
    // Direct group INSERT is blocked; creation goes through create_space().
    expect(lower).toContain("drop policy if exists groups_insert on public.groups");
    expect(lower).toContain("revoke insert on public.groups from authenticated");
    expect(lower).toContain("revoke insert on public.groups from anon");
    // Never redefines join_group_by_code, get_workspace, settlements_before_write, audit_action or private filters.
    expect(lower).not.toMatch(/create (or replace )?function public\.join_group_by_code/);
    expect(lower).not.toMatch(/create (or replace )?function public\.get_workspace/);
    expect(lower).not.toMatch(/create (or replace )?function public\.settlements_before_write/);
    expect(lower).not.toMatch(/create (or replace )?function public\.can_view_expense/);
    expect(lower).not.toContain("alter type public.audit_action");
  });

  it("adds no payment gateway routes or providers", () => {
    expect(lower).not.toContain("stripe");
    expect(lower).not.toContain("paystack");
    expect(lower).not.toContain("lemonsqueezy");
    expect(lower).not.toContain("webhook");
  });
});
