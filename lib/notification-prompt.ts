/**
 * Pure state + cooldown helper for the two-step push permission flow.
 * Keeps the browser-specific checks in one place so the soft-prompt UI can stay
 * tiny and every browser state is handled without trapping the user.
 */

export type NotificationPromptState =
  | "granted"
  | "denied"
  | "default"
  | "ios-needs-install"
  | "unsupported"
  | "demo";

export type NotificationPermissionState = "default" | "denied" | "granted";

export const NOTIFICATION_PROMPT_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
export const NOTIFICATION_PROMPT_STORAGE_KEY = "mizan.push.prompt.dismissedAt";

export interface NotificationEnvironment {
  demo: boolean;
  hasNotification: boolean;
  hasServiceWorker: boolean;
  hasPushManager: boolean;
  isSecureContext: boolean;
  permission: NotificationPermissionState | null;
  isIOS: boolean;
  isStandalone: boolean;
}

/**
 * Resolves the browser state in priority order:
 * demo → iOS outside standalone PWA → unsupported → granted/denied/default.
 */
export function resolveNotificationState(env: NotificationEnvironment): NotificationPromptState {
  if (env.demo) return "demo";
  if (env.isIOS && !env.isStandalone) return "ios-needs-install";
  if (
    !env.isSecureContext ||
    !env.hasNotification ||
    !env.hasServiceWorker ||
    !env.hasPushManager
  ) {
    return "unsupported";
  }
  if (env.permission === "granted") return "granted";
  if (env.permission === "denied") return "denied";
  return "default";
}

/** Prompt only real signed-in cloud sessions, and never while the PIN lock is closed. */
export function notificationsAllowedForSession(input: {
  signedInCloud: boolean;
  pinLocked: boolean;
}): boolean {
  return input.signedInCloud && !input.pinLocked;
}

/** True only in the default state and once the dismissal cooldown has passed. */
export function shouldShowNotificationPrompt(
  state: NotificationPromptState,
  options: { dismissedAt?: number | null; now?: number; cooldownMs?: number } = {},
): boolean {
  if (state !== "default") return false;
  const now = options.now ?? Date.now();
  const cooldown = options.cooldownMs ?? NOTIFICATION_PROMPT_COOLDOWN_MS;
  const dismissedAt = options.dismissedAt ?? null;
  if (dismissedAt === null || !Number.isFinite(dismissedAt)) return true;
  return now - dismissedAt >= cooldown;
}

/** Reads the browser environment without throwing during SSR. */
export function notificationEnvironment(demo: boolean): NotificationEnvironment {
  if (typeof window === "undefined") {
    return {
      demo,
      hasNotification: false,
      hasServiceWorker: false,
      hasPushManager: false,
      isSecureContext: false,
      permission: null,
      isIOS: false,
      isStandalone: false,
    };
  }

  const nav = navigator as Navigator & { standalone?: boolean };
  const ua = nav.userAgent ?? "";
  const isIOS =
    /iphone|ipad|ipod/i.test(ua) ||
    (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1);
  const isStandalone =
    (typeof window.matchMedia === "function" &&
      window.matchMedia("(display-mode: standalone)").matches) ||
    nav.standalone === true;
  const hasNotification = "Notification" in window;
  const permission = hasNotification
    ? (window.Notification.permission as NotificationPermissionState)
    : null;

  return {
    demo,
    hasNotification,
    hasServiceWorker: "serviceWorker" in nav,
    hasPushManager: "PushManager" in window,
    isSecureContext: window.isSecureContext !== false,
    permission,
    isIOS,
    isStandalone,
  };
}

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem">;

function defaultStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readPromptDismissal(storage?: ReadStorage | null): number | null {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return null;
  try {
    const raw = store.getItem(NOTIFICATION_PROMPT_STORAGE_KEY);
    if (!raw) return null;
    const value = Number(raw);
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writePromptDismissal(storage?: WriteStorage | null, now = Date.now()): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(NOTIFICATION_PROMPT_STORAGE_KEY, String(now));
  } catch {
    /* storage unavailable: the prompt may show again on reload */
  }
}
