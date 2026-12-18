import { computeBalances, pairwiseBalances, round2, simplifyDebts } from "./finance";
import { currencyMeta, type CurrencyCode, type Expense, type Settlement } from "./types";

/**
 * Partial-settlement rules shared by the UI, the local/demo store and the
 * server-side trigger (supabase/private_expenses.sql mirrors these checks).
 *
 * A member can pay any amount up to the payable balance between the pair:
 *   owed    = max(direct bill debt, simplified transfer from -> to)
 *   payable = min(owed − pending on pair, gross direct debt − all pending out)
 *
 * Direct debt covers shared bills between the two members. Simplified debt
 * also accepts a valid simplified transfer (A pays B when A owes C and C owes
 * B). Pending outgoing requests from the payer are reserved across all pairs
 * inside the simplified-debt calculation, and the payer's total pending
 * outgoing requests are capped at their gross direct debt.
 *
 * Scope parity with settlements_before_write():
 *   isPrivate = false → public expenses and public settlements only, so a
 *                       public settlement can never be backed by private debt.
 *   isPrivate = true  → the records visible to the viewer (caller filters).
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

type PairExpense = Pick<Expense, "paidBy" | "shares" | "amount"> & { isPrivate?: boolean };
type PairSettlement = Pick<Settlement, "from" | "to" | "amount" | "status"> & {
  isPrivate?: boolean;
};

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

/* ------------------------------ amount input UX ----------------------------- */

/**
 * Normalizes mobile-keyboard digits and separators:
 *   - Arabic-Indic ٠-٩ and Extended ۰-۹ digits → Latin 0-9
 *   - Arabic decimal separator ٫ → "."
 *   - Arabic thousands separators ٬ ، and Latin "," → ","
 */
export function normalizeAmountDigits(raw: string): string {
  if (typeof raw !== "string") return "";
  let out = "";
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x0660 && code <= 0x0669) out += String(code - 0x0660);
    else if (code >= 0x06f0 && code <= 0x06f9) out += String(code - 0x06f0);
    else if (ch === "٫") out += ".";
    else if (ch === "٬" || ch === "،") out += ",";
    else out += ch;
  }
  return out;
}

/** Keeps only digits (RWF) or digits plus one dot with at most 2 decimals (EGP). */
export function sanitizeAmountInput(raw: string, currency: CurrencyCode): string {
  const decimals = settlementDecimals(currency);
  const normalized = normalizeAmountDigits(raw).replace(/,/g, "");
  if (decimals === 0) return normalized.replace(/[^\d]/g, "");
  const cleaned = normalized.replace(/[^\d.]/g, "");
  const [whole, ...rest] = cleaned.split(".");
  if (rest.length === 0) return whole;
  return `${whole}.${rest.join("").slice(0, decimals)}`;
}

function stripLeadingZeros(digits: string): string {
  if (!digits) return "";
  const trimmed = digits.replace(/^0+(?=\d)/, "");
  return trimmed;
}

function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/**
 * Live thousand-separator formatting while typing.
 * Preserves a trailing "." and partial decimals so editing stays smooth.
 * Examples (EGP): "10000" → "10,000", "10500.5" → "10,500.5",
 * "1000." → "1,000.", "١٠٬٠٠٠" → "10,000".
 */
export function formatAmountTyping(raw: string, currency: CurrencyCode): string {
  const decimals = settlementDecimals(currency);
  const normalized = normalizeAmountDigits(raw).replace(/[^\d.,]/g, "").replace(/,/g, "");

  if (decimals === 0) {
    const whole = normalized.split(".")[0].replace(/\D/g, "");
    return groupThousands(stripLeadingZeros(whole));
  }

  const cleaned = normalized.replace(/[^\d.]/g, "");
  const dot = cleaned.indexOf(".");
  const hasDot = dot !== -1;
  const wholeRaw = hasDot ? cleaned.slice(0, dot) : cleaned;
  const fraction = hasDot ? cleaned.slice(dot + 1).replace(/\./g, "").slice(0, decimals) : null;

  const whole = stripLeadingZeros(wholeRaw);
  if (!hasDot) return groupThousands(whole);
  return `${groupThousands(whole || "0")}.${fraction ?? ""}`;
}

/** Formats an editable input value without thousands separators. */
export function formatAmountInput(value: number, currency: CurrencyCode): string {
  const decimals = settlementDecimals(currency);
  if (!Number.isFinite(value) || value <= 0) return "0";
  return roundCurrency(value, currency).toFixed(decimals);
}

/**
 * Parses a typed amount. Strips formatting commas, normalizes Arabic-Indic
 * digits and separators, and returns 0 for empty/NaN values.
 */
