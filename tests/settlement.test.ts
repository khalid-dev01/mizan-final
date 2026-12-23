import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { computeBalances, pairwiseBalances } from "../lib/finance";
import {
  formatAmountInput,
  formatAmountTyping,
  parseAmountInput,
  payableForPair,
  sanitizeAmountInput,
  validateSettlementAmount,
} from "../lib/settlement";
import { formatMoney } from "../lib/format";
import type { Expense, Settlement } from "../lib/types";

const A = "user-a";
const B = "user-b";
const C = "user-c";

const bill = (
  id: string,
  paidBy: string,
  amount: number,
  shares: [string, number][],
): Pick<Expense, "amount" | "paidBy" | "shares"> => ({
  amount,
  paidBy,
  shares: shares.map(([userId, value]) => ({ userId, amount: value })),
});

const payment = (
  from: string,
  to: string,
  amount: number,
  status: Settlement["status"] = "confirmed",
): Pick<Settlement, "from" | "to" | "amount" | "status"> => ({ from, to, amount, status });

// B paid 20,000 split equally: A owes B 10,000.
const sharedBill = bill("e1", B, 20000, [
  [A, 10000],
  [B, 10000],
]);

describe("partial settlement balance engine", () => {
  it("reduces the owed balance by the confirmed partial amount (10,000 − 5,000 = 5,000)", () => {
    const settlements = [payment(A, B, 5000, "confirmed")];
    const transfers = pairwiseBalances([sharedBill], settlements);
    expect(transfers).toEqual([{ from: A, to: B, amount: 5000 }]);

    const balances = computeBalances([sharedBill], settlements);
    expect(balances[A]).toBe(-5000);
    expect(balances[B]).toBe(5000);

    const pair = payableForPair({
      expenses: [sharedBill],
      settlements,
      from: A,
      to: B,
    });
    expect(pair).toEqual({ owed: 5000, pending: 0, payable: 5000 });
  });

  it("saves the exact partial amount, not the full debt", () => {
    const checked = validateSettlementAmount({ amount: 5000, currency: "EGP", payable: 10000 });
    expect(checked.ok).toBe(true);
    expect(checked.amount).toBe(5000);
  });

  it("does not reduce the confirmed debt for a pending settlement", () => {
    const settlements = [payment(A, B, 5000, "pending")];
    expect(pairwiseBalances([sharedBill], settlements)).toEqual([
      { from: A, to: B, amount: 10000 },
    ]);
    const balances = computeBalances([sharedBill], settlements);
    expect(balances[A]).toBe(-10000);
    expect(balances[B]).toBe(10000);

    const pair = payableForPair({
      expenses: [sharedBill],
      settlements,
      from: A,
      to: B,
    });
    expect(pair.owed).toBe(10000);
    expect(pair.pending).toBe(5000);
    expect(pair.payable).toBe(5000);
  });

  it("blocks overlapping pending settlements that exceed the debt", () => {
    const pending = payment(A, B, 5000, "pending");
    const settlements = [pending];
    const pair = payableForPair({ expenses: [sharedBill], settlements, from: A, to: B });
    expect(pair.payable).toBe(5000);

    // A second 5,000 request is allowed (total pending = 10,000).
    expect(
      validateSettlementAmount({ amount: 5000, currency: "EGP", payable: pair.payable }).ok,
    ).toBe(true);
    // Anything above the remaining 5,000 is rejected.
    const over = validateSettlementAmount({ amount: 5001, currency: "EGP", payable: pair.payable });
    expect(over.ok).toBe(false);
    expect(over.error).toBe("overpay");

    // After the second request is recorded, no further payable amount remains.
    const afterSecond = payableForPair({
      expenses: [sharedBill],
      settlements: [pending, payment(A, B, 5000, "pending")],
      from: A,
      to: B,
    });
    expect(afterSecond.payable).toBe(0);
    expect(
      validateSettlementAmount({ amount: 1, currency: "EGP", payable: afterSecond.payable }).error,
    ).toBe("overpay");
  });

  it("ignores an incoming pending request from the other member", () => {
    const pair = payableForPair({
      expenses: [sharedBill],
      settlements: [payment(B, A, 3000, "pending")],
      from: A,
      to: B,
    });
    expect(pair.pending).toBe(0);
    expect(pair.payable).toBe(10000);
  });
});

