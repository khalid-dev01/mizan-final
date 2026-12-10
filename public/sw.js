/* MIZAN service worker — external web push for the installed mobile app.
 * It caches nothing, so a new deploy never serves stale HTML.
 * Push payload: { title, body, url, icon, tag, locale, dir }
 */

const FALLBACK_URL = "/activity";
const ICON = "/icons/icon-192.png";

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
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
    data: { url: typeof payload.url === "string" && payload.url ? payload.url : FALLBACK_URL },
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const target = new URL(
    (event.notification.data && event.notification.data.url) || FALLBACK_URL,
    self.location.origin,
  ).href;

  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });

      // Focus an open MIZAN window and send it to the right page.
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
