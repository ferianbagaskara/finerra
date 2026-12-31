(function () {
  var BASE_PATH = new URL('./', document.currentScript.src).pathname;
  var STORAGE_PREFIXES = ['finerra-', 'finerra:'];
  var FALLBACK_TIMEOUT_MS = 5000;

  function isFinerraStorageKey(key) {
    if (typeof key !== 'string') return false;
    for (var i = 0; i < STORAGE_PREFIXES.length; i += 1) {
      if (key.indexOf(STORAGE_PREFIXES[i]) === 0) return true;
    }
    return false;
  }

  function isFinerraCacheName(name) {
    var scope = window.location.origin + BASE_PATH;
    return name === 'finerra-precache-v2-' + scope ||
      (BASE_PATH === '/finerra/' && name === 'workbox-precache-v2-' + scope);
  }

  function isFinerraScope(scope) {
    // No new deployment registers a worker. Only this historical scope did.
    return BASE_PATH === '/finerra/' && scope === window.location.origin + BASE_PATH;
  }

  function clearFinerraSessionKeys() {
    try {
      var store = window.sessionStorage;
      if (!store) return;
      var keys = [];
      for (var i = 0; i < store.length; i += 1) {
        var key = store.key(i);
        if (key !== null && isFinerraStorageKey(key)) {
          keys.push(key);
        }
      }
      for (var j = 0; j < keys.length; j += 1) {
        try {
          store.removeItem(keys[j]);
        } catch (err) {
          // Ignore individual removal errors.
        }
      }
    } catch (err) {
      // Ignore blocked sessionStorage.
    }
  }

  function refreshFinerraCacheAndReload(button) {
    if (button) {
      button.disabled = true;
      button.textContent = 'Refreshing cache…';
    }

    var tasks = [];

    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        tasks.push(
          navigator.serviceWorker
            .getRegistrations()
            .then(function (regs) {
              var pending = [];
              for (var i = 0; i < regs.length; i += 1) {
                if (isFinerraScope(regs[i].scope)) {
                  pending.push(regs[i].unregister());
                }
              }
              return Promise.allSettled(pending);
            })
            .catch(function () {}),
        );
      }
    } catch (err) {
      // Ignore service worker API errors.
    }

    try {
      if ('caches' in window && window.caches && window.caches.keys) {
        tasks.push(
          window.caches
            .keys()
            .then(function (keys) {
              var pending = [];
              for (var i = 0; i < keys.length; i += 1) {
                if (isFinerraCacheName(keys[i])) {
                  pending.push(window.caches.delete(keys[i]));
                }
              }
              return Promise.allSettled(pending);
            })
            .catch(function () {}),
        );
      }
    } catch (err) {
      // Ignore cache storage errors.
    }

    clearFinerraSessionKeys();

    Promise.allSettled(tasks).finally(function () {
      window.location.reload();
    });
  }

  function revealFallback() {
    if (window.__FINERRA_BOOTED__ === true) return;
    var el = document.getElementById('finerra-boot-fallback');
    if (!el) return;
    el.classList.add('finerra-boot-fallback--visible');

    var btn = document.getElementById('finerra-boot-refresh-cache');
    if (btn && !btn.dataset.wired) {
      btn.hidden = false;
      btn.dataset.wired = '1';
      btn.addEventListener('click', function () {
        refreshFinerraCacheAndReload(btn);
      });
    }
  }

  window.addEventListener(
    'error',
    function (event) {
      if (window.__FINERRA_BOOTED__ === true) return;
      var target = event && event.target;
      if (target && target.tagName === 'SCRIPT') {
        revealFallback();
      }
    },
    true,
  );

  window.setTimeout(function () {
    if (window.__FINERRA_BOOTED__ !== true) {
      revealFallback();
    }
  }, FALLBACK_TIMEOUT_MS);
})();