describe("settlement amount validation", () => {
  it("rejects zero, negative, NaN, empty and non-numeric values", () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, "", "abc", "."]) {
      const result = validateSettlementAmount({ amount: bad, currency: "EGP", payable: 10000 });
      expect(result.ok).toBe(false);
      expect(["invalid", "not-positive"]).toContain(result.error);
      expect(result.errorEn).toBeTruthy();
      expect(result.errorAr).toBeTruthy();
    }
    expect(validateSettlementAmount({ amount: 0, currency: "EGP", payable: 10000 }).error).toBe(
      "not-positive",
    );
    expect(validateSettlementAmount({ amount: -50, currency: "EGP", payable: 10000 }).error).toBe(
      "not-positive",
    );
    expect(
      validateSettlementAmount({ amount: Number.NaN, currency: "EGP", payable: 10000 }).error,
    ).toBe("invalid");
  });

  it("rejects overpayment with bilingual error messages", () => {
    const result = validateSettlementAmount({ amount: 10001, currency: "EGP", payable: 10000 });
    expect(result.ok).toBe(false);
    expect(result.error).toBe("overpay");
    expect(result.errorEn).toBe("Amount is more than the remaining balance.");
    expect(result.errorAr).toBe("المبلغ أكبر من الرصيد المتبقي.");
  });

  it("respects EGP 2-decimal precision without rejecting valid full payments", () => {
    // Float noise must not turn a full payment into an overpay.
    const full = validateSettlementAmount({
      amount: "10000.00",
      currency: "EGP",
      payable: 0.1 + 0.2 + 9999.7,
    });
    expect(full.ok).toBe(true);
    expect(full.amount).toBe(10000);

    // Values that round to the same cents are accepted and saved rounded.
    const rounded = validateSettlementAmount({ amount: "5000.004", currency: "EGP", payable: 5000 });
    expect(rounded.ok).toBe(true);
    expect(rounded.amount).toBe(5000);

    // 100.005 rounds to 100.01, which is strictly above 100.00.
    const over = validateSettlementAmount({ amount: "100.005", currency: "EGP", payable: 100 });
    expect(over.ok).toBe(false);
    expect(over.error).toBe("overpay");

    const partial = validateSettlementAmount({ amount: "2500.75", currency: "EGP", payable: 5000 });
    expect(partial.ok).toBe(true);
    expect(partial.amount).toBe(2500.75);
  });

  it("respects RWF 0-decimal precision", () => {
    expect(validateSettlementAmount({ amount: 5000, currency: "RWF", payable: 5000 }).ok).toBe(true);
    expect(validateSettlementAmount({ amount: 5001, currency: "RWF", payable: 5000 }).error).toBe(
      "overpay",
    );
    // RWF has no fraction, so the entered value rounds to whole francs.
    const rounded = validateSettlementAmount({ amount: "4999.6", currency: "RWF", payable: 5000 });
    expect(rounded.ok).toBe(true);
    expect(rounded.amount).toBe(5000);
    expect(validateSettlementAmount({ amount: "0.4", currency: "RWF", payable: 5000 }).ok).toBe(
      false,
    );
  });

  it("formats and sanitizes input for the space currency", () => {
    expect(formatAmountInput(5000, "RWF")).toBe("5000");
    expect(formatAmountInput(5000, "EGP")).toBe("5000.00");
    expect(formatAmountInput(0, "EGP")).toBe("0");
    expect(sanitizeAmountInput("5,000.789", "EGP")).toBe("5000.78");
    expect(sanitizeAmountInput("5,000.789", "RWF")).toBe("5000789");
  });
});

describe("simplified debt transfers", () => {
  // A owes C 50, C owes B 50 -> the simplified ledger says A pays B 50.
  const aOwesC = bill("e_ac", C, 100, [
    [A, 50],
    [C, 50],
  ]);
  const cOwesB = bill("e_cb", B, 100, [
    [B, 50],
    [C, 50],
  ]);

  it("accepts a valid simplified transfer from A to B", () => {
    const pair = payableForPair({
      expenses: [aOwesC, cOwesB],
      settlements: [],
      from: A,
      to: B,
    });
    expect(pair).toEqual({ owed: 50, pending: 0, payable: 50 });

    const ok = validateSettlementAmount({ amount: 50, currency: "EGP", payable: pair.payable });
    expect(ok.ok).toBe(true);
    expect(ok.amount).toBe(50);
    expect(
      validateSettlementAmount({ amount: 50.01, currency: "EGP", payable: pair.payable }).error,
    ).toBe("overpay");
  });

  it("still rejects a transfer with no direct or simplified debt", () => {
    const pair = payableForPair({
      expenses: [aOwesC],
      settlements: [],
      from: B,
      to: A,
    });
    expect(pair.payable).toBe(0);
  });
});

