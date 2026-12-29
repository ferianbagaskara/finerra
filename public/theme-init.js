// Resolve appearance before the stylesheet or application starts. Keep the same preference key.
(function () {
  var theme = 'light';
  try {
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) theme = 'dark';
  } catch (_) {
    // No system preference available.
  }
  try {
    var stored = window.localStorage.getItem('finerra-theme');
    if (stored === 'light' || stored === 'dark') theme = stored;
  } catch (_) {
    // Blocked storage must not prevent startup.
  }
  document.documentElement.setAttribute('data-theme', theme);
  document.documentElement.classList.toggle('dark', theme === 'dark');
  var meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#0F1115' : '#1F2937');
})();
