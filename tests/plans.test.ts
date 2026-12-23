import { afterEach, describe, expect, it, vi } from "vitest";

const NOW = new Date("2026-12-23T12:00:00.000Z");

describe("resolvePlanStatus", () => {
  it("Free with 0 owned spaces can create 1 shared space but cannot export", async () => {
    const { resolvePlanStatus } = await import("../lib/plans");
    const status = resolvePlanStatus("free", null, 0, NOW);
    expect(status).toEqual({
      tier: "free",
      isPlus: false,
      isExpired: false,
      canCreateSharedSpace: true,
      canExport: false,
    });
  });

  it("Free with 1 owned space cannot create another", async () => {
    const { resolvePlanStatus } = await import("../lib/plans");
    const status = resolvePlanStatus("free", null, 1, NOW);
    expect(status.canCreateSharedSpace).toBe(false);
    expect(status.canExport).toBe(false);
    expect(status.isExpired).toBe(false);
  });

  it("Legacy Free account with >1 owned spaces keeps access but cannot create more", async () => {
    const { resolvePlanStatus } = await import("../lib/plans");
    const status = resolvePlanStatus("free", null, 3, NOW);
    expect(status.tier).toBe("free");
    expect(status.canCreateSharedSpace).toBe(false);
    // No hidden/removed spaces are modelled here; only creation is blocked.
    expect(status.isPlus).toBe(false);
    expect(status.canExport).toBe(false);
  });

  it("Active Plus with a future expiry unlocks spaces and exports", async () => {
    const { resolvePlanStatus } = await import("../lib/plans");
    const status = resolvePlanStatus("plus", "2027-01-22T12:00:00.000Z", 4, NOW);
    expect(status).toEqual({
      tier: "plus",
      isPlus: true,
      isExpired: false,
      canCreateSharedSpace: true,
      canExport: true,
    });
  });

  it("Plus with a null expiry is treated as active (no end date)", async () => {
    const { resolvePlanStatus } = await import("../lib/plans");
    const status = resolvePlanStatus("plus", null, 2, NOW);
    expect(status.isPlus).toBe(true);
    expect(status.isExpired).toBe(false);
    expect(status.canCreateSharedSpace).toBe(true);
    expect(status.canExport).toBe(true);
  });

  it("Expired Plus downgrades limits but keeps existing spaces usable", async () => {
    const { resolvePlanStatus } = await import("../lib/plans");
    const status = resolvePlanStatus("plus", "2026-12-01T00:00:00.000Z", 2, NOW);
    expect(status.tier).toBe("free");
    expect(status.isPlus).toBe(false);
    expect(status.isExpired).toBe(true);
    expect(status.canCreateSharedSpace).toBe(false);
    expect(status.canExport).toBe(false);
  });

  it("Expired Plus with 0 owned spaces can still own 1 under Free limits", async () => {
    const { resolvePlanStatus } = await import("../lib/plans");
    const status = resolvePlanStatus("plus", "2026-12-01T00:00:00.000Z", 0, NOW);
    expect(status.isExpired).toBe(true);
    expect(status.canCreateSharedSpace).toBe(true);
  });

  it("Handles invalid / missing inputs safely", async () => {
    const { resolvePlanStatus } = await import("../lib/plans");
    expect(resolvePlanStatus(undefined, undefined, Number.NaN, NOW).canCreateSharedSpace).toBe(true);
    expect(resolvePlanStatus("plus", "not-a-date", 0, NOW).isPlus).toBe(true);
  });
});

describe("manual activation messaging", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("encodes bilingual names, emails and reference codes in the WhatsApp URL", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_WHATSAPP", "+249 912 345 678");
    const plans = await import("../lib/plans");
    const url = plans.buildUpgradeContactUrl({
      displayName: "أحمد & خالد؟",
      email: "ahmed+test@example.com",
      referenceCode: "REF #42/50%",
      method: "mtn_momo",
      locale: "ar",
    });

    expect(url.startsWith("https://wa.me/249912345678?text=")).toBe(true);
    // No raw "&" from the message body: encodeURIComponent turns it into %26.
    expect(url).not.toContain("&");
    expect(url).not.toContain(" ");
    const encoded = url.split("?text=")[1];
    expect(encoded).toBe(encodeURIComponent(decodeURIComponent(encoded)));
    const decoded = decodeURIComponent(encoded);
    expect(decoded).toContain("أحمد & خالد؟");
    expect(decoded).toContain("ahmed+test@example.com");
    expect(decoded).toContain("REF #42/50%");
    expect(decoded).toContain("MTN MoMo");
  });

  it("falls back to Support email and never invents a phone number when env vars are blank", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPPORT_WHATSAPP", "");
    vi.stubEnv("NEXT_PUBLIC_MOMO_NUMBER", "");
    vi.stubEnv("NEXT_PUBLIC_LOCAL_TRANSFER_INFO", "");
    const plans = await import("../lib/plans");

    const info = plans.getManualActivationInfo();
    expect(info).toEqual({ momoNumber: "", localTransferInfo: "", hasDetails: false });
    expect(plans.upgradeContactIsWhatsapp()).toBe(false);

    const url = plans.buildUpgradeContactUrl({
      displayName: "Demo User",
      email: "demo@mizan.app",
      referenceCode: "",
      method: "whatsapp",
      locale: "en",
    });
    expect(url.startsWith("mailto:support@mizan.app?subject=")).toBe(true);
    expect(url).toContain("&body=");
    const body = decodeURIComponent(url.split("&body=")[1]);
    expect(body).toContain("Demo User");
    expect(body).toContain("demo@mizan.app");
    expect(body).not.toMatch(/\+?\d{7,}/);
  });

  it("reads configured manual activation details", async () => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_MOMO_NUMBER", "000");
    vi.stubEnv("NEXT_PUBLIC_LOCAL_TRANSFER_INFO", "Bank: Example");
    const plans = await import("../lib/plans");
    const info = plans.getManualActivationInfo();
    expect(info.hasDetails).toBe(true);
    expect(info.momoNumber).toBe("000");
    expect(info.localTransferInfo).toBe("Bank: Example");
  });
});

describe("PLAN_LIMITS / PLAN_PRICING central config", () => {
  it("keeps Free at 1 owned space and Plus unlimited", async () => {
    const { PLAN_LIMITS, PLAN_PRICING } = await import("../lib/plans");
    expect(PLAN_LIMITS.free.maxOwnedSpaces).toBe(1);
    expect(PLAN_LIMITS.plus.maxOwnedSpaces).toBe(Infinity);
    expect(PLAN_PRICING.free.amount).toBe(0);
    expect(PLAN_PRICING.plus.amount).toBeGreaterThan(0);
    expect(PLAN_PRICING.plus.currency).toBe("SDG");
  });
});
