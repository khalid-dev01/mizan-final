/* MIZAN service worker — external web push for the installed mobile app.
 * HTML is never cached: a new deploy must not serve a stale login screen.
 * The only precached file is the offline fallback page.
 * Push payload: { title, body, url, icon, tag, locale, dir, actions, data }
 */

const FALLBACK_URL = "/offline.html";
const ICON = "/icons/icon-192.png";
const OFFLINE_URL = "/offline.html";
const OFFLINE_CACHE = "mizan-offline-v2";

/** Development hosts must never be intercepted or cached by the worker. */
function isLocalDevHost() {
  const host = self.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host === "[::1]" || host === "::1";
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      if (!isLocalDevHost()) {
        const cache = await caches.open(OFFLINE_CACHE);
        // A missing offline page must not fail the whole install.
        await cache.add(new Request(OFFLINE_URL, { cache: "reload" })).catch(() => undefined);
      }
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((key) => key !== OFFLINE_CACHE).map((key) => caches.delete(key)));
      await self.clients.claim();
    })(),
  );
});

// Navigations always try the network first. Only a real network failure falls
// back to the precached offline page, so app HTML stays uncached and server
// errors (5xx) are returned as-is instead of being masked as "offline".
self.addEventListener("fetch", (event) => {
  if (isLocalDevHost()) return;
  if (event.request.method !== "GET") return;
  if (event.request.mode !== "navigate") return;
  event.respondWith(
    (async () => {
      try {
        const response = await fetch(event.request);
        // HTTP errors are real answers from the server, not an offline state.
        if (response && response.status >= 500) return response;
        return response;
      } catch (error) {
        // Only a failed network request (TypeError) reaches here.
        const cache = await caches.open(OFFLINE_CACHE);
        const fallback = await cache.match(OFFLINE_URL);
        return (
          fallback ||
          new Response("Offline", { status: 503, headers: { "content-type": "text/plain" } })
        );
      }
    })(),
  );
});

self.addEventListener("push", (event) => {
  let payload = {};
  if (event.data) {
    try {
      payload = event.data.json();
    } catch (error) {
      payload = { body: event.data.text() };
    }
  }

  const title = typeof payload.title === "string" && payload.title ? payload.title : "MIZAN";
  const data = (payload.data && typeof payload.data === "object") ? payload.data : {};
  const url = typeof data.url === "string" && data.url ? data.url : (typeof payload.url === "string" && payload.url ? payload.url : FALLBACK_URL);

  const options = {
    body: typeof payload.body === "string" ? payload.body : "",
    icon: payload.icon || ICON,
    badge: payload.badge || ICON,
    tag: payload.tag || "mizan",
    renotify: Boolean(payload.tag),
    lang: payload.locale === "ar" ? "ar" : "en",
    dir: payload.locale === "ar" || payload.dir === "rtl" ? "rtl" : "ltr",
    vibrate: [80, 40, 80],
    timestamp: Date.now(),
    actions: Array.isArray(payload.actions) ? payload.actions : [],
    data: { ...data, url },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  const notification = event.notification;
  const data = (notification && notification.data) || {};
  const action = event.action;

  // Background settlement confirmation: verify + mark confirmed, no window.
  if (action === "confirm_settlement" && data.settlementId && data.token) {
    event.notification.close();
    event.waitUntil(
      fetch("/api/settlements/quick-confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ settlementId: data.settlementId, token: data.token }),
        keepalive: true,
      }).catch(() => undefined),
    );
    return;
  }

  event.notification.close();

  const target = new URL(data.url || FALLBACK_URL, self.location.origin).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });

      for (const client of windows) {
        if (new URL(client.url).origin !== self.location.origin) continue;
        if ("navigate" in client) {
          try {
            await client.navigate(target);
          } catch (error) {
            /* A window that cannot navigate still gets focus below. */
          }
        }
        if ("focus" in client) return client.focus();
      }

      if (self.clients.openWindow) return self.clients.openWindow(target);
      return undefined;
    })(),
  );
});
