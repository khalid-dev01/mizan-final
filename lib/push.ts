"use client";

/**
 * Browser side of Web Push.
 *
 * - Registers /sw.js (push-capable, caches nothing).
 * - Subscribes this device with NEXT_PUBLIC_VAPID_PUBLIC_KEY.
 * - Fires a best-effort POST to /api/push/send after a shared write.
 *
 * Every helper resolves instead of throwing: push is an add-on, so a missing
 * key or a blocked permission must never break the ledger flow.
 */

import { isCloudConfigured } from "./supabase/config";

const VAPID_PUBLIC_KEY = (process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY ?? "").trim();
const OWNER_KEY = "mizan.push.owner";

export type PushErrorCode = "unsupported" | "insecure" | "missing-key" | "denied" | "dismissed" | "subscribe";

export interface PushTrigger {
  groupId: string;
  kind: "expense.created" | "settlement.requested" | "settlement.confirmed";
  entityType?: "expense" | "settlement";
  entityId?: string;
  title?: string;
  amount?: number;
  currency?: string;
  targetUserId?: string;
  settlementId?: string;
}

export function pushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}

export function pushPermission(): NotificationPermission | "unsupported" {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  return Notification.permission;
}

function hasVapidKey(): boolean {
  return VAPID_PUBLIC_KEY.length > 0;
}

/**
 * Resolves once the worker can control a push subscription. Bounded, so a
 * worker that never activates cannot leave the toggle spinning.
 */
function activeRegistration(registration: ServiceWorkerRegistration): Promise<ServiceWorkerRegistration | null> {
  if (registration.active) return Promise.resolve(registration);

  return new Promise((resolve) => {
    const finish = (value: ServiceWorkerRegistration | null) => {
      window.clearTimeout(timer);
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(registration.active ? registration : null), 8000);

    const watch = (worker: ServiceWorker | null) => {
      worker?.addEventListener("statechange", () => {
        if (worker.state === "activated") finish(registration);
      });
    };

    watch(registration.installing ?? registration.waiting);
    registration.addEventListener("updatefound", () => watch(registration.installing));
  });
}

/** base64url VAPID key → bytes for applicationServerKey. */
function decodeKey(base64: string): Uint8Array<ArrayBuffer> {
  const padded = (base64 + "=".repeat((4 - (base64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index += 1) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

let registrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let devCleanupPromise: Promise<null> | null = null;

/**
 * Development only: remove any /sw.js worker and mizan-* cache left from an
 * earlier session so a stale worker cannot show the offline page on localhost.
 * Push can still be tested with `npm run build && npm start` or on HTTPS.
 */
function cleanupDevServiceWorkers(): Promise<null> {
  devCleanupPromise ??= (async () => {
    try {
      const registrations = await navigator.serviceWorker.getRegistrations();
      await Promise.all(
        registrations
          .filter((registration) => {
            const script =
              registration.active?.scriptURL ||
              registration.waiting?.scriptURL ||
              registration.installing?.scriptURL ||
              "";
            return script.endsWith("/sw.js");
          })
          .map((registration) => registration.unregister().catch(() => false)),
      );
      if (typeof caches !== "undefined") {
        const keys = await caches.keys();
        await Promise.all(
          keys.filter((key) => key.startsWith("mizan-")).map((key) => caches.delete(key)),
        );
      }
    } catch {
      /* private windows and insecure origins can refuse worker access */
    }
    return null;
  })();
  return devCleanupPromise;
}

/**
 * Registers the service worker once per page load (production only). Failures
 * (http:// LAN previews, private mode) stay quiet and return null.
 */
export function registerServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) {
    return Promise.resolve(null);
  }

  // Dev builds never register the worker: HMR assets and the React refresh
  // runtime must stay untouched, and a stale worker must not trap localhost.
  if (process.env.NODE_ENV !== "production") {
    return cleanupDevServiceWorkers();
  }

  registrationPromise ??= navigator.serviceWorker
    .register("/sw.js", { scope: "/", updateViaCache: "none" })
    .catch((error: unknown) => {
      registrationPromise = null;
      if (process.env.NODE_ENV !== "production") {
        // Not an error: LAN previews and private windows cannot register a worker.
        console.info("[mizan] service worker not registered:", error instanceof Error ? error.message : error);
      }
      return null;
    });

  return registrationPromise;
}

export async function currentPushSubscription(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const registration = await registerServiceWorker();
  if (!registration) return null;
  try {
    return await registration.pushManager.getSubscription();
  } catch (error) {
    return null;
  }
}

export interface EnablePushResult {
  ok: boolean;
  error?: PushErrorCode;
  subscription?: PushSubscription;
}


/** Asks for notification permission and subscribes this device. */
export async function enablePush(): Promise<EnablePushResult> {
  if (!pushSupported()) return { ok: false, error: "unsupported" };
  if (!window.isSecureContext) return { ok: false, error: "insecure" };
  if (!hasVapidKey()) return { ok: false, error: "missing-key" };

  let permission = Notification.permission;
  if (permission === "default") {
    try {
      permission = await Notification.requestPermission();
    } catch (error) {
      return { ok: false, error: "dismissed" };
    }
  }
  if (permission !== "granted") {
    return { ok: false, error: permission === "denied" ? "denied" : "dismissed" };
  }

  const registered = await registerServiceWorker();
  if (!registered) return { ok: false, error: "subscribe" };
  const registration = await activeRegistration(registered);
  if (!registration) return { ok: false, error: "subscribe" };

  const subscribe = () =>
    registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeKey(VAPID_PUBLIC_KEY),
    });

  const existing = await registration.pushManager.getSubscription().catch(() => null);
  if (existing) return { ok: true, subscription: existing };

  try {
    return { ok: true, subscription: await subscribe() };
  } catch (error) {
    // A subscription created with older VAPID keys blocks a new one.
    try {
      const stale = await registration.pushManager.getSubscription();
      await stale?.unsubscribe();
      return { ok: true, subscription: await subscribe() };
    } catch (retryError) {
      return { ok: false, error: "subscribe" };
    }
  }
}

