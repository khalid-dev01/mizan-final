import { describe, expect, it } from "vitest";
import { computeSplit, computeBalances, splitByShares, splitExact } from "../lib/finance";
import { canViewExpense, notificationRecipients, visibleRecordsForGroup } from "../lib/privacy";
import type { Expense, Group } from "../lib/types";

const GROUP_CURRENCY = "EGP" as const;

describe("splitByShares", () => {
  it("splits 5,000 across [1,1,1,2] into 1,000 per share and 2,000 for the host", () => {
    const result = splitByShares(
      5000,
      [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
        { userId: "u4", shares: 2 },
      ],
      GROUP_CURRENCY,
    );
    expect(result.ok).toBe(true);
    expect(result.shares.map((share) => share.amount)).toEqual([1000, 1000, 1000, 2000]);
    expect(result.shares.map((share) => share.shareCount)).toEqual([1, 1, 1, 2]);
    expect(result.shares.reduce((sum, share) => sum + share.amount, 0)).toBe(5000);
    expect(result.roundingDelta).toBe(0);
  });

  it("splits 5,000 across 3 shares deterministically with 2-decimal currency", () => {
    const result = splitByShares(
      5000,
      [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
      ],
      "EGP",
    );
    expect(result.ok).toBe(true);
    expect(result.shares.map((share) => share.amount)).toEqual([1666.67, 1666.67, 1666.66]);
    const sum = result.shares.reduce((acc, share) => acc + Math.round(share.amount * 100), 0);
    expect(sum).toBe(500000);
  });

  it("splits 5,000 across 3 shares in RWF with 0 decimals and exact sum", () => {
    const result = splitByShares(
      5000,
      [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
      ],
      "RWF",
    );
    expect(result.ok).toBe(true);
    expect(result.shares.map((share) => share.amount)).toEqual([1667, 1667, 1666]);
    expect(result.shares.every((share) => Number.isInteger(share.amount))).toBe(true);
    expect(result.shares.reduce((sum, share) => sum + share.amount, 0)).toBe(5000);
  });

  it("handles non-divisible weights across 2-decimal precision", () => {
    const result = splitByShares(
      5000,
      [
        { userId: "u1", shares: 2 },
        { userId: "u2", shares: 3 },
      ],
      "SDG",
    );
    expect(result.ok).toBe(true);
    expect(result.shares.map((share) => share.amount)).toEqual([2000, 3000]);
  });
});

describe("custom split validation", () => {
  it("rejects zero and negative shares", () => {
    expect(
      splitByShares(5000, [{ userId: "u1", shares: 0 }], GROUP_CURRENCY).error,
    ).toBe("invalid-shares");
    expect(
      splitByShares(5000, [{ userId: "u1", shares: -2 }], GROUP_CURRENCY).error,
    ).toBe("invalid-shares");
    expect(
      splitByShares(5000, [{ userId: "u1", shares: 1.5 }], GROUP_CURRENCY).error,
    ).toBe("invalid-shares");
    expect(splitByShares(5000, [], GROUP_CURRENCY).error).toBe("invalid-shares");
  });

  it("rejects exact amounts whose sum does not match the total", () => {
    const mismatch = splitExact(
      5000,
      [
        { userId: "u1", amount: 2000 },
        { userId: "u2", amount: 2000 },
      ],
      GROUP_CURRENCY,
    );
    expect(mismatch.ok).toBe(false);
    expect(mismatch.error).toBe("sum-mismatch");

    // 0.01 off in a 2-decimal currency must fail.
    const offByCent = splitExact(
      5000,
      [
        { userId: "u1", amount: 2500.01 },
        { userId: "u2", amount: 2499.98 },
      ],
      GROUP_CURRENCY,
    );
    expect(offByCent.ok).toBe(false);
    expect(offByCent.error).toBe("sum-mismatch");

    const negative = splitExact(
      5000,
      [
        { userId: "u1", amount: 6000 },
        { userId: "u2", amount: -1000 },
      ],
      GROUP_CURRENCY,
    );
    expect(negative.ok).toBe(false);
    expect(negative.error).toBe("invalid-amounts");
  });

  it("accepts exact amounts that match the total to currency precision", () => {
    const ok = splitExact(
      100,
      [
        { userId: "u1", amount: 33.33 },
        { userId: "u2", amount: 33.33 },
        { userId: "u3", amount: 33.34 },
      ],
      GROUP_CURRENCY,
    );
    expect(ok.ok).toBe(true);
    expect(ok.shares.map((share) => share.amount)).toEqual([33.33, 33.33, 33.34]);
  });

  it("computeSplit routes modes and rejects missing exact amounts", () => {
    const shares = computeSplit({
      mode: "shares",
      total: 5000,
      currency: GROUP_CURRENCY,
      participants: ["u1", "u2"],
      paidBy: "u1",
      shareInput: { u1: 2, u2: 1 },
    });
    expect(shares.ok).toBe(true);
    expect(shares.shares.map((share) => share.amount)).toEqual([3333.33, 1666.67]);

    const missing = computeSplit({
      mode: "exact",
      total: 5000,
      currency: GROUP_CURRENCY,
      participants: ["u1", "u2"],
      paidBy: "u1",
      shareInput: { u1: 5000 },
    });
    expect(missing.ok).toBe(false);

    const equal = computeSplit({
      mode: "equal",
      total: 5000,
      currency: GROUP_CURRENCY,
      participants: ["u1", "u2"],
      paidBy: "u1",
    });
    expect(equal.ok).toBe(true);
  });

  it("keeps balances consistent with custom-share amounts", () => {
    const split = splitByShares(
      5000,
      [
        { userId: "u1", shares: 1 },
        { userId: "u2", shares: 1 },
        { userId: "u3", shares: 1 },
        { userId: "u4", shares: 2 },
      ],
      GROUP_CURRENCY,
    );
    const balances = computeBalances([
      {
        paidBy: "u4",
        amount: 5000,
        shares: split.shares,
      },
    ]);
    expect(balances.u4).toBe(3000);
    expect(balances.u1).toBe(-1000);
    expect(balances.u2).toBe(-1000);
    expect(balances.u3).toBe(-1000);
  });
});

