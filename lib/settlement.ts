import { pairwiseBalances, round2 } from "./finance";
import { currencyMeta, type CurrencyCode, type Expense, type Settlement } from "./types";

/**
 * Partial-settlement rules shared by the UI, the local/demo store and the
 * server-side trigger (supabase/partial_settlement.sql mirrors these checks).
 *
 * A member can pay any amount up to the payable balance between the pair:
 *   payable = confirmed pairwise debt − pending outgoing settlements (same pair)
 * Confirmed payments reduce the debt; pending ones reserve part of it so two
 * overlapping requests can never exceed what is owed.
 */

export type SettlementValidationError = "invalid" | "not-positive" | "overpay";

export interface SettlementValidationResult {
  ok: boolean;
  /** Exact amount that should be saved (rounded to the currency precision). */
  amount?: number;
  error?: SettlementValidationError;
  errorEn?: string;
  errorAr?: string;
}

type PairExpense = Pick<Expense, "paidBy" | "shares">;
type PairSettlement = Pick<Settlement, "from" | "to" | "amount" | "status">;

export function settlementDecimals(currency: CurrencyCode): number {
  return currencyMeta(currency).decimals;
}

/** Rounds a finite amount to the currency precision (RWF 0, EGP 2). */
export function roundCurrency(value: number, currency: CurrencyCode): number {
  if (!Number.isFinite(value)) return NaN;
  const factor = 10 ** settlementDecimals(currency);
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

/** Converts to integer minor units so float noise cannot cause false overpays. */
export function toMinorUnits(value: number, currency: CurrencyCode): number {
  const factor = 10 ** settlementDecimals(currency);
  return Math.round((value + Number.EPSILON) * factor);
}

/** Keeps only digits (RWF) or digits plus one dot with at most 2 decimals (EGP). */
export function sanitizeAmountInput(raw: string, currency: CurrencyCode): string {
  const decimals = settlementDecimals(currency);
  if (decimals === 0) return raw.replace(/[^\d]/g, "");
  const cleaned = raw.replace(/[^\d.]/g, "");
  const [whole, ...rest] = cleaned.split(".");
  if (rest.length === 0) return whole;
  return `${whole}.${rest.join("").slice(0, decimals)}`;
}

/** Formats an editable input value without thousands separators. */
export function formatAmountInput(value: number, currency: CurrencyCode): string {
  const decimals = settlementDecimals(currency);
  if (!Number.isFinite(value) || value <= 0) return "0";
  return roundCurrency(value, currency).toFixed(decimals);
}

/** Confirmed pairwise debt from `from` to `to` (pending rows are ignored). */
export function confirmedOwedBetween(
  expenses: PairExpense[],
  settlements: PairSettlement[],
  from: string,
  to: string,
): number {
  if (!from || !to || from === to) return 0;
  const transfer = pairwiseBalances(expenses, settlements).find(
    (row) => row.from === from && row.to === to,
  );
  return transfer?.amount ?? 0;
}

/** Sum of pending outgoing settlements from `from` to `to`. */
export function pendingOutgoingBetween(
  settlements: PairSettlement[],
  from: string,
  to: string,
): number {
  if (!from || !to || from === to) return 0;
  let total = 0;
  for (const settlement of settlements) {
    if (settlement.status !== "pending") continue;
    if (settlement.from === from && settlement.to === to) total += settlement.amount;
  }
  return round2(total);
}

export interface PairPayable {
  /** Confirmed debt from -> to, built from bills and confirmed settlements only. */
  owed: number;
  /** Pending outgoing requests between the same pair (reserved). */
  pending: number;
  /** Maximum a new settlement can request right now. */
  payable: number;
}

export function payableForPair(input: {
  expenses: PairExpense[];
  settlements: PairSettlement[];
  from: string;
  to: string;
}): PairPayable {
  const owed = confirmedOwedBetween(input.expenses, input.settlements, input.from, input.to);
  const pending = pendingOutgoingBetween(input.settlements, input.from, input.to);
  return {
    owed,
    pending,
    payable: round2(Math.max(0, owed - pending)),
  };
}

export function validateSettlementAmount(input: {
  amount: string | number;
  currency: CurrencyCode;
  payable: number;
}): SettlementValidationResult {
  const raw = typeof input.amount === "string" ? input.amount.trim() : input.amount;

  if (typeof raw === "string" && (raw === "" || !/^-?\d*\.?\d*$/.test(raw))) {
    return {
      ok: false,
      error: "invalid",
      errorEn: "Enter a valid amount.",
      errorAr: "أدخل مبلغاً صحيحاً.",
    };
  }

  const value = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(value)) {
    return {
      ok: false,
      error: "invalid",
      errorEn: "Enter a valid amount.",
      errorAr: "أدخل مبلغاً صحيحاً.",
    };
  }

  if (value <= 0) {
    return {
      ok: false,
      error: "not-positive",
      errorEn: "Amount must be greater than zero.",
      errorAr: "يجب أن يكون المبلغ أكبر من صفر.",
    };
  }

  const amount = roundCurrency(value, input.currency);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      ok: false,
      error: "not-positive",
      errorEn: "Amount must be greater than zero.",
      errorAr: "يجب أن يكون المبلغ أكبر من صفر.",
    };
  }

  const amountMinor = toMinorUnits(amount, input.currency);
  const payableMinor = toMinorUnits(Math.max(0, input.payable), input.currency);

  if (amountMinor > payableMinor) {
    return {
      ok: false,
      error: "overpay",
      errorEn: "Amount is more than the remaining balance.",
      errorAr: "المبلغ أكبر من الرصيد المتبقي.",
    };
  }

  return { ok: true, amount };
}
