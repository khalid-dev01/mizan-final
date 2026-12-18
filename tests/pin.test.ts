import crypto from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  hashPin,
  isScryptHash,
  verifyLegacySha256Pin,
  verifyPinWithSilentMigration,
  verifyScryptPin,
} from "../lib/pin-crypto";
import {
  PIN_MAX_FAILURES,
  PIN_WINDOW_MS,
  evaluatePinRateLimit,
  recordPinFailure,
  resetPinFailures,
} from "../lib/pin-rate-limit";

const legacyHash = (pin: string): string =>
  crypto.createHash("sha256").update(pin, "utf8").digest("hex");

describe("scrypt PIN hashing", () => {
  it("stores scrypt:<16-byte salt>:<64-byte key> and verifies valid PINs", async () => {
    const stored = await hashPin("1234");

    expect(stored.startsWith("scrypt:")).toBe(true);
    expect(isScryptHash(stored)).toBe(true);
    const [prefix, salt, key] = stored.split(":");
    expect(prefix).toBe("scrypt");
    expect(salt).toMatch(/^[0-9a-f]{32}$/);
    expect(key).toMatch(/^[0-9a-f]{128}$/);

    expect(await verifyScryptPin("1234", stored)).toBe(true);
  });

  it("uses a random salt per hash and rejects the wrong PIN", async () => {
    const first = await hashPin("1234");
    const second = await hashPin("1234");

    expect(first).not.toBe(second);
    expect(await verifyScryptPin("0000", first)).toBe(false);
    expect(await verifyScryptPin("12345", first)).toBe(false);
    expect(await verifyScryptPin("1234", null)).toBe(false);
  });

  it("verifies a scrypt hash through the migration helper without migrating", async () => {
    const stored = await hashPin("4321");
    let migrated = false;

    const result = await verifyPinWithSilentMigration("4321", stored, () => {
      migrated = true;
    });

    expect(result).toEqual({ ok: true, migrated: false });
    expect(migrated).toBe(false);
  });
});

describe("legacy SHA-256 silent migration", () => {
  it("accepts a valid 64-char SHA-256 hash and upgrades it to scrypt", async () => {
    const password = "1234";
    const legacy = legacyHash(password);
    let stored = legacy;
    const migrations: string[] = [];

    const result = await verifyPinWithSilentMigration(password, stored, async (nextHash) => {
      stored = nextHash;
      migrations.push(nextHash);
    });

    expect(result).toEqual({ ok: true, migrated: true });
    expect(migrations).toHaveLength(1);
    expect(stored.startsWith("scrypt:")).toBe(true);
    expect(isScryptHash(stored)).toBe(true);
    expect(stored).not.toBe(legacy);
    expect(await verifyScryptPin(password, stored)).toBe(true);
    expect(await verifyScryptPin("9999", stored)).toBe(false);
  });

  it("rejects a wrong PIN against a legacy hash without migrating", async () => {
    const legacy = legacyHash("1234");
    let migrated = false;

    const result = await verifyPinWithSilentMigration("0000", legacy, () => {
      migrated = true;
    });

    expect(result).toEqual({ ok: false, migrated: false });
    expect(migrated).toBe(false);
    expect(verifyLegacySha256Pin("1234", legacy)).toBe(true);
    expect(verifyLegacySha256Pin("0000", legacy)).toBe(false);
  });

  it("treats an unknown stored format as invalid", async () => {
    const result = await verifyPinWithSilentMigration("1234", "not-a-hash");
    expect(result).toEqual({ ok: false, migrated: false });
  });
});

describe("PIN rate limiting", () => {
  it("blocks after 5 failed attempts within 15 minutes", () => {
    const start = 1_700_000_000_000;
    let state: { failedCount: number; windowStartedAt: number } | null = resetPinFailures();

    for (let attempt = 0; attempt < PIN_MAX_FAILURES; attempt += 1) {
      const now = start + attempt * 10_000;
      expect(evaluatePinRateLimit(state, now).allowed).toBe(true);
      state = recordPinFailure(state, now);
    }

    const blocked = evaluatePinRateLimit(state, start + 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
  });

  it("allows attempts again after the 15-minute window and starts a fresh count", () => {
    const start = 1_700_000_000_000;
    let state = null;
    for (let attempt = 0; attempt < PIN_MAX_FAILURES; attempt += 1) {
      state = recordPinFailure(state, start + attempt);
    }

    const afterWindow = start + PIN_WINDOW_MS + 1;
    expect(evaluatePinRateLimit(state, afterWindow).allowed).toBe(true);

    const next = recordPinFailure(state, afterWindow);
    expect(next).toEqual({ failedCount: 1, windowStartedAt: afterWindow });
    expect(evaluatePinRateLimit(next, afterWindow).allowed).toBe(true);
  });

  it("stays allowed at 4 failures and blocks on the 5th", () => {
    const start = 1_700_000_000_000;
    let state = null;
    for (let attempt = 0; attempt < PIN_MAX_FAILURES - 1; attempt += 1) {
      state = recordPinFailure(state, start);
    }

    expect(evaluatePinRateLimit(state, start + 1).allowed).toBe(true);
    state = recordPinFailure(state, start + 1);
    expect(evaluatePinRateLimit(state, start + 2).allowed).toBe(false);
  });
});
