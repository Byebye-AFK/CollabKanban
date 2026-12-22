// ── Colour theme (persisted locally) ─────────────────────────
// Light or dark, for the whole site. The live value is the data-theme
// attribute on <html>, which styles/tokens.css keys off; localStorage only
// remembers it. So the toggle still works where storage is unavailable, it
// just is not remembered. public/theme-init.js applies the saved value
// before the first paint.

export const THEME_KEY = 'kanban_theme'
export const LIGHT = 'light'
export const DARK = 'dark'

const listeners = new Set()

/** The theme showing now. */
export function getTheme() {
  return document.documentElement.dataset.theme === DARK ? DARK : LIGHT
}

function apply(theme) {
  document.documentElement.dataset.theme = theme === DARK ? DARK : LIGHT
  listeners.forEach(listener => listener())
}

/** Switches the whole site and remembers the choice. */
export function setTheme(theme) {
  apply(theme)
  try {
    localStorage.setItem(THEME_KEY, getTheme())
  } catch { /* storage unavailable — a preference is a nicety, never a failure */ }
}

// Another tab changed the theme (key is null when storage was cleared).
function onStorage(event) {
  if (event.key === THEME_KEY || event.key === null) apply(event.newValue)
}

/** Calls `listener` on every theme change; returns the unsubscribe function. */
export function subscribeToTheme(listener) {
  if (listeners.size === 0) window.addEventListener('storage', onStorage)
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) window.removeEventListener('storage', onStorage)
  }
}
