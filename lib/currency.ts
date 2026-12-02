import { round2 } from "./finance";
import type { CurrencyCode } from "./types";
import { CURRENCIES } from "./types";

export const FX_ENDPOINT =
  process.env.NEXT_PUBLIC_FX_ENDPOINT || "https://api.frankfurter.dev/v1/latest";

/** Seeded values bloom into live rates when the network allows. */
export const SEED_RATES: Record<string, number> = Object.fromEntries(
  CURRENCIES.map((c) => [c.code, c.seedRate]),
);

export interface LiveRates {
  rates: Record<string, number>;
  updatedAt: string;
}

/**
 * Frankfurter serves ECB reference rates against a base currency. ECB does not
 * publish EGP / SAR / AED, so those keep their seeded mid-market values and the
 * UI labels them as estimates instead of pretending they are live.
 */
export async function fetchLiveRates(base = "USD"): Promise<LiveRates | null> {
  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 6000);
    const response = await fetch(`${FX_ENDPOINT}?base=${base}`, {
      signal: controller.signal,
      cache: "no-store",
    });
    clearTimeout(timeout);
    if (!response.ok) return null;
    const payload = (await response.json()) as { rates?: Record<string, number> };
    if (!payload.rates) return null;

    const rates: Record<string, number> = { ...SEED_RATES, ...payload.rates };
    rates[base] = 1;
    return { rates, updatedAt: new Date().toISOString() };
  } catch {
    return null;
  }
}

export function convert(
  amount: number,
  from: CurrencyCode,
  to: CurrencyCode,
  rates: Record<string, number>,
): number {
  if (from === to) return round2(amount);
  const fromRate = rates[from] ?? SEED_RATES[from] ?? 1;
  const toRate = rates[to] ?? SEED_RATES[to] ?? 1;
  return round2((amount / fromRate) * toRate);
}

export function rateBetween(
  from: CurrencyCode,
  to: CurrencyCode,
  rates: Record<string, number>,
): number {
  const fromRate = rates[from] ?? SEED_RATES[from] ?? 1;
  const toRate = rates[to] ?? SEED_RATES[to] ?? 1;
  return fromRate === 0 ? 0 : toRate / fromRate;
}

export const isLiveCurrency = (code: CurrencyCode): boolean =>
  CURRENCIES.find((c) => c.code === code)?.live ?? false;
