import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const sql = fs.readFileSync(path.resolve(__dirname, "../supabase/custom_shares.sql"), "utf8");
const lower = sql.toLowerCase();

const workspaceStart = lower.indexOf("create or replace function public.get_workspace");
const workspaceBlock = workspaceStart === -1 ? "" : lower.slice(workspaceStart);

describe("custom_shares.sql static sanity", () => {
  it("adds optional split columns idempotently", () => {
    expect(lower).toContain("add column if not exists share_mode text not null default 'equal'");
    expect(lower).toContain("add column if not exists share_note text");
    expect(lower).toContain("add column if not exists share_input jsonb");
    expect(lower).toContain("add column if not exists share_count integer not null default 1");
    expect(lower).toContain("check (share_mode in ('equal', 'shares', 'exact'))");
    expect(lower).toContain("check (share_count >= 1)");
    // Existing rows stay valid: no NOT NULL column without a default.
    expect(lower).not.toMatch(/add column if not exists share_input jsonb not null/);
    expect(lower).not.toMatch(/add column if not exists share_note text not null/);
  });

  it("splits deterministically in minor units and rejects invalid input", () => {
    expect(lower).toContain("create or replace function public.mizan_custom_split");
    expect(lower).toContain("case when p_currency = 'rwf' then 1 else 100 end");
    expect(lower).toContain("mzn_invalid_shares");
    expect(lower).toContain("exact amounts must add up to the expense total");
    expect(lower).toContain("each share count must be a whole number from 1 to 1000");
    // Helper is server-side only.
    expect(lower).toContain("revoke all on function public.mizan_custom_split");
    expect(lower).not.toMatch(/grant execute on function public\.mizan_custom_split[^;]*to authenticated/);
  });

  it("uses the new columns in triggers while keeping the non-private notify path", () => {
    expect(lower).toContain("create or replace function public.expenses_before_write");
    expect(lower).toContain("create or replace function public.expenses_after_insert");
    expect(lower).toContain("create or replace function public.expenses_after_update");
    expect(lower).toContain("drop trigger if exists expenses_before_write on public.expenses");
    expect(lower).toContain("drop trigger if exists expenses_after_insert on public.expenses");
    expect(lower).toContain("drop trigger if exists expenses_after_update on public.expenses");
    expect(lower).toContain("expense_shares (expense_id, user_id, amount, share_count)");
    expect(lower).toContain("notify_private_members");
    expect(lower).toContain("notify_group_members");
    // Never touches settlements or the audit enum.
    expect(lower).not.toMatch(/create (or replace )?function public\.settlements_before_write/);
    expect(lower).not.toContain("alter type public.audit_action");
    expect(lower).not.toContain("drop type public.audit_action");
  });

  it("rebuilds get_workspace with private filters and share metadata", () => {
    expect(workspaceBlock).not.toBe("");
    expect(workspaceBlock).toContain("ex.share_mode, ex.share_note, ex.share_input");
    expect(workspaceBlock).toContain("'share_count', s.share_count");
    // Private filtering preserved on expenses, shares, settlements and audit.
    expect(workspaceBlock).toContain("where public.can_view_expense(ex.id)");
    expect(workspaceBlock).toContain("and public.can_view_expense(ex.id)");
    expect(workspaceBlock).toContain("where public.can_view_settlement(s.id)");
    expect(workspaceBlock).toContain("when a.entity = 'expense' then public.can_view_expense(a.entity_id)");
    expect(workspaceBlock).toContain("when a.entity = 'settlement' then public.can_view_settlement(a.entity_id)");
    expect(workspaceBlock).toContain("where public.is_group_member(gr.id)");
    expect(workspaceBlock).toContain("where public.is_group_member(a.group_id)");
    // Grants stay locked to authenticated only.
    expect(lower).toContain("revoke all on function public.get_workspace(integer, integer) from public");
    expect(lower).toContain("revoke all on function public.get_workspace(integer, integer) from anon");
    expect(lower).toContain("grant execute on function public.get_workspace(integer, integer) to authenticated");
    expect(lower).toContain("notify pgrst, 'reload schema'");
  });
});
