// Shows Discussions' phone alerts, which arrive while the site is closed
// (docs/feature-admin-console.md → Phone alerts). It does nothing else: no page goes through it.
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
    self.registration.showNotification(alert.title || "Something new in Discussions", {
      body: alert.body || "",
      tag: alert.tag,
      renotify: Boolean(alert.tag),
      icon: "/apple-touch-icon.png",
      data: { path: alert.path || "/admin/discussions" },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data.path, self.location.origin).href;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window" });
      // Another page may hold something half written, so only Discussions itself is reused.
      const open = windows.find((w) => new URL(w.url).pathname === "/admin/discussions");
      if (!open) return self.clients.openWindow(url);
      await open.focus();
      open.postMessage({ type: "open-discussion", path: event.notification.data.path });
    })(),
  );
});
