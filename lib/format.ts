import type { CategoryId, CurrencyCode, Locale } from "./types";
import { CATEGORIES, currencyMeta } from "./types";

export const localeTag = (locale: Locale): string =>
  locale === "ar" ? "ar-EG-u-nu-latn" : "en-US";

export const dirFor = (locale: Locale): "rtl" | "ltr" =>
  locale === "ar" ? "rtl" : "ltr";

/** Native symbols so amounts read correctly inside RTL text. */
const AR_SYMBOLS: Partial<Record<CurrencyCode, string>> = {
  EGP: "ج.م",
  SAR: "ر.س",
  AED: "د.إ",
  RWF: "فرنك رواندي",
  SDG: "ج.س",
};

const arabicCurrencySymbol = (currency: CurrencyCode): string =>
  AR_SYMBOLS[currency] ?? currencyMeta(currency).symbol;

export function formatNumber(value: number, locale: Locale, maxFraction = 2): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat(localeTag(locale), {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFraction,
  }).format(safe);
}

/** Symbol-aware currency formatting that keeps digits Latin in both languages. */
export function formatMoney(
  amount: number,
  currency: CurrencyCode,
  locale: Locale,
  opts: { compact?: boolean; signed?: boolean; hideSymbol?: boolean } = {},
): string {
  const { compact = false, signed = false, hideSymbol = false } = opts;
  const safeAmount = Number.isFinite(amount) ? amount : 0;
  const sign = signed && safeAmount > 0 ? "+" : safeAmount < 0 ? "−" : "";
  const abs = Math.abs(safeAmount);

  const ar = locale === "ar";
  const big = ar ? "مليون" : "M";
  const thousand = ar ? "ألف" : "k";

  const decimals = currencyMeta(currency).decimals ?? 2;
  // Splits round to 0.1 even in zero-decimal currencies such as RWF, so show at
  // least one fraction digit when a rounded share actually has one. Whole
  // amounts (650) still render without decimals.
  const maxDecimals = Math.max(decimals, 1);
  let body: string;
  if (compact && abs >= 1_000_000) body = `${formatNumber(abs / 1_000_000, locale, 1)} ${big}`;
  else if (compact && abs >= 10_000) body = `${formatNumber(abs / 1_000, locale, 1)} ${thousand}`;
  else
    body = new Intl.NumberFormat(localeTag(locale), {
      minimumFractionDigits: decimals,
      maximumFractionDigits: maxDecimals,
    }).format(abs);

  if (hideSymbol) return `${sign}${body}`;
  const symbol = ar ? arabicCurrencySymbol(currency) : currencyMeta(currency).symbol;
  return ar ? `${sign}${body} ${symbol}` : `${sign}${symbol}${body}`;
}

export function formatDate(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(iso));
}

export function formatDateTime(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(iso));
}

export function formatMonth(iso: string, locale: Locale): string {
  return new Intl.DateTimeFormat(localeTag(locale), {
    month: "long",
    year: "numeric",
  }).format(new Date(iso));
}

export function timeAgo(iso: string, locale: Locale): string {
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  const ar = locale === "ar";
  if (mins < 1) return ar ? "الآن" : "just now";
  if (mins < 60) return ar ? `قبل ${formatNumber(mins, locale)} دقيقة` : `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return ar ? `قبل ${formatNumber(hours, locale)} ساعة` : `${hours}h ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return ar ? `قبل ${formatNumber(days, locale)} يوم` : `${days}d ago`;
  return formatDate(iso, locale);
}

export function dayLabel(iso: string, locale: Locale): string {
  const date = new Date(iso);
  const today = new Date();
  const yesterday = new Date();
  yesterday.setDate(today.getDate() - 1);
  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate();
  const ar = locale === "ar";
  if (sameDay(date, today)) return ar ? "اليوم" : "Today";
  if (sameDay(date, yesterday)) return ar ? "أمس" : "Yesterday";
  return new Intl.DateTimeFormat(localeTag(locale), {
    weekday: "long",
    day: "numeric",
    month: "short",
  }).format(date);
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p.charAt(0).toUpperCase()).join("") || "M";
}

export function categoryLabel(id: CategoryId, locale: Locale): string {
  const meta = CATEGORIES.find((c) => c.id === id);
  if (!meta) return locale === "ar" ? "أخرى" : "Other";
  return locale === "ar" ? meta.ar : meta.en;
}

export function percent(value: number, digits = 0): string {
  return `${value.toFixed(digits)}%`;
}
