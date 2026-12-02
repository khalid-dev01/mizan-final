import type { Expense, ExpenseShare, Settlement } from "./types";

export const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * The MIZAN rounding rule: split shares round UP to one decimal (0.1).
 * The payer's own share absorbs the difference so the ledger stays exactly
 * balanced while nobody ever under-collects on shaky fractional cents.
 *
 * Mirrors `public.mizan_share` in supabase/schema.sql: the epsilon only cancels
 * float noise (86.7 * 10 = 867.0000000000001), it must never pre-round the
 * value to cents first or 250.0025 would wrongly ceiling to 250.0.
 */
export const ceilToTenth = (n: number): number => {
  const rounded = Math.ceil(n * 10 - 1e-9) / 10;
  // Math.ceil(-1e-9) yields -0; normalise so zero never renders as "−0".
  return rounded === 0 ? 0 : rounded;
};

export interface SplitResult {
  shares: ExpenseShare[];
  perHead: number;
  roundingDelta: number;
}

export function splitEqually(
  total: number,
  participantIds: string[],
  payerId: string,
): SplitResult {
  const ids = participantIds.length ? participantIds : [payerId];
  const n = ids.length;
  const perHead = ceilToTenth(total / n);

  if (!ids.includes(payerId)) {
    const shares = ids.map((userId) => ({ userId, amount: perHead }));
    return { shares, perHead, roundingDelta: round2(perHead * n - total) };
  }

  const payerShare = round2(total - perHead * (n - 1));
  const shares = ids.map((userId) => ({
    userId,
    amount: userId === payerId ? payerShare : perHead,
  }));

  return { shares, perHead, roundingDelta: round2(perHead * n - total) };
}

/** Net positions per member: positive = owed money, negative = owes money. */
export function computeBalances(
  expenses: Pick<Expense, "paidBy" | "amount" | "shares">[],
  settlements: Pick<Settlement, "from" | "to" | "amount" | "status">[] = [],
): Record<string, number> {
  const net: Record<string, number> = {};
  const bump = (id: string, delta: number) => {
    net[id] = (net[id] ?? 0) + delta;
  };

  for (const expense of expenses) {
    bump(expense.paidBy, expense.amount);
    for (const share of expense.shares) bump(share.userId, -share.amount);
  }

  for (const settlement of settlements) {
    if (settlement.status !== "confirmed") continue;
    bump(settlement.from, settlement.amount);
    bump(settlement.to, -settlement.amount);
  }

  for (const key of Object.keys(net)) net[key] = round2(net[key]);
  return net;
}

export interface Transfer {
  from: string;
  to: string;
  amount: number;
}

/**
 * Greedy debt simplification. Produces the smallest practical set of
 * transfers that clears every position to zero.
 */
export function simplifyDebts(balances: Record<string, number>): Transfer[] {
  const debtors = Object.entries(balances)
    .filter(([, v]) => v < -0.004)
    .map(([id, v]) => ({ id, amount: -v }))
    .sort((a, b) => b.amount - a.amount);
  const creditors = Object.entries(balances)
    .filter(([, v]) => v > 0.004)
    .map(([id, v]) => ({ id, amount: v }))
    .sort((a, b) => b.amount - a.amount);

  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  let guard = 0;

  while (i < debtors.length && j < creditors.length && guard < 200) {
    guard += 1;
    const pay = Math.min(debtors[i].amount, creditors[j].amount);
    if (pay > 0.004) {
      transfers.push({ from: debtors[i].id, to: creditors[j].id, amount: round2(pay) });
    }
    debtors[i].amount -= pay;
    creditors[j].amount -= pay;
    if (debtors[i].amount <= 0.004) i += 1;
    if (creditors[j].amount <= 0.004) j += 1;
  }

  return transfers;
}

/** Human-readable reason behind a specific pairwise debt. */
export function debtReason(
  expenses: Pick<Expense, "paidBy" | "participants" | "title" | "date" | "id">[],
  debtorId: string,
  creditorId: string,
): { title: string; date: string; expenseId: string } | null {
  const candidates = expenses
    .filter(
      (e) =>
        e.paidBy === creditorId &&
        e.participants.includes(debtorId) &&
        e.participants.includes(creditorId),
    )
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  const latest = candidates[0];
  return latest ? { title: latest.title, date: latest.date, expenseId: latest.id } : null;
}

export function totalsForMonth(
  items: { amount: number; date: string; type?: "income" | "expense" }[],
  reference = new Date(),
): { income: number; expense: number } {
  const month = reference.getMonth();
  const year = reference.getFullYear();
  let income = 0;
  let expense = 0;
  for (const item of items) {
    const d = new Date(item.date);
    if (d.getMonth() !== month || d.getFullYear() !== year) continue;
    if (item.type === "income") income += item.amount;
    else expense += item.amount;
  }
  return { income: round2(income), expense: round2(expense) };
}

/** Percentage of a budget consumed, capped for rendering at 100. */
export function budgetProgress(spent: number, limit: number): number {
  if (limit <= 0) return 0;
  return Math.min(100, Math.round((spent / limit) * 100));
}

export function sumShares(shares: ExpenseShare[]): number {
  return round2(shares.reduce((acc, s) => acc + s.amount, 0));
}
