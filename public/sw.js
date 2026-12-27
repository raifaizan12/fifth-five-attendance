/* BS IT 5M portal: receives push notifications even when the portal is closed. */
self.addEventListener("install", function () { self.skipWaiting(); });
self.addEventListener("activate", function (e) { e.waitUntil(self.clients.claim()); });
self.addEventListener("push", function (e) {
  var d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: "BS IT 5M portal", body: e.data ? e.data.text() : "" }; }
  e.waitUntil(Promise.all([
    self.registration.showNotification(d.title || "BS IT 5M portal", {
      body: d.body || "", icon: "/icon-192.png", badge: "/icon-192.png", tag: d.tag || undefined, renotify: !!d.tag,
      requireInteraction: !!d.important, vibrate: [200, 100, 200, 100, 300], data: { tab: d.tab || "" }
    }),
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) { list.forEach(function (c) { c.postMessage({ type: "refresh" }); }); })
  ]));
});
self.addEventListener("notificationclick", function (e) {
  e.notification.close();
  var tab = (e.notification.data && e.notification.data.tab) || "";
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(function (list) {
    for (var i = 0; i < list.length; i++) {
      if ("focus" in list[i]) { list[i].postMessage({ type: "open", tab: tab }); return list[i].focus(); }
    }
    return self.clients.openWindow("/" + (tab ? "#" + tab : ""));
  }));
});
self.addEventListener('install',e=>e.waitUntil(caches.open('5m-offline-v14').then(c=>c.add('/offline.html'))));
self.addEventListener('fetch',e=>{
 if(e.request.mode==='navigate'&&new URL(e.request.url).pathname==='/')e.respondWith(fetch(e.request).catch(()=>caches.match('/offline.html')));
});
