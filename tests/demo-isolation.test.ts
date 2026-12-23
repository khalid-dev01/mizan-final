import { describe, expect, it } from "vitest";
import { convert, SEED_RATES } from "../lib/currency";
import { DEMO_STORAGE_KEY, LEGACY_DEMO_STORAGE_KEY, isCloudSessionAllowed } from "../lib/demo";
import { createDemoData, ME } from "../lib/seed";

describe("live demo data", () => {
  it("is a complete, ready-to-use workspace", () => {
    const demo = createDemoData();
    expect(demo.profile.onboarded).toBe(true);
    expect(demo.profile.pin).toBeNull();
    expect(demo.profile.id).toBe(ME);
    expect(demo.profile.plan).toBe("free");
    expect(demo.groups).toHaveLength(1);
    expect(demo.groups[0].name).toMatch(/apartment/i);
    expect(demo.groups[0].members.some((member) => member.userId === ME)).toBe(true);
  });

  it("uses SDG for the shared apartment and primary wallet, and keeps RWF entries", () => {
    const demo = createDemoData();
    expect(demo.profile.baseCurrency).toBe("SDG");
    expect(demo.groups[0].currency).toBe("SDG");

    expect(demo.expenses.length).toBeGreaterThan(0);
    expect(demo.expenses.every((expense) => expense.groupId === demo.groups[0].id)).toBe(true);
    expect(demo.expenses.every((expense) => expense.currency === "SDG")).toBe(true);
    // Realistic Sudanese Pound amounts (rent is a large figure, not 7,200).
    const rent = demo.expenses.find((expense) => expense.category === "rent");
    expect(rent).toBeDefined();
    expect(rent!.amount).toBeGreaterThan(50_000);
    expect(demo.settlements.length).toBeGreaterThan(0);
    expect(demo.settlements.every((row) => row.currency === "SDG")).toBe(true);
    expect(demo.settlements.some((row) => row.status === "pending")).toBe(true);
    expect(demo.settlements.some((row) => row.status === "confirmed")).toBe(true);

    expect(demo.personal.some((txn) => txn.currency === "SDG")).toBe(true);
    expect(demo.personal.some((txn) => txn.currency === "RWF")).toBe(true);
    // No primary EGP entries survive the switch.
    expect(demo.personal.some((txn) => txn.currency === "EGP")).toBe(false);
    expect(demo.personal.every((txn) => Number.isFinite(txn.baseAmount) && txn.baseAmount > 0)).toBe(true);
    // Budgets are rescaled to the SDG base currency.
    expect(demo.budgets.find((budget) => budget.category === "food")!.limit).toBeGreaterThan(20_000);
  });

  it("allocates fresh objects per call so a reset cannot leak edits", () => {
    const first = createDemoData();
    const second = createDemoData();
    expect(first.groups).not.toBe(second.groups);
    expect(first.expenses).not.toBe(second.expenses);
    first.groups.pop();
    expect(second.groups).toHaveLength(1);
  });
});

describe("demo state is isolated from Supabase", () => {
  it("never allows cloud calls during a demo session", () => {
    expect(isCloudSessionAllowed(false, "demo")).toBe(false);
    expect(isCloudSessionAllowed(true, "demo")).toBe(false);
    expect(isCloudSessionAllowed(false, "cloud")).toBe(false);
  });

  it("allows cloud calls only for a real session with Supabase configured", () => {
    expect(isCloudSessionAllowed(true, "cloud")).toBe(true);
  });

  it("bumps the demo storage key past the old EGP cache", () => {
    expect(DEMO_STORAGE_KEY).toBe("mizan.demo.v2");
    expect(DEMO_STORAGE_KEY).not.toBe(LEGACY_DEMO_STORAGE_KEY);
    expect(DEMO_STORAGE_KEY).not.toBe("mizan.state.v2");
    expect(DEMO_STORAGE_KEY).not.toBe("mizan.prefs.v1");
  });
});

describe("SDG FX fallback", () => {
  it("falls back to seeded rates when SDG is missing from live rates", () => {
    const rates = { USD: 1, EUR: 0.92 }; // Frankfurter/ECB never publishes SDG
    const toUsd = convert(600, "SDG", "USD", rates);
    const toSdg = convert(1, "USD", "SDG", rates);
    expect(Number.isFinite(toUsd)).toBe(true);
    expect(toUsd).toBe(1);
    expect(Number.isFinite(toSdg)).toBe(true);
    expect(toSdg).toBe(SEED_RATES.SDG);
  });

  it("ignores NaN / zero / negative rates and never returns NaN", () => {
    const badRates = { USD: 1, SDG: Number.NaN, EGP: 0, RWF: -5 };
    for (const [from, to] of [
      ["USD", "SDG"],
      ["SDG", "USD"],
      ["EGP", "SDG"],
      ["RWF", "USD"],
    ] as const) {
      const result = convert(1234.5, from, to, badRates);
      expect(Number.isFinite(result)).toBe(true);
    }
    // Missing rate entries entirely also stay finite.
    expect(Number.isFinite(convert(100, "SDG", "EGP", {}))).toBe(true);
  });
});
