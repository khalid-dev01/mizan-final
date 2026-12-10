import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { openBalanceFor } from "@/lib/finance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Permanent account deletion.
 *
 * 1. Verifies the caller's Supabase access token.
 * 2. Strict zero-balance check: the user cannot leave while any pairwise
 *    balance in any shared space is non-zero, as a debtor or a creditor, or
 *    while a settlement still waits for confirmation.
 * 3. Removes the user's footprint: sole-member spaces are deleted, shared
 *    spaces keep their other members' ledgers intact.
 * 4. Deletes the auth user, which cascades the profile and private wallet.
 *
 * Uses the service role key, so it never runs in the browser.
 */

const respond = (status: number, body: Record<string, unknown>) => NextResponse.json(body, { status });

const BALANCE_ERROR =
  "You cannot delete your account while any group still owes you money or you owe it money. Settle every balance to zero first.";
const PENDING_ERROR = "A settlement is still waiting for confirmation. Confirm or cancel it first.";

interface ShareRow {
  user_id: string;
  amount: number | string;
}

interface ExpenseRow {
  paid_by: string;
  amount: number | string;
  expense_shares: ShareRow[] | null;
}

interface SettlementRow {
  from_user: string;
  to_user: string;
  amount: number | string;
  status?: string;
}

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!url || !anonKey || !serviceKey) {
    return respond(503, {
      reason: "config",
      error: "Account deletion needs SUPABASE_SERVICE_ROLE_KEY on the server.",
    });
  }

  const body = (await request.json().catch(() => ({}))) as { confirm?: string };
  if (body.confirm !== "DELETE") {
    return respond(400, { reason: "confirmation", error: "Confirm the deletion with DELETE." });
  }

  const header = request.headers.get("authorization") ?? "";
  const token = header.toLowerCase().startsWith("bearer ") ? header.slice(7).trim() : "";
  if (!token) return respond(401, { reason: "unauthorized", error: "Sign in again." });

  const userClient = createClient(url, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser(token);
  const user = authData?.user;
  if (authError || !user) {
    return respond(401, { reason: "unauthorized", error: "Your session expired. Sign in again." });
  }

  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const uid = user.id;

  try {
    /* ------------------------- 1. unresolved debts ------------------------- */
    const { data: pending, error: pendingError } = await admin
      .from("settlements")
      .select("id")
      .eq("status", "pending")
      .or(`from_user.eq.${uid},to_user.eq.${uid}`)
      .limit(1);
    if (pendingError) throw pendingError;
    if (pending && pending.length > 0) {
      return respond(409, { reason: "pending", error: PENDING_ERROR });
    }

    const { data: memberships, error: memberError } = await admin
      .from("group_members")
      .select("group_id")
      .eq("user_id", uid);
    if (memberError) throw memberError;

    const groupIds = (memberships ?? []).map((row: { group_id: string }) => row.group_id);

    for (const groupId of groupIds) {
      const { data: expenses, error: expenseError } = await admin
        .from("expenses")
        .select("paid_by, amount, expense_shares(user_id, amount)")
        .eq("group_id", groupId);
      if (expenseError) throw expenseError;

      const { data: settled, error: settlementError } = await admin
        .from("settlements")
        .select("from_user, to_user, amount, status")
        .eq("group_id", groupId)
        .eq("status", "confirmed");
      if (settlementError) throw settlementError;

      // Strict rule: every pairwise balance with this user must be exactly 0.
      // A debtor and a creditor are both blocked, and a gain on one pair never
      // cancels a loss on another.
      const balance = openBalanceFor(
        uid,
        ((expenses ?? []) as unknown as ExpenseRow[]).map((expense) => ({
          paidBy: expense.paid_by,
          shares: (expense.expense_shares ?? []).map((share) => ({
            userId: share.user_id,
            amount: Number(share.amount),
          })),
        })),
        ((settled ?? []) as unknown as SettlementRow[]).map((settlement) => ({
          from: settlement.from_user,
          to: settlement.to_user,
          amount: Number(settlement.amount),
          status: "confirmed" as const,
        })),
      );

      if (balance.open) {
        return respond(409, {
          reason: "balance",
          error: BALANCE_ERROR,
          groupId,
          owedToUser: balance.owedToUser,
          owedByUser: balance.owedByUser,
        });
      }
    }

    /* ----------------------------- 2. clean up ----------------------------- */
    for (const groupId of groupIds) {
      const { data: others, error: othersError } = await admin
        .from("group_members")
        .select("user_id, role")
        .eq("group_id", groupId)
        .neq("user_id", uid);
      if (othersError) throw othersError;

      const { data: groupRow, error: groupError } = await admin
        .from("groups")
        .select("id, created_by")
        .eq("id", groupId)
        .maybeSingle();
      if (groupError) throw groupError;

      const { data: groupExpenses } = await admin.from("expenses").select("id").eq("group_id", groupId);
      const allExpenseIds = (groupExpenses ?? []).map((row: { id: string }) => row.id);

      if (!others || others.length === 0) {
        // Sole member: the space and its history go with the account.
        if (allExpenseIds.length > 0) {
          await admin.from("expense_shares").delete().in("expense_id", allExpenseIds);
        }
        await admin.from("settlements").delete().eq("group_id", groupId);
        await admin.from("expenses").delete().eq("group_id", groupId);
        await admin.from("audit_logs").delete().eq("group_id", groupId);
        await admin.from("notifications").delete().eq("group_id", groupId);
        await admin.from("groups").delete().eq("id", groupId);
        continue;
      }

      // Shared space: drop only this user's footprint. Every remaining member
      // keeps their own shares and the ledger stays valid.
      const { data: mine } = await admin
        .from("expenses")
        .select("id")
        .eq("group_id", groupId)
        .or(`paid_by.eq.${uid},created_by.eq.${uid}`);
      const myExpenseIds = (mine ?? []).map((row: { id: string }) => row.id);
      if (myExpenseIds.length > 0) {
        await admin.from("expense_shares").delete().in("expense_id", myExpenseIds);
        await admin.from("expenses").delete().in("id", myExpenseIds);
      }
      await admin.from("expense_shares").delete().eq("user_id", uid);
      await admin
        .from("settlements")
        .delete()
        .eq("group_id", groupId)
        .or(`from_user.eq.${uid},to_user.eq.${uid}`);
      await admin.from("settlements").update({ confirmed_by: null }).eq("confirmed_by", uid);
      await admin.from("audit_logs").update({ actor_id: null }).eq("actor_id", uid);

      if (groupRow && groupRow.created_by === uid) {
        const heir = (others[0] as { user_id: string }).user_id;
        await admin.from("groups").update({ created_by: heir }).eq("id", groupId);
        const hasAdmin = (others as { role: string }[]).some((member) => member.role === "admin");
        if (!hasAdmin) {
          await admin
            .from("group_members")
            .update({ role: "admin" })
            .eq("group_id", groupId)
            .eq("user_id", heir);
        }
      }

      await admin.from("group_members").delete().eq("group_id", groupId).eq("user_id", uid);
    }

    // Clean leftovers that reference the profile without a cascade.
    await admin.from("audit_logs").update({ actor_id: null }).eq("actor_id", uid);
    await admin.from("settlements").update({ confirmed_by: null }).eq("confirmed_by", uid);

    /* ------------------------- 3. delete the account ----------------------- */
    const { error: deleteError } = await admin.auth.admin.deleteUser(uid);
    if (deleteError) throw deleteError;

    return respond(200, { ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unexpected error";
    return respond(500, { reason: "error", error: message });
  }
}
