import { describe, expect, it } from "vitest";
import { computeBalances, pairwiseBalances, simplifyDebts } from "../lib/finance";
import {
  canViewAuditEntry,
  canViewExpense,
  canViewSettlement,
  notificationRecipients,
  settlementDefaultPrivate,
  visibleRecordsForGroup,
} from "../lib/privacy";
import { payableForPair, validateSettlementAmount } from "../lib/settlement";
import type { AuditEntry, Expense, Group, Settlement } from "../lib/types";

const ADMIN = "u_admin";
const A = "u_a";
const B = "u_b";
const C = "u_c";
const PAUSED = "u_paused";

const group: Group = {
  id: "g1",
  name: "Test flat",
  description: "",
  emoji: "🏠",
  currency: "EGP",
  receiptPolicy: "optional",
  publicBalances: false,
  inviteCode: "MZN-TEST",
  createdAt: "2026-01-01T12:00:00.000Z",
  members: [
    { userId: ADMIN, name: "Admin", username: "admin", role: "admin", status: "active", avatarTone: "brand", joinedAt: "2026-01-01" },
    { userId: A, name: "A", username: "a", role: "member", status: "active", avatarTone: "jade", joinedAt: "2026-01-01" },
    { userId: B, name: "B", username: "b", role: "member", status: "active", avatarTone: "violet", joinedAt: "2026-01-01" },
    { userId: C, name: "C", username: "c", role: "member", status: "active", avatarTone: "amber", joinedAt: "2026-01-01" },
    { userId: PAUSED, name: "Paused", username: "paused", role: "member", status: "paused", avatarTone: "rose", joinedAt: "2026-01-01" },
  ],
};

function makeExpense(input: {
  id: string;
  paidBy: string;
  amount: number;
  shares: [string, number][];
  isPrivate?: boolean;
  createdBy?: string;
}): Expense {
  return {
    id: input.id,
    groupId: group.id,
    title: `Bill ${input.id}`,
    description: "",
    category: "groceries",
    amount: input.amount,
    currency: "EGP",
    paidBy: input.paidBy,
    participants: input.shares.map(([userId]) => userId),
    shares: input.shares.map(([userId, amount]) => ({ userId, amount })),
    roundingDelta: 0,
    date: "2026-02-01T12:00:00.000Z",
    createdAt: "2026-02-01T12:00:00.000Z",
    receiptName: null,
    receiptUrl: null,
    createdBy: input.createdBy ?? input.paidBy,
    editedAt: null,
    editCount: 0,
    deductPersonal: false,
    isPrivate: input.isPrivate ?? false,
  };
}

function makeSettlement(input: {
  id: string;
  from: string;
  to: string;
  amount: number;
  status?: Settlement["status"];
  isPrivate?: boolean;
}): Settlement {
  return {
    id: input.id,
    groupId: group.id,
    from: input.from,
    to: input.to,
    amount: input.amount,
    currency: "EGP",
    status: input.status ?? "confirmed",
    note: "",
    createdAt: "2026-02-02T12:00:00.000Z",
    confirmedAt: input.status === "pending" ? null : "2026-02-02T12:00:00.000Z",
    isPrivate: input.isPrivate ?? false,
  };
}

// A private bill paid by B where A owes B 50, plus a private confirmed payment of 20.
const privateBill = makeExpense({
  id: "e_private",
  paidBy: B,
  amount: 100,
  shares: [
    [A, 50],
    [B, 50],
  ],
  isPrivate: true,
});
const privatePayment = makeSettlement({
  id: "s_private",
  from: A,
  to: B,
  amount: 20,
  isPrivate: true,
});

