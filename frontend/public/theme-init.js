// Applies a saved dark theme before the first paint, so the page never
// flashes white. A separate file because the production CSP blocks inline
// scripts. The key must match THEME_KEY in src/api/themeApi.js.
try {
  if (localStorage.getItem('kanban_theme') === 'dark') {
    document.documentElement.dataset.theme = 'dark'
  }
} catch (e) { /* storage unavailable: stay on the light theme */ }
