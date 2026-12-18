import { round2 } from "./finance";
import { payableForPair } from "./settlement";
import type { AuditEntry, Expense, Group, GroupMember, Settlement } from "./types";

/**
 * Private shared records (expenses and settlements) are visible only to:
 *   - the creator / payer
 *   - the members explicitly involved in the split or settlement
 *   - space admins
 *
 * These pure helpers mirror the SQL visibility rules in
 * supabase/private_expenses.sql. Every balance, simplified transfer, export,
 * audit list and notification fan-out filters through them for the viewer.
 */

export type ViewerRecord = { isPrivate?: boolean };

export function isGroupAdmin(group: Group | undefined, userId: string): boolean {
  if (!group) return false;
  return group.members.some((member) => member.userId === userId && member.role === "admin");
}

export function canViewPrivateRecord(
  viewerId: string,
  isAdmin: boolean,
  isPrivate: boolean | undefined,
  involved: readonly (string | null | undefined)[],
): boolean {
  if (!isPrivate) return true;
  if (isAdmin) return true;
  return involved.some((id) => id === viewerId);
}

export function canViewExpense(
  expense: Pick<Expense, "isPrivate" | "createdBy" | "paidBy" | "participants">,
  viewerId: string,
  isAdmin: boolean,
): boolean {
  return canViewPrivateRecord(viewerId, isAdmin, expense.isPrivate, [
    expense.createdBy,
    expense.paidBy,
    ...expense.participants,
  ]);
}

export function canViewSettlement(
  settlement: Pick<Settlement, "isPrivate" | "from" | "to">,
  viewerId: string,
  isAdmin: boolean,
): boolean {
  return canViewPrivateRecord(viewerId, isAdmin, settlement.isPrivate, [
    settlement.from,
    settlement.to,
  ]);
}

/** Audit rows follow the visibility of the expense or settlement they describe. */
export function canViewAuditEntry(
  entry: Pick<AuditEntry, "entity" | "entityId">,
  viewerId: string,
  isAdmin: boolean,
  expenses: readonly Pick<Expense, "id" | "isPrivate" | "createdBy" | "paidBy" | "participants">[],
  settlements: readonly Pick<Settlement, "id" | "isPrivate" | "from" | "to">[],
): boolean {
  if (entry.entity === "expense") {
    const expense = expenses.find((row) => row.id === entry.entityId);
    return expense ? canViewExpense(expense, viewerId, isAdmin) : true;
  }
  if (entry.entity === "settlement") {
    const settlement = settlements.find((row) => row.id === entry.entityId);
    return settlement ? canViewSettlement(settlement, viewerId, isAdmin) : true;
  }
  return true;
}

export interface VisibleGroupRecords {
  isAdmin: boolean;
  expenses: Expense[];
  settlements: Settlement[];
}

/** Filters one group's records down to what `viewerId` is allowed to see. */
export function visibleRecordsForGroup(
  group: Group | undefined,
  expenses: readonly Expense[],
  settlements: readonly Settlement[],
  viewerId: string,
): VisibleGroupRecords {
  if (!group) return { isAdmin: false, expenses: [], settlements: [] };
  const isAdmin = isGroupAdmin(group, viewerId);
  return {
    isAdmin,
    expenses: expenses.filter(
      (expense) => expense.groupId === group.id && canViewExpense(expense, viewerId, isAdmin),
    ),
    settlements: settlements.filter(
      (settlement) =>
        settlement.groupId === group.id && canViewSettlement(settlement, viewerId, isAdmin),
    ),
  };
}

/**
 * True when the balance being settled comes only from private records, so the
 * new settlement should start private too.
 */
export function settlementDefaultPrivate(input: {
  expenses: Pick<Expense, "paidBy" | "shares" | "amount" | "isPrivate">[];
  settlements: Pick<Settlement, "from" | "to" | "amount" | "status" | "isPrivate">[];
  from: string;
  to: string;
}): boolean {
  const all = payableForPair({
    expenses: input.expenses,
    settlements: input.settlements,
    from: input.from,
    to: input.to,
  }).payable;
  if (all <= 0.004) return false;

  const publicOnly = payableForPair({
    expenses: input.expenses.filter((row) => !row.isPrivate),
    settlements: input.settlements.filter((row) => !row.isPrivate),
    from: input.from,
    to: input.to,
  }).payable;
  return round2(publicOnly) <= 0.004;
}

export interface RecipientMember {
  userId: string;
  role: "admin" | "member";
  status: "active" | "paused";
}

/**
 * Push/in-app alert recipients for a shared record. Public records go to every
 * active member except the actor; private records go only to involved members
 * and space admins — never to the whole group.
 */
export function notificationRecipients(input: {
  members: readonly RecipientMember[];
  actorId: string;
  isPrivate?: boolean;
  involved?: readonly (string | null | undefined)[];
  targetUserId?: string | null;
}): string[] {
  const involved = new Set((input.involved ?? []).filter((id): id is string => Boolean(id)));
  const target = input.targetUserId ?? null;
  return input.members
    .filter((member) => member.status === "active")
    .filter((member) => {
      if (!input.isPrivate) return true;
      return member.role === "admin" || involved.has(member.userId);
    })
    .map((member) => member.userId)
    .filter((id) => id !== input.actorId && (!target || id === target));
}

/** Space member view used by the notification recipient helper. */
export function toRecipientMembers(
  members: readonly GroupMember[],
): RecipientMember[] {
  return members.map((member) => ({
    userId: member.userId,
    role: member.role,
    status: member.status,
  }));
}
