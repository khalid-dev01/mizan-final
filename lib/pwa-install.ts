/**
 * Pure helpers for the PWA install prompt.
 */

export const PWA_DISMISSAL_STORAGE_KEY = "mizan_pwa_dismissed_at";
export const PWA_DISMISSAL_COOLDOWN_MS = 14 * 24 * 60 * 60 * 1000;

export interface PwaInstallEnvironment {
  isIOS: boolean;
  isStandalone: boolean;
  hasBeforeInstallPrompt: boolean;
}

type ReadStorage = Pick<Storage, "getItem">;
type WriteStorage = Pick<Storage, "setItem" | "removeItem">;

function defaultStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const nav = window.navigator as Navigator & { standalone?: boolean };
    const mql =
      typeof window.matchMedia === "function"
        ? window.matchMedia("(display-mode: standalone)").matches
        : false;
    return mql || nav.standalone === true;
  } catch {
    return false;
  }
}

export function isIOSDevice(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  try {
    const nav = navigator as Navigator & { standalone?: boolean; maxTouchPoints?: number };
    const ua = nav.userAgent ?? "";
    return (
      /iphone|ipad|ipod/i.test(ua) ||
      (nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1) ||
      (/Macintosh/i.test(ua) && (nav.maxTouchPoints ?? 0) > 1)
    );
  } catch {
    return false;
  }
}

export function readPwaDismissal(storage?: ReadStorage | null): number | null {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return null;
  try {
    const raw = store.getItem(PWA_DISMISSAL_STORAGE_KEY);
    if (!raw) return null;
    const value = Number(raw);
    if (!Number.isFinite(value)) return Date.now();
    return value > 0 ? value : null;
  } catch {
    return null;
  }
}

export function writePwaDismissal(storage?: WriteStorage | null, now = Date.now()): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  try {
    store.setItem(PWA_DISMISSAL_STORAGE_KEY, String(now));
  } catch {
    /* storage unavailable */
  }
}

export function clearPwaDismissal(storage?: WriteStorage | null): void {
  const store = storage === undefined ? defaultStorage() : storage;
  if (!store) return;
  try {
    store.removeItem(PWA_DISMISSAL_STORAGE_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function pwaEnvironment(): PwaInstallEnvironment {
  if (typeof window === "undefined") {
    return { isIOS: false, isStandalone: false, hasBeforeInstallPrompt: false };
  }
  return {
    isIOS: isIOSDevice(),
    isStandalone: isStandaloneMode(),
    hasBeforeInstallPrompt: false,
  };
}

export const readDismissal = readPwaDismissal;
export const writeDismissal = writePwaDismissal;
export const clearDismissal = clearPwaDismissal;
export const PWA_DISMISSED_KEY = PWA_DISMISSAL_STORAGE_KEY;
export const INSTALL_PROMPT_DISMISSAL_KEY = PWA_DISMISSAL_STORAGE_KEY;

export function shouldShowPwaBanner(input: {
  isStandalone: boolean;
  dismissed: boolean;
  hasPrompt?: boolean;
  isIOS?: boolean;
}): boolean {
  if (input.isStandalone) return false;
  if (input.dismissed) return false;
  if (input.hasPrompt) return true;
  if (input.isIOS) return true;
  return false;
}
