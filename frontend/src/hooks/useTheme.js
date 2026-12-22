import { useSyncExternalStore } from 'react'
import { DARK, LIGHT, getTheme, setTheme, subscribeToTheme } from '../api/themeApi'

const toggleTheme = () => setTheme(getTheme() === DARK ? LIGHT : DARK)

/** The site's theme, kept in step across every component and open tab. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribeToTheme, getTheme)
  return { theme, isDark: theme === DARK, toggleTheme }
}
