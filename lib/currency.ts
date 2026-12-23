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
 * Frankfurter serves ECB reference rates against a base currency. The ECB does
 * not publish EGP / SAR / AED / RWF / SDG, so those keep their seeded
 * mid-market values and the UI labels them as estimates, not live rates.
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
  const fromRate = safeRate(from, rates);
  const toRate = safeRate(to, rates);
  return round2((amount / fromRate) * toRate);
}

/**
 * A currency missing from the FX payload (SDG, EGP, RWF and other non-ECB
 * currencies are not published) or a zero/NaN rate falls back to the seeded
 * mid-market rate, so conversion never renders NaN.
 */
function safeRate(code: CurrencyCode, rates: Record<string, number>): number {
  const live = rates?.[code];
  if (typeof live === "number" && Number.isFinite(live) && live > 0) return live;
  const seeded = SEED_RATES[code];
  if (typeof seeded === "number" && Number.isFinite(seeded) && seeded > 0) return seeded;
  return 1;
}

export function rateBetween(
  from: CurrencyCode,
  to: CurrencyCode,
  rates: Record<string, number>,
): number {
  const fromRate = safeRate(from, rates);
  const toRate = safeRate(to, rates);
  return fromRate === 0 ? 0 : toRate / fromRate;
}

export const isLiveCurrency = (code: CurrencyCode): boolean =>
  CURRENCIES.find((c) => c.code === code)?.live ?? false;
