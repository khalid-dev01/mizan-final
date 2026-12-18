import { describe, expect, it } from "vitest";
import {
  NOTIFICATION_PROMPT_COOLDOWN_MS,
  NOTIFICATION_PROMPT_STORAGE_KEY,
  notificationsAllowedForSession,
  readPromptDismissal,
  resolveNotificationState,
  shouldShowNotificationPrompt,
  writePromptDismissal,
  type NotificationEnvironment,
} from "../lib/notification-prompt";

const baseEnv: NotificationEnvironment = {
  demo: false,
  hasNotification: true,
  hasServiceWorker: true,
  hasPushManager: true,
  isSecureContext: true,
  permission: "default",
  isIOS: false,
  isStandalone: false,
};

describe("resolveNotificationState", () => {
  it("returns each browser state cleanly", () => {
    expect(resolveNotificationState({ ...baseEnv })).toBe("default");
    expect(resolveNotificationState({ ...baseEnv, permission: "granted" })).toBe("granted");
    expect(resolveNotificationState({ ...baseEnv, permission: "denied" })).toBe("denied");
    expect(resolveNotificationState({ ...baseEnv, isIOS: true, isStandalone: false })).toBe(
      "ios-needs-install",
    );
    expect(resolveNotificationState({ ...baseEnv, isIOS: true, isStandalone: true })).toBe(
      "default",
    );
    expect(resolveNotificationState({ ...baseEnv, hasNotification: false })).toBe("unsupported");
    expect(resolveNotificationState({ ...baseEnv, hasServiceWorker: false })).toBe("unsupported");
    expect(resolveNotificationState({ ...baseEnv, hasPushManager: false })).toBe("unsupported");
    expect(resolveNotificationState({ ...baseEnv, isSecureContext: false })).toBe("unsupported");
    expect(resolveNotificationState({ ...baseEnv, demo: true })).toBe("demo");
  });

  it("keeps demo and iOS install hints ahead of unsupported checks", () => {
    expect(
      resolveNotificationState({
        ...baseEnv,
        demo: true,
        hasNotification: false,
        hasServiceWorker: false,
        hasPushManager: false,
      }),
    ).toBe("demo");
    expect(
      resolveNotificationState({
        ...baseEnv,
        isIOS: true,
        isStandalone: false,
        hasNotification: false,
        hasServiceWorker: false,
        hasPushManager: false,
      }),
    ).toBe("ios-needs-install");
  });
});

describe("shouldShowNotificationPrompt", () => {
  const now = 1_700_000_000_000;

  it("shows only for the default state with no recent dismissal", () => {
    expect(shouldShowNotificationPrompt("default", { now })).toBe(true);
    expect(shouldShowNotificationPrompt("default", { dismissedAt: null, now })).toBe(true);
    expect(shouldShowNotificationPrompt("granted", { now })).toBe(false);
    expect(shouldShowNotificationPrompt("denied", { now })).toBe(false);
    expect(shouldShowNotificationPrompt("ios-needs-install", { now })).toBe(false);
    expect(shouldShowNotificationPrompt("unsupported", { now })).toBe(false);
    expect(shouldShowNotificationPrompt("demo", { now })).toBe(false);
  });

  it("enforces the 7-day dismissal cooldown", () => {
    const dismissedAt = now - 1000;
    expect(shouldShowNotificationPrompt("default", { dismissedAt, now })).toBe(false);

    const justBefore = now - (NOTIFICATION_PROMPT_COOLDOWN_MS - 1);
    expect(shouldShowNotificationPrompt("default", { dismissedAt: justBefore, now })).toBe(false);

    const atCooldown = now - NOTIFICATION_PROMPT_COOLDOWN_MS;
    expect(shouldShowNotificationPrompt("default", { dismissedAt: atCooldown, now })).toBe(true);
    expect(
      shouldShowNotificationPrompt("default", {
        dismissedAt: now - 10_000,
        now,
        cooldownMs: 5_000,
      }),
    ).toBe(true);
  });

  it("stores and reads the dismissal timestamp safely", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (key: string) => memory.get(key) ?? null,
      setItem: (key: string, value: string) => {
        memory.set(key, value);
      },
    };

    writePromptDismissal(storage, 123456);
    expect(memory.get(NOTIFICATION_PROMPT_STORAGE_KEY)).toBe("123456");
    expect(readPromptDismissal(storage)).toBe(123456);

    // Corrupt or missing values are ignored instead of bombing the prompt.
    memory.set(NOTIFICATION_PROMPT_STORAGE_KEY, "not-a-number");
    expect(readPromptDismissal(storage)).toBeNull();
    expect(readPromptDismissal(null)).toBeNull();
    writePromptDismissal(null, 999);
  });
});

describe("notificationsAllowedForSession (PIN lock check)", () => {
  it("never allows the prompt while the PIN lock screen is closed", () => {
    expect(notificationsAllowedForSession({ signedInCloud: true, pinLocked: true })).toBe(false);
    expect(notificationsAllowedForSession({ signedInCloud: true, pinLocked: false })).toBe(true);
    expect(notificationsAllowedForSession({ signedInCloud: false, pinLocked: false })).toBe(false);
  });
});
