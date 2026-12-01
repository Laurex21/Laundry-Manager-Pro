const CACHE_NAME = "xpresspro-shell-v1";
const STATIC_SHELL = [
  "/manifest.webmanifest", "/pwa-192.png", "/pwa-512.png",
  "/pwa-maskable-512.png", "/apple-touch-icon.png", "/xpresspro-mark.svg",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_SHELL)));
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;

  // Authenticated navigations and API data must always come from the network.
  if (request.mode === "navigate") {
    event.respondWith(fetch(request));
    return;
  }
  if (!STATIC_SHELL.includes(url.pathname)) return;
  event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
});

self.addEventListener("push", event => {
  let message;
  try { message = event.data?.json(); } catch { return; }
  if (!message || !["request", "test"].includes(message.kind) || !Number.isSafeInteger(message.siteId)) return;
  const isOrder = message.kind === "request";
  if (isOrder && !/^[0-9a-f-]{36}$/i.test(message.requestId)) return;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window" });
    await self.registration.showNotification(isOrder ? "Nouvelle commande boutique" : "Test des notifications", {
      body: String(message.siteName || "Xpress Pro").slice(0, 150),
      icon: "/pwa-192.png",
      tag: isOrder ? "order-" + message.requestId : "agency-test-" + message.siteId,
      silent: !!message.silent || windows.some(w => w.focused && w.visibilityState === "visible"),
      data: { siteId: message.siteId, requestId: isOrder ? message.requestId : null }
    });
    if (!isOrder) {
      for (const client of windows) client.postMessage({ type: "agency-push-test-shown", siteId: message.siteId });
    }
  })());
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const { siteId, requestId } = event.notification.data || {};
  if (!Number.isSafeInteger(siteId)) return;
  const url = new URL("/boutique", self.location.origin);
  url.searchParams.set("site", String(siteId));
  if (typeof requestId === "string" && /^[0-9a-f-]{36}$/i.test(requestId)) url.searchParams.set("demande", requestId);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window" });
    const existing = windows.find(w => w.url === url.href);
    if (existing) await existing.focus();
    else await self.clients.openWindow(url.href);
  })());
});
