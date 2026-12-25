// Puts the saved colour theme on <html> before the first paint, so a light-theme user doesn't see
// a dark flash while the app loads. A separate file because the CSP forbids inline scripts.
// Keep in sync with src/lib/theme.ts (THEMES, THEME_STORAGE_KEY); the app re-applies it anyway.
;(function () {
  try {
    var saved = JSON.parse(localStorage.getItem('app-theme') || 'null')
    var theme = saved && saved.state && saved.state.theme
    if (theme === 'soft-dark' || theme === 'warm-light' || theme === 'pure-black') {
      document.documentElement.dataset.theme = theme
    }
  } catch (_) {
    // Storage blocked or corrupt: the default theme (CSS :root) applies.
  }
})()
