/* Permanent retirement endpoint for previously installed Finerra PWA clients.
 * DO NOT skipWaiting: old open tabs still need their original precached chunks.
 * Natural activation waits for all old controlled clients to leave. No fetch
 * handler, client claim, navigation or document/settings-storage access. */
self.addEventListener('activate', function (event) {
  var scope = self.registration.scope;
  var expectedScope = new URL('/finerra/', self.location.origin).href;
  if (scope !== expectedScope || self.location.href !== new URL('sw.js', expectedScope).href) return;
  var ownNames = ['finerra-precache-v2-' + scope];
  // Historical generic Workbox cache only belonged to this legacy subpath.
  if (new URL(scope).pathname === '/finerra/') ownNames.push('workbox-precache-v2-' + scope);
  event.waitUntil(caches.keys().then(function (names) {
    return Promise.all(names.filter(function (name) { return ownNames.indexOf(name) !== -1; })
      .map(function (name) { return caches.delete(name); }));
  }).then(function () { return self.registration.unregister(); }));
});