describe("private expense and settlement visibility", () => {
  it("blocks an uninvolved non-admin member from seeing private records", () => {
    expect(canViewExpense(privateBill, A, false)).toBe(true);
    expect(canViewExpense(privateBill, B, false)).toBe(true);
    expect(canViewExpense(privateBill, ADMIN, true)).toBe(true);
    expect(canViewExpense(privateBill, C, false)).toBe(false);

    expect(canViewSettlement(privatePayment, A, false)).toBe(true);
    expect(canViewSettlement(privatePayment, B, false)).toBe(true);
    expect(canViewSettlement(privatePayment, ADMIN, true)).toBe(true);
    expect(canViewSettlement(privatePayment, C, false)).toBe(false);

    const visibleForC = visibleRecordsForGroup(group, [privateBill], [privatePayment], C);
    expect(visibleForC.expenses).toEqual([]);
    expect(visibleForC.settlements).toEqual([]);
  });

  it("lets the involved member and the space admin see records and accurate balances", () => {
    for (const [viewer, isAdmin] of [
      [A, false],
      [B, false],
      [ADMIN, true],
    ] as const) {
      const visible = visibleRecordsForGroup(group, [privateBill], [privatePayment], viewer);
      expect(visible.expenses).toHaveLength(1);
      expect(visible.settlements).toHaveLength(1);

      const balances = computeBalances(visible.expenses, visible.settlements);
      // A paid 20 of the 50 owed to B, so A still owes 30.
      expect(balances[A]).toBe(-30);
      expect(balances[B]).toBe(30);
      expect(pairwiseBalances(visible.expenses, visible.settlements)).toEqual([
        { from: A, to: B, amount: 30 },
      ]);
      const pair = payableForPair({
        expenses: visible.expenses,
        settlements: visible.settlements,
        from: A,
        to: B,
      });
      expect(pair).toEqual({ owed: 30, pending: 0, payable: 30 });
      expect(
        validateSettlementAmount({ amount: 30, currency: "EGP", payable: pair.payable }).ok,
      ).toBe(true);
      expect(
        validateSettlementAmount({ amount: 30.01, currency: "EGP", payable: pair.payable }).error,
      ).toBe("overpay");
    }
  });

  it("keeps private debt out of another member's balances and suggested transfers", () => {
    // Private: B paid 100 only for A -> A owes B 100.
    const privateDebt = makeExpense({
      id: "e_hidden",
      paidBy: B,
      amount: 100,
      shares: [[A, 100]],
      isPrivate: true,
    });
    // Public: C paid 30 for A and C -> A owes C 15.
    const publicDebt = makeExpense({
      id: "e_public",
      paidBy: C,
      amount: 30,
      shares: [
        [A, 15],
        [C, 15],
      ],
    });

    const visibleForC = visibleRecordsForGroup(group, [privateDebt, publicDebt], [], C);
    expect(visibleForC.expenses.map((row) => row.id)).toEqual(["e_public"]);

    const balances = computeBalances(visibleForC.expenses, visibleForC.settlements);
    expect(balances).toEqual({ [A]: -15, [C]: 15 });
    expect(balances[B] ?? 0).toBe(0);

    const transfers = pairwiseBalances(visibleForC.expenses, visibleForC.settlements);
    expect(transfers).toEqual([{ from: A, to: C, amount: 15 }]);

    const simplified = simplifyDebts(balances);
    expect(simplified).toEqual([{ from: A, to: C, amount: 15 }]);
    expect(simplified.some((row) => row.to === B)).toBe(false);

    // Admin does see the private debt and both obligations in the full ledger.
    const visibleForAdmin = visibleRecordsForGroup(group, [privateDebt, publicDebt], [], ADMIN);
    expect(visibleForAdmin.expenses).toHaveLength(2);
    expect(computeBalances(visibleForAdmin.expenses, visibleForAdmin.settlements)).toEqual({
      [A]: -115,
      [B]: 100,
      [C]: 15,
    });
  });

  it("hides audit rows that describe a private record from uninvolved members", () => {
    const entry: Pick<AuditEntry, "entity" | "entityId"> = {
      entity: "expense",
      entityId: privateBill.id,
    };
    const allExpenses = [privateBill];
    expect(canViewAuditEntry(entry, A, false, allExpenses, [])).toBe(true);
    expect(canViewAuditEntry(entry, ADMIN, true, allExpenses, [])).toBe(true);
    expect(canViewAuditEntry(entry, C, false, allExpenses, [])).toBe(false);

    const settlementEntry: Pick<AuditEntry, "entity" | "entityId"> = {
      entity: "settlement",
      entityId: privatePayment.id,
    };
    expect(canViewAuditEntry(settlementEntry, C, false, [], [privatePayment])).toBe(false);
    expect(canViewAuditEntry(settlementEntry, B, false, [], [privatePayment])).toBe(true);
  });
});

describe("private notification recipient filtering", () => {
  const members = [
    { userId: ADMIN, role: "admin" as const, status: "active" as const },
    { userId: A, role: "member" as const, status: "active" as const },
    { userId: B, role: "member" as const, status: "active" as const },
    { userId: C, role: "member" as const, status: "active" as const },
    { userId: PAUSED, role: "member" as const, status: "paused" as const },
  ];

  it("sends a private expense alert only to involved members and admins", () => {
    const recipients = notificationRecipients({
      members,
      actorId: A,
      isPrivate: true,
      involved: [A, B],
    });
    expect(recipients).toEqual([ADMIN, B]);
    expect(recipients).not.toContain(C);
    expect(recipients).not.toContain(PAUSED);
    expect(recipients).not.toContain(A);
  });

  it("sends a private settlement alert only to involved parties (or admin when untargeted)", () => {
    expect(
      notificationRecipients({
        members,
        actorId: A,
        isPrivate: true,
        involved: [A, B],
        targetUserId: B,
      }),
    ).toEqual([B]);

    expect(
      notificationRecipients({
        members,
        actorId: A,
        isPrivate: true,
        involved: [A, B],
      }),
    ).toEqual([ADMIN, B]);

    // A target that is not involved and not an admin gets nothing.
    expect(
      notificationRecipients({
        members,
        actorId: A,
        isPrivate: true,
        involved: [A, B],
        targetUserId: C,
      }),
    ).toEqual([]);
  });

  it("keeps public notifications going to every active member except the actor", () => {
    expect(
      notificationRecipients({ members, actorId: A, isPrivate: false, involved: [A, B] }),
    ).toEqual([ADMIN, B, C]);
  });
});

describe("settlement privacy default", () => {
  it("defaults to private when the balance comes only from private records", () => {
    expect(
      settlementDefaultPrivate({
        expenses: [privateBill],
        settlements: [privatePayment],
        from: A,
        to: B,
      }),
    ).toBe(true);
  });

  it("stays public when a public record contributes to the balance", () => {
    const publicBill = makeExpense({
      id: "e_public_pair",
      paidBy: B,
      amount: 40,
      shares: [
        [A, 20],
        [B, 20],
      ],
    });
    expect(
      settlementDefaultPrivate({
        expenses: [privateBill, publicBill],
        settlements: [privatePayment],
        from: A,
        to: B,
      }),
    ).toBe(false);
    expect(
      settlementDefaultPrivate({
        expenses: [publicBill],
        settlements: [],
        from: A,
        to: B,
      }),
    ).toBe(false);
  });

  it("is false when nothing is owed", () => {
    expect(
      settlementDefaultPrivate({ expenses: [], settlements: [], from: A, to: B }),
    ).toBe(false);
  });
});