describe("settlement trigger sanity (supabase/private_expenses.sql)", () => {
  const sql = readFileSync(
    new URL("../supabase/private_expenses.sql", import.meta.url),
    "utf8",
  );
  const start = sql.indexOf("create or replace function public.settlements_before_write()");
  const end = start === -1 ? -1 : sql.indexOf("$$;", start);
  const trigger = start === -1 || end === -1 ? "" : sql.slice(start, end);

  it("guards overpay on INSERT only so confirming a pending row is never blocked", () => {
    expect(trigger).not.toBe("");
    const insertIdx = trigger.indexOf("if tg_op = 'INSERT' then");
    const overpayIdx = trigger.indexOf("MZN_SETTLEMENT_OVERPAY");
    const updateIdx = trigger.indexOf("if old.status <> 'pending' then");
    expect(insertIdx).toBeGreaterThan(-1);
    expect(overpayIdx).toBeGreaterThan(insertIdx);
    // The overpay check sits before the UPDATE branch, inside the INSERT block.
    expect(updateIdx).toBeGreaterThan(overpayIdx);
    expect(trigger.match(/MZN_SETTLEMENT_OVERPAY/g)).toHaveLength(1);
    // Generic error text: no payable amount can leak private debt.
    expect(trigger).not.toContain("payable %");
    expect(trigger).toContain(
      "raise exception 'MZN_SETTLEMENT_OVERPAY: amount exceeds the payable balance'",
    );
  });

  it("serializes concurrent inserts per group and pair", () => {
    expect(trigger).toContain("pg_advisory_xact_lock");
    expect(trigger).toContain("new.group_id::text || ':settlement'");
    expect(trigger).toMatch(/hashtext\(new\.group_id::text \|\| ':' \|\| new\.from_user::text\)/);
  });

  it("supports simplified debts and filters private records in RPCs and triggers", () => {
    expect(sql).toContain("settlement_visible_nets");
    expect(sql).toContain("notify_private_members");
    expect(sql).toContain("can_view_expense");
    expect(sql).toContain("can_view_settlement");
    expect(sql).toContain("can_view_receipt");
    expect(sql).toContain("where public.can_view_expense(ex.id)");
    expect(sql).toContain("where public.can_view_settlement(s.id)");
  });
});

describe("settlement parity with settlements_before_write()", () => {
  it("blocks a public settlement backed only by private debt", () => {
    const privateDebt = { ...sharedBill, isPrivate: true };

    expect(
      payableForPair({ expenses: [privateDebt], settlements: [], from: A, to: B, isPrivate: false }),
    ).toEqual({ owed: 0, pending: 0, payable: 0 });

    // The same pair is payable when the settlement itself is private.
    expect(
      payableForPair({ expenses: [privateDebt], settlements: [], from: A, to: B, isPrivate: true }),
    ).toEqual({ owed: 10000, pending: 0, payable: 10000 });
  });

  it("ignores private settlements and private debt in the public scope", () => {
    const publicDebt = bill("e_public", B, 40, [
      [A, 20],
      [B, 20],
    ]);
    const privateDebt = bill("e_private", B, 100, [
      [A, 100],
    ]);
    const privatePending = {
      ...payment(A, B, 15, "pending"),
      isPrivate: true,
    };
    const privateConfirmed = {
      ...payment(A, B, 15, "confirmed"),
      isPrivate: true,
    };

    expect(
      payableForPair({
        expenses: [publicDebt, { ...privateDebt, isPrivate: true }],
        settlements: [privatePending, privateConfirmed],
        from: A,
        to: B,
        isPrivate: false,
      }),
    ).toEqual({ owed: 20, pending: 0, payable: 20 });
  });

  it("reserves pending outgoing settlements across pairs in the simplified debt", () => {
    // A owes C 100 (direct), C owes B 100 -> simplified transfer A -> B 100.
    const aOwesC = bill("e_ac", C, 200, [
      [A, 100],
      [C, 100],
    ]);
    const cOwesB = bill("e_cb", B, 200, [
      [B, 100],
      [C, 100],
    ]);

    // No pending requests yet: A can pay B up to 100.
    expect(
      payableForPair({
        expenses: [aOwesC, cOwesB],
        settlements: [],
        from: A,
        to: B,
        isPrivate: true,
      }),
    ).toEqual({ owed: 100, pending: 0, payable: 100 });

    // A pending direct A -> C request reserves the same debt A would send to B.
    const pendingDirect = payment(A, C, 60, "pending");
    expect(
      payableForPair({
        expenses: [aOwesC, cOwesB],
        settlements: [pendingDirect],
        from: A,
        to: B,
        isPrivate: true,
      }),
    ).toEqual({ owed: 40, pending: 0, payable: 40 });

    // The full direct request leaves nothing payable for the simplified pair.
    expect(
      payableForPair({
        expenses: [aOwesC, cOwesB],
        settlements: [payment(A, C, 100, "pending")],
        from: A,
        to: B,
        isPrivate: true,
      }),
    ).toEqual({ owed: 0, pending: 0, payable: 0 });
  });

  it("caps total pending outgoing requests at the payer's gross direct debt", () => {
    // A owes C 100 directly; C owes B 100 so A also has a simplified debt to B.
    const aOwesC = bill("e_ac", C, 200, [
      [A, 100],
      [C, 100],
    ]);
    const cOwesB = bill("e_cb", B, 200, [
      [B, 100],
      [C, 100],
    ]);
    const pendingDirect = payment(A, C, 60, "pending");
    const pendingSimplified = payment(A, B, 30, "pending");

    const pair = payableForPair({
      expenses: [aOwesC, cOwesB],
      settlements: [pendingDirect, pendingSimplified],
      from: A,
      to: B,
      isPrivate: true,
    });
    // Pending total (90) is reserved from the gross direct debt (100); the
    // pair also already has 30 pending, so no new request is payable.
    expect(pair.pending).toBe(30);
    expect(pair.payable).toBe(0);

    // With only the cross-pair 60 pending, 40 remains payable to B.
    const crossPair = payableForPair({
      expenses: [aOwesC, cOwesB],
      settlements: [pendingDirect],
      from: A,
      to: B,
      isPrivate: true,
    });
    expect(crossPair.pending).toBe(0);
    expect(crossPair.payable).toBe(40);
    expect(validateSettlementAmount({ amount: 40, currency: "EGP", payable: crossPair.payable }).ok).toBe(true);
    expect(validateSettlementAmount({ amount: 40.01, currency: "EGP", payable: crossPair.payable }).error).toBe("overpay");
  });
});