export function parseAmountInput(
  raw: string | number | null | undefined,
  currency?: CurrencyCode,
): number {
  if (typeof raw === "number") {
    if (!Number.isFinite(raw)) return 0;
    const value = Math.max(0, raw);
    return currency ? roundCurrency(value, currency) : value;
  }
  if (raw == null) return 0;

  const normalized = normalizeAmountDigits(String(raw)).replace(/,/g, "");
  const decimals = currency ? settlementDecimals(currency) : undefined;
  const cleanedRaw = normalized.replace(/[^\d.]/g, "");
  const [wholePart, ...restParts] = cleanedRaw.split(".");
  const fractionRaw = restParts.join("");
  const hasDot = cleanedRaw.includes(".");
  let cleaned: string;
  if (decimals !== undefined && decimals > 0) {
    cleaned = hasDot ? `${wholePart}.${fractionRaw.slice(0, decimals)}` : wholePart;
  } else {
    // Keep the decimal point for numeric parsing; RWF rounds to whole francs.
    cleaned = hasDot ? `${wholePart}.${fractionRaw}` : wholePart;
  }

  if (!cleaned || cleaned === ".") return 0;
  const value = Number(cleaned);
  if (!Number.isFinite(value)) return 0;
  const safe = Math.max(0, value);
  return currency ? roundCurrency(safe, currency) : safe;
}

/* ------------------------------ settlement ledger ---------------------------- */

function inScope<T extends { isPrivate?: boolean }>(records: T[], isPrivate: boolean): T[] {
  if (isPrivate) return records;
  return records.filter((record) => !record.isPrivate);
}

/** Confirmed direct pairwise debt from `from` to `to` (pending rows ignored). */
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

/**
 * Simplified transfer from `from` to `to`, built from confirmed bills and
 * confirmed settlements only, plus any pending outgoing amount from the payer
 * that is already reserved (mirrors settlement_visible_nets(..., p_payer)).
 */
export function simplifiedOwedBetween(
  expenses: PairExpense[],
  settlements: PairSettlement[],
  from: string,
  to: string,
  pendingOutgoing = 0,
): number {
  if (!from || !to || from === to) return 0;
  const balances = computeBalances(expenses, settlements);
  if (pendingOutgoing > 0) {
    balances[from] = round2((balances[from] ?? 0) + pendingOutgoing);
  }
  const transfers = simplifyDebts(balances);
  let total = 0;
  for (const transfer of transfers) {
    if (transfer.from === from && transfer.to === to) total += transfer.amount;
  }
  return round2(total);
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

/** Sum of every pending outgoing settlement from `from` in the same scope. */
export function pendingOutgoingTotal(settlements: PairSettlement[], from: string): number {
  if (!from) return 0;
  let total = 0;
  for (const settlement of settlements) {
    if (settlement.status !== "pending") continue;
    if (settlement.from === from) total += settlement.amount;
  }
  return round2(total);
}

export interface PairPayable {
  /** Owed from -> to: the larger of direct pairwise debt and simplified debt. */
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
  /**
   * Mirrors the new settlement's is_private flag. Defaults to true (use the
   * viewer-visible records supplied). False restricts the calculation to
   * public expenses and public settlements only.
   */
  isPrivate?: boolean;
}): PairPayable {
  const { from, to } = input;
  const isPrivate = input.isPrivate ?? true;
  if (!from || !to || from === to) {
    return { owed: 0, pending: 0, payable: 0 };
  }

  const expenses = inScope(input.expenses, isPrivate);
  const settlements = inScope(input.settlements, isPrivate);

  const direct = confirmedOwedBetween(expenses, settlements, from, to);
  const pendingAll = pendingOutgoingTotal(settlements, from);
  const simplified = simplifiedOwedBetween(expenses, settlements, from, to, pendingAll);
  const owed = round2(Math.max(0, direct, simplified));
  const pending = pendingOutgoingBetween(settlements, from, to);

  // Gross direct debt of the payer across every counterparty in scope.
  const counterparties = new Set<string>();
  for (const expense of expenses) {
    if (expense.paidBy && expense.paidBy !== from) counterparties.add(expense.paidBy);
    for (const share of expense.shares) {
      if (share.userId && share.userId !== from) counterparties.add(share.userId);
    }
  }
  for (const settlement of settlements) {
    if (settlement.from && settlement.from !== from) counterparties.add(settlement.from);
    if (settlement.to && settlement.to !== from) counterparties.add(settlement.to);
  }
  let totalDirectOwed = 0;
  for (const other of counterparties) {
    const pairDirect = confirmedOwedBetween(expenses, settlements, from, other);
    if (pairDirect > 0) totalDirectOwed += pairDirect;
  }
  totalDirectOwed = round2(totalDirectOwed);

  const availablePair = Math.max(0, round2(owed - pending));
  const availableGlobal = Math.max(0, round2(totalDirectOwed - pendingAll));
  const payable = round2(Math.min(availablePair, availableGlobal));

  return { owed, pending, payable };
}

export function validateSettlementAmount(input: {
  amount: string | number;
  currency: CurrencyCode;
  payable: number;
}): SettlementValidationResult {
  const raw =
    typeof input.amount === "string"
      ? normalizeAmountDigits(input.amount.trim()).replace(/,/g, "")
      : input.amount;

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
