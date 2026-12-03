/* TrustiHost: shows notifications on this computer or phone browser, and opens the right page when one is clicked. */
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch { d = { title: "TrustiHost", body: event.data ? event.data.text() : "" }; }
  event.waitUntil((async () => {
    await self.registration.showNotification(d.title || "TrustiHost", {
      body: d.body || "", tag: d.tag || undefined, renotify: !!d.tag, icon: "/icon.png", badge: "/icon.png", data: { url: d.url || "/" },
    });
    // Let open TrustiHost tabs refresh their counts straight away.
    for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) c.postMessage({ type: "th:notification" });
  })());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const t of tabs) if (new URL(t.url).origin === self.location.origin && "focus" in t) { await t.focus(); if ("navigate" in t) await t.navigate(url); return; }
    await self.clients.openWindow(url);
  })());
});