/**
 * Links this browser subscription to the signed-in account. Shared by the
 * Settings toggle and the contextual soft-prompt so both use the same flow.
 */
export async function persistPushSubscription(
  subscription: PushSubscription,
  userId: string,
  locale: "en" | "ar",
): Promise<void> {
  rememberPushOwner(userId);
  if (!isCloudConfigured) return;
  const api = await import("./supabase/api");
  await api.savePushSubscription(subscriptionPayload(subscription, locale));
}

/* ------------------------------ device owner ------------------------------ */

/** Records which account enabled push on this browser. */
export function rememberPushOwner(userId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OWNER_KEY, userId);
  } catch (error) {
    /* Private mode can refuse storage; ownership is then simply unknown. */
  }
}

function storedPushOwner(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(OWNER_KEY);
  } catch (error) {
    return null;
  }
}

function forgetPushOwner(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(OWNER_KEY);
  } catch (error) {
    /* Nothing to do. */
  }
}

/**
 * Detaches this device: drops the browser subscription and the saved row.
 * Call it while the old session still has a token (before sign-out).
 */
export async function detachPushDevice(): Promise<void> {
  forgetPushOwner();
  if (typeof window === "undefined" || !("serviceWorker" in navigator)) return;

  try {
    // getRegistration, not register: signing out must not start a worker.
    const registration = await navigator.serviceWorker.getRegistration("/");
    const subscription = await registration?.pushManager.getSubscription();
    if (!subscription) return;

    const { endpoint } = subscription;
    await subscription.unsubscribe().catch(() => undefined);

    if (!endpoint || !isCloudConfigured) return;
    const api = await import("./supabase/api");
    await api.removePushSubscription(endpoint).catch(() => undefined);
  } catch (error) {
    // Push cleanup never blocks a sign-out.
  }
}

/**
 * Removes a device subscription left behind by a different account, so a new
 * sign-in never inherits the previous user's alerts.
 */
export async function reconcilePushOwner(userId: string): Promise<void> {
  const owner = storedPushOwner();
  if (!owner || owner === userId) return;
  await detachPushDevice();
}

/** The row the app stores in public.push_subscriptions. */
export function subscriptionPayload(subscription: PushSubscription, locale: "en" | "ar") {
  const json = subscription.toJSON();
  return {
    endpoint: subscription.endpoint,
    p256dh: json.keys?.p256dh ?? "",
    auth: json.keys?.auth ?? "",
    locale,
    userAgent: typeof navigator === "undefined" ? "" : navigator.userAgent.slice(0, 300),
  };
}

/**
 * Best-effort fan-out to the other members of a space. The server verifies the
 * token, the membership and the payload, so nothing sensitive goes out here.
 */
export async function sendGroupPush(
  accessToken: string | null,
  trigger: PushTrigger,
): Promise<void> {
  if (typeof window === "undefined" || !accessToken) return;
  try {
    await fetch("/api/push/send", {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${accessToken}` },
      body: JSON.stringify(trigger),
      keepalive: true,
    });
  } catch (error) {
    // The in-app notification is already written; push is extra.
  }
}
