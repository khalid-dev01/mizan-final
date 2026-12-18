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
  if (!Number.isFinite(n)) return n;
  // Trim float noise before the ceiling: 86.7 * 10 is 867.0000000000001 and
  // 1300.5555 * 10 is 13005.554999999999. toPrecision(12) keeps the real value
  // while a whole number (650) scales to exactly 6500, so it stays 650 and
  // never jumps to 700. 1300.5555 still rounds up to 1300.6.
  const rounded = Math.ceil(Number((n * 10).toPrecision(12))) / 10;
  // Math.ceil can yield -0; normalise so zero never renders as "−0".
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

/**
 * Net positions per member: positive = owed money, negative = owes money.
 * This is the aggregate picture; per-pair debts come from `pairwiseBalances`.
 */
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

export interface PairLedgerRow {
  /** Lexicographically-first member of the pair. */
  low: string;
  high: string;
  /** Positive means `low` owes `high`; negative means the reverse. */
  net: number;
}

/**
 * Signed balance for every pair of members, built only from bills those two
 * people shared plus confirmed settlements between them. Unlike
 * `pairwiseBalances`, this keeps every pair, even a settled one, so callers can
 * audit one member's position exactly as the ledger shows it.
 */
export function pairwiseLedger(
  expenses: Pick<Expense, "paidBy" | "shares">[],
  settlements: Pick<Settlement, "from" | "to" | "amount" | "status">[] = [],
): PairLedgerRow[] {
  // Keep one signed row per unordered pair; positive means the
  // lexicographically-first member owes the second.
  const pairs = new Map<string, { low: string; high: string; net: number }>();

  const add = (debtor: string, creditor: string, amount: number) => {
    if (debtor === creditor) return;
    const low = debtor < creditor ? debtor : creditor;
    const high = debtor < creditor ? creditor : debtor;
    const key = `${low}\u0000${high}`;
    const row = pairs.get(key) ?? { low, high, net: 0 };
    row.net = round2(row.net + (debtor === low ? amount : -amount));
    pairs.set(key, row);
  };

  for (const expense of expenses) {
    for (const share of expense.shares) {
      // Each participant owes the payer their own share of the bill.
      add(share.userId, expense.paidBy, share.amount);
    }
  }

  for (const settlement of settlements) {
    if (settlement.status !== "confirmed") continue;
    // A confirmed payment from A to B reduces what A owes B.
    add(settlement.from, settlement.to, -settlement.amount);
  }

  return [...pairs.values()];
}

/**
 * Direct pairwise balances: one row per pair of members, built only from bills
 * those two people shared (plus confirmed settlements between them). No debt is
 * ever routed through a third party, so a member only sees people they actually
 * transacted with. Returned rows are positive debts from `from` to `to`.
 */
export function pairwiseBalances(
  expenses: Pick<Expense, "paidBy" | "shares">[],
  settlements: Pick<Settlement, "from" | "to" | "amount" | "status">[] = [],
): Transfer[] {
  return pairwiseLedger(expenses, settlements)
    .filter((row) => Math.abs(row.net) > 0.004)
    .map((row) =>
      row.net > 0
        ? { from: row.low, to: row.high, amount: round2(row.net) }
        : { from: row.high, to: row.low, amount: round2(-row.net) },
    )
    .sort((a, b) => b.amount - a.amount || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
}

export interface OpenBalance {
  /** True while any pair involving the user is not settled to zero. */
  open: boolean;
  /** Aggregate position; positive means others owe the user. */
  net: number;
  /** Sum of what other members still owe the user. */
  owedToUser: number;
  /** Sum of what the user still owes other members. */
  owedByUser: number;
  /** The unsettled pairs, as positive debts from `from` to `to`. */
  debts: Transfer[];
}

/**
 * Strict settlement check for account deletion: the user counts as settled only
 * when every pairwise balance that involves them is zero. A debtor and a
 * creditor are both blocked, and one pair can never cancel another.
 */
export function openBalanceFor(
  userId: string,
  expenses: Pick<Expense, "paidBy" | "shares">[],
  settlements: Pick<Settlement, "from" | "to" | "amount" | "status">[] = [],
): OpenBalance {
  const debts: Transfer[] = [];
  let owedToUser = 0;
  let owedByUser = 0;

  for (const row of pairwiseLedger(expenses, settlements)) {
    if (row.low !== userId && row.high !== userId) continue;
    if (Math.abs(row.net) <= 0.004) continue;

    const other = row.low === userId ? row.high : row.low;
    // Rows are signed from `low`'s point of view.
    const userOwes = row.low === userId ? row.net : -row.net;
    const amount = round2(Math.abs(row.net));
    if (userOwes > 0) {
      owedByUser = round2(owedByUser + amount);
      debts.push({ from: userId, to: other, amount });
    } else {
      owedToUser = round2(owedToUser + amount);
      debts.push({ from: other, to: userId, amount });
    }
  }

  return {
    open: debts.length > 0,
    net: round2(owedToUser - owedByUser),
    owedToUser,
    owedByUser,
    debts,
  };
}

/**
 * Greedy debt simplification across every member. Still exported for aggregate
 * views, but the group ledger uses `pairwiseBalances` so no debt is merged onto
 * a third party.
 */
export function simplifyDebts(balances: Record<string, number>): Transfer[] {
  const debtors = Object.entries(balances)
    .filter(([, v]) => v < -0.004)
    .map(([id, v]) => ({ id, amount: -v }))
    .sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));
  const creditors = Object.entries(balances)
    .filter(([, v]) => v > 0.004)
    .map(([id, v]) => ({ id, amount: v }))
    .sort((a, b) => b.amount - a.amount || a.id.localeCompare(b.id));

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