describe("amount formatting and parsing", () => {
  it("defaults empty, NaN and non-numeric values to 0", () => {
    for (const raw of ["", "   ", ".", "abc", null, undefined, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(parseAmountInput(raw as string | number | null | undefined, "EGP")).toBe(0);
    }
    expect(parseAmountInput(Number.NaN as number, "RWF")).toBe(0);
    expect(formatAmountInput(Number.NaN, "EGP")).toBe("0");
    expect(formatAmountInput(Number.POSITIVE_INFINITY, "RWF")).toBe("0");
    expect(formatAmountInput(0, "EGP")).toBe("0");
  });

  it("formats displayed money with currency precision and never renders NaN", () => {
    const egp = formatMoney(Number.NaN, "EGP", "en");
    expect(egp).toContain("0.00");
    expect(egp).not.toContain("NaN");

    const rwf = formatMoney(undefined as unknown as number, "RWF", "en");
    expect(rwf).toContain("0");
    expect(rwf).not.toContain("NaN");
    expect(rwf).not.toContain(".");
  });

  it("parses thousand separators and Arabic-Indic digits/separators", () => {
    expect(parseAmountInput("10,500.5", "EGP")).toBe(10500.5);
    expect(parseAmountInput("١٠٬٠٠٠", "RWF")).toBe(10000);
    expect(parseAmountInput("١٥٠٠.٥", "EGP")).toBe(1500.5);
    expect(parseAmountInput("١٬٢٣٤٫٥٦", "EGP")).toBe(1234.56);
    expect(parseAmountInput("1,234.567", "EGP")).toBe(1234.56);
    expect(parseAmountInput("1,234.6", "RWF")).toBe(1235);
  });

  it("adds live thousand separators while typing", () => {
    expect(formatAmountTyping("10000", "EGP")).toBe("10,000");
    expect(formatAmountTyping("10500.5", "EGP")).toBe("10,500.5");
    expect(formatAmountTyping("1000.", "EGP")).toBe("1,000.");
    expect(formatAmountTyping("١٠٬٠٠٠", "EGP")).toBe("10,000");
    expect(formatAmountTyping("١٥٠٠.٥", "EGP")).toBe("1,500.5");
    expect(formatAmountTyping("١٠٬٠٠٠", "RWF")).toBe("10,000");
    expect(formatAmountTyping("1000.5", "RWF")).toBe("1,000");
  });

  it("accepts formatted and Arabic-Indic amounts in settlement validation", () => {
    expect(validateSettlementAmount({ amount: "10,000", currency: "EGP", payable: 10000 }).ok).toBe(true);
    expect(validateSettlementAmount({ amount: "١٠٬٠٠٠", currency: "RWF", payable: 10000 }).ok).toBe(true);
    expect(
      validateSettlementAmount({ amount: "١٬٥٠٠٫٥", currency: "EGP", payable: 1500.5 }),
    ).toEqual(expect.objectContaining({ ok: true, amount: 1500.5 }));
  });
});
