import { describe, expect, it } from "vitest";
import {
  ceilToTenth,
  computeBalances,
  debtReason,
  openBalanceFor,
  pairwiseBalances,
  pairwiseLedger,
  round2,
  simplifyDebts,
  splitEqually,
  sumShares,
} from "../lib/finance";
import type { Expense, Settlement } from "../lib/types";

const expense = (
  id: string,
  paidBy: string,
  amount: number,
  shares: [string, number][],
): Pick<Expense, "id" | "paidBy" | "amount" | "shares" | "participants" | "title" | "date"> => ({
  id,
  paidBy,
  amount,
  shares: shares.map(([userId, value]) => ({ userId, amount: value })),
  participants: shares.map(([userId]) => userId),
  title: `expense ${id}`,
  date: "2026-11-01T12:00:00.000Z",
});

const settlement = (
  from: string,
  to: string,
  amount: number,
  status: Settlement["status"] = "confirmed",
): Pick<Settlement, "from" | "to" | "amount" | "status"> => ({ from, to, amount, status });

describe("ceilToTenth", () => {
  it("rounds up to one decimal, never down", () => {
    expect(ceilToTenth(247.7)).toBe(247.7);
    expect(ceilToTenth(247.61)).toBe(247.7);
    expect(ceilToTenth(247.71)).toBe(247.8);
    expect(ceilToTenth(8.325)).toBe(8.4);
  });

  it("leaves exact tenths alone despite float noise", () => {
    expect(ceilToTenth(0.3)).toBe(0.3);
    expect(ceilToTenth(86.7)).toBe(86.7);
    expect(ceilToTenth(10)).toBe(10);
    expect(ceilToTenth(0.1 + 0.2)).toBe(0.3);
  });

  it("rounds tiny positive values up to 0.1 and zero stays zero", () => {
    expect(ceilToTenth(0.001)).toBe(0.1);
    expect(ceilToTenth(0)).toBe(0);
  });

  it("never pre-rounds sub-cent fractions down (matches mizan_share)", () => {
    // 1000.01 / 4 = 250.0025 — rounding to cents first would lose the ceiling.
    expect(ceilToTenth(250.0025)).toBe(250.1);
    expect(ceilToTenth(1000.01 / 4)).toBe(250.1);
  });

  it("keeps whole amounts exact instead of jumping a whole unit", () => {
    expect(ceilToTenth(650)).toBe(650);
    expect(ceilToTenth(700)).toBe(700);
    expect(ceilToTenth(650) / 10).toBe(65);
  });

  it("rounds repeating decimals up to one decimal", () => {
    expect(ceilToTenth(1300.5555)).toBe(1300.6);
    expect(ceilToTenth(1300.5555555555555)).toBe(1300.6);
    expect(ceilToTenth(1300.6)).toBe(1300.6);
    expect(ceilToTenth(1300.61)).toBe(1300.7);
  });
});

describe("splitEqually", () => {
  it("rounds every non-payer share up and lets the payer absorb the delta", () => {
    const { shares, perHead, roundingDelta } = splitEqually(100, ["a", "b", "c"], "a");

    expect(perHead).toBe(33.4);
    expect(roundingDelta).toBe(0.2);
    expect(shares).toEqual([
      { userId: "a", amount: 33.2 },
      { userId: "b", amount: 33.4 },
      { userId: "c", amount: 33.4 },
    ]);
    expect(sumShares(shares)).toBe(100);
  });

  it("reproduces the schema example: 742.85 split three ways", () => {
    const { shares, perHead } = splitEqually(742.85, ["yousef", "omar", "layla"], "yousef");

    expect(perHead).toBe(247.7);
    expect(shares.find((s) => s.userId === "yousef")?.amount).toBe(247.45);
    expect(sumShares(shares)).toBe(742.85);
  });

  it("keeps the ledger exact across awkward totals", () => {
    const totals = [1, 9.99, 33.3, 99.95, 1_000.01];
    for (const total of totals) {
      const { shares, roundingDelta } = splitEqually(total, ["a", "b", "c", "d"], "b");
      expect(sumShares(shares)).toBe(round2(total));
      expect(roundingDelta).toBeGreaterThanOrEqual(0);
      expect(roundingDelta).toBeLessThan(0.4);
    }
  });

  it("charges the full ceiling share to everyone when the payer is not participating", () => {
    const { shares, perHead, roundingDelta } = splitEqually(10, ["a", "b"], "z");

    expect(perHead).toBe(5);
    expect(roundingDelta).toBe(0);
    expect(shares).toEqual([
      { userId: "a", amount: 5 },
      { userId: "b", amount: 5 },
    ]);
  });

  it("falls back to the payer when no participants are supplied", () => {
    const { shares, perHead, roundingDelta } = splitEqually(20, [], "solo");

    expect(perHead).toBe(20);
    expect(roundingDelta).toBe(0);
    expect(shares).toEqual([{ userId: "solo", amount: 20 }]);
  });

  it("does not add a rounding delta for exact divisions", () => {
    const { shares, roundingDelta } = splitEqually(90, ["a", "b", "c"], "a");
    expect(roundingDelta).toBe(0);
    expect(shares.every((share) => share.amount === 30)).toBe(true);
  });
});

