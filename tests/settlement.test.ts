import { describe, expect, it } from "vitest";
import { computeBalances, pairwiseBalances } from "../lib/finance";
import {
  formatAmountInput,
  payableForPair,
  sanitizeAmountInput,
  validateSettlementAmount,
} from "../lib/settlement";
import type { Expense, Settlement } from "../lib/types";

const A = "user-a";
const B = "user-b";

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