describe("private expense guest note visibility", () => {
  const group: Group = {
    id: "g1",
    name: "Flat",
    description: "",
    emoji: "🏠",
    currency: "EGP",
    receiptPolicy: "optional",
    publicBalances: false,
    inviteCode: "MZN-GUEST",
    createdAt: "2026-01-01T12:00:00.000Z",
    members: [
      { userId: "admin", name: "Admin", username: "admin", role: "admin", status: "active", avatarTone: "brand", joinedAt: "2026-01-01" },
      { userId: "a", name: "A", username: "a", role: "member", status: "active", avatarTone: "jade", joinedAt: "2026-01-01" },
      { userId: "b", name: "B", username: "b", role: "member", status: "active", avatarTone: "violet", joinedAt: "2026-01-01" },
      { userId: "c", name: "C", username: "c", role: "member", status: "active", avatarTone: "amber", joinedAt: "2026-01-01" },
    ],
  };

  const privateExpense: Expense = {
    id: "e-private",
    groupId: group.id,
    title: "Dinner",
    description: "",
    category: "groceries",
    amount: 5000,
    currency: "EGP",
    paidBy: "a",
    participants: ["a", "b"],
    shares: [
      { userId: "a", amount: 2000, shareCount: 2 },
      { userId: "b", amount: 1000, shareCount: 1 },
    ],
    roundingDelta: 0,
    date: "2026-02-01T12:00:00.000Z",
    createdAt: "2026-02-01T12:00:00.000Z",
    receiptName: null,
    receiptUrl: null,
    createdBy: "a",
    editedAt: null,
    editCount: 0,
    deductPersonal: false,
    isPrivate: true,
    shareMode: "shares",
    shareNote: "ضيف: محمد",
    shareInput: { a: 2, b: 1 },
  };

  it("hides the private expense and its guest note from uninvolved non-admin members", () => {
    expect(canViewExpense(privateExpense, "c", false)).toBe(false);
    const visibleForC = visibleRecordsForGroup(group, [privateExpense], [], "c");
    expect(visibleForC.expenses).toEqual([]);
    expect(visibleForC.expenses.some((e) => e.shareNote === "ضيف: محمد")).toBe(false);
    const recipients = notificationRecipients({
      members: group.members,
      actorId: "a",
      isPrivate: true,
      involved: ["a", "b"],
    });
    expect(recipients).not.toContain("c");
    expect(recipients).toContain("b");
  });

  it("shows the guest note to the creator, involved participant and admin", () => {
    expect(canViewExpense(privateExpense, "a", false)).toBe(true);
    expect(canViewExpense(privateExpense, "b", false)).toBe(true);
    expect(canViewExpense(privateExpense, "admin", true)).toBe(true);
    const visibleForB = visibleRecordsForGroup(group, [privateExpense], [], "b").expenses;
    expect(visibleForB[0]?.shareNote).toBe("ضيف: محمد");
    expect(visibleForB[0]?.shares.find((share) => share.userId === "a")?.shareCount).toBe(2);
  });
});