describe("pairwiseBalances", () => {
  it("keeps each debt with the pair that shared the bill", () => {
    const balances = pairwiseBalances([
      expense("e1", "a", 30, [["a", 10], ["b", 10], ["c", 10]]),
      expense("e2", "b", 20, [["b", 10], ["c", 10]]),
    ]);

    expect(balances).toEqual(
      expect.arrayContaining([
        { from: "b", to: "a", amount: 10 },
        { from: "c", to: "a", amount: 10 },
        { from: "c", to: "b", amount: 10 },
      ]),
    );
    // c never owes a directly-paid b bill through a third party: 3 direct rows only.
    expect(balances).toHaveLength(3);
  });

  it("nets reverse debts between the same pair", () => {
    const balances = pairwiseBalances([
      expense("e1", "a", 100, [["a", 50], ["b", 50]]),
      expense("e2", "b", 60, [["a", 30], ["b", 30]]),
    ]);

    expect(balances).toEqual([{ from: "b", to: "a", amount: 20 }]);
  });

  it("subtracts only confirmed settlements for that pair", () => {
    const entries = [expense("e1", "a", 100, [["a", 50], ["b", 50]])];

    expect(pairwiseBalances(entries, [settlement("b", "a", 20, "pending")])).toEqual([
      { from: "b", to: "a", amount: 50 },
    ]);
    expect(pairwiseBalances(entries, [settlement("b", "a", 20, "confirmed")])).toEqual([
      { from: "b", to: "a", amount: 30 },
    ]);
    expect(pairwiseBalances(entries, [settlement("b", "a", 50, "confirmed")])).toEqual([]);
  });

  it("does not route a debt through a member who never shared a bill", () => {
    const balances = pairwiseBalances([
      expense("rent", "yousef", 742.85, [
        ["yousef", 247.45],
        ["omar", 247.7],
        ["layla", 247.7],
      ]),
    ]);

    expect(balances.every((row) => row.to === "yousef")).toBe(true);
    expect(balances).toHaveLength(2);
    expect(round2(balances.reduce((sum, row) => sum + row.amount, 0))).toBe(495.4);
  });
});

describe("openBalanceFor (account deletion rule)", () => {
  it("blocks a debtor who still owes a share", () => {
    const expenses = [expense("e1", "a", 100, [["a", 50], ["b", 50]])];
    const check = openBalanceFor("b", expenses);

    expect(check.open).toBe(true);
    expect(check.owedByUser).toBe(50);
    expect(check.owedToUser).toBe(0);
    expect(check.debts).toEqual([{ from: "b", to: "a", amount: 50 }]);
  });

  it("blocks a creditor who is still owed money", () => {
    const expenses = [expense("e1", "a", 100, [["a", 50], ["b", 50]])];
    const check = openBalanceFor("a", expenses);

    expect(check.open).toBe(true);
    expect(check.owedToUser).toBe(50);
    expect(check.owedByUser).toBe(0);
    expect(check.debts).toEqual([{ from: "b", to: "a", amount: 50 }]);
  });

  it("lets a fully settled user leave", () => {
    const expenses = [expense("e1", "a", 100, [["a", 50], ["b", 50]])];
    const settlements = [settlement("b", "a", 50)];

    expect(openBalanceFor("a", expenses, settlements)).toEqual({
      open: false,
      net: 0,
      owedToUser: 0,
      owedByUser: 0,
      debts: [],
    });
  });

  it("does not let a credit on one pair cancel a debt on another", () => {
    const expenses = [
      // a owes b 50.
      expense("e1", "b", 50, [["a", 50]]),
      // c owes a 50, so a's aggregate balance is 0 but two pairs are open.
      expense("e2", "a", 50, [["c", 50]]),
    ];
    const balances = computeBalances(expenses);
    expect(balances.a).toBe(0);

    const check = openBalanceFor("a", expenses);
    expect(check.open).toBe(true);
    expect(check.owedToUser).toBe(50);
    expect(check.owedByUser).toBe(50);
    expect(check.debts).toHaveLength(2);
  });

  it("ignores a pending settlement, so the debt still blocks", () => {
    const expenses = [expense("e1", "a", 100, [["a", 50], ["b", 50]])];

    expect(openBalanceFor("a", expenses, [settlement("b", "a", 50, "pending")]).open).toBe(true);
    expect(openBalanceFor("a", expenses, [settlement("b", "a", 50, "declined")]).open).toBe(true);
  });

  it("stays closed for a user with no shared history", () => {
    const expenses = [expense("e1", "b", 40, [["b", 20], ["c", 20]])];

    expect(openBalanceFor("a", expenses).open).toBe(false);
    expect(openBalanceFor("a", [], []).open).toBe(false);
  });

  it("reads a balance the other way when the user is the higher id", () => {
    const expenses = [expense("e1", "z", 30, [["z", 15], ["y", 15]])];
    const check = openBalanceFor("y", expenses);

    expect(check.open).toBe(true);
    expect(check.owedByUser).toBe(15);
    expect(check.debts).toEqual([{ from: "y", to: "z", amount: 15 }]);
  });
});

