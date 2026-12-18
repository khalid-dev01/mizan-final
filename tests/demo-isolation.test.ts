import { describe, expect, it } from "vitest";
import { DEMO_STORAGE_KEY, isCloudSessionAllowed } from "../lib/demo";
import { createDemoData, ME } from "../lib/seed";

describe("live demo data", () => {
  it("is a complete, ready-to-use workspace", () => {
    const demo = createDemoData();
    expect(demo.profile.onboarded).toBe(true);
    expect(demo.profile.pin).toBeNull();
    expect(demo.profile.id).toBe(ME);
    expect(demo.groups).toHaveLength(1);
    expect(demo.groups[0].name).toMatch(/apartment/i);
    expect(demo.groups[0].members.some((member) => member.userId === ME)).toBe(true);
  });

  it("includes EGP shared expenses, RWF wallet entries and settlements", () => {
    const demo = createDemoData();
    expect(demo.expenses.length).toBeGreaterThan(0);
    expect(demo.expenses.every((expense) => expense.groupId === demo.groups[0].id)).toBe(true);
    expect(demo.expenses.some((expense) => expense.currency === "EGP")).toBe(true);

    expect(demo.personal.some((txn) => txn.currency === "RWF")).toBe(true);
    expect(demo.personal.some((txn) => txn.currency === "EGP")).toBe(true);

    expect(demo.settlements.length).toBeGreaterThan(0);
    expect(demo.settlements.some((row) => row.status === "pending")).toBe(true);
    expect(demo.settlements.some((row) => row.status === "confirmed")).toBe(true);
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

  it("keeps demo data under its own local storage key", () => {
    expect(DEMO_STORAGE_KEY).not.toBe("mizan.state.v2");
    expect(DEMO_STORAGE_KEY).not.toBe("mizan.prefs.v1");
  });
});
