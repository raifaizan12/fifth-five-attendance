self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) =>
  e.waitUntil(
    (async () => {
      await caches.delete("5m-offline-v14");
      await self.registration.unregister();
    })(),
  ),
);
