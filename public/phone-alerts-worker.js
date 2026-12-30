// Shows LIMICON's notifications, which arrive while the site is closed
// (docs/feature-phone-app.md). It does nothing else: no page goes through it.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let alert = {};
  try {
    alert = event.data.json();
  } catch {
    // iPhones take the permission back if a push shows nothing, so an unreadable one still shows.
  }
  event.waitUntil(
    self.registration.showNotification(alert.title || "Something new on Limicon", {
      body: alert.body || "",
      tag: alert.tag || undefined,
      renotify: Boolean(alert.tag),
      icon: "/app-icon-192.png",
      data: { path: alert.path || "/app" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const { path } = event.notification.data;
  const url = new URL(path, self.location.origin);
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window" });
      // Another page may hold something half written, so only a window already on this one is reused.
      const open = windows.find((w) => new URL(w.url).pathname === url.pathname);
      if (!open) return self.clients.openWindow(url.href);
      await open.focus();
      open.postMessage({ type: "open-page", path });
    })(),
  );
});
