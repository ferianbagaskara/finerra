/* New pages never register a worker or evict an old open tab's assets.
 * Only prompt the exact historical registration to check its retirement URL;
 * the waiting retirement worker owns cleanup after old clients leave. */
(function () {
  var base = new URL('./', document.currentScript.src);
  var legacyScope = new URL('finerra/', base.origin + '/').href;
  var workerUrl = new URL('sw.js', legacyScope).href;
  window.addEventListener('load', function () {
    if (!navigator.serviceWorker || base.href !== legacyScope) return;
    navigator.serviceWorker.getRegistrations().then(function (registrations) {
      return Promise.all(registrations.filter(function (registration) {
        if (registration.scope !== legacyScope) return false;
        return [registration.active, registration.waiting, registration.installing].some(function (worker) {
          return worker && worker.scriptURL === workerUrl;
        });
      }).map(function (registration) { return registration.update(); }));
    }).catch(function () { /* Offline clients check again when they next visit online. */ });
  }, { once: true });
})();