describe("pairwiseLedger", () => {
  it("keeps settled pairs and signs them from the lower id", () => {
    const rows = pairwiseLedger([expense("e1", "a", 40, [["a", 20], ["b", 20]])], [
      settlement("b", "a", 20),
    ]);

    expect(rows).toEqual([{ low: "a", high: "b", net: 0 }]);
  });
});

describe("computeBalances", () => {
  it("nets paid minus owed and sums to zero", () => {
    const balances = computeBalances(
      [
        expense("e1", "a", 100, [
          ["a", 33.2],
          ["b", 33.4],
          ["c", 33.4],
        ]),
        expense("e2", "b", 50, [
          ["a", 25],
          ["b", 25],
        ]),
      ],
      [],
    );

    expect(balances).toEqual({ a: 41.8, b: -8.4, c: -33.4 });
    expect(Object.values(balances).reduce((sum, value) => sum + value, 0)).toBeCloseTo(0, 6);
  });

  it("applies only confirmed settlements", () => {
    const expenses = [expense("e1", "a", 100, [["a", 50], ["b", 50]])];

    const pending = computeBalances(expenses, [settlement("b", "a", 50, "pending")]);
    expect(pending).toEqual({ a: 50, b: -50 });

    const declined = computeBalances(expenses, [settlement("b", "a", 50, "declined")]);
    expect(declined).toEqual({ a: 50, b: -50 });

    const confirmed = computeBalances(expenses, [settlement("b", "a", 50, "confirmed")]);
    expect(confirmed).toEqual({ a: 0, b: 0 });
  });

  it("keeps a real ledger balanced after ceiling rounding", () => {
    const entries = [
      expense("rent", "yousef", 742.85, [
        ["yousef", 247.45],
        ["omar", 247.7],
        ["layla", 247.7],
      ]),
      expense("internet", "layla", 260.1, [
        ["yousef", 86.7],
        ["omar", 86.7],
        ["layla", 86.7],
      ]),
    ];
    const balances = computeBalances(entries, [settlement("omar", "yousef", 120, "confirmed")]);

    expect(round2(Object.values(balances).reduce((sum, value) => sum + value, 0))).toBeCloseTo(0, 6);
  });
});

describe("simplifyDebts", () => {
  it("clears every balance with no more transfers than members", () => {
    const balances = { a: 50, b: -30, c: -20 };
    const transfers = simplifyDebts(balances);

    const after: Record<string, number> = { ...balances };
    for (const transfer of transfers) {
      after[transfer.from] = round2(after[transfer.from] + transfer.amount);
      after[transfer.to] = round2(after[transfer.to] - transfer.amount);
    }

    expect(transfers.length).toBe(2);
    expect(transfers.every((transfer) => transfer.amount > 0)).toBe(true);
    expect(transfers.every((transfer) => transfer.from !== transfer.to)).toBe(true);
    expect(Object.values(after).every((value) => Math.abs(value) < 0.01)).toBe(true);
  });

  it("merges multiple creditors and debtors greedily", () => {
    const transfers = simplifyDebts({ a: -60, b: -40, c: 70, d: 30 });

    expect(transfers).toHaveLength(3);
    expect(transfers.reduce((sum, transfer) => sum + transfer.amount, 0)).toBe(100);
  });

  it("returns nothing for a settled ledger", () => {
    expect(simplifyDebts({ a: 0, b: 0.001, c: -0.002 })).toEqual([]);
  });
});

describe("debtReason", () => {
  it("points at the latest bill the creditor paid for the debtor", () => {
    const entries = [
      { ...expense("old", "a", 10, [["a", 5], ["b", 5]]), title: "Old bill" },
      { ...expense("new", "a", 12, [["a", 6], ["b", 6]]), title: "New bill" },
      { ...expense("other", "c", 8, [["c", 4], ["b", 4]]), title: "Other payer" },
    ].map((entry, index) => ({
      ...entry,
      date: `2026-11-0${index + 1}T12:00:00.000Z`,
    }));

    expect(debtReason(entries, "b", "a")).toEqual({
      title: "New bill",
      date: "2026-11-02T12:00:00.000Z",
      expenseId: "new",
    });
    expect(debtReason(entries, "a", "c")).toBeNull();
  });
});
