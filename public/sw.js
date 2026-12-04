/* TrustiHost: shows notifications on this computer or phone browser, and opens the right page when one is clicked. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: "TrustiHost", body: event.data ? event.data.text() : "" }; }
  event.waitUntil((async () => {
    await self.registration.showNotification(d.title || "TrustiHost", {
      body: d.body || "", tag: d.tag || undefined, renotify: !!d.tag, icon: "/pwa/icon-192.png", badge: "/pwa/icon-192.png", data: { url: d.url || "/" },
    });
    // Unread count on the Home Screen icon (installed app on iPhone, and some computers).
    if (typeof d.badge === "number" && self.navigator.setAppBadge) await self.navigator.setAppBadge(d.badge).catch(() => {});
    // Let open TrustiHost tabs refresh their counts straight away.
    for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) c.postMessage({ type: "th:notification" });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  // Only ever open pages on TrustiHost itself.
  const target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin);
  const url = target.origin === self.location.origin ? target.href : self.location.origin + "/";
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const t of tabs) if (new URL(t.url).origin === self.location.origin && "focus" in t) { await t.focus(); if ("navigate" in t) await t.navigate(url); return; }
    await self.clients.openWindow(url);
  })());
});
